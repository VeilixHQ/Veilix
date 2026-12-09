import base64
import secrets

import httpx
import pytest
from fastapi import HTTPException

from app.core import config, envelope, kek
from app.core.encryption import encrypt
from app.core.keys import stored_key_id
from app.models.alias import Alias
from app.models.key import Key
from app.services.reencryption_service import convert, remaining
from tests.conftest import entetes, inscrire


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
    assert premiere.dek_wrapped.startswith(kek.LOCAL_PREFIX)
    assert seconde.dek_wrapped.startswith(kek.LOCAL_PREFIX)
    assert premiere.dek_wrapped != seconde.dek_wrapped
    assert kek.unwrap(premiere.dek_wrapped) != kek.unwrap(seconde.dek_wrapped)


def test_donnee_d_un_compte_illisible_avec_la_cle_d_un_autre(client, db):
    premiere = cle_en_base(db, inscrire(client))
    seconde = cle_en_base(db, inscrire(client))
    scelle, version = envelope.seal(db, premiere.id, "alice@example.com")
    assert version == 3
    assert envelope.unseal(db, premiere.id, scelle, version) == "alice@example.com"
    with pytest.raises(HTTPException) as erreur:
        envelope.unseal(db, seconde.id, scelle, version)
    assert erreur.value.status_code == 500
    assert "alice" not in str(erreur.value.detail)


def test_anciennes_donnees_v2_restent_lisibles_et_sont_converties(client, db):
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    alias = db.query(Alias).one()
    alias.destination_email, alias.key_version = encrypt("alice@example.com")
    db.commit()
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"

    assert remaining(db) >= 1
    assert convert(db) >= 1
    db.commit()
    db.refresh(alias)
    assert alias.destination_email.startswith("v3:")
    assert alias.key_version == 3
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"
    assert remaining(db) == 0
    assert convert(db) == 0


def test_cle_creee_puis_annulee_n_est_jamais_reutilisee(client, db):
    cle = cle_en_base(db, inscrire(client))
    db.query(Key).filter(Key.id == cle.id).update({Key.dek_wrapped: None})
    db.commit()
    envelope.seal(db, cle.id, "perdu@example.com")
    db.rollback()
    assert db.query(Key.dek_wrapped).filter(Key.id == cle.id).scalar() is None
    scelle, version = envelope.seal(db, cle.id, "garde@example.com")
    db.commit()
    envelope.forget()
    assert envelope.unseal(db, cle.id, scelle, version) == "garde@example.com"


def test_service_de_cles_indisponible_renvoie_503(client, db, monkeypatch):
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    envelope.forget()

    def panne(_):
        raise kek.KekError("panne")

    monkeypatch.setattr(kek, "_local_unwrap", panne)
    monkeypatch.setattr(kek, "UNWRAPPERS", ((kek.LOCAL_PREFIX, panne),))
    reponse = client.get("/alias", headers=entetes(cle))
    assert reponse.status_code == 503


def test_cache_evite_un_appel_au_service_de_cles_par_message(client, db, monkeypatch):
    cle = cle_en_base(db, inscrire(client))
    scelle, version = envelope.seal(db, cle.id, "alice@example.com")
    db.commit()
    appels = []
    original = kek.unwrap

    def compter(wrapped):
        appels.append(wrapped)
        return original(wrapped)

    monkeypatch.setattr(kek, "unwrap", compter)
    envelope.forget()
    for _ in range(5):
        assert envelope.unseal(db, cle.id, scelle, version) == "alice@example.com"
    assert len(appels) == 1


def test_fournisseur_transit_et_reenveloppement(client, db, monkeypatch):
    coffre = {}

    def faux_post(url, headers=None, json=None, timeout=None):
        assert headers == {"X-Vault-Token": "jeton"}
        if url.endswith("/v1/transit/encrypt/veilix"):
            jeton = "vault:v1:" + secrets.token_hex(8)
            coffre[jeton] = json["plaintext"]
            return httpx.Response(200, json={"data": {"ciphertext": jeton}})
        if url.endswith("/v1/transit/decrypt/veilix"):
            return httpx.Response(200, json={"data": {"plaintext": coffre[json["ciphertext"]]}})
        return httpx.Response(404)

    monkeypatch.setattr(kek.httpx, "post", faux_post)
    monkeypatch.setattr(config, "KEK_TRANSIT_ADDR", "https://coffre.invalid")
    monkeypatch.setattr(config, "KEK_TRANSIT_TOKEN", "jeton")
    cle = cle_en_base(db, inscrire(client))
    scelle, version = envelope.seal(db, cle.id, "alice@example.com")
    db.commit()
    db.refresh(cle)

    assert envelope.rewrap(db, cle, "transit") is True
    db.commit()
    db.refresh(cle)
    assert cle.dek_wrapped.startswith("transit:vault:v1:")
    assert base64.b64decode(next(iter(coffre.values())))
    envelope.forget()
    assert envelope.unseal(db, cle.id, scelle, version) == "alice@example.com"
    assert envelope.rewrap(db, cle, "transit") is False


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
    assert db.query(Alias).one().destination_email.startswith("v3:")
    assert envelope.contact_of(cle_en_base(db, cle)) == "contact@example.com"
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"
