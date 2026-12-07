from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0023_objet_pgp_protege"
down_revision: Union[str, Sequence[str], None] = "0022_sans_derniere_activite"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("keys", sa.Column("pgp_protect_headers", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.execute("UPDATE keys SET pgp_protect_headers = false WHERE pgp_public_key IS NOT NULL")


def downgrade() -> None:
    op.drop_column("keys", "pgp_protect_headers")
