from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0038_donnees"
down_revision: Union[str, Sequence[str], None] = "0037_copies_relais"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column("reply_routes", "created_at")
    op.drop_column("alias_senders", "first_seen_at")


def downgrade() -> None:
    op.add_column("alias_senders", sa.Column("first_seen_at", sa.DateTime(), server_default=sa.text("date_trunc('day', now())"), nullable=False))
    op.add_column("reply_routes", sa.Column("created_at", sa.DateTime(), server_default=sa.text("date_trunc('day', now())"), nullable=False))
    op.alter_column("alias_senders", "first_seen_at", server_default=None)
    op.alter_column("reply_routes", "created_at", server_default=None)
