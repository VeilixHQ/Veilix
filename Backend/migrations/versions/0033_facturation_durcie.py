from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0033_facturation_durcie"
down_revision: Union[str, Sequence[str], None] = "0032_passkeys_verifiees"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("keys", sa.Column("past_due_since", sa.DateTime(), nullable=True))
    op.alter_column("beta_signups", "email", existing_type=sa.String(), nullable=True)
    op.drop_constraint("ck_beta_signups_status", "beta_signups", type_="check")
    op.create_check_constraint("ck_beta_signups_status", "beta_signups", "status IN ('waiting', 'invited', 'registered', 'expired', 'revoked')")


def downgrade() -> None:
    op.execute("DELETE FROM beta_signups WHERE status = 'revoked' OR email IS NULL")
    op.drop_constraint("ck_beta_signups_status", "beta_signups", type_="check")
    op.create_check_constraint("ck_beta_signups_status", "beta_signups", "status IN ('waiting', 'invited', 'registered', 'expired')")
    op.alter_column("beta_signups", "email", existing_type=sa.String(), nullable=False)
    op.drop_column("keys", "past_due_since")
