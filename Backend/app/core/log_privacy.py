import logging
from pathlib import Path

from sqlalchemy.exc import SQLAlchemyError

LOGGERS = ("uvicorn.error",)
APP_ROOT = Path(__file__).resolve().parents[1]


def _sql_error(error: BaseException | None) -> BaseException | None:
    seen: set[int] = set()
    pending = [error]
    while pending:
        current = pending.pop()
        if current is None or id(current) in seen:
            continue
        seen.add(id(current))
        if isinstance(current, SQLAlchemyError) or type(current).__module__.startswith("psycopg"):
            return current
        pending.extend((current.__cause__, current.__context__))
        pending.extend(getattr(current, "exceptions", ()) or ())
    return None


def _location(error: BaseException) -> str | None:
    found = None
    traceback = error.__traceback__
    while traceback is not None:
        path = Path(traceback.tb_frame.f_code.co_filename).resolve()
        if path.is_relative_to(APP_ROOT):
            found = f"{path.relative_to(APP_ROOT.parent).as_posix()}:{traceback.tb_lineno}"
        traceback = traceback.tb_next
    return found


def _summary(error: BaseException) -> str:
    sql_error = _sql_error(error)
    if sql_error is not None:
        return type(sql_error).__name__
    location = _location(error)
    return f"{type(error).__name__} {location}" if location else type(error).__name__


class HideSqlErrors(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        error = record.exc_info[1] if record.exc_info else None
        if error is not None:
            record.msg = f"{record.getMessage().rstrip()} ({_summary(error)})"
            record.args = None
            record.exc_info = None
            record.exc_text = None
        return True


def install() -> None:
    for name in LOGGERS:
        logger = logging.getLogger(name)
        if not any(isinstance(item, HideSqlErrors) for item in logger.filters):
            logger.addFilter(HideSqlErrors())
