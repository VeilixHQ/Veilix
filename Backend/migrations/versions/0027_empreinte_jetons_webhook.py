from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0027_empreinte_jetons_webhook"
down_revision: Union[str, Sequence[str], None] = "0026_plaintes_reponses"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("webhook_tokens", sa.Column("content_hash", sa.String(length=64), nullable=True))
    op.add_column("webhook_tokens", sa.Column("released_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.execute("DELETE FROM webhook_tokens WHERE released_at IS NOT NULL")
    op.drop_column("webhook_tokens", "released_at")
    op.drop_column("webhook_tokens", "content_hash")
