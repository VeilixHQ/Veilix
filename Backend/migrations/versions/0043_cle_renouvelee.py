import sqlalchemy as sa
from alembic import op

revision = "0043_cle_renouvelee"
down_revision = "0042_deplacements_annulables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("alias_moves", sa.Column("key_renewed", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("alias_moves", "key_renewed")
