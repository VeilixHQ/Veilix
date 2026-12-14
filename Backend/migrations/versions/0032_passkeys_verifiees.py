from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0032_passkeys_verifiees"
down_revision: Union[str, Sequence[str], None] = "0031_dkim_domaines"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("recovery_methods", sa.Column("public_key", sa.Text(), nullable=True))
    op.add_column("recovery_methods", sa.Column("public_key_alg", sa.Integer(), nullable=True))
    op.add_column("recovery_methods", sa.Column("sign_count", sa.BigInteger(), nullable=False, server_default="0"))
    op.create_table(
        "webauthn_challenges",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("challenge_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_webauthn_challenges_expires_at", "webauthn_challenges", ["expires_at"])


def downgrade() -> None:
    op.drop_index("ix_webauthn_challenges_expires_at", table_name="webauthn_challenges")
    op.drop_table("webauthn_challenges")
    op.drop_column("recovery_methods", "sign_count")
    op.drop_column("recovery_methods", "public_key_alg")
    op.drop_column("recovery_methods", "public_key")
