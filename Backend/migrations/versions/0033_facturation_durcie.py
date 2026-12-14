from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0033_facturation_durcie"
down_revision: Union[str, Sequence[str], None] = "0031_dkim_domaines"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("keys", sa.Column("past_due_since", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("keys", "past_due_since")
