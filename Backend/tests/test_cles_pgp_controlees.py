import warnings
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from app.models.key import Key
from tests.conftest import entetes, inscrire
from tests.test_chiffrement_pgp import alias_pack, envois_mime, paire
from tests.test_reception_et_reponses import recevoir

__all__ = ["envois_mime", "paire"]

pysequoia = pytest.importorskip("pysequoia")

CLES = Path(__file__).resolve().parent / "donnees" / "pgp"


@pytest.mark.parametrize("fichier", ["f1024.asc", "dsa_elg.asc"])
def test_cle_pgp_refusee_par_la_politique_renvoie_un_400(client, emails, fichier):
    cle = inscrire(client, plan="pack")
    reponse = client.put("/pgp", headers=entetes(cle), json={"public_key": (CLES / fichier).read_text()})
    assert reponse.status_code == 400, reponse.text
    assert reponse.json()["detail"] == "PGP_KEY_CANNOT_ENCRYPT"


def test_certificat_dont_la_sous_cle_de_chiffrement_est_expiree_est_refuse(client, emails):
    cle = inscrire(client, plan="pack")
    reponse = client.put("/pgp", headers=entetes(cle), json={"public_key": (CLES / "sousexp.asc").read_text()})
    assert reponse.status_code == 400, reponse.text
    assert reponse.json()["detail"] == "PGP_KEY_CANNOT_ENCRYPT"


def test_certificat_avec_une_autre_sous_cle_valide_accepte(client, emails):
    cle = inscrire(client, plan="pack")
    assert client.put("/pgp", headers=entetes(cle), json={"public_key": (CLES / "sousrev.asc").read_text()}).status_code == 200


def test_certificat_expire_refuse(client, emails):
    cle = inscrire(client, plan="pack")
    reponse = client.put("/pgp", headers=entetes(cle), json={"public_key": (CLES / "exp.asc").read_text()})
    assert reponse.status_code == 400
    assert reponse.json()["detail"] in ("PGP_KEY_EXPIRED", "PGP_KEY_CANNOT_ENCRYPT")


def test_certificat_rsa_2048_ordinaire_accepte(client, emails):
    cle = inscrire(client, plan="pack")
    assert client.put("/pgp", headers=entetes(cle), json={"public_key": (CLES / "r2048.asc").read_text()}).status_code == 200


def _valide(contenu: bytes) -> bool:
    from pysequoia import packet

    from app.services import pgp_service

    return pgp_service._valid_encryption_key(list(packet.PacketPile.from_bytes(contenu)))


def test_sous_cles_de_chiffrement_lues_sans_erreur():
    assert _valide((CLES / "r2048.asc").read_bytes())
    assert not _valide((CLES / "sousexp.asc").read_bytes())
    assert _valide((CLES / "sousrev.asc").read_bytes())
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        genere = pysequoia.Cert.generate("Alice <alice@example.com>")
    assert _valide(str(genere).encode())


def test_sous_cle_revoquee_ignoree():
    from pysequoia import packet

    from app.services import pgp_service

    paquets = list(packet.PacketPile.from_bytes((CLES / "sousrev.asc").read_bytes()))
    revoquee = next(index for index, p in enumerate(paquets) if p.tag == packet.Tag.Signature and p.signature_type == packet.SignatureType.SubkeyRevocation)
    sans_seconde = paquets[:revoquee + 2]
    assert pgp_service._valid_encryption_key(sans_seconde) is False
    assert pgp_service._valid_encryption_key(paquets) is True


def test_fin_du_pack_le_titulaire_est_prevenu_avant_le_retour_au_clair(client, emails, envois_mime, paire, db):
    cle, alias = alias_pack(client, emails)
    assert client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]}).status_code == 200
    recevoir(client, alias["alias_email"], subject="Avant")
    assert len(envois_mime) == 1 and emails == []
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    recevoir(client, alias["alias_email"], subject="Bilan de sante confidentiel", **{"body-plain": "Resultats confidentiels"})
    en_clair = [email for email in emails if "Resultats confidentiels" in email.get("text", "")]
    avis = [email for email in emails if email not in en_clair]
    assert len(en_clair) == 1 and len(avis) == 1
    [avis] = avis
    assert avis["to"] == "alice@example.com"
    assert "ne sont plus chiffrés" in avis["text"] and "no longer encrypted" in avis["text"]
    assert "Bilan" not in avis["text"] and "Bilan" not in avis["subject"]
    emails.clear()
    recevoir(client, alias["alias_email"], subject="Second")
    assert len(emails) == 1


def test_aucun_avis_sans_chiffrement_active(client, emails, envois_mime, paire, db):
    cle, alias = alias_pack(client, emails)
    assert client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]}).status_code == 200
    assert client.patch("/pgp", headers=entetes(cle), json={"enabled": False}).status_code == 200
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    recevoir(client, alias["alias_email"])
    assert len(emails) == 1


def _lue(fichier: str):
    return pysequoia.Cert.from_bytes((CLES / fichier).read_bytes())


def test_expiration_suit_la_sous_cle_de_chiffrement():
    from app.services import pgp_service

    seule = _lue("sousexp.asc")
    assert seule.expiration is None
    assert pgp_service.expiration(seule) is not None and pgp_service.expiration(seule) < datetime.now(timezone.utc)
    assert pgp_service.expiration(_lue("r2048.asc")) == _lue("r2048.asc").expiration
    assert pgp_service.expiration(_lue("exp.asc")) < _lue("exp.asc").expiration


@pytest.mark.parametrize("fins, principale, attendue", [
    ((1, 3), None, 3), ((1, None), None, None), ((5,), 2, 2), ((2,), 5, 2), ((), 4, 4), ((), None, None),
])
def test_expiration_retient_la_derniere_sous_cle_utilisable(monkeypatch, fins, principale, attendue):
    from app.services import pgp_service

    origine = datetime(2030, 1, 1, tzinfo=timezone.utc)
    cles = [{"created": origine, "validity": None if fin is None else timedelta(days=fin)} for fin in fins]
    monkeypatch.setattr(pgp_service, "_encryption_keys", lambda paquets: cles)
    contenu = bytes(_lue("r2048.asc"))
    fin = None if principale is None else origine + timedelta(days=principale)
    cert = type("Cert", (), {"expiration": fin, "__bytes__": lambda self: contenu})()
    assert pgp_service.expiration(cert) == (None if attendue is None else origine + timedelta(days=attendue))


def test_sous_cle_expiree_apres_enregistrement_previent_et_affiche_la_date(client, emails, envois_mime, monkeypatch):
    from app.services import pgp_service

    cle, alias = alias_pack(client, emails)
    with monkeypatch.context() as avant:
        avant.setattr(pgp_service, "_valid_encryption_key", lambda paquets: True)
        assert client.put("/pgp", headers=entetes(cle), json={"public_key": (CLES / "sousexp.asc").read_text()}).status_code == 200
    assert client.get("/pgp", headers=entetes(cle)).json()["expires_at"] is not None
    recevoir(client, alias["alias_email"])
    recevoir(client, alias["alias_email"])
    assert len(envois_mime) == 2
    assert ["a expiré" in envoi["subject"] for envoi in emails] == [True]
