from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0017_cles_et_recuperation"
down_revision: Union[str, Sequence[str], None] = "0016_facturation"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("keys", sa.Column("dek_wrapped", sa.Text(), nullable=True))
    op.create_table(
        "recovery_methods",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("key_id", sa.Integer(), sa.ForeignKey("keys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("lookup_hash", sa.String(length=64), nullable=False),
        sa.Column("sealed_secret", sa.Text(), nullable=False),
        sa.Column("label", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("last_used_at", sa.DateTime(), nullable=True),
        sa.CheckConstraint("kind IN ('passkey', 'file')", name="ck_recovery_methods_kind"),
    )
    op.create_index("ix_recovery_methods_id", "recovery_methods", ["id"])
    op.create_index("ix_recovery_methods_key_id", "recovery_methods", ["key_id"])
    op.create_index("ix_recovery_methods_lookup_hash", "recovery_methods", ["lookup_hash"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_recovery_methods_lookup_hash", table_name="recovery_methods")
    op.drop_index("ix_recovery_methods_key_id", table_name="recovery_methods")
    op.drop_index("ix_recovery_methods_id", table_name="recovery_methods")
    op.drop_table("recovery_methods")
    op.drop_column("keys", "dek_wrapped")
