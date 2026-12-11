from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy import text
from sqlalchemy.orm import Session

revision: str = "0030_cle_de_service"
down_revision: Union[str, Sequence[str], None] = "0029_cle_pgp_chiffree"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    from app.core.envelope import forget
    from app.services.reencryption_service import convert_service, remaining_service

    op.create_table(
        "service_keys",
        sa.Column("name", sa.String(length=32), primary_key=True),
        sa.Column("dek_wrapped", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    db = Session(bind=op.get_bind(), join_transaction_mode="create_savepoint")
    try:
        convert_service(db)
        if remaining_service(db):
            raise RuntimeError("Des inscriptions n'ont pas pu être converties à la clé de service.")
        db.commit()
    finally:
        db.close()
        forget()


def downgrade() -> None:
    from app.core.encryption import encrypt
    from app.core.envelope import forget, is_service_sealed, unseal_service
    from app.services.reencryption_service import SERVICE_FIELDS

    db = Session(bind=op.get_bind(), join_transaction_mode="create_savepoint")
    try:
        for table, column, purpose in SERVICE_FIELDS:
            for row_id, stored in db.execute(text(f"SELECT id, {column} FROM {table} WHERE {column} LIKE 's1:%'")).all():
                if is_service_sealed(stored):
                    db.execute(text(f"UPDATE {table} SET {column} = :value WHERE id = :id"), {"value": encrypt(unseal_service(db, purpose, stored))[0], "id": row_id})
        db.commit()
    finally:
        db.close()
        forget()
    op.drop_table("service_keys")
