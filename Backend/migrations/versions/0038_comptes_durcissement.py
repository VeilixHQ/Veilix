from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0038_comptes"
down_revision: Union[str, Sequence[str], None] = "0037_copies_relais"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("aliases", sa.Column("action_epoch", sa.Integer(), server_default="0", nullable=False))
    op.add_column("launch_signups", sa.Column("confirmed_at", sa.DateTime(), nullable=True))
    op.execute("UPDATE launch_signups SET confirmed_at = created_at")
    op.alter_column("keys", "plan", existing_type=sa.String(), server_default="credits")
    op.alter_column("keys", "status", existing_type=sa.String(), server_default="pending_payment")


def downgrade() -> None:
    op.alter_column("keys", "status", existing_type=sa.String(), server_default="active")
    op.alter_column("keys", "plan", existing_type=sa.String(), server_default="pro")
    op.execute("DELETE FROM launch_signups WHERE confirmed_at IS NULL")
    op.drop_column("launch_signups", "confirmed_at")
    op.drop_column("aliases", "action_epoch")
