from sqlalchemy import Column, DateTime, String

from app.db.base import Base


class TrialCard(Base):
    __tablename__ = "trial_cards"

    card_hash = Column(String(64), primary_key=True)
    subscription_hash = Column(String(64), nullable=False, index=True)
    created_at = Column(DateTime, nullable=False, index=True)
