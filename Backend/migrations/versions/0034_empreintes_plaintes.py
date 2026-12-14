from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0034_empreintes_plaintes"
down_revision: Union[str, Sequence[str], None] = "0033_facturation_durcie"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "reply_bans",
        sa.Column("email_hmac", sa.String(64), primary_key=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("reply_bans")
