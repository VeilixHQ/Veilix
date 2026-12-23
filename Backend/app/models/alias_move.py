from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, false

from app.db.base import Base


class AliasMove(Base):
    __tablename__ = "alias_moves"

    id = Column(Integer, primary_key=True)
    key_id = Column(Integer, ForeignKey("keys.id", ondelete="CASCADE"), nullable=False, index=True)
    source_hmac = Column(String(64), nullable=False)
    target_hmac = Column(String(64), nullable=False)
    source_verified_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False)
    expires_at = Column(DateTime, nullable=False, index=True)
    undone_at = Column(DateTime, nullable=True)
    key_renewed = Column(Boolean, default=False, server_default=false(), nullable=False)


class AliasMoveItem(Base):
    __tablename__ = "alias_move_items"

    id = Column(Integer, primary_key=True)
    move_id = Column(Integer, ForeignKey("alias_moves.id", ondelete="CASCADE"), nullable=False, index=True)
    alias_id = Column(Integer, ForeignKey("aliases.id", ondelete="CASCADE"), nullable=True, index=True)
    domain_id = Column(Integer, ForeignKey("custom_domains.id", ondelete="CASCADE"), nullable=True, index=True)
