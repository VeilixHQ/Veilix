from fastapi import HTTPException, Header, Depends, Request
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.models.key import Key
from app.services.key_service import PRESENTED_KEY, require_active_key

KEY_ID_HEADER = "X-Veilix-Key-Id"
KEY_ID_LENGTH = 64
BEARER = "bearer "

def bearer_token(authorization: str | None) -> str | None:
    if authorization and authorization[:len(BEARER)].lower() == BEARER:
        return authorization[len(BEARER):].strip()
    return None

def get_current_key(
    request: Request,
    x_veilix_key_id: str | None = Header(None, alias=KEY_ID_HEADER),
    authorization: str | None = Header(None),
    db: Session = Depends(get_db),
) -> Key:
    if x_veilix_key_id is not None:
        if len(x_veilix_key_id) != KEY_ID_LENGTH or not all(c in "0123456789abcdef" for c in x_veilix_key_id):
            raise HTTPException(status_code=401, detail="Unauthorized")
        key = require_active_key(db, x_veilix_key_id)
        db.info[PRESENTED_KEY] = key.key_id
        return key
    token = bearer_token(authorization)
    if token:
        from app.services.api_token_service import key_for_token

        return key_for_token(db, token, request.method, request.url.path)
    raise HTTPException(status_code=422, detail="Identifiants manquants")

def get_current_key_id(key: Key = Depends(get_current_key)) -> int:
    return key.id

def get_current_key_id_str(key: Key = Depends(get_current_key)) -> str:
    return f"account:{key.id}"

def require_key_header(x_veilix_key_id: str | None = Header(None, alias=KEY_ID_HEADER)) -> None:
    if x_veilix_key_id is None:
        raise HTTPException(status_code=403, detail="KEY_REQUIRED")


def is_token_request(x_veilix_key_id: str | None = Header(None, alias=KEY_ID_HEADER)) -> bool:
    return x_veilix_key_id is None


def mask_email(address: str | None) -> str | None:
    if not address:
        return address
    local, _, domain = address.rpartition("@")
    return f"{local[:1]}•••@{domain}" if local else "•••"
