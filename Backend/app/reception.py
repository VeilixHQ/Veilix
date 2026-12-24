import asyncio
import os
import sys
from contextlib import suppress

from app.core import envelope, log_privacy, supervision
from app.services import smtp_inbound

CLOSING_SECONDS = 5
ALIVE_SECONDS = 10
FIRST_TO_STOP = "1000"


def _stop_before_the_api() -> None:
    with suppress(OSError), open("/proc/self/oom_score_adj", "w") as score:
        score.write(FIRST_TO_STOP)


async def _end_of_input() -> None:
    reader = asyncio.StreamReader()
    await asyncio.get_running_loop().connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)
    await reader.read()


async def _stay_alive() -> None:
    while True:
        await asyncio.sleep(ALIVE_SECONDS)
        supervision.report(supervision.ALIVE)
        envelope.forget_expired()


async def run() -> None:
    server = await smtp_inbound.start()
    supervision.report(supervision.READY)
    alive = asyncio.create_task(_stay_alive())
    await _end_of_input()
    alive.cancel()
    server.close()
    with suppress(TimeoutError):
        await asyncio.wait_for(server.wait_closed(), CLOSING_SECONDS)


def main() -> None:
    _stop_before_the_api()
    log_privacy.install()
    supervision.connect(os.fdopen(os.dup(1), "wb", buffering=0))
    os.dup2(2, 1)
    asyncio.run(run(), loop_factory=asyncio.SelectorEventLoop)


if __name__ == "__main__":
    code = 0
    try:
        main()
    except Exception as error:
        print(f"Réception des messages impossible : {type(error).__name__}", file=sys.stderr, flush=True)
        code = 1
    os._exit(code)
