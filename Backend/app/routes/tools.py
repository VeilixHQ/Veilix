from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import PlainTextResponse

from app.core.rate_limit import ip_limit
from app.services import pwned_service

router = APIRouter(tags=["Outils"])


@router.get("/tools/pwned-passwords/{prefix}", response_class=PlainTextResponse, dependencies=[Depends(ip_limit("pwned-range", 30, 3600))])
def pwned_password_range(prefix: str):
    value = pwned_service.valid_prefix(prefix)
    if not value:
        raise HTTPException(status_code=400, detail="Préfixe invalide")
    try:
        body = pwned_service.password_range(value)
    except pwned_service.PwnedUnavailable:
        raise HTTPException(status_code=502, detail="Service de vérification indisponible. Réessayez plus tard.")
    return PlainTextResponse(body, headers={"Cache-Control": "no-store"})
