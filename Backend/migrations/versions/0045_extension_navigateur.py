from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0045_extension_navigateur"
down_revision: Union[str, Sequence[str], None] = "0044_avis_de_contrat"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("aliases", sa.Column("sites", sa.Text(), nullable=True))
    op.add_column("api_tokens", sa.Column("kind", sa.String(16), nullable=False, server_default="api"))


def downgrade() -> None:
    op.execute("DELETE FROM api_tokens WHERE kind <> 'api'")
    op.drop_column("api_tokens", "kind")
    op.drop_column("aliases", "sites")
