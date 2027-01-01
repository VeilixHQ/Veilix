import secrets

from app.models.recovery import RecoveryMethod
from tests.conftest import code_d_acces, corps_d_inscription, entetes, inscrire, nouvelle_cle


def moyen(kind="file"):
    return {"kind": kind, "lookup_id": secrets.token_urlsafe(24), "sealed_secret": "vrk1:" + secrets.token_urlsafe(80), "label": "Téléphone"}


def test_ajout_liste_deverrouillage_et_revocation(client, db):
    cle = inscrire(client)
    corps = moyen()
    cree = client.post("/recovery", headers=entetes(cle), json=corps)
    assert cree.status_code == 201, cree.text
    assert cree.json()["kind"] == "file"
    assert "sealed_secret" not in cree.json()

    liste = client.get("/recovery", headers=entetes(cle)).json()
    assert [m["id"] for m in liste] == [cree.json()["id"]]

    ouvert = client.post("/recovery/unlock", json={"lookup_id": corps["lookup_id"]})
    assert ouvert.status_code == 200
    assert ouvert.json() == {"kind": "file", "sealed_secret": corps["sealed_secret"]}
    assert client.get("/recovery", headers=entetes(cle)).json()[0]["last_used_at"] is not None

    assert client.delete(f"/recovery/{cree.json()['id']}", headers=entetes(cle)).status_code == 204
    assert client.post("/recovery/unlock", json={"lookup_id": corps["lookup_id"]}).status_code == 404


def test_identifiant_de_recherche_jamais_stocke_en_clair(client, db):
    cle = inscrire(client)
    corps = moyen("file")
    client.post("/recovery", headers=entetes(cle), json=corps)
    enregistrement = db.query(RecoveryMethod).one()
    assert corps["lookup_id"] not in enregistrement.lookup_hash
    assert len(enregistrement.lookup_hash) == 64


def test_un_compte_ne_peut_pas_revoquer_le_moyen_d_un_autre(client):
    premiere = inscrire(client)
    seconde = inscrire(client)
    cree = client.post("/recovery", headers=entetes(premiere), json=moyen()).json()
    assert client.delete(f"/recovery/{cree['id']}", headers=entetes(seconde)).status_code == 404
    assert client.get("/recovery", headers=entetes(seconde)).json() == []


def test_format_du_secret_controle(client):
    cle = inscrire(client)
    corps = moyen()
    corps["sealed_secret"] = "alice@example.com"
    assert client.post("/recovery", headers=entetes(cle), json=corps).status_code == 422
    corps = moyen()
    corps["kind"] = "email"
    assert client.post("/recovery", headers=entetes(cle), json=corps).status_code == 422


def test_limite_de_moyens_par_compte(client):
    cle = inscrire(client)
    for _ in range(10):
        assert client.post("/recovery", headers=entetes(cle), json=moyen()).status_code == 201
    reponse = client.post("/recovery", headers=entetes(cle), json=moyen())
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "RECOVERY_LIMIT"


def test_moyen_enregistre_des_l_inscription(client):
    cle = nouvelle_cle()
    corps = moyen("file")
    reponse = client.post("/key/register", json={**corps_d_inscription(cle, code_d_acces()), "recovery": corps})
    assert reponse.status_code == 200, reponse.text
    assert reponse.json()["recovery_saved"] is True
    assert client.post("/recovery/unlock", json={"lookup_id": corps["lookup_id"]}).json()["kind"] == "file"


def test_suppression_du_compte_efface_les_moyens(client):
    cle = inscrire(client)
    corps = moyen()
    client.post("/recovery", headers=entetes(cle), json=corps)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert client.post("/recovery/unlock", json={"lookup_id": corps["lookup_id"]}).status_code == 404


def _passer_au_statut(db, cle, statut, raison=None):
    from app.core.keys import stored_key_id
    from app.models.key import Key

    db.query(Key).filter(Key.key_id == stored_key_id(cle)).update({Key.status: statut, Key.suspension_reason: raison})
    db.commit()


def test_un_compte_en_attente_de_paiement_liste_et_revoque_ses_moyens(client, db):
    cle = nouvelle_cle()
    corps = moyen("file")
    inscription = client.post("/key/register", json={**corps_d_inscription(cle, code_d_acces()), "recovery": corps})
    assert inscription.json()["recovery_saved"] is True
    _passer_au_statut(db, cle, "pending_payment")

    liste = client.get("/recovery", headers=entetes(cle))
    assert liste.status_code == 200, liste.text
    assert client.delete(f"/recovery/{liste.json()[0]['id']}", headers=entetes(cle)).status_code == 204
    assert client.post("/recovery/unlock", json={"lookup_id": corps["lookup_id"]}).status_code == 404


def test_un_compte_suspendu_liste_et_revoque_ses_moyens(client, db):
    cle = inscrire(client)
    corps = moyen("file")
    cree = client.post("/recovery", headers=entetes(cle), json=corps).json()
    _passer_au_statut(db, cle, "suspended", "feedback")

    assert client.get("/recovery", headers=entetes(cle)).status_code == 200
    assert client.delete(f"/recovery/{cree['id']}", headers=entetes(cle)).status_code == 204
    assert db.query(RecoveryMethod).count() == 0


def test_un_compte_suspendu_ne_peut_pas_ajouter_de_moyen(client, db):
    cle = inscrire(client)
    _passer_au_statut(db, cle, "suspended", "abuse")
    assert client.post("/recovery", headers=entetes(cle), json=moyen("file")).status_code == 403


def _ancienne_passkey(db, cle):
    from app.core.keys import stored_key_id
    from app.models.key import Key
    from app.services import recovery_service

    compte = db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()
    ancienne = secrets.token_urlsafe(32)
    db.add(RecoveryMethod(key_id=compte.id, kind="passkey", lookup_hash=recovery_service.lookup_hash(ancienne), sealed_secret="vrk1:" + "b" * 60))
    db.commit()
    return ancienne


def test_ancienne_passkey_deverrouillable_avant_la_date_limite(client, db, monkeypatch):
    from datetime import datetime

    from app.core import config
    from app.schemas.recovery import UnlockRequest
    from app.services import recovery_service

    cle = inscrire(client)
    ancienne = _ancienne_passkey(db, cle)
    monkeypatch.setattr(config, "PASSKEY_LEGACY_ACCEPTED_UNTIL", datetime(2100, 1, 1))
    record = recovery_service.unlock(db, UnlockRequest(lookup_id=ancienne))
    assert record.sealed_secret.startswith("vrk1:")


def test_ancienne_passkey_refusee_apres_la_date_limite(client, db, monkeypatch):
    from datetime import datetime

    import pytest
    from fastapi import HTTPException

    from app.core import config
    from app.schemas.recovery import UnlockRequest
    from app.services import recovery_service

    cle = inscrire(client)
    ancienne = _ancienne_passkey(db, cle)
    monkeypatch.setattr(config, "PASSKEY_LEGACY_ACCEPTED_UNTIL", datetime(2000, 1, 1))
    with pytest.raises(HTTPException) as exc:
        recovery_service.unlock(db, UnlockRequest(lookup_id=ancienne))
    assert exc.value.status_code == 410
