import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse, Response
from starlette.middleware.base import BaseHTTPMiddleware
from app.routes import action, admin, alias, beta, billing, destination, domain, export, extension, interest, key, launch, mail_hook, pack, pgp, preferences, recovery, stats, tools
from app.core import config, limiter, scheduler
from app.core.body_budget import BodyBudget
from app.core import log_privacy
from app.db.session import SessionLocal
from app.services import smtp_inbound
from app.services.reception_service import Reception
from app.services.access_service import revoke_removed_admins
from app.core.config import BETA_SCHEDULER_ENABLED, CORS_ORIGINS, IS_PRODUCTION

logging.getLogger("uvicorn.access").disabled = True
log_privacy.install()

@asynccontextmanager
async def lifespan(_: FastAPI):
    with SessionLocal() as db:
        revoke_removed_admins(db)
    scheduler.purge_once()
    tasks = [asyncio.create_task(work()) for work in (scheduler.run_forever, scheduler.contracts_forever)] if BETA_SCHEDULER_ENABLED else []
    reception = Reception() if smtp_inbound.enabled() else None
    if reception:
        await reception.start()
    purger = asyncio.create_task(scheduler.purge_forever())
    yield
    purger.cancel()
    with suppress(asyncio.CancelledError):
        await purger
    if reception:
        await reception.stop()
    for task in tasks:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(
    lifespan=lifespan,
    title="Veilix API",
    version="1.0.0",
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
)

SECURITY_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-site",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), display-capture=(), browsing-topics=()",
}
API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
DOCS_PATHS = ("/docs", "/redoc", "/openapi.json")

def with_security_headers(request: Request, response):
    for header, value in SECURITY_HEADERS.items():
        response.headers.setdefault(header, value)
    if not request.url.path.startswith(DOCS_PATHS):
        response.headers.setdefault("Content-Security-Policy", API_CSP)
    if IS_PRODUCTION:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


async def add_security_headers(request: Request, call_next):
    if request.method == "HEAD":
        return with_security_headers(request, Response(status_code=405, headers={"Allow": "GET"}))
    return with_security_headers(request, await call_next(request))


class ForwardedScheme:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") == "http" and limiter.forwarded_https(Request(scope)):
            scope["scheme"] = "https"
        await self.app(scope, receive, send)


async def internal_error(request: Request, _: Exception):
    return with_security_headers(request, PlainTextResponse("Internal Server Error", status_code=500))


app.add_exception_handler(Exception, internal_error)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Veilix-Key-Id", "X-Client-Source"],
)
app.add_middleware(BaseHTTPMiddleware, dispatch=add_security_headers)
app.add_middleware(BodyBudget, limit=config.REQUEST_BODY_BUDGET_BYTES)
app.add_middleware(ForwardedScheme)

app.include_router(key.router)
app.include_router(recovery.router)
app.include_router(alias.router)
app.include_router(mail_hook.router)
app.include_router(destination.router)
app.include_router(domain.router)
app.include_router(pgp.router)
app.include_router(preferences.router)
app.include_router(extension.router)
app.include_router(beta.router)
app.include_router(launch.router)
app.include_router(interest.router)
app.include_router(tools.router)
app.include_router(pack.router)
app.include_router(billing.router)
app.include_router(admin.router)
app.include_router(stats.router)
app.include_router(export.router)
app.include_router(action.router)


@app.get("/")
def health():
    return {"status": "Veilix running"}