from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, UniqueConstraint

from app.db.base import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class DeletedAlias(Base):
    __tablename__ = "deleted_aliases"
    __table_args__ = (
        UniqueConstraint("domain_id", "address_hmac", name="uq_deleted_aliases_domain_address"),
    )

    id = Column(Integer, primary_key=True)
    domain_id = Column(Integer, ForeignKey("custom_domains.id", ondelete="CASCADE"), nullable=False, index=True)
    address_hmac = Column(String(64), nullable=False)
    deleted_at = Column(DateTime, nullable=False, default=_utc_now)
