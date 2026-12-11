from typing import Sequence, Union

from alembic import op

revision: str = "0028_identifiants_haches"
down_revision: Union[str, Sequence[str], None] = "0027_empreinte_jetons_webhook"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("UPDATE keys SET key_id = 'h:' || encode(sha256(convert_to(key_id, 'UTF8')), 'hex') WHERE key_id NOT LIKE 'h:%'")
    op.create_check_constraint("ck_keys_key_id_hache", "keys", "key_id LIKE 'h:%' AND length(key_id) = 66")


def downgrade() -> None:
    op.drop_constraint("ck_keys_key_id_hache", "keys", type_="check")
