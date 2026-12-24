import asyncio
import logging
import os
import sys
import time
from contextlib import suppress
from pathlib import Path

from app.core import config, delivery_timing, supervision

logger = logging.getLogger("veilix.reception")

BACKEND = Path(__file__).resolve().parents[2]
COMMAND = (sys.executable, "-m", "app.reception")
START_SECONDS = 60
STOP_SECONDS = 8
STUCK_SECONDS = 240
EXIT_SECONDS = 5
CHECK_SECONDS = 5
FIRST_DELAY_SECONDS = 1
LONGEST_DELAY_SECONDS = 5
STEADY_SECONDS = 60


class StartFailed(RuntimeError):
    pass


class Reception:
    def __init__(self) -> None:
        self._process: asyncio.subprocess.Process | None = None
        self._running: dict[str, float] = {}
        self._heard = 0.0
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        await self._launch()
        self._task = asyncio.create_task(self._supervise())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            with suppress(asyncio.CancelledError):
                await self._task
        await self._finish()

    async def _launch(self) -> None:
        self._running.clear()
        self._heard = time.monotonic()
        self._process = await asyncio.create_subprocess_exec(
            *COMMAND,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            cwd=BACKEND,
            env={**os.environ, "STALWART_INBOUND_HOST": config.STALWART_INBOUND_HOST, "STALWART_INBOUND_PORT": str(config.STALWART_INBOUND_PORT)},
        )
        try:
            line = await asyncio.wait_for(self._process.stdout.readline(), START_SECONDS)
        except TimeoutError:
            line = b""
        if line.split() != [supervision.READY.encode()]:
            await self._kill()
            raise StartFailed("La réception des messages n'a pas démarré.")

    async def _supervise(self) -> None:
        delay = FIRST_DELAY_SECONDS
        while True:
            started = time.monotonic()
            try:
                if self._process is None:
                    await self._launch()
                code = await self._follow(self._process)
                logger.error("Réception des messages arrêtée (code %s) : redémarrage.", code)
            except Exception as error:
                logger.error("Réception des messages non suivie : %s", type(error).__name__)
                await self._kill()
            self._process = None
            if time.monotonic() - started > STEADY_SECONDS:
                delay = FIRST_DELAY_SECONDS
            await asyncio.sleep(delay)
            delay = min(delay * 2, LONGEST_DELAY_SECONDS)

    async def _follow(self, process: asyncio.subprocess.Process) -> int:
        checked = last = self._heard = time.monotonic()
        while True:
            try:
                line = await asyncio.wait_for(process.stdout.readline(), CHECK_SECONDS)
            except TimeoutError:
                line = None
            last = self._forgive_own_pause(last)
            if line == b"":
                return await self._exit_code(process)
            if line:
                self._read(line)
            if line is None or time.monotonic() - checked >= CHECK_SECONDS:
                checked = time.monotonic()
                if checked - min([self._heard, *self._running.values()]) > STUCK_SECONDS:
                    logger.error("Réception des messages bloquée par un message : arrêt forcé.")
                    process.kill()
                    return await process.wait()

    def _forgive_own_pause(self, last: float) -> float:
        now = time.monotonic()
        pause = now - last - CHECK_SECONDS
        if pause > CHECK_SECONDS:
            self._heard += pause
            self._running = {number: began + pause for number, began in self._running.items()}
        return now

    @staticmethod
    async def _exit_code(process: asyncio.subprocess.Process) -> int:
        with suppress(TimeoutError):
            return await asyncio.wait_for(process.wait(), EXIT_SECONDS)
        process.kill()
        return await process.wait()

    def _read(self, line: bytes) -> None:
        self._heard = time.monotonic()
        kind, *values = line.decode("ascii", "replace").split()
        if kind == supervision.BEGIN:
            self._running[values[0]] = time.monotonic()
        elif kind == supervision.END:
            self._running.pop(values[0], None)
        elif kind == supervision.MEASURE:
            delivery_timing.record(values[0], float(values[1]))

    async def _finish(self) -> None:
        process = self._process
        if process is None or process.returncode is not None:
            return
        process.stdin.close()
        try:
            await asyncio.wait_for(self._drained(process), STOP_SECONDS)
        except (TimeoutError, ValueError):
            await self._kill()

    @staticmethod
    async def _drained(process: asyncio.subprocess.Process) -> None:
        while await process.stdout.readline():
            pass
        await process.wait()

    async def _kill(self) -> None:
        process, self._process = self._process, None
        if process is not None:
            with suppress(ProcessLookupError):
                process.kill()
            await process.wait()
