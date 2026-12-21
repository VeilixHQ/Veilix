from sqlalchemy import Column, ForeignKey, Integer, String, Text

from app.db.base import Base


class ReplyRoute(Base):
    __tablename__ = "reply_routes"

    id = Column(Integer, primary_key=True)
    alias_id = Column(Integer, ForeignKey("aliases.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(64), nullable=False, unique=True, index=True)
    sender_email = Column(String, nullable=False)
    thread = Column(Text, nullable=True)
