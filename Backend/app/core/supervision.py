import itertools
import threading
import time
from contextlib import contextmanager, suppress
from contextvars import ContextVar
from typing import BinaryIO

READY = "pret"
MEASURE = "mesure"
ALIVE = "vivant"
BEGIN = "debut"
END = "fin"

_lock = threading.Lock()
_numbers = itertools.count(1)
_link: BinaryIO | None = None
_began: ContextVar[float | None] = ContextVar("began", default=None)


def connect(link: BinaryIO | None) -> None:
    global _link
    _link = link


def report(*words) -> bool:
    if _link is None:
        return False
    line = (" ".join(map(str, words)) + "\n").encode()
    with _lock, suppress(OSError, ValueError):
        _link.write(line)
    return True


def elapsed() -> float:
    began = _began.get()
    return 0.0 if began is None else time.monotonic() - began


@contextmanager
def watched():
    number = next(_numbers)
    report(BEGIN, number)
    token = _began.set(time.monotonic())
    try:
        yield
    finally:
        _began.reset(token)
        report(END, number)
