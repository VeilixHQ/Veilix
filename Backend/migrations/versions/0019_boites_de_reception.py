from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0019_boites_de_reception"
down_revision: Union[str, Sequence[str], None] = "0018_conversion_par_compte"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("destination_verifications", sa.Column("email_encrypted", sa.Text(), nullable=True))
    op.add_column("destination_verifications", sa.Column("is_default", sa.Boolean(), server_default=sa.false(), nullable=False))


def downgrade() -> None:
    op.drop_column("destination_verifications", "is_default")
    op.drop_column("destination_verifications", "email_encrypted")
