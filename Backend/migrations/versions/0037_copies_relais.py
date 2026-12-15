from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0037_copies_relais"
down_revision: Union[str, Sequence[str], None] = "0036_spam_probable"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "relay_copies",
        sa.Column("lookup_hash", sa.String(64), primary_key=True),
        sa.Column("payload", sa.LargeBinary(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_relay_copies_expires_at", "relay_copies", ["expires_at"])
    op.add_column("aliases", sa.Column("undelivered_count", sa.Integer(), server_default="0", nullable=False))


def downgrade() -> None:
    op.drop_column("aliases", "undelivered_count")
    op.drop_index("ix_relay_copies_expires_at", table_name="relay_copies")
    op.drop_table("relay_copies")
