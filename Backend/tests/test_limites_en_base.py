from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.core import rate_limit
from app.db.session import engine
from tests.conftest import nouvelle_cle


@pytest.fixture(autouse=True)
def entete_ip_du_proxy(monkeypatch):
    from app.core import limiter
    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")


def lignes(table):
    with engine.connect() as conn:
        return conn.execute(text(f"SELECT * FROM {table}")).mappings().all()


def test_compteur_stocke_en_base_sans_ip_en_clair(client):
    entete = {"X-Real-IP": "203.0.113.42"}
    client.post("/key/verify", json={"key_id": nouvelle_cle()}, headers=entete)
    enregistrements = lignes("rate_limits")
    assert len(enregistrements) == 1
    assert "203.0.113.42" not in enregistrements[0]["bucket"]
    assert enregistrements[0]["bucket"].startswith("verify:")


def test_limite_conservee_apres_redemarrage(client):
    cle = "c" * 64
    for _ in range(rate_limit.DAILY_LIMIT):
        rate_limit.enforce_daily_limit(cle)
    engine.dispose()
    with pytest.raises(HTTPException) as erreur:
        rate_limit.enforce_daily_limit(cle)
    assert erreur.value.status_code == 429
    assert cle not in lignes("rate_limits")[0]["bucket"]


def test_fenetre_expiree_remet_le_compteur_a_zero():
    for _ in range(3):
        rate_limit.hit("essai", "x", 3, 60, "trop")
    with pytest.raises(HTTPException):
        rate_limit.hit("essai", "x", 3, 60, "trop")
    with engine.begin() as conn:
        conn.execute(text("UPDATE rate_limits SET window_start = now() - interval '2 minutes'"))
    rate_limit.hit("essai", "x", 3, 60, "trop")
    assert lignes("rate_limits")[0]["hits"] == 1


def test_limite_tenue_sous_requetes_simultanees():
    def tenter(_):
        try:
            rate_limit.hit("simultane", "y", 10, 60, "trop")
            return True
        except HTTPException:
            return False

    with ThreadPoolExecutor(max_workers=12) as executeur:
        resultats = list(executeur.map(tenter, range(40)))
    assert resultats.count(True) == 10


def test_reponse_429_avec_delai(client):
    entete = {"X-Real-IP": "198.51.100.9"}
    codes = [client.post("/key/verify", json={"key_id": nouvelle_cle()}, headers=entete) for _ in range(121)]
    assert codes[119].status_code == 200
    assert codes[120].status_code == 429
    assert 0 < int(codes[120].headers["Retry-After"]) <= 60


def test_ip_differentes_comptees_separement(client):
    for i in range(20):
        assert client.post("/key/register", json={"key_id": nouvelle_cle()}, headers={"X-Real-IP": "192.0.2.1"}).status_code != 429
    assert client.post("/key/register", json={"key_id": nouvelle_cle()}, headers={"X-Real-IP": "192.0.2.1"}).status_code == 429
    assert client.post("/key/register", json={"key_id": nouvelle_cle()}, headers={"X-Real-IP": "192.0.2.2"}).status_code != 429


def test_empreintes_d_ip_effacees_a_chaque_passage_du_planificateur(client, monkeypatch):
    from app.core import scheduler

    monkeypatch.setattr(rate_limit, "PURGE_ONE_IN", 10**9)
    client.post("/key/verify", json={"key_id": nouvelle_cle()}, headers={"X-Real-IP": "203.0.113.42"})
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO rate_limits (bucket, window_start, hits) VALUES ('verify:ancienne', now() - interval '49 hours', 3)"))
        conn.execute(text("INSERT INTO rate_limits (bucket, window_start, hits) VALUES ('verify:recente', now() - interval '47 hours', 3)"))
    assert scheduler.run_once()["rate_limits_purged"] == 1
    compartiments = {ligne["bucket"] for ligne in lignes("rate_limits")}
    assert "verify:ancienne" not in compartiments
    assert "verify:recente" in compartiments
    assert len(compartiments) == 2


def test_purge_des_empreintes_d_ip_malgre_l_echec_d_une_autre_tache(monkeypatch, caplog):
    from app.core import scheduler
    from app.services import beta_service, digest_service

    def en_panne(*args, **kwargs):
        raise RuntimeError("panne")

    monkeypatch.setattr(rate_limit, "PURGE_ONE_IN", 10**9)
    monkeypatch.setattr(beta_service, "tick", en_panne)
    monkeypatch.setattr(digest_service, "send_due", en_panne)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO rate_limits (bucket, window_start, hits) VALUES ('verify:ancienne', now() - interval '49 hours', 3)"))
    with caplog.at_level("ERROR"):
        rapport = scheduler.run_once()
    assert rapport["rate_limits_purged"] == 1
    assert "domains" in rapport
    assert lignes("rate_limits") == []
    assert "Échec des tâches bêta : RuntimeError" in caplog.text
    assert "Échec des rapports hebdomadaires : RuntimeError" in caplog.text


def test_reservations_simultanees_plafonnees_et_rendues():
    with ThreadPoolExecutor(max_workers=12) as executeur:
        reservations = list(executeur.map(lambda _: rate_limit.reserve("fwd-test", "alias-1", 5, 3600), range(30)))
    accordees = [item for item in reservations if item is not None]
    assert len(accordees) == 5
    assert rate_limit.count("fwd-test", "alias-1", 3600) == 5
    rate_limit.release(accordees[:2])
    assert rate_limit.count("fwd-test", "alias-1", 3600) == 3
    assert rate_limit.reserve("fwd-test", "alias-1", 5, 3600) is not None
