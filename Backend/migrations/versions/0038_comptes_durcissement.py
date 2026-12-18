from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0038_comptes"
down_revision: Union[str, Sequence[str], None] = "0037_copies_relais"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("aliases", sa.Column("action_epoch", sa.Integer(), server_default="0", nullable=False))


def downgrade() -> None:
    op.drop_column("aliases", "action_epoch")
