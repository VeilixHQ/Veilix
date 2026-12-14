import asyncio
import logging

from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from app.core import config, rate_limit
from app.db.session import SessionLocal, engine

logger = logging.getLogger("veilix.scheduler")

LOCK_ID = 7_402_917


def _tasks(db) -> tuple:
    from app.services import beta_service, digest_service, domain_service

    return (
        (None, "des tâches bêta", lambda: beta_service.tick(db)),
        ("digests", "des rapports hebdomadaires", lambda: digest_service.send_due(db)),
        ("domains", "de la revérification des domaines", lambda: domain_service.reverify_domains(db)),
        ("rate_limits_purged", "de la purge des compteurs de limitation", rate_limit.purge_expired),
    )


def _run_tasks(db) -> dict:
    report = {}
    for name, label, task in _tasks(db):
        try:
            result = task()
        except Exception as exc:
            db.rollback()
            logger.error("Échec %s : %s", label, type(exc).__name__)
            continue
        if name is None:
            report.update(result or {})
        else:
            report[name] = result
    return report


def _locked(work) -> dict | None:
    with engine.connect() as conn:
        acquired = conn.execute(text("SELECT pg_try_advisory_lock(:id)"), {"id": LOCK_ID}).scalar()
        if not acquired:
            return None
        try:
            db = SessionLocal()
            try:
                return work(db)
            finally:
                db.close()
        finally:
            conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": LOCK_ID})
            conn.commit()


def run_once() -> dict | None:
    return _locked(_run_tasks)


def run_beta_tick() -> dict | None:
    from app.services import beta_service

    return _locked(beta_service.tick)


async def run_forever() -> None:
    while True:
        try:
            report = await run_in_threadpool(run_once)
            if report and any(report.values()):
                logger.info("Tâches bêta : %s", report)
        except Exception as exc:
            logger.error("Échec des tâches bêta : %s", type(exc).__name__)
        await asyncio.sleep(config.BETA_SCHEDULER_INTERVAL_SECONDS)
