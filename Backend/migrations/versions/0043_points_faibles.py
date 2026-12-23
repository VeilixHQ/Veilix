from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0043_points_faibles"
down_revision: Union[str, Sequence[str], None] = "0042_deplacements_annulables"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("alias_moves", sa.Column("key_renewed", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("aliases", sa.Column("from_catch_all", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.execute("UPDATE aliases SET from_catch_all = true WHERE label = 'catch-all' AND domain_id IS NOT NULL")
    op.add_column("keys", sa.Column("pgp_paused_notified_at", sa.DateTime(), nullable=True))
    op.add_column("keys", sa.Column("pgp_expiry_notified_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("keys", "pgp_expiry_notified_at")
    op.drop_column("keys", "pgp_paused_notified_at")
    op.drop_column("aliases", "from_catch_all")
    op.drop_column("alias_moves", "key_renewed")
