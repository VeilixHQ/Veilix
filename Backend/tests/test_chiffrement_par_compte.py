import base64
import secrets
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.core import config, envelope, kek
from app.core.encryption import encrypt
from app.core.keys import stored_key_id
from app.db.session import engine
from app.models.alias import Alias
from app.models.key import Key
from app.services import reencryption_service
from app.services.reencryption_service import convert, remaining
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.test_reception_et_reponses import recevoir


def cle_en_base(db, cle):
    return db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()


@pytest.fixture(autouse=True)
def cache_vide():
    envelope.forget()
    yield
    envelope.forget()


def test_chaque_compte_a_sa_propre_cle_enveloppee(client, db):
    premiere = cle_en_base(db, inscrire(client))
    seconde = cle_en_base(db, inscrire(client))
    assert premiere.dek_wrapped.startswith(kek.LOCAL_BOUND_PREFIX)
    assert seconde.dek_wrapped.startswith(kek.LOCAL_BOUND_PREFIX)
    assert premiere.dek_wrapped != seconde.dek_wrapped
    assert kek.unwrap(premiere.dek_wrapped, envelope._key_context(premiere.id)) != kek.unwrap(seconde.dek_wrapped, envelope._key_context(seconde.id))


def test_donnee_d_un_compte_illisible_avec_la_cle_d_un_autre(client, db):
    premiere = cle_en_base(db, inscrire(client))
    seconde = cle_en_base(db, inscrire(client))
    scelle, version = envelope.seal(db, premiere.id, "alice@example.com", envelope.ALIAS_DESTINATION)
    assert version == 4
    assert envelope.unseal(db, premiere.id, scelle, version, context=envelope.ALIAS_DESTINATION) == "alice@example.com"
    with pytest.raises(HTTPException) as erreur:
        envelope.unseal(db, seconde.id, scelle, version, context=envelope.ALIAS_DESTINATION)
    assert erreur.value.status_code == 500
    assert "alice" not in str(erreur.value.detail)


def test_anciennes_donnees_v2_refusees_a_la_lecture_et_converties(client, db):
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    alias = db.query(Alias).one()
    alias.destination_email, alias.key_version = encrypt("alice@example.com")
    db.commit()
    assert client.get("/alias", headers=entetes(cle)).status_code == 500

    assert remaining(db) >= 1
    assert convert(db) >= 1
    db.commit()
    db.refresh(alias)
    assert alias.destination_email.startswith("v4:")
    assert alias.key_version == 4
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"
    assert remaining(db) == 0
    assert convert(db) == 0


@pytest.mark.parametrize("stockee", ["autre@example.test", encrypt("autre@example.test")[0]], ids=["en_clair", "v2_sans_lien_au_compte"])
def test_valeur_hors_enveloppe_du_compte_refusee(client, db, stockee):
    proprietaire = cle_en_base(db, inscrire(client))
    with pytest.raises(HTTPException) as erreur:
        envelope.unseal(db, proprietaire.id, stockee, 2, context=envelope.ALIAS_DESTINATION)
    assert erreur.value.status_code == 500
    assert "autre" not in str(erreur.value.detail)


@pytest.mark.parametrize("stockee", ["autre@example.test", encrypt("autre@example.test")[0]], ids=["en_clair", "v2_sans_lien_au_compte"])
def test_destination_remplacee_en_base_hors_enveloppe_jamais_utilisee(client, emails, db, stockee):
    cle = inscrire(client)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"}).json()
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})
    emails.clear()
    enregistrement = db.query(Alias).one()
    enregistrement.destination_email = stockee
    db.commit()
    reponse = recevoir(client, alias["alias_email"])
    assert reponse.json() != {"status": "forwarded"}
    assert not [envoi for envoi in emails if "autre@example.test" in str(envoi.get("to"))]


def test_cle_creee_puis_annulee_n_est_jamais_reutilisee(client, db):
    cle = cle_en_base(db, inscrire(client))
    db.query(Key).filter(Key.id == cle.id).update({Key.dek_wrapped: None})
    db.commit()
    envelope.seal(db, cle.id, "perdu@example.com", envelope.CONTACT_EMAIL)
    db.rollback()
    assert db.query(Key.dek_wrapped).filter(Key.id == cle.id).scalar() is None
    scelle, version = envelope.seal(db, cle.id, "garde@example.com", envelope.CONTACT_EMAIL)
    db.commit()
    envelope.forget()
    assert envelope.unseal(db, cle.id, scelle, version, context=envelope.CONTACT_EMAIL) == "garde@example.com"


def test_service_de_cles_indisponible_renvoie_503(client, db, monkeypatch):
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    envelope.forget()

    def panne(*_):
        raise kek.KekError("panne")

    monkeypatch.setattr(kek, "UNWRAPPERS", {"local": panne})
    reponse = client.get("/alias", headers=entetes(cle))
    assert reponse.status_code == 503


def test_cache_evite_un_appel_au_service_de_cles_par_message(client, db, monkeypatch):
    cle = cle_en_base(db, inscrire(client))
    scelle, version = envelope.seal(db, cle.id, "alice@example.com", envelope.ALIAS_DESTINATION)
    db.commit()
    appels = []
    original = kek.unwrap

    def compter(wrapped, *args, **kwargs):
        appels.append(wrapped)
        return original(wrapped, *args, **kwargs)

    monkeypatch.setattr(kek, "unwrap", compter)
    envelope.forget()
    for _ in range(5):
        assert envelope.unseal(db, cle.id, scelle, version, context=envelope.ALIAS_DESTINATION) == "alice@example.com"
    assert len(appels) == 1


def test_fournisseur_transit_et_reenveloppement(client, db, monkeypatch):
    coffre = {}

    def faux_post(url, headers=None, json=None, timeout=None):
        assert headers == {"X-Vault-Token": "jeton"}
        if url.endswith("/v1/transit/encrypt/veilix"):
            jeton = "vault:v1:" + secrets.token_hex(8)
            coffre[jeton] = (json["plaintext"], json.get("associated_data"))
            return httpx.Response(200, json={"data": {"ciphertext": jeton}})
        if url.endswith("/v1/transit/decrypt/veilix"):
            clair, donnees_associees = coffre[json["ciphertext"]]
            if donnees_associees != json.get("associated_data"):
                return httpx.Response(400, json={"errors": ["cipher: message authentication failed"]})
            return httpx.Response(200, json={"data": {"plaintext": clair}})
        return httpx.Response(404)

    monkeypatch.setattr(kek, "_http", lambda: SimpleNamespace(post=faux_post))
    monkeypatch.setattr(config, "KEK_TRANSIT_ADDR", "https://coffre.invalid")
    monkeypatch.setattr(config, "KEK_TRANSIT_TOKEN", "jeton")
    cle = cle_en_base(db, inscrire(client))
    scelle, version = envelope.seal(db, cle.id, "alice@example.com", envelope.ALIAS_DESTINATION)
    db.commit()
    db.refresh(cle)

    assert envelope.rewrap(db, cle, "transit") is True
    db.commit()
    db.refresh(cle)
    assert cle.dek_wrapped.startswith("transit2:vault:v1:")
    clair, donnees_associees = coffre[cle.dek_wrapped[len(kek.TRANSIT_BOUND_PREFIX):]]
    assert base64.b64decode(clair)
    assert base64.b64decode(donnees_associees) == envelope._key_context(cle.id).encode()
    envelope.forget()
    assert envelope.unseal(db, cle.id, scelle, version, context=envelope.ALIAS_DESTINATION) == "alice@example.com"
    assert envelope.rewrap(db, cle, "transit") is False


class FauxScaleway:
    def __init__(self):
        self.coffre = {}
        self.donnees_associees = {}
        self.panne = False

    def post(self, url, headers=None, json=None, timeout=None):
        assert headers == {"X-Auth-Token": "jeton-scw"}
        assert url.startswith("https://api.scaleway.invalid/key-manager/v1alpha1/regions/fr-par/keys/cle-1/")
        if self.panne:
            return httpx.Response(500, json={"message": "jeton-scw refusé"})
        if url.endswith("/cle-1/encrypt"):
            chiffre = "scw-" + secrets.token_hex(8)
            self.coffre[chiffre] = json["plaintext"]
            self.donnees_associees[chiffre] = json.get("associated_data")
            return httpx.Response(200, json={"key_id": "cle-1", "ciphertext": chiffre})
        if url.endswith("/cle-1/decrypt"):
            if self.donnees_associees.get(json["ciphertext"]) != json.get("associated_data"):
                return httpx.Response(400, json={"message": "decryption failed"})
            return httpx.Response(200, json={"key_id": "cle-1", "plaintext": self.coffre[json["ciphertext"]]})
        return httpx.Response(404)


@pytest.fixture
def scaleway(monkeypatch):
    faux = FauxScaleway()
    monkeypatch.setattr(kek, "_http", lambda: SimpleNamespace(post=faux.post))
    monkeypatch.setattr(config, "KEK_SCALEWAY_API", "https://api.scaleway.invalid")
    monkeypatch.setattr(config, "KEK_SCALEWAY_REGION", "fr-par")
    monkeypatch.setattr(config, "KEK_SCALEWAY_KEY_ID", "cle-1")
    monkeypatch.setattr(config, "KEK_SCALEWAY_SECRET_KEY", "jeton-scw")
    return faux


def test_fournisseur_scaleway_et_reenveloppement(client, db, scaleway):
    cle = cle_en_base(db, inscrire(client))
    scelle, version = envelope.seal(db, cle.id, "alice@example.com", envelope.ALIAS_DESTINATION)
    db.commit()
    db.refresh(cle)
    dek = kek.unwrap(cle.dek_wrapped, envelope._key_context(cle.id))

    assert envelope.rewrap(db, cle, "scaleway") is True
    db.commit()
    db.refresh(cle)
    assert cle.dek_wrapped.startswith(kek.SCALEWAY_BOUND_PREFIX)
    chiffre = cle.dek_wrapped[len(kek.SCALEWAY_BOUND_PREFIX):]
    assert base64.b64decode(scaleway.coffre[chiffre]) == dek
    assert base64.b64decode(scaleway.donnees_associees[chiffre]) == envelope._key_context(cle.id).encode()
    envelope.forget()
    assert envelope.unseal(db, cle.id, scelle, version, context=envelope.ALIAS_DESTINATION) == "alice@example.com"
    assert envelope.rewrap(db, cle, "scaleway") is False


def test_nouveau_compte_enveloppe_par_scaleway(client, db, scaleway, monkeypatch):
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    assert cle_en_base(db, cle).dek_wrapped.startswith(kek.SCALEWAY_BOUND_PREFIX)
    envelope.forget()
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"


def test_panne_scaleway_renvoie_503_sans_rien_divulguer(client, db, scaleway, monkeypatch):
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    envelope.forget()
    scaleway.panne = True
    reponse = client.get("/alias", headers=entetes(cle))
    assert reponse.status_code == 503
    assert "jeton-scw" not in reponse.text
    assert "alice" not in reponse.text


def test_suppression_du_compte_efface_la_cle(client, db):
    cle = inscrire(client)
    identifiant = cle_en_base(db, cle).id
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    db.expire_all()
    assert db.query(Key.dek_wrapped).filter(Key.id == identifiant).scalar() is None


def test_migration_0018_convertit_les_anciennes_donnees_au_deploiement(client, db):
    from alembic import command
    from alembic.config import Config

    from tests.conftest import BACKEND

    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    proprietaire = cle_en_base(db, cle)
    alias = db.query(Alias).one()
    alias.destination_email, alias.key_version = encrypt("alice@example.com")
    proprietaire.contact_email = encrypt("contact@example.com")[0]
    db.commit()
    assert remaining(db) == 2
    db.rollback()

    import logging

    etats = {nom: journal.disabled for nom, journal in logging.root.manager.loggerDict.items() if isinstance(journal, logging.Logger)}
    configuration = Config(str(BACKEND / "alembic.ini"))
    command.downgrade(configuration, "0017_cles_et_recuperation")
    command.upgrade(configuration, "head")
    for nom, desactive in etats.items():
        logging.getLogger(nom).disabled = desactive

    db.expire_all()
    envelope.forget()
    assert remaining(db) == 0
    assert db.query(Alias).one().destination_email.startswith("v4:")
    assert envelope.contact_of(cle_en_base(db, cle)) == "contact@example.com"
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"


def test_conversion_n_ecrase_pas_une_valeur_modifiee_pendant_la_conversion(client, db, monkeypatch):
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    alias = db.query(Alias).one()
    alias.destination_email, alias.key_version = encrypt("alice@example.com")
    db.commit()
    proprietaire = alias.key_id
    nouvelle, _ = envelope.seal(db, proprietaire, "bob@example.com", envelope.ALIAS_DESTINATION)
    db.commit()
    sceller = reencryption_service.seal
    modifiee = []

    def sceller_pendant_une_modification(session, owner, plain, context):
        if not modifiee:
            modifiee.append(True)
            with engine.begin() as connexion:
                connexion.execute(text("UPDATE aliases SET destination_email = :valeur, key_version = 4 WHERE id = :id"), {"valeur": nouvelle, "id": alias.id})
        return sceller(session, owner, plain, context)

    monkeypatch.setattr(reencryption_service, "seal", sceller_pendant_une_modification)
    assert convert(db) == 0
    db.commit()
    db.expire_all()
    assert db.get(Alias, alias.id).destination_email == nouvelle


def test_changement_de_cle_maitresse_scaleway(client, db, scaleway, monkeypatch):
    demandes = []
    poster = scaleway.post

    def suivre(url, **options):
        demandes.append(url.rsplit("/keys/", 1)[1])
        return poster(url.replace("/keys/cle-2/", "/keys/cle-1/"), **options)

    monkeypatch.setattr(kek, "_http", lambda: SimpleNamespace(post=suivre))
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    ancien = inscrire(client)
    client.post("/alias", headers=entetes(ancien), json={"destination_email": "alice@example.com"})
    assert kek.KEY_ID_SEPARATOR not in cle_en_base(db, ancien).dek_wrapped
    assert envelope.needs_rewrap(cle_en_base(db, ancien).dek_wrapped, "scaleway") is False

    monkeypatch.setattr(config, "KEK_SCALEWAY_KEY_ID", "cle-2")
    monkeypatch.setattr(config, "KEK_SCALEWAY_PREVIOUS_KEY_ID", "cle-1")
    envelope.forget()
    demandes.clear()
    assert client.get("/alias", headers=entetes(ancien)).json()[0]["destination_email"] == "alice@example.com"
    assert demandes == ["cle-1/decrypt"]
    db.expire_all()
    compte = cle_en_base(db, ancien)
    assert envelope.needs_rewrap(compte.dek_wrapped, "scaleway") is True
    assert envelope.rewrap(db, compte, "scaleway") is True
    db.commit()
    assert compte.dek_wrapped.startswith("scw2:cle-2|") and envelope.rewrap(db, compte, "scaleway") is False

    monkeypatch.setattr(config, "KEK_SCALEWAY_PREVIOUS_KEY_ID", "")
    envelope.forget()
    demandes.clear()
    assert client.get("/alias", headers=entetes(ancien)).json()[0]["destination_email"] == "alice@example.com"
    assert demandes == ["cle-2/decrypt"]


def test_cle_maitresse_scaleway_inconnue_refusee_sans_appel(scaleway, monkeypatch):
    monkeypatch.setattr(kek, "_http", lambda: pytest.fail("aucun appel attendu"))
    with pytest.raises(kek.KekError):
        kek.unwrap("scw2:cle-9|abc", "contexte")
