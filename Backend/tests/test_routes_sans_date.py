from datetime import datetime

from sqlalchemy import inspect, text

from tests.conftest import migrations_rejouees_depuis
from tests.test_stalwart import ACCEPTE, alias, client_stalwart, smtp, stalwart, transferer  # noqa: F401

TABLES = ("reply_routes", "alias_senders")
TYPES_DE_DATE = ("DATE", "TIME", "TIMESTAMP", "INTERVAL")


def _colonnes_datees(table):
    from app.db.session import engine

    return [colonne["name"] for colonne in inspect(engine).get_columns(table) if str(colonne["type"]).upper().startswith(TYPES_DE_DATE)]


def test_aucune_date_dans_les_routes_et_les_expediteurs(client_stalwart, stalwart, alias, smtp, db):
    assert transferer(smtp, alias).code == ACCEPTE
    for table in TABLES:
        lignes = [dict(ligne._mapping) for ligne in db.execute(text(f"SELECT * FROM {table}"))]
        assert len(lignes) == 1, table
        assert _colonnes_datees(table) == [], table
        assert not any(isinstance(valeur, datetime) for ligne in lignes for valeur in ligne.values()), table


def test_modeles_sans_colonne_de_date():
    from app.models.alias_sender import AliasSender
    from app.models.reply_route import ReplyRoute

    for modele in (ReplyRoute, AliasSender):
        assert [c.name for c in modele.__table__.columns if c.type.python_type in (datetime,)] == []


def test_migration_efface_les_dates_deja_stockees(db):
    from app.db.session import engine

    db.close()
    with migrations_rejouees_depuis("0037_copies_relais"):
        assert "created_at" in [c["name"] for c in inspect(engine).get_columns("reply_routes")]
        assert "first_seen_at" in [c["name"] for c in inspect(engine).get_columns("alias_senders")]
        with engine.begin() as conn:
            conn.execute(text("INSERT INTO keys (key_id, plan, status, created_at) VALUES ('h:' || repeat('0', 64), 'pro', 'active', now())"))
            conn.execute(text("INSERT INTO aliases (key_id, alias_email, destination_email, key_version, email_hmac, status, created_at) SELECT id, 'a@x.fr', 'v4:x', 4, 'e', 'active', now() FROM keys"))
            conn.execute(text("INSERT INTO reply_routes (alias_id, token_hash, sender_email, created_at) SELECT id, 'h', 'v4:s', '2026-03-04 05:06:07' FROM aliases"))
            conn.execute(text("INSERT INTO alias_senders (alias_id, domain_hmac, first_seen_at) SELECT id, 'd', '2026-03-04 05:06:07' FROM aliases"))
    for table in TABLES:
        assert _colonnes_datees(table) == [], table
    with engine.begin() as conn:
        assert conn.execute(text("SELECT token_hash, sender_email FROM reply_routes")).all() == [("h", "v4:s")]
        assert conn.execute(text("SELECT domain_hmac FROM alias_senders")).all() == [("d",)]
        conn.execute(text("TRUNCATE keys RESTART IDENTITY CASCADE"))
