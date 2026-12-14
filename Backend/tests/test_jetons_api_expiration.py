from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from tests.conftest import entetes, inscrire, migrations_rejouees_depuis


def porteur(jeton: str) -> dict:
    return {"Authorization": f"Bearer {jeton}"}


def maintenant() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def lire(valeur: str) -> datetime:
    return datetime.fromisoformat(valeur).replace(tzinfo=None)


@pytest.fixture
def cle(client):
    return inscrire(client, plan="pack")


def test_jeton_expire_par_defaut_apres_90_jours(client, cle):
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()
    assert abs(lire(jeton["expires_at"]) - (maintenant() + timedelta(days=90))) < timedelta(minutes=5)
    assert jeton["last_used_on"] is None


@pytest.mark.parametrize("jours", [30, 90, 365])
def test_duree_de_vie_choisie(client, cle, jours):
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script", "expires_in_days": jours}).json()
    assert abs(lire(jeton["expires_at"]) - (maintenant() + timedelta(days=jours))) < timedelta(minutes=5)


@pytest.mark.parametrize("jours", [0, 7, 366, 3650, None])
def test_duree_de_vie_hors_choix_refusee(client, cle, jours):
    reponse = client.post("/api-tokens", headers=entetes(cle), json={"name": "script", "expires_in_days": jours})
    assert reponse.status_code == 422


def test_jeton_expire_refuse(client, cle, db):
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()
    assert client.get("/alias", headers=porteur(jeton["token"])).status_code == 200
    db.execute(text("UPDATE api_tokens SET expires_at = :passe"), {"passe": maintenant() - timedelta(seconds=1)})
    db.commit()
    assert client.get("/alias", headers=porteur(jeton["token"])).status_code == 401


def test_dernier_usage_retenu_au_jour_pres(client, cle):
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()
    client.get("/alias", headers=porteur(jeton["token"]))
    [liste] = client.get("/api-tokens", headers=entetes(cle)).json()
    assert liste["last_used_on"] == date.today().isoformat()


def test_migration_donne_une_expiration_aux_anciens_jetons(client, cle, db):
    client.post("/api-tokens", headers=entetes(cle), json={"name": "ancien"})
    with migrations_rejouees_depuis("0034_empreintes_plaintes"):
        assert "expires_at" not in [ligne[0] for ligne in db.execute(text("SELECT column_name FROM information_schema.columns WHERE table_name = 'api_tokens'"))]
    db.rollback()
    [expiration] = db.execute(text("SELECT expires_at FROM api_tokens")).scalars().all()
    assert abs(expiration - (maintenant() + timedelta(days=365))) < timedelta(minutes=5)
