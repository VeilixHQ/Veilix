from typing import Sequence, Union

from alembic import op

revision: str = "0021_contact_non_unique"
down_revision: Union[str, Sequence[str], None] = "0020_reclamation_domaines"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_constraint("uq_keys_contact_email_hmac", "keys", type_="unique")


def downgrade() -> None:
    op.execute(
        """
        UPDATE keys k SET contact_email_hmac = NULL
        WHERE EXISTS (
            SELECT 1 FROM keys o
            WHERE o.contact_email_hmac = k.contact_email_hmac AND o.id < k.id
        )
        """
    )
    op.create_unique_constraint("uq_keys_contact_email_hmac", "keys", ["contact_email_hmac"])
