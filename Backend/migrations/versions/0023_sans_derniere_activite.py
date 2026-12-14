from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0023_sans_derniere_activite"
down_revision: Union[str, Sequence[str], None] = "0022_contact_non_unique"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column("keys", "last_seen_at")


def downgrade() -> None:
    op.add_column("keys", sa.Column("last_seen_at", sa.DateTime(), nullable=True))
