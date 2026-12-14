import logging

from sqlalchemy.exc import SQLAlchemyError

LOGGERS = ("uvicorn.error",)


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


class HideSqlErrors(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        error = record.exc_info[1] if record.exc_info else None
        sql_error = _sql_error(error)
        if sql_error is not None:
            record.msg = f"{record.getMessage().rstrip()} ({type(sql_error).__name__})"
            record.args = None
            record.exc_info = None
            record.exc_text = None
        return True


def install() -> None:
    for name in LOGGERS:
        logger = logging.getLogger(name)
        if not any(isinstance(item, HideSqlErrors) for item in logger.filters):
            logger.addFilter(HideSqlErrors())
