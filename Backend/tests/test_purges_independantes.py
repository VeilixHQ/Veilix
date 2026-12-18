from datetime import datetime, timedelta

from sqlalchemy import text


def _inserer_lignes_expirees():
    from app.db.session import engine

    maintenant = datetime.utcnow()
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO relay_copies (lookup_hash, payload, expires_at) VALUES ('a', 'x', :passe), ('b', 'x', :futur)"), {"passe": maintenant - timedelta(minutes=1), "futur": maintenant + timedelta(minutes=5)})
        conn.execute(text("INSERT INTO inbound_messages (message_hash, claimed_at, completed_at) VALUES ('ancien', now() - interval '4 days', now() - interval '4 days'), ('recent', now(), now())"))
        conn.execute(text("INSERT INTO webhook_tokens (token_hash, claimed_at) VALUES ('ancien', now() - interval '13 hours'), ('recent', now())"))
        conn.execute(text("INSERT INTO rate_limits (bucket, window_start, hits, expires_at) VALUES ('fwd-alias-hour:a', now() - interval '2 hours', 1, now() - interval '1 hour'), ('verify:b', now(), 1, now() + interval '1 minute')"))


def _restes():
    from app.db.session import engine

    with engine.begin() as conn:
        return {
            "relay_copies": sorted(ligne[0] for ligne in conn.execute(text("SELECT lookup_hash FROM relay_copies"))),
            "inbound_messages": sorted(ligne[0] for ligne in conn.execute(text("SELECT message_hash FROM inbound_messages"))),
            "webhook_tokens": sorted(ligne[0] for ligne in conn.execute(text("SELECT token_hash FROM webhook_tokens"))),
            "rate_limits": sorted(ligne[0] for ligne in conn.execute(text("SELECT bucket FROM rate_limits"))),
        }


ATTENDU = {"relay_copies": ["b"], "inbound_messages": ["recent"], "webhook_tokens": ["recent"], "rate_limits": ["verify:b"]}


def test_purge_de_toutes_les_donnees_expirees():
    from app.core import scheduler

    _inserer_lignes_expirees()
    rapport = scheduler.purge_once()
    assert rapport == {"relay_copies_purged": 1, "inbound_messages_purged": 1, "webhook_tokens_purged": 1, "rate_limits_purged": 1}
    assert _restes() == ATTENDU


def test_planificateur_purge_aussi_les_copies_et_les_empreintes():
    from app.core import scheduler

    _inserer_lignes_expirees()
    rapport = scheduler.run_once()
    assert rapport["relay_copies_purged"] == 1 and rapport["inbound_messages_purged"] == 1
    assert _restes() == ATTENDU


def test_purge_au_demarrage_sans_planificateur_ni_reception(monkeypatch):
    from fastapi.testclient import TestClient

    from app import main
    from app.services import smtp_inbound

    monkeypatch.setattr(main, "BETA_SCHEDULER_ENABLED", False)
    monkeypatch.setattr(smtp_inbound, "enabled", lambda: False)
    _inserer_lignes_expirees()
    with TestClient(main.app):
        assert _restes() == ATTENDU
