from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0016_facturation"
down_revision: Union[str, Sequence[str], None] = "0015_liste_lancement"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("keys", sa.Column("stripe_customer_id", sa.String(length=64), nullable=True))
    op.add_column("keys", sa.Column("stripe_subscription_id", sa.String(length=64), nullable=True))
    op.add_column("keys", sa.Column("subscription_status", sa.String(length=32), nullable=True))
    op.add_column("keys", sa.Column("billing_period_end", sa.DateTime(), nullable=True))
    op.add_column("keys", sa.Column("payment_requested_at", sa.DateTime(), nullable=True))
    op.create_unique_constraint("uq_keys_stripe_customer_id", "keys", ["stripe_customer_id"])
    op.create_unique_constraint("uq_keys_stripe_subscription_id", "keys", ["stripe_subscription_id"])


def downgrade() -> None:
    op.drop_constraint("uq_keys_stripe_subscription_id", "keys", type_="unique")
    op.drop_constraint("uq_keys_stripe_customer_id", "keys", type_="unique")
    op.drop_column("keys", "payment_requested_at")
    op.drop_column("keys", "billing_period_end")
    op.drop_column("keys", "subscription_status")
    op.drop_column("keys", "stripe_subscription_id")
    op.drop_column("keys", "stripe_customer_id")
