import base64
import hashlib
import re

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

from app.core import config
from app.models.alias import Alias
from app.services import dkim_service, domain_service, reply_service, stalwart_service
from tests.conftest import entetes, inscrire
from tests.outils_stalwart import AUTHSERV_ID, DOMAINE_ALIAS, RESULTATS_NEUTRES, RESULTATS_OK, SECRET_RECEPTION, avis_de_non_remise, creer_alias, livraison, livrer, message_brut
from tests.test_domaines_personnalises import dns
from tests.test_stalwart import client_stalwart, sante, smtp, stalwart

MX = "mx.veilix-tests.fr"
CROCHET = "/email/inbound/stalwart/rcpt"


@pytest.fixture
def domaines(stalwart, monkeypatch):
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_ENABLED", True)
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_MX_HOST", MX)
    return stalwart


def authentification(secret=SECRET_RECEPTION, utilisateur="stalwart"):
    return {"Authorization": "Basic " + base64.b64encode(f"{utilisateur}:{secret}".encode()).decode()}


def demander(client, adresse, **options):
    corps = {"context": {"stage": "rcpt"}, "envelope": {"from": {"address": "jean@exemple.org"}, "to": [{"address": "autre@exemple.org"}, {"address": adresse}]}}
    return client.post(CROCHET, headers=options.get("entetes", authentification()), json=corps)


def publier(dns, domaine):
    for enregistrement in domaine["records"]:
        if enregistrement["type"] == "TXT":
            dns[(enregistrement["name"], "TXT")] = [enregistrement["value"]]
    dns[(domaine["domain"], "MX")] = [MX]


def domaine_verifie(client, cle, dns, nom="boutique.fr"):
    domaine = client.post("/domains", headers=entetes(cle), json={"domain": nom}).json()
    publier(dns, domaine)
    reponse = client.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle)).json()
    assert reponse["verified"] is True, reponse
    return reponse


def verifier_dkim(brut: bytes, cle_publique: str) -> dict:
    champs, corps = dkim_service._split(brut)
    signature = next(champ for champ in champs if champ.lower().startswith(b"dkim-signature:"))
    valeur = b"".join(signature.split(b":", 1)[1].split()).decode()
    etiquettes = dict(partie.split("=", 1) for partie in valeur.split(";") if partie)
    assert etiquettes["bh"] == base64.b64encode(hashlib.sha256(dkim_service._canonical_body(corps)).digest()).decode()
    par_nom: dict[str, list[bytes]] = {}
    for champ in champs:
        if champ is not signature:
            par_nom.setdefault(champ.split(b":", 1)[0].strip().lower().decode(), []).append(champ)
    signes = b""
    for nom in etiquettes["h"].split(":"):
        if par_nom.get(nom):
            signes += dkim_service._canonical_header(par_nom[nom].pop()) + b"\r\n"
    sans_b = re.sub(rb"b=[^;]*$", b"b=", dkim_service._canonical_header(signature))
    cle = serialization.load_der_public_key(base64.b64decode(cle_publique))
    cle.verify(base64.b64decode(etiquettes["b"]), signes + sans_b, padding.PKCS1v15(), hashes.SHA256())
    return etiquettes


def test_signature_dkim_verifiable_et_sensible_aux_modifications():
    privee, publique = dkim_service.generate_key()
    signataire = dkim_service.Signer("boutique.fr", "veilix", privee)
    signe = dkim_service.sign(b"From: a@boutique.fr\nSubject: Bonjour\n\nligne  1 \nligne 2\n\n", signataire)
    etiquettes = verifier_dkim(signe, publique)
    assert etiquettes["d"] == "boutique.fr" and etiquettes["s"] == "veilix"
    assert etiquettes["h"].split(":").count("from") == 2
    with pytest.raises(Exception):
        verifier_dkim(signe.replace(b"Bonjour", b"Bonsoir"), publique)
    with pytest.raises(AssertionError):
        verifier_dkim(signe.replace(b"ligne 2", b"ligne 3"), publique)


def test_cle_publiee_reconnue_meme_decoupee():
    _, publique = dkim_service.generate_key()
    assert dkim_service.published_key([f"v=DKIM1; k=rsa; p={publique[:50]} {publique[50:]}"]) == publique
    assert dkim_service.published_key(["v=spf1 -all"]) is None


def test_enregistrements_stalwart_mx_et_dkim(client_stalwart, domaines, dns, db):
    cle = inscrire(client_stalwart, plan="pack")
    domaine = client_stalwart.post("/domains", headers=entetes(cle), json={"domain": "boutique.fr"}).json()
    enregistrements = {(r["type"], r["purpose"]): r for r in domaine["records"]}
    assert set(enregistrements) == {("TXT", "ownership"), ("MX", "receiving"), ("TXT", "sending")}
    assert enregistrements[("MX", "receiving")]["value"] == MX
    assert enregistrements[("TXT", "sending")]["name"] == "veilix._domainkey.boutique.fr"
    assert enregistrements[("TXT", "sending")]["value"].startswith("v=DKIM1; k=rsa; p=")
    stocke = db.query(domain_service.CustomDomain).filter_by(domain="boutique.fr").one()
    assert "PRIVATE KEY" not in (stocke.dkim_private_key or "")


def test_verification_exige_la_cle_dkim(client_stalwart, domaines, dns):
    cle = inscrire(client_stalwart, plan="pack")
    domaine = client_stalwart.post("/domains", headers=entetes(cle), json={"domain": "boutique.fr"}).json()
    publier(dns, domaine)
    del dns[("veilix._domainkey.boutique.fr", "TXT")]
    echec = client_stalwart.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle)).json()
    assert echec["verified"] is False and echec["sending"] is False and echec["receiving"] is True
    publier(dns, domaine)
    assert client_stalwart.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle)).json()["verified"] is True


def test_crochet_exige_l_authentification(client_stalwart, domaines):
    assert demander(client_stalwart, f"x@{DOMAINE_ALIAS}", entetes={}).status_code == 404
    assert demander(client_stalwart, f"x@{DOMAINE_ALIAS}", entetes=authentification("mauvais")).status_code == 404
    assert demander(client_stalwart, f"x@{DOMAINE_ALIAS}", entetes=authentification(utilisateur="autre")).status_code == 404


def test_crochet_refuse_le_relais_vers_un_domaine_etranger(client_stalwart, domaines):
    reponse = demander(client_stalwart, "victime@gmail.com").json()
    assert reponse["action"] == "reject"
    assert reponse["response"]["status"] == 550 and reponse["response"]["enhanced_status"] == "5.7.1"
    assert reponse["response"]["message"].isascii()


def test_crochet_sur_le_domaine_d_alias(client_stalwart, domaines):
    alias = creer_alias(client_stalwart, domaines)
    assert demander(client_stalwart, alias["alias_email"].upper()).json() == {"action": "accept"}
    inconnu = demander(client_stalwart, f"personne@{DOMAINE_ALIAS}").json()
    assert inconnu["action"] == "reject" and inconnu["response"]["enhanced_status"] == "5.1.1"
    for adresse in (f"reply+{'a' * 32}@{reply_service.REPLY_DOMAIN}", f"bounces+abc@{DOMAINE_ALIAS}", f"direct+abc@{DOMAINE_ALIAS}"):
        assert demander(client_stalwart, adresse).json() == {"action": "accept"}, adresse


def test_adresses_de_service_transferees_ou_refusees_clairement(client_stalwart, domaines, monkeypatch):
    refus = demander(client_stalwart, f"abuse@{DOMAINE_ALIAS}").json()["response"]
    assert refus["status"] == 550 and "support@veilix.fr" in refus["message"]
    monkeypatch.setattr(config, "ROLE_MAILBOX", "postmaster@mx.veilix-tests.fr")
    for local in ("abuse", "postmaster"):
        assert demander(client_stalwart, f"{local}@{DOMAINE_ALIAS}").json() == {"action": "accept"}


def _demander_depuis(client, local, ip):
    corps = {"context": {"stage": "rcpt", "client": {"ip": ip, "port": 4242}}, "envelope": {"to": [{"address": f"{local}@{DOMAINE_ALIAS}"}]}}
    reponse = client.post(CROCHET, headers=authentification(), json=corps).json()
    return 250 if reponse["action"] == "accept" else reponse["response"]["status"]


def test_les_adresses_de_service_refusent_au_lieu_de_remplir_la_file(client_stalwart, monkeypatch):
    monkeypatch.setattr(config, "ROLE_MAILBOX", "postmaster@mx.veilix-tests.fr")
    assert [_demander_depuis(client_stalwart, "abuse", "198.51.100.1") for _ in range(12)] == [250] * 10 + [452] * 2
    assert _demander_depuis(client_stalwart, "abuse", "::ffff:198.51.100.1") == 452
    assert _demander_depuis(client_stalwart, "abuse", "198.51.100.2") == 250
    assert [_demander_depuis(client_stalwart, "abuse", f"2001:db8::{numero}") for numero in range(1, 12)] == [250] * 10 + [452]
    acceptes = sum(_demander_depuis(client_stalwart, "abuse", f"203.0.113.{numero}") == 250 for numero in range(60))
    assert acceptes == 50 - 21
    assert _demander_depuis(client_stalwart, "postmaster", "198.51.100.9") == 250


def test_reseau_ipv6_large_ne_fait_pas_taire_les_adresses_de_service(client_stalwart, monkeypatch):
    monkeypatch.setattr(config, "ROLE_MAILBOX", "postmaster@mx.veilix-tests.fr")
    codes = [_demander_depuis(client_stalwart, "abuse", f"2001:db8:1:{reseau:x}::{numero}") for reseau in range(6) for numero in range(1, 11)]
    assert codes == [250] * 20 + [452] * 40
    assert _demander_depuis(client_stalwart, "abuse", "2001:db8:2::1") == 250
    acceptes = sum(_demander_depuis(client_stalwart, "abuse", f"203.0.113.{numero}") == 250 for numero in range(60))
    assert acceptes == 29


def test_crochet_sur_un_domaine_client(client_stalwart, domaines, dns):
    cle = inscrire(client_stalwart, plan="pack")
    alias = creer_alias(client_stalwart, domaines, cle=cle)
    domaine = domaine_verifie(client_stalwart, cle, dns)
    perso = client_stalwart.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"], "local_part": "contact"}).json()
    assert perso["alias_email"] == "contact@boutique.fr"
    assert demander(client_stalwart, "contact@boutique.fr").json() == {"action": "accept"}
    assert demander(client_stalwart, "inconnu@boutique.fr").json()["response"]["enhanced_status"] == "5.1.1"
    assert demander(client_stalwart, "x@non-verifie.fr").json()["response"]["enhanced_status"] == "5.7.1"
    client_stalwart.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": alias["destination_email"]})
    assert demander(client_stalwart, "inconnu@boutique.fr").json() == {"action": "accept"}


def test_crochet_refuse_les_domaines_clients_si_desactives(client_stalwart, domaines, dns, monkeypatch):
    cle = inscrire(client_stalwart, plan="pack")
    domaine = domaine_verifie(client_stalwart, cle, dns)
    client_stalwart.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"], "local_part": "contact"})
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_ENABLED", False)
    assert demander(client_stalwart, "contact@boutique.fr").json()["response"]["enhanced_status"] == "5.7.1"


def test_transfert_depuis_un_domaine_client_avec_adresse_de_reponse_dans_l_expediteur(client_stalwart, domaines, dns, smtp, db):
    cle = inscrire(client_stalwart, plan="pack")
    alias = creer_alias(client_stalwart, domaines, cle=cle)
    domaine = domaine_verifie(client_stalwart, cle, dns)
    client_stalwart.post("/alias", headers=entetes(cle), json={"destination_email": alias["destination_email"], "domain_id": domaine["id"], "local_part": "contact"})
    domaines.vider()
    reponse = livrer(smtp, livraison("contact@boutique.fr", message_brut("contact@boutique.fr"), resultats=RESULTATS_OK))
    assert reponse.code == 250
    remise = domaines.envoyes_a(alias["destination_email"])[-1]
    [adresse] = remise.message["From"].addresses
    assert adresse.addr_spec.startswith("reply+") and adresse.addr_spec.endswith(f"@{reply_service.REPLY_DOMAIN}")
    assert adresse.addr_spec == remise.message["Reply-To"]
    assert remise.expediteur.startswith("bounces+")
    assert "contact@boutique.fr" in remise.texte()


def test_transfert_depuis_un_domaine_client_signe_et_envoye_en_direct(client_stalwart, domaines, dns, smtp, db):
    cle = inscrire(client_stalwart, plan="pack")
    alias = creer_alias(client_stalwart, domaines, cle=cle)
    domaine = domaine_verifie(client_stalwart, cle, dns)
    client_stalwart.post("/alias", headers=entetes(cle), json={"destination_email": alias["destination_email"], "domain_id": domaine["id"], "local_part": "contact"})
    domaines.vider()
    reponse = livrer(smtp, livraison("contact@boutique.fr", message_brut("contact@boutique.fr"), resultats=RESULTATS_NEUTRES))
    assert reponse.code == 250
    remise = domaines.envoyes_a(alias["destination_email"])[-1]
    assert remise.expediteur.startswith("direct+") and remise.expediteur.endswith(f"@{DOMAINE_ALIAS}")
    assert stalwart_service.bounce_token(remise.expediteur)
    assert "contact@boutique.fr" in remise.message["From"]
    publique = next(r["value"] for r in domaine["records"] if r["purpose"] == "sending").split("p=")[1]
    assert verifier_dkim(remise.brut, publique)["d"] == "boutique.fr"


def test_refus_d_un_envoi_direct_signale_par_notre_serveur_pris_en_compte(client_stalwart, domaines, dns, smtp, db):
    cle = inscrire(client_stalwart, plan="pack")
    alias = creer_alias(client_stalwart, domaines, cle=cle)
    domaine = domaine_verifie(client_stalwart, cle, dns)
    client_stalwart.post("/alias", headers=entetes(cle), json={"destination_email": alias["destination_email"], "domain_id": domaine["id"], "local_part": "contact"})
    domaines.vider()
    livrer(smtp, livraison("contact@boutique.fr", message_brut("contact@boutique.fr"), resultats=RESULTATS_NEUTRES))
    remise = domaines.envoyes_a(alias["destination_email"])[-1]
    assert stalwart_service.direct_bounce(remise.expediteur)
    dsn = avis_de_non_remise(remise.expediteur, alias["destination_email"], remise.message["From"], statut="5.7.1", mta_rapporteur=AUTHSERV_ID)
    assert livrer(smtp, livraison(remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES)).code == 250
    db.expire_all()
    assert db.query(Alias).filter(Alias.alias_email == "contact@boutique.fr").one().undelivered_count == 1
    assert sante(db) is None
    dsn = avis_de_non_remise(remise.expediteur, alias["destination_email"], remise.message["From"], statut="4.2.2", mta_rapporteur=AUTHSERV_ID)
    assert livrer(smtp, livraison(remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES)).code == 250
    assert sante(db) is not None


def test_envoi_signe_refuse_si_l_expediteur_n_est_pas_du_domaine():
    privee, _ = dkim_service.generate_key()
    with pytest.raises(stalwart_service.SendRejected):
        stalwart_service._submit("intrus@ailleurs.fr", "dest@example.com", b"From: intrus@ailleurs.fr\r\n\r\nx\r\n", dkim_service.Signer("boutique.fr", "veilix", privee))


def test_envoi_refuse_avec_plusieurs_en_tetes_from():
    privee, _ = dkim_service.generate_key()
    mime = b"From: contact@boutique.fr\r\nFrom: intrus@ailleurs.fr\r\nTo: dest@example.com\r\n\r\nx\r\n"
    with pytest.raises(stalwart_service.SendRejected):
        stalwart_service.send_mime("dest@example.com", mime, dkim_service.Signer("boutique.fr", "veilix", privee))


def test_domaine_international_converti_selon_idna_2008():
    assert domain_service.normalize_domain("Straße.de") == "xn--strae-oqa.de"
    assert domain_service.normalize_domain("café.fr.") == "xn--caf-dma.fr"


def test_cle_dkim_retrouvee_parmi_plusieurs_enregistrements():
    assert dkim_service.published_keys(["v=spf1 -all", "v=DKIM1; k=rsa; p=AAA", "v=DKIM1; k=rsa; p=BBB"]) == ["AAA", "BBB"]
    assert dkim_service.published_keys(["v=DKIM1; k=rsa; h=sha1; p=CCC"]) == []
    assert dkim_service.published_keys(["v=DKIM1; k=rsa; h=sha1:sha256; p=DDD"]) == ["DDD"]


def test_zone_de_test_autorisee_hors_production(monkeypatch):
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_TEST_ZONE", "staging.veilix.fr")
    monkeypatch.setattr(config, "BRAND_DOMAIN", "veilix.fr")
    monkeypatch.setattr(config, "INTERNAL_DOMAINS", {"alias.staging.veilix.fr"})
    assert domain_service.is_internal_domain("essai.staging.veilix.fr") is False
    assert domain_service.is_internal_domain("alias.staging.veilix.fr") is True
    assert domain_service.is_internal_domain("contact.veilix.fr") is True


def test_quota_d_envoi_direct_compte_par_alias(monkeypatch):
    comptes = []
    monkeypatch.setattr(stalwart_service, "_direct_reservations", lambda origine, boite: comptes.append(origine) or [])
    monkeypatch.setattr(stalwart_service, "_deliver", lambda *args, **kwargs: None)
    monkeypatch.setattr(stalwart_service.relay_service, "prefers_direct", lambda destinataire: True)
    reponse = f"reply+{'a' * 32}@{reply_service.REPLY_DOMAIN}"
    stalwart_service._submit(reponse, "dest@example.com", f"From: {reponse}\r\n\r\nx\r\n".encode(), None, f"contact@{DOMAINE_ALIAS}")
    stalwart_service._submit(reponse, "dest@example.com", f"From: {reponse}\r\n\r\nx\r\n".encode(), None)
    assert comptes == [f"contact@{DOMAINE_ALIAS}", reponse]
