from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, String

from app.db.base import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class ReplyBan(Base):
    __tablename__ = "reply_bans"

    email_hmac = Column(String(64), primary_key=True)
    created_at = Column(DateTime, nullable=False, default=_utc_now)
