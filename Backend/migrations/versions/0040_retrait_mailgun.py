from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0040_retrait_mailgun"
down_revision: Union[str, Sequence[str], None] = "0039_donnees"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column("custom_domains", "mailgun_records")
    op.drop_column("custom_domains", "mailgun_registered")
    op.drop_index("ix_webhook_tokens_claimed_at", table_name="webhook_tokens")
    op.drop_table("webhook_tokens")


def downgrade() -> None:
    op.create_table(
        "webhook_tokens",
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("content_hash", sa.String(length=64), nullable=True),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("token_hash", name="webhook_tokens_pkey"),
    )
    op.create_index("ix_webhook_tokens_claimed_at", "webhook_tokens", ["claimed_at"], unique=False)
    op.add_column("custom_domains", sa.Column("mailgun_registered", sa.Boolean(), server_default=sa.false(), nullable=False))
    op.add_column("custom_domains", sa.Column("mailgun_records", sa.Text(), nullable=True))
