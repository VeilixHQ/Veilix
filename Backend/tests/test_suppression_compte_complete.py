from datetime import datetime, timezone

from sqlalchemy import text

from tests.conftest import entetes, inscrire
from tests.outils_stalwart import RESULTATS_NEUTRES, RESULTATS_OK, avis_de_non_remise, creer_alias, livraison, livrer, message_brut
from tests.test_domaines_personnalises import dns
from tests.test_domaines_stalwart import domaine_verifie, domaines
from tests.test_recuperation import moyen
from tests.test_stalwart import ACCEPTE, client_stalwart, smtp, stalwart

DESTINATION = "camille.titulaire@example.com"
SECONDE_BOITE = "camille.seconde@example.com"
CONTACT = "camille.contact@example.com"
CORRESPONDANT = "Odile Banque <odile.conseillere@exemple.org>"
ADRESSE_CORRESPONDANT = "odile.conseillere@exemple.org"
DOMAINE = "camille-boutique.fr"
TABLES_GLOBALES = {"alembic_version", "service_keys", "acquisition_daily"}
PORTEES_SANS_COMPTE = {"register", "confirm", "delete-account", "verify", "me", "check-code", "recovery-add", "dest-confirm", "direct-send", "direct-first", "direct-burst", "direct-send-box", "direct-first-box", "register-first", "register-again", "register-block", "register-global"}


COMPTEURS_COMMUNS = {
    "beta-signup-day", "beta-signup-global", "interest-signup-day", "interest-signup-global", "launch-signup-day", "launch-signup-global", "register-first", "register-again", "register-block", "register-global",
    "dest-confirm", "direct-burst", "direct-first", "direct-first-box", "direct-send", "direct-send-box", "direct-service", "direct-signed", "direct-signed-burst", "direct-signed-first",
    "inbound-attempt", "role-client", "role-mailbox", "role-network", "refund-refused", "stripe-kept-cards", "stripe-unknown-price", "stripe-unlinked", "stripe-wrong-mode", "withdraw-all", "withdraw-email", "withdraw-receipts",
    "cancel-all", "cancel-email", "cancel-unknown", "refund-flagged", "refund-watch", "collection-watch",
    "contract-mailbox", "ended-watch", "opening-blocked", "registrations-busy", "withdrawn-mailbox",
}


def _tables(conn):
    return [ligne[0] for ligne in conn.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1"))]


def _contenu():
    from app.db.session import engine

    with engine.connect() as conn:
        return {table: [dict(ligne._mapping) for ligne in conn.execute(text(f'SELECT * FROM "{table}"'))] for table in _tables(conn)}


def _parcours(client, faux, smtp, db, dns_zone):
    from app.models.beta import BetaFeedback
    from app.models.reply_complaint import ReplyComplaint

    cle = inscrire(client, contact_email=CONTACT, plan="pack")
    alias = creer_alias(client, faux, destination=DESTINATION, cle=cle)
    assert client.post("/destinations", headers=entetes(cle), json={"email": SECONDE_BOITE}).status_code == 200
    assert client.post(f"/alias/{alias['id']}/blocked-senders", headers=entetes(cle), json={"sender": "promo@marque.fr"}).status_code == 200
    assert client.post("/recovery", headers=entetes(cle), json=moyen()).status_code == 201
    assert client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).status_code == 200
    assert client.patch("/preferences", headers=entetes(cle), json={"weekly_digest": True}).status_code == 200
    faux.vider()

    brut = message_brut(alias["alias_email"], expediteur=CORRESPONDANT, message_id="<message-compte@exemple.org>")
    resultats = RESULTATS_OK.replace("jean.dupont", "odile.conseillere")
    assert livrer(smtp, livraison(alias["alias_email"], brut, resultats=resultats)).code == ACCEPTE
    [transfert] = faux.remises
    adresse_de_reponse = str(transfert.message["Reply-To"])
    faux.vider()

    verdicts = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "camille.titulaire")
    reponse = message_brut(adresse_de_reponse, expediteur=DESTINATION, sujet="Re: facture", message_id="<reponse-compte@example.com>")
    assert livrer(smtp, livraison(adresse_de_reponse, reponse, resultats=verdicts)).code == ACCEPTE
    assert faux.envoyes_a(ADRESSE_CORRESPONDANT)
    faux.vider()

    dsn = avis_de_non_remise(transfert.expediteur, DESTINATION, transfert.message["From"], statut="4.2.2")
    assert livrer(smtp, livraison(transfert.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE

    domaine = domaine_verifie(client, cle, dns_zone, nom=DOMAINE)
    assert client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": DESTINATION}).status_code == 200
    adresse_catch_all = f"contact@{DOMAINE}"
    brut = message_brut(adresse_catch_all, expediteur=CORRESPONDANT, message_id="<catch-all-compte@exemple.org>")
    assert livrer(smtp, livraison(adresse_catch_all, brut, resultats=resultats)).code == ACCEPTE
    [cree] = [item for item in client.get("/alias", headers=entetes(cle)).json() if item["alias_email"] == adresse_catch_all]
    assert client.delete(f"/alias/{cree['id']}", headers=entetes(cle)).status_code == 200

    key_id = db.execute(text("SELECT id FROM keys")).scalar_one()
    db.add(BetaFeedback(key_id=key_id, submitted_at=datetime.now(timezone.utc).replace(tzinfo=None), is_final=False, answers="{}"))
    db.add(ReplyComplaint(key_id=key_id, correspondent_hmac="c" * 64))
    db.commit()
    return cle, alias, adresse_de_reponse


def _restes(contenu, initial):
    nouvelles = {table: [ligne for ligne in lignes if ligne not in initial.get(table, [])] for table, lignes in contenu.items()}
    return {table: lignes for table, lignes in nouvelles.items() if lignes and table not in TABLES_GLOBALES}


def test_suppression_du_compte_ne_laisse_aucune_ligne(client_stalwart, stalwart, smtp, domaines, dns, db):
    from app.core import rate_limit
    from app.core.keys import stored_key_id
    from app.db.base import Base
    import app.models

    initial = _contenu()
    cle, alias, adresse_de_reponse = _parcours(client_stalwart, stalwart, smtp, db, dns)
    avant = _contenu()
    for table in ("keys", "aliases", "reply_routes", "alias_senders", "relay_copies", "inbound_messages", "rate_limits", "blocked_senders",
                  "recovery_methods", "api_tokens", "custom_domains", "deleted_aliases", "destination_verifications", "access_codes",
                  "beta_feedback", "reply_complaints"):
        assert avant[table], table
    db.close()

    assert client_stalwart.delete("/key/me", headers=entetes(cle)).status_code == 204
    apres = _contenu()

    assert set(Base.metadata.tables) <= set(apres), set(Base.metadata.tables) - set(apres)
    restes = _restes(apres, initial)
    compteurs = restes.pop("rate_limits", [])
    assert restes == {}, {table: len(lignes) for table, lignes in restes.items()}
    portees = {ligne["bucket"].split(":")[0] for ligne in compteurs}
    assert not portees & {*rate_limit.ACCOUNT_SCOPES, *rate_limit.ADDRESS_SCOPES}, portees
    assert portees <= PORTEES_SANS_COMPTE, portees
    assert all(ligne["owner_hash"] is None for ligne in compteurs)

    reperes = [alias["alias_email"], DESTINATION, SECONDE_BOITE, CONTACT, ADRESSE_CORRESPONDANT, DOMAINE, stored_key_id(cle), adresse_de_reponse.split("@")[0]]
    for table, lignes in apres.items():
        for ligne in lignes:
            for valeur in ligne.values():
                assert not any(repere in str(valeur) for repere in reperes), (table, ligne)


def test_suppression_d_un_alias_efface_ses_traces(client_stalwart, stalwart, smtp, db):
    from app.core.owners import address_owner

    cle = inscrire(client_stalwart, contact_email=CONTACT)
    alias = creer_alias(client_stalwart, stalwart, destination=DESTINATION, cle=cle)
    brut = message_brut(alias["alias_email"], expediteur=CORRESPONDANT)
    assert livrer(smtp, livraison(alias["alias_email"], brut, resultats=RESULTATS_OK.replace("jean.dupont", "odile.conseillere"))).code == ACCEPTE
    avant = _contenu()
    assert avant["relay_copies"] and avant["inbound_messages"]
    assert any(ligne["bucket"].startswith("fwd-alias-hour:") for ligne in avant["rate_limits"])
    assert client_stalwart.delete(f"/alias/{alias['id']}", headers=entetes(cle)).status_code == 200
    apres = _contenu()
    assert apres["relay_copies"] == [] and apres["inbound_messages"] == []
    assert not any(ligne["bucket"].startswith(("fwd-alias-hour:", "fwd-sender-hour:")) for ligne in apres["rate_limits"])
    assert address_owner(alias["alias_email"]) not in {ligne["owner_hash"] for ligne in apres["rate_limits"]}


def test_les_compteurs_d_envoi_direct_partent_avec_l_alias(client_stalwart, stalwart, smtp):
    cle = inscrire(client_stalwart, plan="pro")
    alias = creer_alias(client_stalwart, stalwart, destination="camille@outlook.fr", cle=cle)
    brut = message_brut(alias["alias_email"], expediteur=CORRESPONDANT)
    assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    assert any(ligne["bucket"].startswith("direct-first-origin:") for ligne in _contenu()["rate_limits"])
    assert client_stalwart.delete(f"/alias/{alias['id']}", headers=entetes(cle)).status_code == 200
    assert not any(ligne["bucket"].startswith(("direct-first-origin:", "direct-send-origin:")) for ligne in _contenu()["rate_limits"])


def test_chaque_compteur_est_rattache_ou_declare():
    import re
    from pathlib import Path

    from app.core import rate_limit

    sources = "\n".join(chemin.read_text() for chemin in (Path(__file__).parent.parent / "app").rglob("*.py"))
    portees = set(re.findall(r"(?:rate_limit\.(?:hit|allow|reserve|record|count|reserve_or_refuse)|ip_limit)\(\s*\"([a-z-]+)\"", sources))
    portees |= set(re.findall(r"^[A-Z_]*SCOPE = \"([a-z-]+)\"", sources, re.M))
    rattachees = {*rate_limit.ACCOUNT_SCOPES, *rate_limit.ADDRESS_SCOPES}
    par_adresse_ip = set(re.findall(r"ip_limit\(\s*\"([a-z-]+)\"", sources))
    assert portees - rattachees - par_adresse_ip == COMPTEURS_COMMUNS
    assert all(len(rate_limit._bucket(portee, "x")) <= 64 for portee in portees)


def test_les_compteurs_du_domaine_partent_avec_lui(client_stalwart, domaines, dns, db):
    from app.core import rate_limit

    cle = inscrire(client_stalwart, plan="pack")
    domaine = domaine_verifie(client_stalwart, cle, dns, nom=DOMAINE)
    rate_limit.record("catch-all-domain-day", str(domaine["id"]), 3600)
    assert client_stalwart.delete(f"/domains/{domaine['id']}", headers=entetes(cle)).status_code == 200
    portees = {ligne["bucket"].split(":")[0] for ligne in _contenu()["rate_limits"]}
    assert "catch-all-domain-day" not in portees
