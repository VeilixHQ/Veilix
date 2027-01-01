import asyncio
import logging

from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

from app.core import config, dedupe, envelope, rate_limit
from app.db.session import SessionLocal, engine

logger = logging.getLogger("veilix.scheduler")

LOCK_ID = 7_402_917
CONTRACTS_LOCK_ID = 7_402_918
PURGE_INTERVAL_SECONDS = 60
CONTRACTS_INTERVAL_SECONDS = 60


def _purges() -> tuple:
    from app.services import api_token_service, move_service, relay_service, reply_service

    return (
        ("relay_copies_purged", "de la purge des copies de secours", relay_service.purge_expired),
        ("reply_threads_purged", "de la purge des fils de réponse", reply_service.purge_threads),
        ("api_tokens_purged", "de la purge des clés d'API expirées", api_token_service.purge_expired),
        ("alias_moves_purged", "de la purge des déplacements annulables", move_service.purge_expired),
        ("inbound_messages_purged", "de la purge des empreintes de messages", dedupe.purge_messages),
        ("rate_limits_purged", "de la purge des compteurs de limitation", rate_limit.purge_expired),
        ("data_keys_purged", "de l'oubli des clés de données expirées", envelope.forget_expired),
    )


def _tasks(db) -> tuple:
    from app.services import beta_service, digest_service, domain_service, interest_service

    return (
        (None, "des tâches bêta", lambda: beta_service.tick(db)),
        ("interest_messages", "des messages « pas encore décidé »", lambda: interest_service.send_due(db)),
        ("digests", "des rapports hebdomadaires", lambda: digest_service.send_due(db)),
        ("domains", "de la revérification des domaines", lambda: domain_service.reverify_domains(db)),
        *_purges(),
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


def _locked(work, lock_id: int = LOCK_ID):
    with engine.connect() as conn:
        acquired = conn.execute(text("SELECT pg_try_advisory_lock(:id)"), {"id": lock_id}).scalar()
        if not acquired:
            return None
        try:
            db = SessionLocal()
            try:
                return work(db)
            finally:
                db.close()
        finally:
            conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": lock_id})
            conn.commit()


def purge_once() -> dict:
    report = {}
    for name, label, task in _purges():
        try:
            report[name] = task()
        except Exception as exc:
            logger.error("Échec %s : %s", label, type(exc).__name__)
    return report


def run_once() -> dict | None:
    return _locked(_run_tasks)


def run_beta_tick() -> dict | None:
    from app.services import beta_service

    return _locked(beta_service.tick)


def contracts_once() -> int | None:
    from app.services import contract_service

    return _locked(contract_service.send_notices, CONTRACTS_LOCK_ID)


async def contracts_forever() -> None:
    while True:
        try:
            await run_in_threadpool(contracts_once)
        except Exception as exc:
            logger.error("Échec de l'envoi des avis de contrat : %s", type(exc).__name__)
        await asyncio.sleep(CONTRACTS_INTERVAL_SECONDS)


async def run_forever() -> None:
    while True:
        try:
            report = await run_in_threadpool(run_once)
            if report and any(report.values()):
                logger.info("Tâches bêta : %s", report)
        except Exception as exc:
            logger.error("Échec des tâches bêta : %s", type(exc).__name__)
        await asyncio.sleep(config.BETA_SCHEDULER_INTERVAL_SECONDS)


async def purge_forever() -> None:
    while True:
        try:
            await run_in_threadpool(purge_once)
        except Exception as exc:
            logger.error("Échec des purges : %s", type(exc).__name__)
        await asyncio.sleep(PURGE_INTERVAL_SECONDS)
