from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy import text
from sqlalchemy.orm import Session

revision: str = "0029_cle_pgp_chiffree"
down_revision: Union[str, Sequence[str], None] = "0028_identifiants_haches"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    from app.core.envelope import forget
    from app.services.reencryption_service import CLEAR_ACCEPTED, convert, remaining

    op.alter_column("keys", "pgp_fingerprint", type_=sa.Text(), existing_type=sa.String(length=64), existing_nullable=True)
    db = Session(bind=op.get_bind(), join_transaction_mode="create_savepoint")
    try:
        convert(db, CLEAR_ACCEPTED)
        if remaining(db, CLEAR_ACCEPTED):
            raise RuntimeError("Des données n'ont pas pu être converties à une clé par compte.")
        db.commit()
    finally:
        db.close()
        forget()


def downgrade() -> None:
    from app.core.envelope import PGP_FINGERPRINT, PGP_PUBLIC_KEY, forget, is_sealed, unseal

    db = Session(bind=op.get_bind(), join_transaction_mode="create_savepoint")
    try:
        rows = db.execute(text("SELECT id, pgp_public_key, pgp_fingerprint FROM keys WHERE pgp_public_key LIKE 'v3:%' OR pgp_fingerprint LIKE 'v3:%' OR pgp_public_key LIKE 'v4:%' OR pgp_fingerprint LIKE 'v4:%'")).all()
        for owner, public_key, fingerprint in rows:
            db.execute(
                text("UPDATE keys SET pgp_public_key = :public_key, pgp_fingerprint = :fingerprint WHERE id = :id"),
                {
                    "public_key": unseal(db, owner, public_key, context=PGP_PUBLIC_KEY, legacy=True) if is_sealed(public_key) else public_key,
                    "fingerprint": unseal(db, owner, fingerprint, context=PGP_FINGERPRINT, legacy=True) if is_sealed(fingerprint) else fingerprint,
                    "id": owner,
                },
            )
        db.commit()
    finally:
        db.close()
        forget()
    op.alter_column("keys", "pgp_fingerprint", type_=sa.String(length=64), existing_type=sa.Text(), existing_nullable=True)
