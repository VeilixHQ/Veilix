import asyncio
from contextlib import asynccontextmanager
from weakref import WeakKeyDictionary

import anyio
from fastapi import HTTPException

RETRY_AFTER_SECONDS = 10
MAX_WAITING_PER_CALLER = 40


def _busy() -> HTTPException:
    return HTTPException(status_code=503, detail="SERVER_BUSY", headers={"Retry-After": str(RETRY_AFTER_SECONDS)})


class _Lane:
    def __init__(self, total: int):
        self.total = anyio.Semaphore(total)
        self.callers: dict[str, list] = {}


class Slots:
    def __init__(self, total: int, per_caller: int, wait_seconds: float):
        self._size = total
        self._per_caller = per_caller
        self._wait_seconds = wait_seconds
        self._lanes: WeakKeyDictionary = WeakKeyDictionary()

    def _lane(self) -> _Lane:
        return self._lanes.setdefault(asyncio.get_running_loop(), _Lane(self._size))

    @asynccontextmanager
    async def _caller(self, lane: _Lane, name: str):
        entry = lane.callers.setdefault(name, [anyio.Semaphore(self._per_caller), 0])
        if entry[1] >= self._per_caller + MAX_WAITING_PER_CALLER:
            raise _busy()
        entry[1] += 1
        try:
            async with entry[0]:
                yield
        finally:
            entry[1] -= 1
            if entry[1] == 0:
                lane.callers.pop(name, None)

    @asynccontextmanager
    async def _turn(self, lane: _Lane, callers: list[str]):
        if not callers:
            async with lane.total:
                yield
            return
        async with self._caller(lane, callers[0]), self._turn(lane, callers[1:]):
            yield

    @asynccontextmanager
    async def held(self, callers: list[str]):
        turn = self._turn(self._lane(), callers)
        try:
            with anyio.fail_after(self._wait_seconds):
                await turn.__aenter__()
        except TimeoutError:
            raise _busy() from None
        try:
            yield
        finally:
            await turn.__aexit__(None, None, None)
