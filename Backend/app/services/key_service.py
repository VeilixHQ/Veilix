from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from fastapi import HTTPException
from app import plans
from app.models.api_token import ApiToken
from app.models.key import Key
from app.models.recovery import RecoveryMethod
from app.core.keys import stored_key_id, is_stored_form

def get_key_by_id(db: Session, key_id: str) -> Key | None:
    if not key_id or is_stored_form(key_id):
        return None
    return db.query(Key).filter(Key.key_id == stored_key_id(key_id)).first()

def require_active_key(db: Session, key_id: str) -> Key:
    key = get_key_by_id(db, key_id)
    if not key:
        raise HTTPException(status_code=401, detail="Clé inconnue")
    if key.status == "pending_payment":
        raise HTTPException(status_code=402, detail="PAYMENT_REQUIRED")
    if key.status != "active":
        raise HTTPException(status_code=403, detail="Clé suspendue")
    return key


def rotate_key(db: Session, key: Key, new_key_id: str) -> tuple[int, int]:
    if key.is_admin or key.key_id in plans.ADMIN_KEYS:
        raise HTTPException(status_code=409, detail="ADMIN_KEY_ROTATION")
    new_stored = stored_key_id(new_key_id)
    if new_stored == key.key_id or db.query(Key.id).filter(Key.key_id == new_stored).first():
        raise HTTPException(status_code=409, detail="KEY_TAKEN")
    try:
        locked = db.query(Key).filter(Key.id == key.id).with_for_update().one()
        removed = db.query(RecoveryMethod).filter(RecoveryMethod.key_id == locked.id).delete(synchronize_session=False)
        revoked = db.query(ApiToken).filter(ApiToken.key_id == locked.id).delete(synchronize_session=False)
        locked.key_id = new_stored
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="KEY_TAKEN")
    except Exception:
        db.rollback()
        raise
    return removed, revoked
