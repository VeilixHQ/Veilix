from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, UniqueConstraint

from app.db.base import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class ReplyComplaint(Base):
    __tablename__ = "reply_complaints"
    __table_args__ = (
        UniqueConstraint("key_id", "correspondent_hmac", name="uq_reply_complaints_key_correspondent"),
    )

    id = Column(Integer, primary_key=True)
    key_id = Column(Integer, ForeignKey("keys.id", ondelete="CASCADE"), nullable=False, index=True)
    correspondent_hmac = Column(String(64), nullable=False)
    complained_at = Column(DateTime, nullable=False, default=_utc_now)
