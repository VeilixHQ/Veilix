from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0036_spam_probable"
down_revision: Union[str, Sequence[str], None] = "0035_expiration_jetons"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("keys", sa.Column("receive_suspected_spam", sa.Boolean(), server_default=sa.false(), nullable=False))


def downgrade() -> None:
    op.drop_column("keys", "receive_suspected_spam")
