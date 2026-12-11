import asyncio
import re
import secrets
import time
from pathlib import Path

import pytest

from app.models.alias import Alias
from app.routes import email as route_email
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation, signature_mailgun


@pytest.fixture
def alias_actif(client, emails):
    cle = inscrire(client)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"}).json()
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})
    emails.clear()
    return {"cle": cle, **alias}


def message(destinataire, **signature):
    return {
        **signature,
        "recipient": destinataire,
        "sender": "expediteur@example.com",
        "subject": "Bonjour",
        "body-plain": "Contenu du message",
    }


def test_message_signe_transfere_vers_la_destination(client, emails, alias_actif):
    reponse = client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature_mailgun()))
    assert reponse.json() == {"status": "forwarded"}
    assert len(emails) == 1
    assert emails[0]["to"] == "alice@example.com"


def test_signature_fausse_refusee(client, emails, alias_actif):
    signature = signature_mailgun(cle=secrets.token_hex(32))
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature)).status_code == 403
    assert emails == []


def test_signature_absente_refusee(client, emails, alias_actif):
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"])).status_code == 403
    assert emails == []


def test_signature_trop_ancienne_refusee(client, emails, alias_actif):
    ancienne = signature_mailgun(timestamp=str(int(time.time()) - 13 * 3600))
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **ancienne)).status_code == 403
    assert emails == []


def test_signature_datee_dans_le_futur_refusee(client, emails, alias_actif):
    future = signature_mailgun(timestamp=str(int(time.time()) + 13 * 3600))
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **future)).status_code == 403
    assert emails == []


def test_rejeu_du_meme_message_refuse(client, emails, alias_actif):
    signature = signature_mailgun()
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature)).status_code == 200
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature)).status_code == 403
    assert len(emails) == 1


def test_sans_cle_de_signature_tout_est_refuse(client, emails, alias_actif, monkeypatch):
    from app.core import mailgun

    monkeypatch.setattr(mailgun, "MAILGUN_SIGNING_KEY", "")
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature_mailgun())).status_code == 403
    assert emails == []


def test_corps_json_refuse_sans_etre_deserialise(client, emails, alias_actif, monkeypatch):
    from starlette.requests import Request

    async def interdit(self):
        raise AssertionError("corps JSON désérialisé")

    monkeypatch.setattr(Request, "json", interdit)
    corps = '{"a": [' + ",".join(["{}"] * 700_000) + "]}"
    reponse = client.post("/email/inbound", content=corps, headers={"Content-Type": "application/json"})
    assert reponse.status_code == 415
    assert emails == []


def test_message_signe_en_json_refuse(client, emails, alias_actif):
    corps = {"signature": signature_mailgun(), **message(alias_actif["alias_email"])}
    assert client.post("/email/inbound", json=corps).status_code == 415
    assert emails == []


def test_lectures_simultanees_plafonnees_sans_lire_le_corps(client, emails, alias_actif, monkeypatch):
    from starlette.requests import Request

    async def interdit(self, **options):
        raise AssertionError("formulaire lu malgré la saturation")

    monkeypatch.setattr(route_email, "_form_slots", asyncio.Semaphore(0), raising=False)
    monkeypatch.setattr(Request, "form", interdit)
    piece = {"attachment-1": ("piece.bin", b"x" * 2048, "application/octet-stream")}
    reponse = client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature_mailgun()), files=piece)
    assert reponse.status_code == 503
    assert reponse.headers["Retry-After"]
    assert client.post("/email/inbound", json=message(alias_actif["alias_email"])).status_code == 415
    assert emails == []


def test_places_de_lecture_rendues_apres_chaque_requete(client, emails, alias_actif):
    piece = {"attachment-1": ("piece.bin", b"x" * 2048, "application/octet-stream")}
    fausse = {"timestamp": str(int(time.time())), "token": secrets.token_hex(25), "signature": "0" * 64}
    for _ in range(route_email.MAX_CONCURRENT_FORMS + 2):
        assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **fausse), files=piece).status_code == 403
    reponse = client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature_mailgun()), files=piece)
    assert reponse.json() == {"status": "forwarded"}
    assert not route_email._form_slots.locked()


def test_lectures_simultanees_tiennent_dans_le_tmpfs_de_l_api():
    compose = (Path(__file__).resolve().parents[2] / "deploy" / "app" / "compose.yml").read_text()
    taille = int(re.search(r"-\s*/tmp:size=(\d+)m", compose).group(1)) * 1024 * 1024
    assert route_email.MAX_CONCURRENT_FORMS >= 1
    assert route_email.MAX_CONCURRENT_FORMS * route_email.MAX_BODY_BYTES <= taille


def test_alias_en_attente_ne_recoit_rien(client, emails):
    cle = inscrire(client)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "inconnu@example.com"}).json()
    emails.clear()
    reponse = client.post("/email/inbound", data=message(alias["alias_email"], **signature_mailgun()))
    assert reponse.json() == {"status": "ignored"}
    assert emails == []


def test_alias_desactive_ne_recoit_rien(client, emails, alias_actif):
    client.patch(f"/alias/{alias_actif['id']}/disable", headers=entetes(alias_actif["cle"]))
    reponse = client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature_mailgun()))
    assert reponse.json() == {"status": "ignored"}
    assert emails == []


def test_alias_inexistant_ignore(client, emails, alias_actif):
    reponse = client.post("/email/inbound", data=message("inconnu@alias.veilix-tests.fr", **signature_mailgun()))
    assert reponse.json() == {"status": "ignored"}
    assert emails == []


def test_echec_d_envoi_libere_le_jeton_pour_la_nouvelle_tentative(client, emails, alias_actif, monkeypatch):
    from app.services import email_service

    def panne(data, files=None):
        raise email_service.MailgunError("HTTP 500")

    signature = signature_mailgun()
    monkeypatch.setattr(email_service, "_post_mailgun", panne)
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature)).status_code == 502

    monkeypatch.setattr(email_service, "_post_mailgun", lambda data, files=None: emails.append(dict(data)))
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature)).json() == {"status": "forwarded"}
    assert len(emails) == 1


def test_jeton_libere_inutilisable_avec_un_autre_contenu(client, emails, alias_actif, monkeypatch):
    from app.services import email_service

    def panne(data, files=None):
        raise email_service.MailgunError("HTTP 500")

    autre = client.post("/alias", headers=entetes(alias_actif["cle"]), json={"destination_email": "alice@example.com"}).json()
    signature = signature_mailgun()
    monkeypatch.setattr(email_service, "_post_mailgun", panne)
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature)).status_code == 502

    monkeypatch.setattr(email_service, "_post_mailgun", lambda data, files=None: emails.append(dict(data)))
    assert client.post("/email/inbound", data=message(autre["alias_email"], **signature)).status_code == 403
    assert client.post("/email/inbound", data={**message(alias_actif["alias_email"], **signature), "body-plain": "Contenu forgé"}).status_code == 403
    assert emails == []
    assert client.post("/email/inbound", data=message(alias_actif["alias_email"], **signature)).json() == {"status": "forwarded"}
    assert len(emails) == 1


def test_evenement_libere_inutilisable_avec_un_autre_contenu(client, emails, alias_actif, monkeypatch):
    from app.services import delivery_service

    signature = signature_mailgun()
    evenement = {"event": "failed", "severity": "permanent", "reason": "bounce", "recipient": "alice@example.com"}

    def panne(db, event):
        raise RuntimeError("panne")

    monkeypatch.setattr(delivery_service, "handle_event", panne)
    assert client.post("/email/events", json={"signature": signature, "event-data": evenement}).status_code == 502
    monkeypatch.undo()
    forge = {**evenement, "recipient": "autre@example.com"}
    assert client.post("/email/events", json={"signature": signature, "event-data": forge}).status_code == 403


def test_destinataire_insensible_a_la_casse(client, emails, alias_actif, db):
    assert db.query(Alias).one().alias_email == alias_actif["alias_email"]
    reponse = client.post("/email/inbound", data=message(alias_actif["alias_email"].upper(), **signature_mailgun()))
    assert reponse.json() == {"status": "forwarded"}
