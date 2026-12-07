from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0019_reverification_domaines"
down_revision: Union[str, Sequence[str], None] = "0018_conversion_par_compte"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("custom_domains", sa.Column("dns_failures", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("custom_domains", "dns_failures")
