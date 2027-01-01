from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0047_cartes_d_essai"
down_revision: Union[str, Sequence[str], None] = "0046_reunion"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "trial_cards",
        sa.Column("card_hash", sa.String(64), nullable=False),
        sa.Column("subscription_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("card_hash", name="trial_cards_pkey"),
    )
    op.create_index("ix_trial_cards_subscription_hash", "trial_cards", ["subscription_hash"])
    op.create_index("ix_trial_cards_created_at", "trial_cards", ["created_at"])


def downgrade() -> None:
    op.drop_table("trial_cards")
