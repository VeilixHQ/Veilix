from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

from app.core.keys import STORED_KEY_PREFIX, stored_key_id

revision: str = "0019_empreintes_des_cles"
down_revision: Union[str, Sequence[str], None] = "0018_conversion_par_compte"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    connexion = op.get_bind()
    anciennes = connexion.execute(
        sa.text("SELECT id, key_id FROM keys WHERE key_id NOT LIKE :prefixe"),
        {"prefixe": STORED_KEY_PREFIX + "%"},
    ).fetchall()
    for identifiant, valeur in anciennes:
        empreinte = stored_key_id(valeur)
        doublon = connexion.execute(sa.text("SELECT 1 FROM keys WHERE key_id = :empreinte"), {"empreinte": empreinte}).first()
        if doublon:
            raise RuntimeError(f"Compte {identifiant} : empreinte déjà présente, conversion à arbitrer.")
        connexion.execute(sa.text("UPDATE keys SET key_id = :empreinte WHERE id = :id"), {"empreinte": empreinte, "id": identifiant})


def downgrade() -> None:
    pass
