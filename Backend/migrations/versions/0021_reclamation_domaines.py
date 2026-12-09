from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0021_reclamation_domaines"
down_revision: Union[str, Sequence[str], None] = "0020_reverification_domaines"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_index("ix_custom_domains_domain", table_name="custom_domains")
    op.create_index("ix_custom_domains_domain", "custom_domains", ["domain"], unique=False)
    op.create_unique_constraint("uq_custom_domains_key_domain", "custom_domains", ["key_id", "domain"])
    op.create_index(
        "uq_custom_domains_verified_domain",
        "custom_domains",
        ["domain"],
        unique=True,
        postgresql_where=sa.text("verified_at IS NOT NULL"),
    )


def downgrade() -> None:
    op.execute(
        """
        DELETE FROM custom_domains c
        WHERE c.verified_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM aliases a WHERE a.domain_id = c.id)
          AND EXISTS (
              SELECT 1 FROM custom_domains o
              WHERE o.domain = c.domain AND o.id <> c.id AND (o.verified_at IS NOT NULL OR o.id < c.id)
          )
        """
    )
    op.drop_index("uq_custom_domains_verified_domain", table_name="custom_domains")
    op.drop_constraint("uq_custom_domains_key_domain", "custom_domains", type_="unique")
    op.drop_index("ix_custom_domains_domain", table_name="custom_domains")
    op.create_index("ix_custom_domains_domain", "custom_domains", ["domain"], unique=True)
