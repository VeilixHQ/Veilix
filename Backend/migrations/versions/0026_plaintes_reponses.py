from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0026_plaintes_reponses"
down_revision: Union[str, Sequence[str], None] = "0025_alias_supprimes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "reply_complaints",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("key_id", sa.Integer(), sa.ForeignKey("keys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("correspondent_hmac", sa.String(length=64), nullable=False),
        sa.Column("complained_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("key_id", "correspondent_hmac", name="uq_reply_complaints_key_correspondent"),
    )
    op.create_index("ix_reply_complaints_key_id", "reply_complaints", ["key_id"])


def downgrade() -> None:
    op.drop_index("ix_reply_complaints_key_id", table_name="reply_complaints")
    op.drop_table("reply_complaints")
