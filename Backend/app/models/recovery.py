from datetime import datetime, timezone

from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Integer, String, Text

from app.db.base import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class RecoveryMethod(Base):
    __tablename__ = "recovery_methods"
    __table_args__ = (
        CheckConstraint("kind IN ('passkey', 'file')", name="ck_recovery_methods_kind"),
    )

    id = Column(Integer, primary_key=True, index=True)
    key_id = Column(Integer, ForeignKey("keys.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(16), nullable=False)
    lookup_hash = Column(String(64), nullable=False, unique=True, index=True)
    sealed_secret = Column(Text, nullable=False)
    label = Column(String(64), nullable=True)
    created_at = Column(DateTime, nullable=False, default=_utc_now)
    last_used_at = Column(DateTime, nullable=True)
