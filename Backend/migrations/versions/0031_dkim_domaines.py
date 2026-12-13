from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0031_dkim_domaines"
down_revision: Union[str, Sequence[str], None] = "0030_cle_de_service"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("custom_domains", sa.Column("dkim_selector", sa.String(length=63), nullable=True))
    op.add_column("custom_domains", sa.Column("dkim_private_key", sa.Text(), nullable=True))
    op.add_column("custom_domains", sa.Column("dkim_public_key", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("custom_domains", "dkim_public_key")
    op.drop_column("custom_domains", "dkim_private_key")
    op.drop_column("custom_domains", "dkim_selector")
