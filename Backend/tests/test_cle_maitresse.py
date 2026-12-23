import base64
import os
import secrets
from types import SimpleNamespace

import httpx
import pytest

from app.core import config, envelope, kek
from app.models.key import Key
from app.core.keys import stored_key_id
from tests.conftest import entetes, inscrire
from tests.test_stalwart import DIFFERE, alias, client_stalwart, smtp, stalwart, transferer


@pytest.fixture(autouse=True)
def cache_vide():
    envelope.forget()
    yield
    envelope.forget()


class FauxScaleway:
    def __init__(self):
        self.coffre = {}
        self.reponse = None

    def post(self, url, headers=None, json=None, timeout=None):
        if self.reponse is not None:
            return self.reponse
        if url.endswith("/encrypt"):
            chiffre = "scw-" + secrets.token_hex(8)
            self.coffre[chiffre] = json["plaintext"]
            return httpx.Response(200, json={"ciphertext": chiffre})
        return httpx.Response(200, json={"plaintext": self.coffre[json["ciphertext"]]})


@pytest.fixture
def scaleway(monkeypatch):
    faux = FauxScaleway()
    monkeypatch.setattr(kek, "_http", lambda: SimpleNamespace(post=faux.post))
    monkeypatch.setattr(config, "KEK_SCALEWAY_API", "https://api.scaleway.invalid")
    monkeypatch.setattr(config, "KEK_SCALEWAY_KEY_ID", "cle-1")
    monkeypatch.setattr(config, "KEK_SCALEWAY_SECRET_KEY", "jeton-scw")
    return faux


@pytest.fixture
def transit(monkeypatch):
    monkeypatch.setattr(config, "KEK_TRANSIT_ADDR", "https://coffre.invalid")
    monkeypatch.setattr(config, "KEK_TRANSIT_TOKEN", "jeton")


def test_cle_locale_refusee_en_production_quand_le_fournisseur_est_distant(monkeypatch):
    enveloppee = kek.wrap(os.urandom(32), "local")
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    monkeypatch.setattr(config, "APP_ENV", "production")
    with pytest.raises(kek.KekError):
        kek.unwrap(enveloppee)


@pytest.fixture
def anciens_formats(monkeypatch):
    monkeypatch.setattr(config, "ENCRYPTION_BOUND_ONLY", False)


@pytest.mark.usefixtures("anciens_formats")
def test_cle_locale_relue_hors_production(monkeypatch):
    dek = os.urandom(32)
    enveloppee = kek.wrap(dek, "local")
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    monkeypatch.setattr(config, "APP_ENV", "staging")
    assert kek.unwrap(enveloppee) == dek


def test_migration_explicite_relit_une_cle_locale_en_production(monkeypatch):
    dek = os.urandom(32)
    enveloppee = kek.wrap(dek, "local")
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    monkeypatch.setattr(config, "APP_ENV", "production")
    assert kek.unwrap(enveloppee, migration=True) == dek


def test_compte_a_cle_locale_inaccessible_en_production_puis_reenveloppe(client, db, scaleway, monkeypatch):
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    proprietaire = db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()
    assert kek.provider_of(proprietaire.dek_wrapped) == "local"
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    monkeypatch.setattr(config, "APP_ENV", "production")
    envelope.forget()
    assert client.get("/alias", headers=entetes(cle)).status_code == 503

    assert envelope.rewrap(db, proprietaire, "scaleway") is True
    db.commit()
    envelope.forget()
    assert kek.provider_of(proprietaire.dek_wrapped) == "scaleway"
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"


REPONSES_INATTENDUES = [
    httpx.Response(200, text="<html>maintenance</html>"),
    httpx.Response(200, json={"autre": 1}),
    httpx.Response(200, json=["liste"]),
    httpx.Response(200, json={"plaintext": 12, "ciphertext": 12, "data": {"plaintext": 12, "ciphertext": 12}}),
    httpx.Response(200, json={"plaintext": "pas du base64 !", "ciphertext": "", "data": {"plaintext": "pas du base64 !", "ciphertext": ""}}),
    httpx.Response(204),
    httpx.Response(302, headers={"location": "https://ailleurs.invalid"}),
    httpx.Response(500, text="erreur"),
]


@pytest.mark.parametrize("reponse", REPONSES_INATTENDUES)
@pytest.mark.parametrize("enveloppee", ["scw:AAAA", "transit:vault:v1:AAAA"])
def test_reponse_inattendue_au_dechiffrement_signalee_comme_panne(monkeypatch, scaleway, transit, reponse, enveloppee):
    scaleway.reponse = reponse
    with pytest.raises(kek.KekError):
        kek.unwrap(enveloppee)


@pytest.mark.parametrize("reponse", REPONSES_INATTENDUES)
@pytest.mark.parametrize("fournisseur", ["scaleway", "transit"])
def test_reponse_inattendue_au_chiffrement_signalee_comme_panne(monkeypatch, scaleway, transit, reponse, fournisseur):
    scaleway.reponse = reponse
    with pytest.raises(kek.KekError):
        kek.wrap(os.urandom(32), fournisseur)


def test_reponse_illisible_du_gestionnaire_renvoie_503(client, db, scaleway, monkeypatch):
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    envelope.forget()
    scaleway.reponse = httpx.Response(200, text="<html>maintenance</html>")
    reponse = client.get("/alias", headers=entetes(cle))
    assert reponse.status_code == 503
    assert "alice" not in reponse.text


@pytest.mark.usefixtures("anciens_formats")
def test_reponse_valide_toujours_acceptee(scaleway):
    dek = os.urandom(32)
    enveloppee = kek.wrap(dek, "scaleway")
    assert base64.b64decode(scaleway.coffre[enveloppee[len(kek.SCALEWAY_PREFIX):]]) == dek
    assert kek.unwrap(enveloppee) == dek


@pytest.fixture
def scaleway_actif(scaleway, monkeypatch):
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    return scaleway


def test_message_differe_quand_le_gestionnaire_repond_mal(client_stalwart, stalwart, scaleway_actif, alias, smtp):
    envelope.forget()
    scaleway_actif.reponse = httpx.Response(200, text="<html>maintenance</html>")
    assert transferer(smtp, alias).code == DIFFERE
    assert stalwart.remises == []


class ConnexionPerimee:
    def __init__(self, panne):
        self.panne = panne
        self.appels = 0

    def post(self, url, headers=None, json=None, timeout=None):
        self.appels += 1
        if self.appels == 1:
            raise self.panne
        return httpx.Response(200, json={"plaintext": base64.b64encode(b"k" * 32).decode()})


def test_le_client_du_gestionnaire_de_cles_est_partage_et_garde_la_connexion():
    premier = kek._http()
    assert kek._http() is premier
    assert premier._transport._pool._keepalive_expiry == kek.KEEPALIVE_SECONDS


@pytest.mark.usefixtures("anciens_formats")
def test_connexion_fermee_par_le_gestionnaire_retentee_une_fois(monkeypatch, scaleway):
    perimee = ConnexionPerimee(httpx.RemoteProtocolError("Server disconnected without sending a response."))
    monkeypatch.setattr(kek, "_http", lambda: perimee)
    assert kek.unwrap("scw:AAAA") == b"k" * 32
    assert perimee.appels == 2


@pytest.mark.usefixtures("anciens_formats")
def test_delai_depasse_chez_le_gestionnaire_non_retente(monkeypatch, scaleway):
    lent = ConnexionPerimee(httpx.ReadTimeout("délai dépassé"))
    monkeypatch.setattr(kek, "_http", lambda: lent)
    with pytest.raises(kek.KekError):
        kek.unwrap("scw:AAAA")
    assert lent.appels == 1
