from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0038_donnees"
down_revision: Union[str, Sequence[str], None] = "0037_copies_relais"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


ACCOUNT_SCOPES = (
    "daily", "fwd-sender-hour", "fwd-provider-hour", "fwd-alias-hour", "fwd-sender-day", "fwd-provider-day", "fwd-key-day",
    "reply-key-hour", "reply-key-day", "forward-failure-notice", "reply-failure-notice", "dest-pending-removed",
    "dest-confirm-key", "catch-all-sender-day", "catch-all-domain-day",
)


def upgrade() -> None:
    op.drop_column("reply_routes", "created_at")
    op.drop_column("alias_senders", "first_seen_at")
    op.add_column("rate_limits", sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_rate_limits_expires_at", "rate_limits", ["expires_at"], unique=False)
    op.add_column("rate_limits", sa.Column("owner_hash", sa.String(40), nullable=True))
    op.create_index("ix_rate_limits_owner_hash", "rate_limits", ["owner_hash"], unique=False)
    op.add_column("inbound_messages", sa.Column("owner_hash", sa.String(40), nullable=True))
    op.create_index("ix_inbound_messages_owner_hash", "inbound_messages", ["owner_hash"], unique=False)
    op.add_column("relay_copies", sa.Column("origin_hash", sa.String(40), nullable=True))
    op.create_index("ix_relay_copies_origin_hash", "relay_copies", ["origin_hash"], unique=False)
    scopes = ", ".join(f"'{scope}'" for scope in ACCOUNT_SCOPES)
    op.execute(f"UPDATE rate_limits SET window_start = date_trunc('hour', window_start) WHERE split_part(bucket, ':', 1) IN ({scopes})")
    op.execute(
        "UPDATE inbound_messages SET claimed_at = date_trunc('hour', claimed_at), completed_at = date_trunc('hour', completed_at), result = NULL"
        " WHERE completed_at IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_index("ix_relay_copies_origin_hash", table_name="relay_copies")
    op.drop_column("relay_copies", "origin_hash")
    op.drop_index("ix_inbound_messages_owner_hash", table_name="inbound_messages")
    op.drop_column("inbound_messages", "owner_hash")
    op.drop_index("ix_rate_limits_owner_hash", table_name="rate_limits")
    op.drop_column("rate_limits", "owner_hash")
    op.drop_index("ix_rate_limits_expires_at", table_name="rate_limits")
    op.drop_column("rate_limits", "expires_at")
    op.add_column("alias_senders", sa.Column("first_seen_at", sa.DateTime(), server_default=sa.text("date_trunc('day', now())"), nullable=False))
    op.add_column("reply_routes", sa.Column("created_at", sa.DateTime(), server_default=sa.text("date_trunc('day', now())"), nullable=False))
    op.alter_column("alias_senders", "first_seen_at", server_default=None)
    op.alter_column("reply_routes", "created_at", server_default=None)
