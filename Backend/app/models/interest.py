from sqlalchemy import Column, DateTime, Integer, String

from app.db.base import Base


class InterestSignup(Base):
    __tablename__ = "interest_signups"

    id = Column(Integer, primary_key=True)
    email = Column(String, nullable=False)
    email_hmac = Column(String(64), unique=True, nullable=False)
    consent_at = Column(DateTime, nullable=False)
    created_at = Column(DateTime, nullable=False)
    confirmed_at = Column(DateTime, nullable=True)
    messages_sent = Column(Integer, nullable=False, default=0, server_default="0")
    next_at = Column(DateTime, nullable=True)
