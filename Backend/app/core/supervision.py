import itertools
import threading
from contextlib import contextmanager, suppress
from typing import BinaryIO

READY = "pret"
MEASURE = "mesure"
ALIVE = "vivant"
BEGIN = "debut"
END = "fin"

_lock = threading.Lock()
_numbers = itertools.count(1)
_link: BinaryIO | None = None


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


@contextmanager
def watched():
    number = next(_numbers)
    report(BEGIN, number)
    try:
        yield
    finally:
        report(END, number)
