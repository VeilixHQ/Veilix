import base64
import os
import secrets
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy.engine import make_url

BACKEND = Path(__file__).resolve().parent.parent
TEST_DB_PREFIX = "veilix_test"
LOCAL_DB_HOSTS = ("localhost", "127.0.0.1", "::1")
ROUTING_OPTIONS = {"service", "hostaddr", "port", "dbname"}
ROUTING_VARIABLES = ("PGSERVICE", "PGHOST", "PGHOSTADDR")


def _test_database_url() -> str:
    explicit = os.environ.get("TEST_DATABASE_URL", "").strip()
    if not explicit:
        raise RuntimeError("Définir TEST_DATABASE_URL pour lancer les tests.")
    url = make_url(explicit)
    if not (url.database or "").startswith(TEST_DB_PREFIX):
        raise RuntimeError(f"TEST_DATABASE_URL doit désigner une base dont le nom commence par « {TEST_DB_PREFIX} ».")
    if set(url.normalized_query) & ROUTING_OPTIONS:
        raise RuntimeError("TEST_DATABASE_URL ne doit pas changer de serveur ou de base dans ses options.")
    if any(os.environ.get(name) for name in ROUTING_VARIABLES):
        raise RuntimeError(f"Retirer {', '.join(ROUTING_VARIABLES)} : elles peuvent envoyer les tests sur un autre serveur.")
    local = all(not name or name.startswith("/") or name in LOCAL_DB_HOSTS for host in (url.host or "", *url.normalized_query.get("host", ())) for name in host.split(","))
    if not local and os.environ.get("TEST_DATABASE_ALLOW_REMOTE") != "1":
        raise RuntimeError("TEST_DATABASE_URL désigne un serveur distant : définir TEST_DATABASE_ALLOW_REMOTE=1 pour l'accepter.")
    return explicit


PAIR_PROXY_LOCAL = ("127.0.0.1", 50000)

os.environ.update({
    "DATABASE_URL": _test_database_url(),
    "APP_ENV": "development",
    "ENCRYPTION_KEY": base64.urlsafe_b64encode(secrets.token_bytes(32)).decode(),
    "HMAC_SECRET": secrets.token_hex(32),
    "STALWART_SMTP_HOST": "stalwart",
    "STALWART_SMTP_PORT": "587",
    "STALWART_SMTP_USER": "bounces@alias.veilix-tests.fr",
    "STALWART_SMTP_PASSWORD": "mot-de-passe-de-test-" + "m" * 32,
    "STALWART_INBOUND_SECRET": "secret-de-reception-" + "s" * 40,
    "STALWART_INBOUND_HOST": "",
    "STALWART_AUTHSERV_ID": "mx.veilix-tests.fr",
    "BOUNCE_ADDRESS": "bounces@alias.veilix-tests.fr",
    "SYSTEM_DOMAIN": "",
    "DOMAIN": "alias.veilix-tests.fr",
    "FRONTEND_URL": "https://app.veilix.test",
    "CORS_ORIGINS": "https://app.veilix.test",
    "ADMIN_KEY_IDS": "",
    "REPLY_DOMAIN": "",
    "BETA_SCHEDULER_ENABLED": "false",
    "BETA_PRIVATE_OPENS_AT": "",
    "BETA_PRIVATE_SIGNUPS_CLOSE_AT": "",
    "BETA_PRIVATE_ENDS_AT": "",
    "PUBLIC_BETA_AT": "",
    "KEK_PROVIDER": "local",
    "KEK_SCALEWAY_API": "https://scaleway.invalid",
    "KEK_SCALEWAY_KEY_ID": "",
    "KEK_SCALEWAY_SECRET_KEY": "",
    "KEK_TRANSIT_ADDR": "",
    "KEK_TRANSIT_TOKEN": "",
    "STRIPE_API_URL": "https://stripe.invalid",
    "STRIPE_SECRET_KEY": "",
    "STRIPE_WEBHOOK_SECRET": "",
    "STRIPE_PRICE_PRO_MONTHLY": "",
    "STRIPE_PRICE_PRO_YEARLY": "",
    "STRIPE_PRICE_PACK_YEARLY": "",
    "STRIPE_PUBLISHABLE_KEY": "",
    "CLIENT_IP_HEADER": "",
    "ADMIN_ALLOWED_IPS": "",
    "STATS_API_TOKEN": "",
    "CUSTOM_DOMAINS_ENABLED": "false",
})

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text


@pytest.fixture(scope="session", autouse=True)
def base_de_test():
    url = make_url(os.environ["DATABASE_URL"])
    if url.drivername == "postgresql":
        url = url.set(drivername="postgresql+psycopg2")
    if not (url.database or "").startswith(TEST_DB_PREFIX):
        raise RuntimeError(f"Refus de lancer les tests sur la base « {url.database} » : son nom doit commencer par « {TEST_DB_PREFIX} ».")
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'DROP DATABASE IF EXISTS "{url.database}" WITH (FORCE)'))
        conn.execute(text(f'CREATE DATABASE "{url.database}"'))
    command.upgrade(Config(str(BACKEND / "alembic.ini")), "head")
    yield
    from app.db.session import engine, side_engine
    engine.dispose()
    side_engine.dispose()
    with admin.connect() as conn:
        conn.execute(text(f'DROP DATABASE IF EXISTS "{url.database}" WITH (FORCE)'))
    admin.dispose()


@pytest.fixture(autouse=True)
def etat_propre(base_de_test):
    from app.db.session import engine

    with engine.begin() as conn:
        conn.execute(text("TRUNCATE recovery_methods, acquisition_daily, beta_feedback, access_codes, beta_signups, launch_signups, interest_signups, destination_verifications, aliases, keys, rate_limits, inbound_messages, destination_health, service_keys, reply_bans, relay_copies RESTART IDENTITY CASCADE"))
    yield


@pytest.fixture(autouse=True)
def dns_hors_ligne(monkeypatch):
    from app.core import dmarc

    politiques: dict[str, str] = {}

    def repondre(nom):
        domaine = nom.removeprefix("_dmarc.")
        return [f"v=DMARC1; p={politiques[domaine]}"] if domaine in politiques else []

    monkeypatch.setattr(dmarc, "_query", repondre)
    dmarc.clear_cache()
    yield politiques
    dmarc.clear_cache()


@pytest.fixture(autouse=True)
def mx_hors_ligne(monkeypatch):
    from app.services import relay_service

    serveurs: dict[str, list[str]] = {}
    monkeypatch.setattr(relay_service, "_mx", lambda domaine: serveurs.get(domaine, []))
    relay_service.clear_mx_cache()
    yield serveurs
    relay_service.clear_mx_cache()


@pytest.fixture
def emails(monkeypatch):
    envoyes: list[dict] = []
    from app.services import stalwart_service
    from tests.outils_stalwart import FauxStalwart

    envoi_reel = stalwart_service.send_message

    def capturer(data, files=None, signer=None):
        envoyes.append({**data, "_files": list(files or []), "_signer": signer})
        envoi_reel(data, files, signer)

    monkeypatch.setattr(stalwart_service.bounded_smtp, "Client", FauxStalwart().connexion)
    monkeypatch.setattr(stalwart_service, "send_message", capturer)
    return envoyes


@pytest.fixture
def client(emails):
    from app.main import app

    return TestClient(app, client=PAIR_PROXY_LOCAL)


@pytest.fixture
def db():
    from app.db.session import SessionLocal

    session = SessionLocal()
    yield session
    session.close()


@contextmanager
def migrations_rejouees_depuis(revision: str):
    import logging

    etats = {nom: journal.disabled for nom, journal in logging.root.manager.loggerDict.items() if isinstance(journal, logging.Logger)}
    configuration = Config(str(BACKEND / "alembic.ini"))
    try:
        command.downgrade(configuration, revision)
        yield
    finally:
        command.upgrade(configuration, "head")
        for nom, desactive in etats.items():
            logging.getLogger(nom).disabled = desactive


def nouvelle_cle() -> str:
    return secrets.token_hex(32)


def entetes(key_id: str) -> dict:
    return {"X-Veilix-Key-Id": key_id}


def code_d_acces(phase: str = "private", jours: int = 30) -> str:
    from app.db.session import SessionLocal
    from app.services.access_service import generate_codes

    session = SessionLocal()
    try:
        return generate_codes(session, phase, 1, jours)[0]
    finally:
        session.close()


def corps_d_inscription(key_id: str, code: str, contact_email: str | None = None) -> dict:
    return {
        "key_id": key_id,
        "access_code": code,
        "contact_email": contact_email or f"contact-{secrets.token_hex(6)}@example.com",
        "accept_terms": True,
    }


def inscrire(client, key_id: str | None = None, contact_email: str | None = None, phase: str = "private", plan: str | None = "pro") -> str:
    from app.db.session import SessionLocal
    from app.core.keys import stored_key_id
    from app.models.key import Key

    key_id = key_id or nouvelle_cle()
    response = client.post("/key/register", json=corps_d_inscription(key_id, code_d_acces(phase), contact_email))
    assert response.status_code == 200, response.text
    if plan is not None:
        session = SessionLocal()
        try:
            session.query(Key).filter(Key.key_id == stored_key_id(key_id)).update({Key.plan: plan, Key.status: "active"})
            session.commit()
        finally:
            session.close()
    return key_id


def lien_de_confirmation(email: dict) -> str:
    texte = email["text"]
    debut = texte.index("https://app.veilix.test/confirm")
    return texte[debut:].split()[0]


def jeton_de(lien: str) -> str:
    return lien.split("#token=", 1)[1]


@pytest.fixture
def envois(monkeypatch):
    from app.services import stalwart_service
    from tests.outils_email import FauxEnvois

    faux = FauxEnvois()
    monkeypatch.setattr(stalwart_service.bounded_smtp, "Client", faux.connexion)
    return faux


@pytest.fixture
def client_reel(envois):
    from app.main import app

    return TestClient(app, client=PAIR_PROXY_LOCAL)


@pytest.fixture
def stripe(monkeypatch):
    from app.core import config
    from app.services import billing_service
    from tests.outils_paiement import PRIX, SECRET_WEBHOOK, FauxStripe

    faux = FauxStripe()
    reglages = {
        "STRIPE_SECRET_KEY": "sk_test_veilix",
        "STRIPE_WEBHOOK_SECRET": SECRET_WEBHOOK,
        "STRIPE_PRICE_PRO_MONTHLY": PRIX["pro_mensuel"],
        "STRIPE_PRICE_PRO_YEARLY": PRIX["pro_annuel"],
        "STRIPE_PRICE_PACK_YEARLY": PRIX["pack"],
        "STRIPE_PUBLISHABLE_KEY": "pk_test_veilix",
    }
    for nom, valeur in reglages.items():
        monkeypatch.setattr(config, nom, valeur)
    monkeypatch.setattr(billing_service._CLIENT, "request", faux.request)
    monkeypatch.setattr(billing_service, "_PRICE_CACHE", {})
    monkeypatch.setattr(billing_service, "_PREPARED", {}, raising=False)
    monkeypatch.setattr(billing_service, "_RECENT_WITHDRAWALS", {})
    return faux
