from sqlalchemy import Column, DateTime, LargeBinary, String

from app.db.base import Base


class RelayCopy(Base):
    __tablename__ = "relay_copies"

    lookup_hash = Column(String(64), primary_key=True)
    payload = Column(LargeBinary, nullable=False)
    expires_at = Column(DateTime, nullable=False, index=True)
    origin_hash = Column(String(40), nullable=True, index=True)
