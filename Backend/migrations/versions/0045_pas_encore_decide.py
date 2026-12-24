from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0045_pas_encore_decide"
down_revision: Union[str, Sequence[str], None] = "0044_avis_de_contrat"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "interest_signups",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("email", sa.String(), nullable=False),
        sa.Column("email_hmac", sa.String(64), nullable=False, unique=True),
        sa.Column("consent_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(), nullable=True),
        sa.Column("messages_sent", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_at", sa.DateTime(), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("interest_signups")
