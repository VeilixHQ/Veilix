from sqlalchemy import Column, DateTime, String, Text

from app.db.base import Base


class ServiceKey(Base):
    __tablename__ = "service_keys"

    name = Column(String(32), primary_key=True)
    dek_wrapped = Column(Text, nullable=False)
    created_at = Column(DateTime, nullable=False)
