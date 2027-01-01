from sqlalchemy import Column, DateTime, ForeignKey, Integer, String

from app.db.base import Base

CONTRACT_NOTICE = "contract"


class BillingNotice(Base):
    __tablename__ = "billing_notices"

    id = Column(Integer, primary_key=True)
    key_id = Column(Integer, ForeignKey("keys.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(16), nullable=False)
    reference = Column(String(128), nullable=False)
    created_at = Column(DateTime, nullable=False)
    sent_at = Column(DateTime, nullable=True)
    attempts = Column(Integer, nullable=False, default=0, server_default="0")
    retry_at = Column(DateTime, nullable=True)
