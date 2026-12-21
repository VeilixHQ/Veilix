from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0041_fils_de_reponse"
down_revision: Union[str, Sequence[str], None] = "0040_retrait_mailgun"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("reply_routes", sa.Column("thread", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("reply_routes", "thread")
