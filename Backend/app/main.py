import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.datastructures import MutableHeaders
from starlette.responses import PlainTextResponse
from app.routes import action, admin, alias, beta, billing, destination, domain, email, export, key, launch, pack, pgp, preferences, recovery, stats, tools
from app.core import scheduler
from app.core.config import BETA_SCHEDULER_ENABLED, CORS_ORIGINS, IS_PRODUCTION

logging.getLogger("uvicorn.access").disabled = True

@asynccontextmanager
async def lifespan(_: FastAPI):
    from app.db.session import SessionLocal
    from app.plans import sync_admins

    db = SessionLocal()
    try:
        revoked = sync_admins(db)
        if revoked:
            logging.getLogger("veilix").warning("%d droit(s) admin retiré(s) : clé absente d'ADMIN_KEY_IDS.", revoked)
    finally:
        db.close()
    task = asyncio.create_task(scheduler.run_forever()) if BETA_SCHEDULER_ENABLED else None
    yield
    if task:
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
}
API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
DOCS_PATHS = ("/docs", "/redoc", "/openapi.json")

class SecurityHeadersMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False
        with_csp = not scope.get("path", "").startswith(DOCS_PATHS)

        async def send_with_headers(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                headers = MutableHeaders(scope=message)
                for header, value in SECURITY_HEADERS.items():
                    headers.setdefault(header, value)
                if with_csp:
                    headers.setdefault("Content-Security-Policy", API_CSP)
                if IS_PRODUCTION:
                    headers.setdefault("Strict-Transport-Security", "max-age=31536000")
            await send(message)

        try:
            await self.app(scope, receive, send_with_headers)
        except Exception:
            if not started:
                await PlainTextResponse("Internal Server Error", status_code=500)(scope, receive, send_with_headers)
            raise


app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Veilix-Key-Id", "X-Client-Source"],
)
app.add_middleware(SecurityHeadersMiddleware)

app.include_router(key.router)
app.include_router(recovery.router)
app.include_router(alias.router)
app.include_router(email.router)
app.include_router(destination.router)
app.include_router(domain.router)
app.include_router(pgp.router)
app.include_router(preferences.router)
app.include_router(beta.router)
app.include_router(launch.router)
app.include_router(tools.router)
app.include_router(pack.router)
app.include_router(billing.router)
app.include_router(admin.router)
app.include_router(stats.router)
app.include_router(export.router)
app.include_router(action.router)


@app.get("/")
def health():
    return {"status": "Veilix running", "version": "1.0.0", "architecture": "no-account"}