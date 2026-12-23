from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0042_deplacements_annulables"
down_revision: Union[str, Sequence[str], None] = "0041_fils_de_reponse"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("destination_health", sa.Column("relayed", sa.Integer(), nullable=False, server_default="0"))
    op.create_table(
        "alias_moves",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("key_id", sa.Integer(), sa.ForeignKey("keys.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source_hmac", sa.String(64), nullable=False),
        sa.Column("target_hmac", sa.String(64), nullable=False),
        sa.Column("source_verified_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("undone_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_alias_moves_key_id", "alias_moves", ["key_id"])
    op.create_index("ix_alias_moves_expires_at", "alias_moves", ["expires_at"])
    op.create_table(
        "alias_move_items",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("move_id", sa.Integer(), sa.ForeignKey("alias_moves.id", ondelete="CASCADE"), nullable=False),
        sa.Column("alias_id", sa.Integer(), sa.ForeignKey("aliases.id", ondelete="CASCADE"), nullable=True),
        sa.Column("domain_id", sa.Integer(), sa.ForeignKey("custom_domains.id", ondelete="CASCADE"), nullable=True),
    )
    op.create_index("ix_alias_move_items_move_id", "alias_move_items", ["move_id"])
    op.create_index("ix_alias_move_items_alias_id", "alias_move_items", ["alias_id"])
    op.create_index("ix_alias_move_items_domain_id", "alias_move_items", ["domain_id"])


def downgrade() -> None:
    op.drop_column("destination_health", "relayed")
    op.drop_table("alias_move_items")
    op.drop_table("alias_moves")
