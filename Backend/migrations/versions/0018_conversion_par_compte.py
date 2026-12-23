from typing import Sequence, Union

from alembic import op
from sqlalchemy.orm import Session

revision: str = "0018_conversion_par_compte"
down_revision: Union[str, Sequence[str], None] = "0017_cles_et_recuperation"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    from app.core.envelope import forget
    from app.services.reencryption_service import CLEAR_SKIPPED, convert, remaining

    db = Session(bind=op.get_bind(), join_transaction_mode="create_savepoint")
    try:
        convert(db, CLEAR_SKIPPED)
        if remaining(db, CLEAR_SKIPPED):
            raise RuntimeError("Des données n'ont pas pu être converties à une clé par compte.")
        db.commit()
    finally:
        db.close()
        forget()


def downgrade() -> None:
    pass
