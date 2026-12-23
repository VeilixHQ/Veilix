import base64
import hashlib
import json
import secrets
from datetime import datetime, timedelta, timezone

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, padding, rsa

from app.models.recovery import RecoveryMethod, WebauthnChallenge
from tests.conftest import code_d_acces, corps_d_inscription, entetes, inscrire, nouvelle_cle

ORIGINE = "https://app.veilix.test"
RP_ID = "app.veilix.test"
UP = 0x01
UV = 0x04


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


class Authentificateur:
    def __init__(self, sorte="ec"):
        self.sorte = sorte
        if sorte == "ec":
            self.privee, self.alg = ec.generate_private_key(ec.SECP256R1()), -7
        elif sorte == "ed25519":
            self.privee, self.alg = ed25519.Ed25519PrivateKey.generate(), -8
        else:
            self.privee, self.alg = rsa.generate_private_key(public_exponent=65537, key_size=2048), -257
        self.identifiant = b64(secrets.token_bytes(32))
        self.compteur = 0

    def cle_publique(self) -> str:
        return b64(self.privee.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo))

    def signer(self, donnees: bytes) -> bytes:
        if self.sorte == "ec":
            return self.privee.sign(donnees, ec.ECDSA(hashes.SHA256()))
        if self.sorte == "ed25519":
            return self.privee.sign(donnees)
        return self.privee.sign(donnees, padding.PKCS1v15(), hashes.SHA256())

    def moyen(self) -> dict:
        return {
            "kind": "passkey",
            "lookup_id": self.identifiant,
            "sealed_secret": "vrk1:" + secrets.token_urlsafe(80),
            "label": "Téléphone",
            "public_key": self.cle_publique(),
            "public_key_alg": self.alg,
        }

    def assertion(self, challenge, origine=ORIGINE, rp_id=RP_ID, drapeaux=UP | UV, compteur=None, sorte="webauthn.get", signataire=None, cross_origin=False) -> dict:
        client_data = json.dumps({"type": sorte, "challenge": challenge, "origin": origine, "crossOrigin": cross_origin}).encode()
        valeur = self.compteur if compteur is None else compteur
        donnees = hashlib.sha256(rp_id.encode()).digest() + bytes([drapeaux]) + valeur.to_bytes(4, "big")
        signature = (signataire or self).signer(donnees + hashlib.sha256(client_data).digest())
        return {"lookup_id": self.identifiant, "client_data_json": b64(client_data), "authenticator_data": b64(donnees), "signature": b64(signature)}


def challenge(client) -> str:
    reponse = client.post("/recovery/challenge")
    assert reponse.status_code == 200, reponse.text
    return reponse.json()["challenge"]


def enregistrer(client, sorte="ec"):
    cle = inscrire(client)
    auth = Authentificateur(sorte)
    corps = auth.moyen()
    reponse = client.post("/recovery", headers=entetes(cle), json=corps)
    assert reponse.status_code == 201, reponse.text
    return cle, auth, corps


@pytest.mark.parametrize("sorte", ["ec", "ed25519", "rsa"])
def test_assertion_valide_rend_le_bloc(client, db, sorte):
    cle, auth, corps = enregistrer(client, sorte)
    reponse = client.post("/recovery/unlock", json=auth.assertion(challenge(client)))
    assert reponse.status_code == 200, reponse.text
    assert reponse.json() == {"kind": "passkey", "sealed_secret": corps["sealed_secret"]}
    assert client.get("/recovery", headers=entetes(cle)).json()[0]["last_used_at"] is not None


def test_le_challenge_est_aleatoire_court_et_stocke_hache(client, db):
    premier = client.post("/recovery/challenge").json()
    second = client.post("/recovery/challenge").json()
    assert premier["challenge"] != second["challenge"]
    assert len(base64.urlsafe_b64decode(premier["challenge"] + "==")) == 32
    assert 0 < premier["expires_in"] <= 300
    stockes = {ligne.challenge_hash for ligne in db.query(WebauthnChallenge).all()}
    assert premier["challenge"] not in stockes
    assert hashlib.sha256(premier["challenge"].encode()).hexdigest() in stockes


def test_identifiant_seul_ne_suffit_plus(client):
    _, auth, _ = enregistrer(client)
    reponse = client.post("/recovery/unlock", json={"lookup_id": auth.identifiant})
    assert reponse.status_code == 401
    assert reponse.json()["detail"] == "PASSKEY_ASSERTION_REQUIRED"
    assert "sealed_secret" not in reponse.text


def _refus(client, assertion, motif):
    reponse = client.post("/recovery/unlock", json=assertion)
    assert reponse.status_code == 401, reponse.text
    assert reponse.json()["detail"] == motif
    assert "sealed_secret" not in reponse.text


def test_origine_d_un_sous_domaine_refusee(client):
    _, auth, _ = enregistrer(client)
    _refus(client, auth.assertion(challenge(client), origine="https://n8n.veilix.fr"), "PASSKEY_ORIGIN")


def test_rp_id_different_refuse(client):
    _, auth, _ = enregistrer(client)
    _refus(client, auth.assertion(challenge(client), rp_id="veilix.test"), "PASSKEY_RP_ID")


def test_challenge_rejoue_refuse(client):
    _, auth, _ = enregistrer(client)
    assertion = auth.assertion(challenge(client))
    assert client.post("/recovery/unlock", json=assertion).status_code == 200
    _refus(client, assertion, "PASSKEY_CHALLENGE")


def test_challenge_inconnu_refuse(client):
    _, auth, _ = enregistrer(client)
    _refus(client, auth.assertion(b64(secrets.token_bytes(32))), "PASSKEY_CHALLENGE")


def test_challenge_expire_refuse(client, db):
    _, auth, _ = enregistrer(client)
    valeur = challenge(client)
    passe = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1)
    db.query(WebauthnChallenge).update({WebauthnChallenge.expires_at: passe})
    db.commit()
    _refus(client, auth.assertion(valeur), "PASSKEY_CHALLENGE")


def test_signature_d_une_autre_cle_refusee(client):
    _, auth, _ = enregistrer(client)
    _refus(client, auth.assertion(challenge(client), signataire=Authentificateur("ec")), "PASSKEY_SIGNATURE")


def test_signature_alteree_refusee(client):
    _, auth, _ = enregistrer(client, "ed25519")
    assertion = auth.assertion(challenge(client))
    brute = bytearray(base64.urlsafe_b64decode(assertion["signature"] + "=="))
    brute[0] ^= 0xFF
    assertion["signature"] = b64(bytes(brute))
    _refus(client, assertion, "PASSKEY_SIGNATURE")


def test_presence_de_l_utilisateur_exigee(client):
    _, auth, _ = enregistrer(client)
    _refus(client, auth.assertion(challenge(client), drapeaux=UV), "PASSKEY_USER_PRESENCE")


def test_verification_de_l_utilisateur_exigee(client):
    _, auth, _ = enregistrer(client)
    _refus(client, auth.assertion(challenge(client), drapeaux=UP), "PASSKEY_USER_VERIFICATION")


def test_type_de_ceremonie_controle(client):
    _, auth, _ = enregistrer(client)
    _refus(client, auth.assertion(challenge(client), sorte="webauthn.create"), "PASSKEY_TYPE")


def test_challenge_consomme_meme_en_cas_d_echec(client):
    _, auth, _ = enregistrer(client)
    valeur = challenge(client)
    _refus(client, auth.assertion(valeur, origine="https://n8n.veilix.fr"), "PASSKEY_ORIGIN")
    _refus(client, auth.assertion(valeur), "PASSKEY_CHALLENGE")


def test_compteur_de_signature_croissant(client, db):
    _, auth, _ = enregistrer(client)
    assert client.post("/recovery/unlock", json=auth.assertion(challenge(client), compteur=5)).status_code == 200
    assert db.query(RecoveryMethod).one().sign_count == 5
    _refus(client, auth.assertion(challenge(client), compteur=5), "PASSKEY_COUNTER")
    _refus(client, auth.assertion(challenge(client), compteur=3), "PASSKEY_COUNTER")
    assert client.post("/recovery/unlock", json=auth.assertion(challenge(client), compteur=6)).status_code == 200


def test_compteur_nul_des_passkeys_synchronisees_accepte(client):
    _, auth, _ = enregistrer(client)
    for _ in range(2):
        assert client.post("/recovery/unlock", json=auth.assertion(challenge(client), compteur=0)).status_code == 200


def test_compteur_revenu_a_zero_accepte_sans_effacer_le_maximum(client, db):
    _, auth, _ = enregistrer(client)
    assert client.post("/recovery/unlock", json=auth.assertion(challenge(client), compteur=5)).status_code == 200
    assert client.post("/recovery/unlock", json=auth.assertion(challenge(client), compteur=0)).status_code == 200
    assert db.query(RecoveryMethod).one().sign_count == 5
    _refus(client, auth.assertion(challenge(client), compteur=4), "PASSKEY_COUNTER")


def test_echec_sans_trace_d_utilisation(client):
    cle, auth, _ = enregistrer(client)
    _refus(client, auth.assertion(challenge(client), signataire=Authentificateur("ec")), "PASSKEY_SIGNATURE")
    assert client.get("/recovery", headers=entetes(cle)).json()[0]["last_used_at"] is None


def test_le_fichier_de_recuperation_ne_demande_pas_d_assertion(client):
    cle = inscrire(client)
    corps = {"kind": "file", "lookup_id": secrets.token_urlsafe(24), "sealed_secret": "vrk1:" + secrets.token_urlsafe(80)}
    client.post("/recovery", headers=entetes(cle), json=corps)
    assert client.post("/recovery/unlock", json={"lookup_id": corps["lookup_id"]}).status_code == 200


def test_nouvelle_passkey_sans_cle_publique_refusee(client):
    cle = inscrire(client)
    corps = Authentificateur().moyen()
    del corps["public_key"], corps["public_key_alg"]
    reponse = client.post("/recovery", headers=entetes(cle), json=corps)
    assert reponse.status_code == 422
    assert reponse.json()["detail"] == "PASSKEY_PUBLIC_KEY_REQUIRED"


@pytest.mark.parametrize("alg", [-35, -36, -37, -65535, 1])
def test_algorithme_non_pris_en_charge_refuse(client, alg):
    cle = inscrire(client)
    corps = Authentificateur().moyen()
    corps["public_key_alg"] = alg
    reponse = client.post("/recovery", headers=entetes(cle), json=corps)
    assert reponse.status_code == 422
    assert reponse.json()["detail"] == "PASSKEY_ALGORITHM"


def test_cle_publique_incoherente_avec_l_algorithme_refusee(client):
    cle = inscrire(client)
    corps = Authentificateur("ed25519").moyen()
    corps["public_key_alg"] = -7
    assert client.post("/recovery", headers=entetes(cle), json=corps).json()["detail"] == "PASSKEY_PUBLIC_KEY"
    corps = Authentificateur().moyen()
    corps["public_key"] = b64(b"pas une cle")
    assert client.post("/recovery", headers=entetes(cle), json=corps).json()["detail"] == "PASSKEY_PUBLIC_KEY"
    courbe = ec.generate_private_key(ec.SECP384R1()).public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    corps = Authentificateur().moyen()
    corps["public_key"] = b64(courbe)
    assert client.post("/recovery", headers=entetes(cle), json=corps).json()["detail"] == "PASSKEY_PUBLIC_KEY"


def test_cle_rsa_trop_courte_refusee(client):
    cle = inscrire(client)
    corps = Authentificateur().moyen()
    courte = rsa.generate_private_key(public_exponent=65537, key_size=1024).public_key()
    corps["public_key"] = b64(courte.public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo))
    corps["public_key_alg"] = -257
    assert client.post("/recovery", headers=entetes(cle), json=corps).json()["detail"] == "PASSKEY_PUBLIC_KEY"


def test_cle_publique_reservee_aux_passkeys(client):
    cle = inscrire(client)
    corps = Authentificateur().moyen()
    corps["kind"] = "file"
    assert client.post("/recovery", headers=entetes(cle), json=corps).status_code == 422


def test_passkey_enregistree_des_l_inscription(client):
    auth = Authentificateur("ed25519")
    corps = auth.moyen()
    reponse = client.post("/key/register", json={**corps_d_inscription(nouvelle_cle(), code_d_acces()), "recovery": corps})
    assert reponse.status_code == 200, reponse.text
    assert reponse.json()["recovery_saved"] is True
    assert client.post("/recovery/unlock", json=auth.assertion(challenge(client))).json()["sealed_secret"] == corps["sealed_secret"]


def _compte_existe(client, cle) -> bool:
    return client.post("/key/verify", json={"key_id": cle}).json()["exists"]


def test_inscription_avec_passkey_sans_cle_publique_refusee_sans_creer_le_compte(client):
    corps = Authentificateur().moyen()
    del corps["public_key"], corps["public_key_alg"]
    cle, code = nouvelle_cle(), code_d_acces()
    reponse = client.post("/key/register", json={**corps_d_inscription(cle, code), "recovery": corps})
    assert reponse.status_code == 422
    assert reponse.json()["detail"] == "PASSKEY_PUBLIC_KEY_REQUIRED"
    assert not _compte_existe(client, cle)
    assert client.post("/key/register", json=corps_d_inscription(cle, code)).status_code == 200


def test_inscription_avec_une_cle_publique_illisible_refusee_sans_creer_le_compte(client):
    corps = Authentificateur().moyen()
    corps["public_key"] = b64(b"pas une cle")
    cle = nouvelle_cle()
    reponse = client.post("/key/register", json={**corps_d_inscription(cle, code_d_acces()), "recovery": corps})
    assert reponse.status_code == 422
    assert not _compte_existe(client, cle)


def test_les_passkeys_existantes_sans_cle_publique_sont_signalees_a_renouveler(client, db):
    cle, auth, _ = enregistrer(client)
    ancienne = RecoveryMethod(key_id=db.query(RecoveryMethod).one().key_id, kind="passkey", lookup_hash=hashlib.sha256(b"x").hexdigest(), sealed_secret="vrk1:" + "a" * 60)
    db.add(ancienne)
    db.commit()
    liste = {m["id"]: m for m in client.get("/recovery", headers=entetes(cle)).json()}
    assert liste[ancienne.id]["needs_renewal"] is True
    assert [m["needs_renewal"] for i, m in liste.items() if i != ancienne.id] == [False]
    assert liste[ancienne.id]["renewal_deadline"] == "2027-01-31T23:00:00"
    assert [m["renewal_deadline"] for i, m in liste.items() if i != ancienne.id] == [None]


def test_challenge_limite_en_debit(client):
    codes = [client.post("/recovery/challenge").status_code for _ in range(61)]
    assert codes[:60] == [200] * 60
    assert codes[60] == 429


def test_la_configuration_derive_l_origine_et_le_rp_id_du_site():
    from app.core import config

    assert config.WEBAUTHN_ORIGIN == ORIGINE
    assert config.WEBAUTHN_RP_ID == RP_ID


def _ancienne_passkey(client, db) -> str:
    from app.core.keys import stored_key_id
    from app.models.key import Key
    from app.services.recovery_service import lookup_hash

    cle = inscrire(client)
    identifiant = b64(secrets.token_bytes(32))
    proprietaire = db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()
    db.add(RecoveryMethod(key_id=proprietaire.id, kind="passkey", lookup_hash=lookup_hash(identifiant), sealed_secret="vrk1:" + "b" * 60))
    db.commit()
    return identifiant


def test_les_anciennes_passkeys_sans_cle_publique_restent_utilisables_avant_la_date_limite(client, db, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "PASSKEY_LEGACY_ACCEPTED_UNTIL", datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=1))
    reponse = client.post("/recovery/unlock", json={"lookup_id": _ancienne_passkey(client, db)})
    assert reponse.status_code == 200
    assert reponse.json()["sealed_secret"] == "vrk1:" + "b" * 60


def test_les_anciennes_passkeys_sans_cle_publique_refusees_apres_la_date_limite(client, db, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "PASSKEY_LEGACY_ACCEPTED_UNTIL", datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1))
    reponse = client.post("/recovery/unlock", json={"lookup_id": _ancienne_passkey(client, db)})
    assert reponse.status_code == 410
    assert reponse.json()["detail"] == "PASSKEY_RENEWAL_EXPIRED"
    assert "vrk1:" not in reponse.text


def test_les_anciennes_passkeys_sans_date_limite_sont_refusees(client, db, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "PASSKEY_LEGACY_ACCEPTED_UNTIL", None)
    reponse = client.post("/recovery/unlock", json={"lookup_id": _ancienne_passkey(client, db)})
    assert reponse.status_code == 410
    assert "vrk1:" not in reponse.text


def test_la_date_limite_des_anciennes_passkeys_est_le_lancement():
    from app.core import config

    assert config.PASSKEY_LEGACY_ACCEPTED_UNTIL == datetime(2027, 1, 31, 23, 0)


def test_inscription_avec_une_passkey_et_le_fichier_deja_telecharge(client):
    auth = Authentificateur()
    passkey = auth.moyen()
    fichier = {"kind": "file", "lookup_id": secrets.token_urlsafe(24), "sealed_secret": "vrk1:" + secrets.token_urlsafe(80)}
    cle = nouvelle_cle()
    reponse = client.post("/key/register", json={**corps_d_inscription(cle, code_d_acces()), "recovery": passkey, "additional_recovery": fichier})
    assert reponse.status_code == 200, reponse.text
    assert reponse.json()["recovery_saved"] is True
    assert sorted(m["kind"] for m in client.get("/recovery", headers=entetes(cle)).json()) == ["file", "passkey"]
    assert client.post("/recovery/unlock", json={"lookup_id": fichier["lookup_id"]}).json()["sealed_secret"] == fichier["sealed_secret"]
    assert client.post("/recovery/unlock", json=auth.assertion(challenge(client))).json()["sealed_secret"] == passkey["sealed_secret"]


def test_inscription_avec_deux_fois_le_meme_moyen_refusee_sans_creer_le_compte(client):
    fichier = {"kind": "file", "lookup_id": secrets.token_urlsafe(24), "sealed_secret": "vrk1:" + secrets.token_urlsafe(80)}
    cle = nouvelle_cle()
    reponse = client.post("/key/register", json={**corps_d_inscription(cle, code_d_acces()), "recovery": fichier, "additional_recovery": fichier})
    assert reponse.status_code == 422
    assert reponse.json()["detail"] == "RECOVERY_EXISTS"
    assert not _compte_existe(client, cle)


def test_inscription_avec_un_moyen_deja_pris_refusee_sans_creer_le_compte(client):
    fichier = {"kind": "file", "lookup_id": secrets.token_urlsafe(24), "sealed_secret": "vrk1:" + secrets.token_urlsafe(80)}
    premiere = client.post("/key/register", json={**corps_d_inscription(nouvelle_cle(), code_d_acces()), "recovery": fichier})
    assert premiere.json()["recovery_saved"] is True
    cle = nouvelle_cle()
    reponse = client.post("/key/register", json={**corps_d_inscription(cle, code_d_acces()), "recovery": fichier})
    assert reponse.status_code == 422
    assert reponse.json()["detail"] == "RECOVERY_EXISTS"
    assert not _compte_existe(client, cle)


@pytest.mark.parametrize("options", [{"cross_origin": True}, {"origine": "https://app.veilix.test\ud800"}, {"sorte": "\udfff"}], ids=["autre origine", "origine illisible", "type illisible"])
def test_donnees_client_refusees_sans_erreur_interne(client, options):
    _, auth = enregistrer(client)[:2]
    reponse = client.post("/recovery/unlock", json=auth.assertion(challenge(client), **options))
    assert reponse.status_code == 401, reponse.text
