import os

import pytest
from fastapi import HTTPException

from app.core import config, envelope, kek
from app.core.keys import stored_key_id
from app.models.alias import Alias
from app.models.destination import DestinationVerification
from app.models.key import Key
from app.models.reply_route import ReplyRoute
from app.models.service_key import ServiceKey
from app.services import reencryption_service
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.test_chiffrement_par_compte import scaleway
from tests.test_reception_et_reponses import recevoir

CONTEXTES = [
    envelope.ALIAS_DESTINATION,
    envelope.DESTINATION_EMAIL,
    envelope.REPLY_SENDER,
    envelope.REPLY_THREAD,
    envelope.CONTACT_EMAIL,
    envelope.BLOCKED_PATTERN,
    envelope.CATCH_ALL_DESTINATION,
    envelope.PGP_PUBLIC_KEY,
    envelope.PGP_FINGERPRINT,
]


@pytest.fixture(autouse=True)
def cache_vide():
    envelope.forget()
    yield
    envelope.forget()


def cle_en_base(db, cle):
    return db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()


def compte_avec_alias(client, emails, destination="alice@example.com"):
    cle = inscrire(client)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": destination}).json()
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    emails.clear()
    return cle, alias


def ancienne_valeur(db, proprietaire, valeur):
    dek = envelope._dek(db, proprietaire, create=True)
    return envelope._encrypt(envelope.V3_PREFIX, dek, envelope._aad(proprietaire), valeur)


def ancienne_enveloppe(db, proprietaire):
    dek = envelope._dek(db, proprietaire, create=True)
    return kek.wrap(dek, "local")


def test_nouvelles_ecritures_au_format_lie(client, emails, db):
    cle, _ = compte_avec_alias(client, emails)
    proprietaire = cle_en_base(db, cle)
    assert proprietaire.dek_wrapped.startswith(kek.LOCAL_BOUND_PREFIX)
    alias = db.query(Alias).one()
    assert alias.destination_email.startswith(envelope.V4_PREFIX)
    assert alias.key_version == envelope.V4_VERSION
    assert db.query(DestinationVerification).one().email_encrypted.startswith(envelope.V4_PREFIX)


@pytest.mark.parametrize("origine", CONTEXTES)
def test_valeur_deplacee_vers_une_autre_colonne_refusee(client, db, origine):
    proprietaire = cle_en_base(db, inscrire(client)).id
    scelle, version = envelope.seal(db, proprietaire, "jean@exemple.org", origine)
    assert envelope.unseal(db, proprietaire, scelle, version, context=origine) == "jean@exemple.org"
    for cible in CONTEXTES:
        if cible == origine:
            continue
        with pytest.raises(HTTPException) as erreur:
            envelope.unseal(db, proprietaire, scelle, version, context=cible)
        assert erreur.value.status_code == 500
        assert "jean" not in str(erreur.value.detail)


def test_correspondant_copie_dans_la_destination_jamais_utilise(client, emails, db):
    cle, alias = compte_avec_alias(client, emails)
    recevoir(client, alias["alias_email"])
    assert [envoi["to"] for envoi in emails] == ["alice@example.com"]
    emails.clear()
    route = db.query(ReplyRoute).one()
    enregistrement = db.query(Alias).one()
    enregistrement.destination_email = route.sender_email
    db.commit()

    assert client.get("/alias", headers=entetes(cle)).status_code == 500
    reponse = recevoir(client, alias["alias_email"])
    assert reponse.json() != {"status": "forwarded"}
    assert not [envoi for envoi in emails if "jean.dupont" in str(envoi.get("to"))]


def test_destination_copiee_d_un_compte_a_l_autre_refusee(client, emails, db):
    _, _ = compte_avec_alias(client, emails, "alice@example.com")
    victime, alias_victime = compte_avec_alias(client, emails, "bob@example.com")
    source = db.query(Alias).filter(Alias.id != alias_victime["id"]).one()
    cible = db.get(Alias, alias_victime["id"])
    cible.destination_email = source.destination_email
    db.commit()

    assert client.get("/alias", headers=entetes(victime)).status_code == 500
    recevoir(client, alias_victime["alias_email"])
    assert not [envoi for envoi in emails if "alice" in str(envoi.get("to"))]


@pytest.mark.parametrize("cache", [False, True], ids=["cache_vide", "cache_rempli"])
def test_enveloppe_de_cle_copiee_vers_un_autre_compte_refusee(client, db, cache):
    premiere = cle_en_base(db, inscrire(client))
    seconde = cle_en_base(db, inscrire(client))
    scelle, version = envelope.seal(db, premiere.id, "alice@example.com", envelope.CONTACT_EMAIL)
    db.commit()
    if not cache:
        envelope.forget()
    seconde.dek_wrapped = db.query(Key.dek_wrapped).filter(Key.id == premiere.id).scalar()
    db.commit()

    with pytest.raises(HTTPException) as erreur:
        envelope.seal(db, seconde.id, "piege@example.com", envelope.CONTACT_EMAIL)
    assert erreur.value.status_code == 503
    with pytest.raises(HTTPException):
        envelope.unseal(db, seconde.id, scelle, version, context=envelope.CONTACT_EMAIL)


def test_enveloppe_scaleway_liee_au_compte(client, db, scaleway, monkeypatch):
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    premiere = cle_en_base(db, inscrire(client))
    seconde = cle_en_base(db, inscrire(client))
    envelope.seal(db, premiere.id, "alice@example.com", envelope.CONTACT_EMAIL)
    db.commit()
    db.refresh(premiere)
    assert premiere.dek_wrapped.startswith(kek.SCALEWAY_BOUND_PREFIX)
    envelope.forget()
    seconde.dek_wrapped = premiere.dek_wrapped
    db.commit()
    with pytest.raises(HTTPException) as erreur:
        envelope.seal(db, seconde.id, "piege@example.com", envelope.CONTACT_EMAIL)
    assert erreur.value.status_code == 503


def test_anciennes_valeurs_et_anciennes_enveloppes_encore_lisibles(client, emails, db, monkeypatch):
    cle, _ = compte_avec_alias(client, emails)
    proprietaire = cle_en_base(db, cle)
    alias = db.query(Alias).one()
    alias.destination_email = ancienne_valeur(db, proprietaire.id, "alice@example.com")
    alias.key_version = 3
    proprietaire.dek_wrapped = ancienne_enveloppe(db, proprietaire.id)
    db.commit()
    envelope.forget()
    assert not kek.is_bound(proprietaire.dek_wrapped)

    monkeypatch.setattr(config, "ENCRYPTION_BOUND_ONLY", False)
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"
    recevoir(client, alias.alias_email)
    assert [envoi["to"] for envoi in emails] == ["alice@example.com"]


def test_ancien_format_refuse_quand_le_reglage_est_actif(client, emails, db, monkeypatch):
    cle, _ = compte_avec_alias(client, emails)
    proprietaire = cle_en_base(db, cle)
    alias = db.query(Alias).one()
    alias.destination_email = ancienne_valeur(db, proprietaire.id, "alice@example.com")
    db.commit()
    monkeypatch.setattr(config, "ENCRYPTION_BOUND_ONLY", True)
    assert client.get("/alias", headers=entetes(cle)).status_code == 500

    alias.destination_email = envelope.seal(db, proprietaire.id, "alice@example.com", envelope.ALIAS_DESTINATION)[0]
    proprietaire.dek_wrapped = ancienne_enveloppe(db, proprietaire.id)
    db.commit()
    envelope.forget()
    assert client.get("/alias", headers=entetes(cle)).status_code == 503


def test_reecriture_fait_passer_les_anciennes_valeurs_au_nouveau_format(client, emails, db, monkeypatch):
    monkeypatch.setattr(config, "ENCRYPTION_BOUND_ONLY", False)
    cle, alias_cree = compte_avec_alias(client, emails)
    recevoir(client, alias_cree["alias_email"])
    proprietaire = cle_en_base(db, cle)
    identifiant = proprietaire.id
    alias = db.query(Alias).one()
    alias.destination_email = ancienne_valeur(db, identifiant, "alice@example.com")
    alias.key_version = 3
    proprietaire.contact_email = ancienne_valeur(db, identifiant, "contact@example.com")
    destination = db.query(DestinationVerification).one()
    destination.email_encrypted = ancienne_valeur(db, identifiant, "alice@example.com")
    route = db.query(ReplyRoute).one()
    route.sender_email = ancienne_valeur(db, identifiant, "jean.dupont@exemple.org")
    proprietaire.dek_wrapped = ancienne_enveloppe(db, identifiant)
    db.commit()
    envelope.forget()

    assert reencryption_service.remaining(db) == 4
    assert reencryption_service.remaining_keys(db) >= 1
    assert envelope.rewrap(db, proprietaire, config.KEK_PROVIDER) is True
    assert reencryption_service.convert(db) == 4
    db.commit()
    assert reencryption_service.remaining(db) == 0
    assert reencryption_service.remaining_keys(db) == 0
    assert reencryption_service.convert(db) == 0
    assert envelope.rewrap(db, proprietaire, config.KEK_PROVIDER) is False

    db.expire_all()
    assert kek.is_bound(db.get(Key, identifiant).dek_wrapped)
    assert db.query(Alias).one().destination_email.startswith(envelope.V4_PREFIX)
    assert db.query(Alias).one().key_version == envelope.V4_VERSION
    assert db.get(Key, identifiant).contact_email.startswith(envelope.V4_PREFIX)
    assert db.query(DestinationVerification).one().email_encrypted.startswith(envelope.V4_PREFIX)
    assert db.query(ReplyRoute).one().sender_email.startswith(envelope.V4_PREFIX)

    monkeypatch.setattr(config, "ENCRYPTION_BOUND_ONLY", True)
    envelope.forget()
    assert envelope.contact_of(db.get(Key, identifiant)) == "contact@example.com"
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"
    emails.clear()
    recevoir(client, alias_cree["alias_email"])
    assert [envoi["to"] for envoi in emails] == ["alice@example.com"]


def test_reecriture_lie_l_enveloppe_de_la_cle_de_service(client, db):
    envelope.seal_service(db, envelope.BETA_SIGNUP_EMAIL, "inscrit@example.com")
    db.commit()
    cle_de_service = db.get(ServiceKey, envelope.SERVICE_KEY_NAME)
    assert kek.is_bound(cle_de_service.dek_wrapped)
    dek = kek.unwrap(cle_de_service.dek_wrapped, envelope._service_key_context(envelope.SERVICE_KEY_NAME))
    cle_de_service.dek_wrapped = kek.wrap(dek, "local")
    db.commit()
    envelope.forget()
    assert reencryption_service.remaining_keys(db) == 1
    assert envelope.rewrap(db, cle_de_service, config.KEK_PROVIDER) is True
    db.commit()
    assert kek.is_bound(cle_de_service.dek_wrapped)
    assert reencryption_service.remaining_keys(db) == 0


def test_script_de_reecriture_convertit_tout(client, emails, db, monkeypatch, capsys):
    import sys

    from scripts import chiffrement_par_compte

    cle, _ = compte_avec_alias(client, emails)
    proprietaire = cle_en_base(db, cle)
    identifiant = proprietaire.id
    alias = db.query(Alias).one()
    alias.destination_email = ancienne_valeur(db, identifiant, "alice@example.com")
    proprietaire.dek_wrapped = ancienne_enveloppe(db, identifiant)
    db.commit()
    envelope.forget()

    monkeypatch.setattr(sys, "argv", ["chiffrement_par_compte", "--dry-run"])
    chiffrement_par_compte.main()
    assert "Champs à convertir : 1. Clés à ré-envelopper : 1." in capsys.readouterr().out
    monkeypatch.setattr(sys, "argv", ["chiffrement_par_compte", "--rewrap"])
    chiffrement_par_compte.main()
    assert "Restants : 0. Clés restantes : 0." in capsys.readouterr().out

    db.expire_all()
    assert kek.is_bound(db.get(Key, identifiant).dek_wrapped)
    assert db.query(Alias).one().destination_email.startswith(envelope.V4_PREFIX)
    monkeypatch.setattr(config, "ENCRYPTION_BOUND_ONLY", True)
    envelope.forget()
    assert client.get("/alias", headers=entetes(cle)).json()[0]["destination_email"] == "alice@example.com"


def test_anciens_formats_refuses_sans_reglage():
    import subprocess
    import sys

    environnement = {**os.environ, "ENCRYPTION_BOUND_ONLY": ""}
    environnement.pop("ENCRYPTION_BOUND_ONLY")
    sortie = subprocess.run([sys.executable, "-c", "from app.core import config; print(config.ENCRYPTION_BOUND_ONLY)"], env=environnement, capture_output=True, text=True, check=True)
    assert sortie.stdout.strip() == "True"
