from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0035_expiration_jetons"
down_revision: Union[str, Sequence[str], None] = "0034_empreintes_plaintes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("api_tokens", sa.Column("expires_at", sa.DateTime(), nullable=True))
    op.add_column("api_tokens", sa.Column("last_used_on", sa.Date(), nullable=True))
    op.execute("UPDATE api_tokens SET expires_at = (now() AT TIME ZONE 'utc') + interval '365 days'")
    op.alter_column("api_tokens", "expires_at", nullable=False)


def downgrade() -> None:
    op.drop_column("api_tokens", "last_used_on")
    op.drop_column("api_tokens", "expires_at")
