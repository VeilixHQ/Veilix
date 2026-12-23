from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0044_avis_de_contrat"
down_revision: Union[str, Sequence[str], None] = "0043_points_faibles"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "billing_notices",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("key_id", sa.Integer(), sa.ForeignKey("keys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("reference", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("sent_at", sa.DateTime(), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("retry_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_billing_notices_key_id", "billing_notices", ["key_id"])


def downgrade() -> None:
    op.drop_table("billing_notices")
