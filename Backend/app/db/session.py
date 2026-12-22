import hashlib

import anyio
from fastapi import Request
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from starlette.concurrency import run_in_threadpool

from app.core import config
from app.core.config import DATABASE_URL
from app.core.limiter import rate_bucket
from app.db.slots import Slots

INTERNAL_PREFIX = "/email/inbound/stalwart/"
CREDENTIAL_HEADERS = ("x-veilix-key-id", "authorization")

engine = create_engine(
    DATABASE_URL,
    hide_parameters=True,
    pool_size=config.DB_POOL_SIZE,
    max_overflow=config.DB_POOL_OVERFLOW,
    pool_timeout=config.DB_POOL_TIMEOUT_SECONDS,
)
side_engine = create_engine(
    DATABASE_URL,
    hide_parameters=True,
    pool_size=config.DB_SIDE_POOL_SIZE,
    max_overflow=config.DB_SIDE_POOL_SIZE,
    pool_timeout=config.DB_POOL_TIMEOUT_SECONDS,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
SideSession = sessionmaker(bind=side_engine, autoflush=False, autocommit=False)

public_slots = Slots(config.DB_REQUEST_SLOTS, config.DB_REQUEST_SLOTS_PER_CALLER, config.DB_SLOT_WAIT_SECONDS)
internal_slots = Slots(config.DB_INTERNAL_SLOTS, config.DB_INTERNAL_SLOTS, config.DB_SLOT_WAIT_SECONDS)


def _callers(request: Request) -> list[str]:
    credential = next((value for name in CREDENTIAL_HEADERS if (value := request.headers.get(name))), None)
    account = [f"account:{hashlib.sha256(credential.encode()).hexdigest()}"] if credential else []
    return [*account, f"address:{rate_bucket(request)}"]


async def get_db(request: Request):
    internal = request.url.path.startswith(INTERNAL_PREFIX)
    held = internal_slots.held([]) if internal else public_slots.held(_callers(request))
    async with held:
        db: Session = SessionLocal()
        try:
            yield db
        finally:
            with anyio.CancelScope(shield=True):
                await run_in_threadpool(db.close)
