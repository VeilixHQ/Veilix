import re

import pytest
from fastapi import HTTPException

from app.models.alias import Alias
from app.services import action_service
from tests.conftest import entetes, nouvelle_cle
from tests.test_reception_et_reponses import adresse_de_reponse, alias_actif, recevoir

assert alias_actif

LIEN = re.compile(r"https://app\.veilix\.test/action#t=([A-Za-z0-9._-]+)")


def jetons(email):
    texte = email["text"]
    bloquer = re.search(r"Bloquer cet expéditeur : " + LIEN.pattern, texte)
    couper = re.search(r"Désactiver cet alias : " + LIEN.pattern, texte)
    return (bloquer.group(1) if bloquer else None), couper.group(1)


def test_liens_presents_dans_le_message_transfere(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    texte = emails[0]["text"]
    assert f"Reçu par Veilix via {alias_actif['alias_email']}." in texte
    bloquer, couper = jetons(emails[0])
    assert bloquer and couper
    assert "jean.dupont" not in bloquer


def test_bloquer_l_expediteur_depuis_l_email(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    bloquer, _ = jetons(emails[0])
    apercu = client.post("/action/preview", json={"token": bloquer}).json()
    assert apercu == {"kind": "block", "alias_email": alias_actif["alias_email"], "sender": "jean.dupont@exemple.org", "done": False}
    assert client.post("/action/apply", json={"token": bloquer}).json()["done"] is True
    assert client.post("/action/preview", json={"token": bloquer}).json()["done"] is True
    emails.clear()
    assert recevoir(client, alias_actif["alias_email"]).json() == {"status": "blocked"}
    assert emails == []


def test_desactiver_l_alias_depuis_l_email(client, emails, alias_actif, db):
    recevoir(client, alias_actif["alias_email"])
    _, couper = jetons(emails[0])
    assert client.post("/action/preview", json={"token": couper}).json()["kind"] == "off"
    assert client.post("/action/apply", json={"token": couper}).json()["done"] is True
    db.expire_all()
    assert db.get(Alias, alias_actif["id"]).status == "disabled"


def test_simple_apercu_sans_effet(client, emails, alias_actif, db):
    recevoir(client, alias_actif["alias_email"])
    _, couper = jetons(emails[0])
    client.post("/action/preview", json={"token": couper})
    db.expire_all()
    assert db.get(Alias, alias_actif["id"]).status == "active"


@pytest.mark.parametrize("modification", [
    lambda j: j[:-1] + ("0" if j[-1] != "0" else "1"),
    lambda j: j.replace("off.", "block.", 1),
    lambda j: "x" * 20,
])
def test_jeton_falsifie_refuse(client, emails, alias_actif, modification):
    recevoir(client, alias_actif["alias_email"])
    _, couper = jetons(emails[0])
    reponse = client.post("/action/apply", json={"token": modification(couper)})
    assert reponse.status_code == 400


def test_jeton_expire_refuse():
    jeton = action_service.make_token("off", 1, now=0)
    with pytest.raises(HTTPException) as erreur:
        action_service._parse(jeton)
    assert erreur.value.detail == "ACTION_EXPIRED"


def test_liens_retires_des_reponses(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    texte_cite = emails[0]["text"]
    html_cite = emails[0]["html"]
    retour = adresse_de_reponse(emails[0])
    recevoir(client, retour, expediteur="Alice <alice@example.com>", subject="Re: Facture",
             **{"body-plain": "Merci.\n> " + texte_cite, "body-html": "<p>Merci.</p><blockquote>" + html_cite + "</blockquote>"})
    envoye = emails[1]
    assert "/action#t=" not in envoye["text"]
    assert "/action#t=" not in envoye.get("html", "")


@pytest.mark.parametrize("jeton", ["off.1.-.1.ééééééééé", "off.²².-.99999999999.abc", "off.1.-.²²²²²²²²²².abcdef", "block.1.-.1.0123456789abcdef0123456789abcdef"])
def test_jeton_d_action_mal_forme_refuse_sans_erreur_interne(client, jeton):
    for chemin in ("/action/preview", "/action/apply"):
        reponse = client.post(chemin, json={"token": jeton})
        assert reponse.status_code == 400
        assert reponse.json()["detail"] == "ACTION_INVALID"


def test_lien_d_action_a_usage_unique(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    _, couper = jetons(emails[0])
    assert client.post("/action/apply", json={"token": couper}).json()["done"] is True
    assert client.patch(f"/alias/{alias_actif['id']}/enable", headers=entetes(alias_actif["cle"])).json()["status"] == "active"
    rejeu = client.post("/action/apply", json={"token": couper})
    assert rejeu.status_code == 400
    assert rejeu.json()["detail"] == "ACTION_EXPIRED"
    assert client.get("/alias", headers=entetes(alias_actif["cle"])).json()[0]["status"] == "active"


def test_lien_de_blocage_inutilisable_apres_deblocage(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    bloquer, _ = jetons(emails[0])
    blocage = client.post("/action/apply", json={"token": bloquer}).json()
    assert blocage["done"] is True
    [entree] = client.get(f"/alias/{alias_actif['id']}/blocked-senders", headers=entetes(alias_actif["cle"])).json()
    client.delete(f"/alias/{alias_actif['id']}/blocked-senders/{entree['id']}", headers=entetes(alias_actif["cle"]))
    assert client.post("/action/apply", json={"token": bloquer}).status_code == 400
    assert client.get(f"/alias/{alias_actif['id']}/blocked-senders", headers=entetes(alias_actif["cle"])).json() == []


def test_lien_d_action_invalide_apres_renouvellement_de_la_cle(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    _, couper = jetons(emails[0])
    nouvelle = nouvelle_cle()
    assert client.post("/key/rotate", headers=entetes(alias_actif["cle"]), json={"key_id": nouvelle}).status_code == 200
    assert client.post("/action/preview", json={"token": couper}).status_code == 400
    assert client.post("/action/apply", json={"token": couper}).status_code == 400
    assert client.get("/alias", headers=entetes(nouvelle)).json()[0]["status"] == "active"


def test_lien_d_action_de_l_ancien_format_reste_valable(client, emails, alias_actif, db):
    import time

    expires = int(time.time()) + 3600
    charge = f"off.{alias_actif['id']}.-.{expires}"
    jeton = f"{charge}.{action_service._sign(charge)}"
    assert client.post("/action/apply", json={"token": jeton}).json()["done"] is True
    db.expire_all()
    assert db.get(Alias, alias_actif["id"]).status == "disabled"


def test_lien_d_action_valable_trente_jours():
    assert action_service.TOKEN_TTL_SECONDS == 30 * 24 * 3600
