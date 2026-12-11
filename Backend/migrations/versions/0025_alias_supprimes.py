from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0025_alias_supprimes"
down_revision: Union[str, Sequence[str], None] = "0024_objet_pgp_protege"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "deleted_aliases",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("domain_id", sa.Integer(), sa.ForeignKey("custom_domains.id", ondelete="CASCADE"), nullable=False),
        sa.Column("address_hmac", sa.String(length=64), nullable=False),
        sa.Column("deleted_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("domain_id", "address_hmac", name="uq_deleted_aliases_domain_address"),
    )
    op.create_index("ix_deleted_aliases_domain_id", "deleted_aliases", ["domain_id"])


def downgrade() -> None:
    op.drop_index("ix_deleted_aliases_domain_id", table_name="deleted_aliases")
    op.drop_table("deleted_aliases")
