import pytest

from app.models.alias import Alias
from app.models.custom_domain import CustomDomain
from app.services import destination_service
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.test_domaines_personnalises import destination_confirmee, dns, domaine_verifie, domaines_actifs
from tests.test_reception_et_reponses import recevoir

__all__ = ["dns", "domaines_actifs"]

ANCIENNE, NOUVELLE = "ancienne@example.com", "nouvelle@example.com"


def _boites(client, cle):
    return {b["email"]: b for b in client.get("/destinations", headers=entetes(cle)).json()}


def _ajouter(client, cle, emails, adresse, confirmer=True):
    assert client.post("/destinations", headers=entetes(cle), json={"email": adresse}).status_code == 200
    if confirmer:
        client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})


@pytest.fixture
def compte(client, emails):
    cle = inscrire(client, plan="pack")
    for adresse in (ANCIENNE, NOUVELLE):
        _ajouter(client, cle, emails, adresse)
    alias = [client.post("/alias", headers=entetes(cle), json={"destination_email": ANCIENNE, "label": f"n{n}"}).json() for n in range(3)]
    client.patch(f"/alias/{alias[2]['id']}/disable", headers=entetes(cle))
    emails.clear()
    return {"cle": cle, "alias": alias, "boites": _boites(client, cle)}


def test_deplacer_un_seul_alias(client, compte, emails):
    h, (premier, second, _) = entetes(compte["cle"]), compte["alias"]
    reponse = client.patch(f"/alias/{premier['id']}/destination", headers=h, json={"destination_id": compte["boites"][NOUVELLE]["id"]})
    assert reponse.status_code == 200 and reponse.json()["destination_email"] == NOUVELLE and reponse.json()["label"] == "n0"
    recevoir(client, premier["alias_email"])
    recevoir(client, second["alias_email"])
    assert [e["to"] for e in emails if e["subject"] == "Facture de novembre"] == [NOUVELLE, ANCIENNE]
    assert {adresse: b["aliases"] for adresse, b in _boites(client, compte["cle"]).items()} == {ANCIENNE: 2, NOUVELLE: 1}


def test_deplacer_tous_les_alias_puis_retirer_la_boite(client, compte, emails):
    h, boites = entetes(compte["cle"]), compte["boites"]
    assert client.delete(f"/destinations/{boites[ANCIENNE]['id']}", headers=h).json()["detail"] == "DESTINATION_IN_USE"
    reponse = client.post(f"/destinations/{boites[ANCIENNE]['id']}/move", headers=h, json={"to": boites[NOUVELLE]["id"]})
    assert reponse.status_code == 200 and {b["email"]: b["aliases"] for b in reponse.json()} == {ANCIENNE: 0, NOUVELLE: 3}
    assert client.delete(f"/destinations/{boites[ANCIENNE]['id']}", headers=h).status_code == 200
    alias = client.get("/alias", headers=h).json()
    assert {a["destination_email"] for a in alias} == {NOUVELLE}
    assert sorted(a["status"] for a in alias) == ["active", "active", "disabled"]
    recevoir(client, compte["alias"][0]["alias_email"])
    assert [e["to"] for e in emails if e["subject"] == "Facture de novembre"] == [NOUVELLE]


def test_les_liens_deja_envoyes_a_l_ancienne_boite_ne_valent_plus(client, compte, db):
    numero = compte["alias"][0]["id"]
    avant = db.get(Alias, numero).action_epoch or 0
    client.patch(f"/alias/{numero}/destination", headers=entetes(compte["cle"]), json={"destination_id": compte["boites"][NOUVELLE]["id"]})
    db.expire_all()
    assert db.get(Alias, numero).action_epoch == avant + 1


def test_refus_vers_une_boite_non_confirmee_inconnue_ou_identique(client, compte, emails):
    h = entetes(compte["cle"])
    _ajouter(client, compte["cle"], emails, "attente@example.com", confirmer=False)
    boites = _boites(client, compte["cle"])
    numero, ancienne = compte["alias"][0]["id"], boites[ANCIENNE]["id"]
    for cible, code, motif in ((boites["attente@example.com"]["id"], 409, "DESTINATION_NOT_VERIFIED"), ("f" * 32, 404, "DESTINATION_NOT_FOUND")):
        for reponse in (
            client.patch(f"/alias/{numero}/destination", headers=h, json={"destination_id": cible}),
            client.post(f"/destinations/{ancienne}/move", headers=h, json={"to": cible}),
        ):
            assert (reponse.status_code, reponse.json()["detail"]) == (code, motif)
    assert client.post(f"/destinations/{ancienne}/move", headers=h, json={"to": ancienne}).json()["detail"] == "DESTINATION_SAME"
    assert {a["destination_email"] for a in client.get("/alias", headers=h).json()} == {ANCIENNE}


def test_ni_un_jeton_ni_un_autre_compte_ne_deplacent(client, compte, emails):
    jeton = client.post("/api-tokens", headers=entetes(compte["cle"]), json={"name": "x"}).json()["token"]
    voisin = inscrire(client, plan="pack")
    _ajouter(client, voisin, emails, "voisin@example.net")
    numero, boites = compte["alias"][0]["id"], compte["boites"]
    chez_voisin = _boites(client, voisin)["voisin@example.net"]["id"]
    for acces, cible, code in (({"Authorization": f"Bearer {jeton}"}, boites[NOUVELLE]["id"], 403), (entetes(voisin), chez_voisin, 404), (entetes(compte["cle"]), chez_voisin, 404)):
        assert client.patch(f"/alias/{numero}/destination", headers=acces, json={"destination_id": cible}).status_code == code
        assert client.post(f"/destinations/{boites[ANCIENNE]['id']}/move", headers=acces, json={"to": cible}).status_code == code
    assert {a["destination_email"] for a in client.get("/alias", headers=entetes(compte["cle"])).json()} == {ANCIENNE}


def test_l_offre_limite_toujours_le_nombre_de_boites(client, compte, db, monkeypatch):
    from fastapi import HTTPException

    from app.core.encryption import hash_email

    numero = db.get(Alias, compte["alias"][0]["id"]).key_id
    with pytest.raises(HTTPException) as refus:
        destination_service.move_alias(db, numero, compte["alias"][0]["id"], hash_email(NOUVELLE), 1)
    assert refus.value.detail == "DESTINATION_LIMIT"


def test_le_catch_all_suit_la_boite(client, emails, dns, domaines_actifs, db):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    [source] = _boites(client, cle).values()
    client.post("/alias", headers=entetes(cle), json={"destination_email": source["email"]})
    assert client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": source["email"]}).status_code == 200
    _ajouter(client, cle, emails, NOUVELLE)
    client.post(f"/destinations/{source['id']}/move", headers=entetes(cle), json={"to": _boites(client, cle)[NOUVELLE]["id"]})
    assert client.get("/domains", headers=entetes(cle)).json()[0]["catch_all_destination"] == NOUVELLE
    emails.clear()
    recevoir(client, f"inconnu@{db.query(CustomDomain).one().domain}")
    assert [e["to"] for e in emails] == [NOUVELLE]
