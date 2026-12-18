from sqlalchemy import text

from tests.conftest import migrations_rejouees_depuis
from tests.test_stalwart import ACCEPTE, alias, client_stalwart, smtp, stalwart, transferer  # noqa: F401


def _lignes(requete):
    from app.db.session import engine

    with engine.begin() as conn:
        return [dict(ligne._mapping) for ligne in conn.execute(text(requete))]


def _a_l_heure(valeur):
    return valeur.minute == 0 and valeur.second == 0 and valeur.microsecond == 0


def test_compteurs_d_un_alias_arrondis_a_l_heure(client_stalwart, stalwart, alias, smtp):
    assert transferer(smtp, alias).code == ACCEPTE
    lignes = [ligne for ligne in _lignes("SELECT bucket, window_start, expires_at FROM rate_limits") if ligne["bucket"].startswith(("fwd-", "daily:"))]
    portees = {ligne["bucket"].split(":")[0] for ligne in lignes}
    assert {"fwd-sender-hour", "fwd-alias-hour", "fwd-sender-day", "fwd-key-day", "daily"} <= portees
    for ligne in lignes:
        assert _a_l_heure(ligne["window_start"]), ligne["bucket"]
        assert ligne["expires_at"] is not None and _a_l_heure(ligne["expires_at"]), ligne["bucket"]


def test_compteur_par_adresse_ip_garde_sa_fenetre_glissante():
    from app.core import rate_limit

    assert rate_limit.allow("verify", "203.0.113.5", 3, 60)
    [ligne] = _lignes("SELECT window_start, expires_at FROM rate_limits")
    assert (ligne["expires_at"] - ligne["window_start"]).total_seconds() == 60


def test_limite_d_un_alias_toujours_appliquee():
    from app.core import rate_limit

    assert rate_limit.allow("fwd-alias-hour", "7", 2, 3600)
    assert rate_limit.allow("fwd-alias-hour", "7", 2, 3600)
    assert not rate_limit.allow("fwd-alias-hour", "7", 2, 3600)
    reservation = rate_limit.reserve("fwd-key-day", "3", 1, 86400)
    assert reservation is not None and _a_l_heure(reservation[1])
    assert rate_limit.reserve("fwd-key-day", "3", 1, 86400) is None
    rate_limit.release([reservation])
    assert rate_limit.reserve("fwd-key-day", "3", 1, 86400) is not None


def test_compteur_purge_des_la_fin_de_sa_fenetre():
    from app.core import rate_limit

    assert rate_limit.allow("fwd-alias-hour", "7", 5, 3600)
    assert rate_limit.allow("verify", "203.0.113.5", 3, 60)
    with rate_limit.engine.begin() as conn:
        conn.execute(text("UPDATE rate_limits SET expires_at = now() - interval '1 second' WHERE bucket LIKE 'fwd-alias-hour:%'"))
    assert rate_limit.purge_expired() == 1
    assert [ligne["bucket"].split(":")[0] for ligne in _lignes("SELECT bucket FROM rate_limits")] == ["verify"]


def test_empreintes_de_messages_arrondies_a_l_heure(client_stalwart, stalwart, alias, smtp):
    assert transferer(smtp, alias).code == ACCEPTE
    lignes = _lignes("SELECT claimed_at, completed_at, result FROM inbound_messages")
    assert lignes
    for ligne in lignes:
        assert _a_l_heure(ligne["claimed_at"]) and _a_l_heure(ligne["completed_at"])
        assert ligne["result"] is None


def test_migration_arrondit_les_compteurs_deja_stockes(db):
    from app.db.session import engine

    db.close()
    with migrations_rejouees_depuis("0037_copies_relais"):
        with engine.begin() as conn:
            conn.execute(text("INSERT INTO rate_limits (bucket, window_start, hits) VALUES ('fwd-alias-hour:a', now() - interval '10 minutes', 1), ('verify:b', '2026-12-01 10:17:23+00', 1)"))
            conn.execute(text("INSERT INTO inbound_messages (message_hash, claimed_at, completed_at, result) VALUES ('m', '2026-12-01 10:17:23+00', '2026-12-01 10:17:24+00', 'forwarded')"))
    lignes = {ligne["bucket"]: ligne["window_start"] for ligne in _lignes("SELECT bucket, window_start FROM rate_limits")}
    assert _a_l_heure(lignes["fwd-alias-hour:a"])
    assert lignes["verify:b"].second == 23
    [message] = _lignes("SELECT claimed_at, completed_at, result FROM inbound_messages")
    assert _a_l_heure(message["claimed_at"]) and _a_l_heure(message["completed_at"]) and message["result"] is None
