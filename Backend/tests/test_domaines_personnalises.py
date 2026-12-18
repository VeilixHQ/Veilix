from datetime import timedelta

import pytest
from fastapi import HTTPException

from app.core import config
from app.models.alias import Alias
from app.models.custom_domain import CustomDomain
from app.services import domain_service
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.test_reception_et_reponses import recevoir


@pytest.fixture
def dns(monkeypatch):
    zone: dict[tuple[str, str], list[str]] = {}
    monkeypatch.setattr(domain_service, "_resolve", lambda nom, type_: zone.get((nom, type_), []))
    return zone


@pytest.fixture
def mailgun_domaines(monkeypatch):
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_ENABLED", True)
    appels = []

    def repondre(methode, chemin, data=None):
        appels.append((methode, chemin, data))
        if methode == "POST":
            return {"sending_dns_records": [{"record_type": "TXT", "name": "k1._domainkey.exemple.fr", "value": "k=rsa; p=CLE"}]}
        return {}

    monkeypatch.setattr(domain_service, "_mailgun_request", repondre)
    return appels


def ajouter(client, cle, nom="exemple.fr"):
    return client.post("/domains", headers=entetes(cle), json={"domain": nom})


def publier(dns, domaine):
    dns[(f"_veilix.{domaine['domain']}", "TXT")] = [next(r["value"] for r in domaine["records"] if r["purpose"] == "ownership")]
    dns[(domaine["domain"], "MX")] = domain_service.mx_hosts()


def domaine_verifie(client, cle, dns, nom="exemple.fr"):
    domaine = ajouter(client, cle, nom).json()
    publier(dns, domaine)
    reponse = client.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle))
    assert reponse.json()["verified"] is True
    return reponse.json()


def destination_confirmee(client, cle, emails, adresse="alice@example.com"):
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": adresse}).json()
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    emails.clear()
    return alias


def test_domaines_reserves_au_pack(client, dns, mailgun_domaines):
    cle = inscrire(client, plan="pro")
    reponse = ajouter(client, cle)
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "PACK_REQUIRED"


def test_ajout_renvoie_les_enregistrements_dns(client, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    domaine = ajouter(client, cle, "Exemple.FR.").json()
    assert domaine["domain"] == "exemple.fr"
    assert domaine["verified"] is False
    types = {(r["type"], r["purpose"]) for r in domaine["records"]}
    assert types == {("TXT", "ownership"), ("MX", "receiving")}
    assert mailgun_domaines == []


def test_enregistrements_d_envoi_fournis_apres_verification(client, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    domaine = domaine_verifie(client, cle, dns)
    assert any(r["value"] == "k=rsa; p=CLE" and r["purpose"] == "sending" for r in domaine["records"])
    assert mailgun_domaines[0][:2] == ("POST", "/v4/domains")


def test_verification_exige_txt_et_mx(client, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    domaine = ajouter(client, cle).json()
    echec = client.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle)).json()
    assert echec["verified"] is False and echec["ownership"] is False
    publier(dns, domaine)
    succes = client.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle)).json()
    assert succes["verified"] is True and succes["receiving"] is True


@pytest.mark.parametrize("nom", ["alias.veilix-tests.fr", "x.mg.veilix-tests.fr", "veilix.fr", "contact.veilix.fr", "pas un domaine", "localhost", "-a.fr"])
def test_domaines_interdits(client, dns, mailgun_domaines, nom):
    cle = inscrire(client, plan="pack")
    assert ajouter(client, cle, nom).status_code == 400


def test_trois_domaines_maximum(client, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    for nom in ("a.fr", "b.fr", "c.fr"):
        assert ajouter(client, cle, nom).status_code == 200
    assert ajouter(client, cle, "d.fr").json()["detail"] == "DOMAIN_LIMIT"


def test_une_cle_ne_reclame_pas_deux_fois_le_meme_domaine(client, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    assert ajouter(client, cle).status_code == 200
    assert ajouter(client, cle).json()["detail"] == "DOMAIN_TAKEN"


def test_deux_cles_peuvent_reclamer_un_domaine_non_verifie(client, dns, mailgun_domaines):
    premiere = inscrire(client, plan="pack")
    seconde = inscrire(client, plan="pack")
    assert ajouter(client, premiere).status_code == 200
    assert ajouter(client, seconde).status_code == 200


def test_domaine_verifie_ailleurs_ne_peut_plus_etre_reclame(client, dns, mailgun_domaines):
    premiere = inscrire(client, plan="pack")
    domaine_verifie(client, premiere, dns)
    seconde = inscrire(client, plan="pack")
    reponse = ajouter(client, seconde)
    assert reponse.status_code == 409 and reponse.json()["detail"] == "DOMAIN_TAKEN"


def test_la_premiere_verification_l_emporte(client, dns, mailgun_domaines, db):
    premiere = inscrire(client, plan="pack")
    seconde = inscrire(client, plan="pack")
    domaine_a = ajouter(client, premiere).json()
    domaine_b = ajouter(client, seconde).json()
    jetons = [next(r["value"] for r in d["records"] if r["purpose"] == "ownership") for d in (domaine_a, domaine_b)]
    dns[("_veilix.exemple.fr", "TXT")] = jetons
    dns[("exemple.fr", "MX")] = domain_service.mx_hosts()
    assert client.post(f"/domains/{domaine_a['id']}/verify", headers=entetes(premiere)).json()["verified"] is True
    refus = client.post(f"/domains/{domaine_b['id']}/verify", headers=entetes(seconde))
    assert refus.status_code == 409 and refus.json()["detail"] == "DOMAIN_TAKEN"
    assert db.query(CustomDomain).filter(CustomDomain.id == domaine_b["id"]).one().verified_at is None
    assert [appel for appel in mailgun_domaines if appel[0] == "POST"] == [("POST", "/v4/domains", {"name": "exemple.fr", "spam_action": "tag"})]


def test_alias_personnalise_sur_domaine_verifie(client, emails, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    domaine = domaine_verifie(client, cle, dns)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"], "local_part": "Boutique"}).json()
    assert alias["alias_email"] == "boutique@exemple.fr"
    assert alias["domain_id"] == domaine["id"]
    doublon = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"], "local_part": "boutique"})
    assert doublon.status_code == 409


def test_alias_refuse_sur_domaine_non_verifie(client, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    domaine = ajouter(client, cle).json()
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"]})
    assert reponse.json()["detail"] == "DOMAIN_NOT_VERIFIED"


def test_destination_sur_domaine_client_refusee(client, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": "moi@exemple.fr"})
    assert reponse.status_code == 400


def test_catch_all_cree_l_alias_et_transfere(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    active = client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": "alice@example.com"})
    assert active.json()["catch_all"] is True
    reponse = recevoir(client, "nimporte.quoi@exemple.fr")
    assert reponse.json() == {"status": "forwarded"}
    assert emails[0]["to"] == "alice@example.com"
    assert emails[0]["_domain"] == "exemple.fr"
    cree = db.query(Alias).filter(Alias.alias_email == "nimporte.quoi@exemple.fr").one()
    assert cree.label == "catch-all" and cree.status == "active"


def test_sans_catch_all_adresse_inconnue_ignoree(client, emails, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine_verifie(client, cle, dns)
    assert recevoir(client, "inconnu@exemple.fr").json() == {"status": "ignored"}


def test_catch_all_exige_une_destination_connue(client, emails, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    domaine = domaine_verifie(client, cle, dns)
    reponse = client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": "jamais@vu.fr"})
    assert reponse.json()["detail"] == "CATCH_ALL_DESTINATION_UNKNOWN"


def test_suppression_refusee_si_alias_puis_acceptee(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    domaine = domaine_verifie(client, cle, dns)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"]}).json()
    assert client.delete(f"/domains/{domaine['id']}", headers=entetes(cle)).json()["detail"] == "DOMAIN_IN_USE"
    client.delete(f"/alias/{alias['id']}", headers=entetes(cle))
    assert client.delete(f"/domains/{domaine['id']}", headers=entetes(cle)).status_code == 200
    assert db.query(CustomDomain).count() == 0
    assert ("DELETE", "/v3/domains/exemple.fr", None) in mailgun_domaines


def test_domaine_d_un_autre_invisible(client, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    domaine = ajouter(client, cle).json()
    autre = inscrire(client, plan="pack")
    assert client.post(f"/domains/{domaine['id']}/verify", headers=entetes(autre)).status_code == 404
    assert client.get("/domains", headers=entetes(autre)).json() == []


def test_retour_au_plan_pro_coupe_domaines_et_catch_all(client, emails, dns, mailgun_domaines, db):
    from app.models.key import Key

    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": "alice@example.com"})
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"], "local_part": "boutique"}).json()
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    assert recevoir(client, alias["alias_email"]).json() == {"status": "ignored"}
    assert recevoir(client, "autre@exemple.fr").json() == {"status": "ignored"}
    assert emails == []


def test_retour_au_pack_retablit_les_domaines(client, emails, dns, mailgun_domaines, db):
    from app.models.key import Key

    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"], "local_part": "boutique"}).json()
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    assert recevoir(client, alias["alias_email"]).json() == {"status": "ignored"}
    db.query(Key).update({Key.plan: "pack"})
    db.commit()
    assert recevoir(client, alias["alias_email"]).json() == {"status": "forwarded"}


def test_domaines_indisponibles_tant_que_non_actives(client, dns, monkeypatch):
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_ENABLED", False)
    appels = []
    monkeypatch.setattr(domain_service, "_mailgun_request", lambda *a, **k: appels.append(a))
    cle = inscrire(client, plan="pack")
    reponse = ajouter(client, cle)
    assert reponse.status_code == 503
    assert reponse.json()["detail"] == "CUSTOM_DOMAINS_UNAVAILABLE"
    assert appels == []
    assert client.get("/key/me", headers=entetes(cle)).json()["custom_domains_available"] is False


def test_disponibilite_annoncee_quand_activee(client, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    assert client.get("/key/me", headers=entetes(cle)).json()["custom_domains_available"] is True


def catch_all_actif(client, cle, emails, dns, confirmer=True):
    if confirmer:
        destination_confirmee(client, cle, emails)
    else:
        client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
        emails.clear()
    domaine = domaine_verifie(client, cle, dns)
    client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": "alice@example.com"})
    return domaine


def alias_catch_all(db):
    return db.query(Alias).filter(Alias.label == "catch-all").count()


def test_catch_all_ne_cree_rien_pour_un_message_indesirable(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    entetes_spam = [["X-Mailgun-Spf", "Pass"], ["X-Mailgun-Sflag", "Yes"], ["X-Mailgun-Sscore", "12.5"]]
    assert recevoir(client, "spam1@exemple.fr", entetes_mailgun=entetes_spam).json() == {"status": "ignored"}
    assert alias_catch_all(db) == 0


def test_catch_all_ne_cree_rien_pour_un_expediteur_usurpe(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    entetes_usurpes = [["X-Mailgun-Spf", "Fail"], ["X-Mailgun-Dkim-Check-Result", "Fail"]]
    assert recevoir(client, "usurpe@exemple.fr", entetes_mailgun=entetes_usurpes).json() == {"status": "ignored"}
    assert alias_catch_all(db) == 0


@pytest.mark.parametrize("entetes_douteux", [
    [["X-Mailgun-Spf", "Neutral"]],
    [["X-Mailgun-Spf", "SoftFail"]],
    [["X-Mailgun-Spf", "Pass"], ["X-Mailgun-Sflag", "Yes"], ["X-Mailgun-Sscore", "5"]],
    [],
])
def test_catch_all_ne_cree_rien_pour_un_expediteur_non_authentifie_ou_signale(client, emails, dns, mailgun_domaines, db, entetes_douteux):
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    emails.clear()
    assert recevoir(client, "nouveau@exemple.fr", entetes_mailgun=entetes_douteux).json() == {"status": "ignored"}
    assert alias_catch_all(db) == 0
    assert emails == []


def test_alias_supprime_d_un_domaine_catch_all_n_est_pas_recree(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    assert recevoir(client, "boutique@exemple.fr").json() == {"status": "forwarded"}
    cree = db.query(Alias).filter(Alias.alias_email == "boutique@exemple.fr").one()
    assert client.delete(f"/alias/{cree.id}", headers=entetes(cle)).status_code == 200
    emails.clear()
    assert recevoir(client, "boutique@exemple.fr").json() == {"status": "ignored"}
    assert db.query(Alias).filter(Alias.alias_email == "boutique@exemple.fr").count() == 0
    assert emails == []
    assert recevoir(client, "autre@exemple.fr").json() == {"status": "forwarded"}


def test_catch_all_ne_cree_rien_si_la_destination_n_est_pas_confirmee(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns, confirmer=False)
    assert recevoir(client, "attente@exemple.fr").json() == {"status": "ignored"}
    assert alias_catch_all(db) == 0


def test_catch_all_plafonne_par_domaine_et_par_jour(client, emails, dns, mailgun_domaines, db, monkeypatch):
    monkeypatch.setattr(config, "CATCH_ALL_CREATIONS_PER_DOMAIN_DAY", 2)
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    statuts = [recevoir(client, f"adresse{numero}@exemple.fr").json()["status"] for numero in range(3)]
    assert statuts == ["forwarded", "forwarded", "ignored"]
    assert alias_catch_all(db) == 2
    assert recevoir(client, "adresse0@exemple.fr").json() == {"status": "forwarded"}


def test_catch_all_plafonne_par_expediteur(client, emails, dns, mailgun_domaines, db, monkeypatch):
    monkeypatch.setattr(config, "CATCH_ALL_CREATIONS_PER_SENDER_DAY", 2)
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    statuts = [recevoir(client, f"adresse{numero}@exemple.fr", expediteur=f"Spam <spam{numero}@news.attaquant.example>").json()["status"] for numero in range(3)]
    assert statuts == ["forwarded", "forwarded", "ignored"]
    assert recevoir(client, "adresse0@exemple.fr", expediteur="Spam <autre@attaquant.example>").json() == {"status": "forwarded"}
    assert recevoir(client, "adresse3@exemple.fr", expediteur="Jean <jean.dupont@exemple.org>").json() == {"status": "forwarded"}
    assert alias_catch_all(db) == 3


def test_catch_all_plafond_par_expediteur_epargne_le_plafond_du_domaine(client, emails, dns, mailgun_domaines, db, monkeypatch):
    monkeypatch.setattr(config, "CATCH_ALL_CREATIONS_PER_SENDER_DAY", 1)
    monkeypatch.setattr(config, "CATCH_ALL_CREATIONS_PER_DOMAIN_DAY", 2)
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    statuts = [recevoir(client, f"adresse{numero}@exemple.fr", expediteur="Spam <spam@attaquant.example>").json()["status"] for numero in range(5)]
    assert statuts == ["forwarded", "ignored", "ignored", "ignored", "ignored"]
    assert recevoir(client, "bienvenue@exemple.fr", expediteur="Jean <jean.dupont@exemple.org>").json() == {"status": "forwarded"}
    assert alias_catch_all(db) == 2


def test_catch_all_plafonne_par_compte(client, emails, dns, mailgun_domaines, db, monkeypatch):
    monkeypatch.setattr(config, "CATCH_ALL_MAX_ALIASES_PER_KEY", 1)
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    assert recevoir(client, "premier@exemple.fr").json() == {"status": "forwarded"}
    assert recevoir(client, "second@exemple.fr").json() == {"status": "ignored"}
    assert alias_catch_all(db) == 1


def maintenant():
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).replace(tzinfo=None)


def reverifier(db, jours):
    from datetime import timedelta

    domain_service.reverify_domains(db, maintenant() + timedelta(days=jours))
    db.expire_all()


def test_domaine_devient_non_verifie_apres_trois_echecs_dns(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    dns.clear()
    reverifier(db, 2)
    reverifier(db, 4)
    domaine = db.query(CustomDomain).one()
    assert domaine.verified_at is not None and domaine.dns_failures == 2
    reverifier(db, 6)
    domaine = db.query(CustomDomain).one()
    assert domaine.verified_at is None
    assert recevoir(client, "nouveau@exemple.fr").json() == {"status": "ignored"}


def test_dns_retabli_remet_le_compteur_a_zero(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    enregistrements = dict(dns)
    dns.clear()
    reverifier(db, 2)
    dns.update(enregistrements)
    reverifier(db, 4)
    domaine = db.query(CustomDomain).one()
    assert domaine.verified_at is not None and domaine.dns_failures == 0


def test_panne_dns_ne_devérifie_pas(client, emails, dns, mailgun_domaines, db, monkeypatch):
    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    monkeypatch.setattr(domain_service, "_resolve", lambda nom, type_: None)
    for jours in (2, 4, 6, 8):
        reverifier(db, jours)
    domaine = db.query(CustomDomain).one()
    assert domaine.verified_at is not None and domaine.dns_failures == 0


def test_reverification_ignore_les_domaines_controles_recemment(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    dns.clear()
    for _ in range(3):
        reverifier(db, 0)
    assert db.query(CustomDomain).one().verified_at is not None


def test_domaine_devenu_non_verifie_ne_recoit_plus(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"], "local_part": "boutique"}).json()
    dns.clear()
    for jours in (2, 4, 6):
        reverifier(db, jours)
    emails.clear()
    assert recevoir(client, alias["alias_email"]).json() == {"status": "ignored"}
    assert emails == []


def test_reclamation_non_verifiee_ancienne_supprimee(client, dns, mailgun_domaines, db):
    from datetime import timedelta

    cle = inscrire(client, plan="pack")
    ancien = ajouter(client, cle, "ancien.fr").json()
    ajouter(client, cle, "recent.fr")
    db.query(CustomDomain).filter(CustomDomain.id == ancien["id"]).update({CustomDomain.created_at: maintenant() - timedelta(days=15)})
    db.commit()
    reverifier(db, 0)
    assert [d.domain for d in db.query(CustomDomain).all()] == ["recent.fr"]


def perdre_le_dns(dns, db):
    enregistrements = dict(dns)
    dns.clear()
    for jours in (2, 4, 6):
        reverifier(db, jours)
    return enregistrements


def test_domaine_devenu_non_verifie_reste_enregistre_chez_mailgun(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    perdre_le_dns(dns, db)
    assert db.query(CustomDomain).one().mailgun_registered is True
    assert not any(appel[0] == "DELETE" for appel in mailgun_domaines)


def test_catch_all_et_enregistrements_retablis_a_la_nouvelle_verification(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    domaine = catch_all_actif(client, cle, emails, dns)
    enregistrements = perdre_le_dns(dns, db)
    dns.update(enregistrements)
    emails.clear()
    reverifie = client.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle)).json()
    assert reverifie["verified"] is True and reverifie["catch_all"] is True
    assert reverifie["records"] == domaine["records"]
    assert [appel for appel in mailgun_domaines if appel[0] == "POST"] == [("POST", "/v4/domains", {"name": "exemple.fr", "spam_action": "tag"})]
    assert recevoir(client, "retour@exemple.fr").json() == {"status": "forwarded"}


def test_nouveau_proprietaire_recupere_le_domaine_chez_mailgun(client, emails, dns, mailgun_domaines, db):
    ancienne = inscrire(client, plan="pack")
    domaine_verifie(client, ancienne, dns)
    perdre_le_dns(dns, db)
    nouvelle = inscrire(client, plan="pack")
    domaine = domaine_verifie(client, nouvelle, dns)
    assert domaine["verified"] is True
    db.expire_all()
    ancien = db.query(CustomDomain).filter(CustomDomain.id != domaine["id"]).one()
    assert ancien.mailgun_registered is False and ancien.mailgun_records is None
    operations = [appel[:2] for appel in mailgun_domaines]
    assert operations.index(("DELETE", "/v3/domains/exemple.fr")) < len(operations) - 1 - operations[::-1].index(("POST", "/v4/domains"))


def alertes(emails):
    return [email for email in emails if "exemple.fr" in email["subject"]]


def test_alerte_au_premier_echec_dns_puis_a_la_desactivation(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack", contact_email="proprietaire@example.com")
    domaine_verifie(client, cle, dns)
    emails.clear()
    dns.clear()
    reverifier(db, 2)
    assert [email["to"] for email in alertes(emails)] == ["proprietaire@example.com"]
    assert "https://app.veilix.test/settings?onglet=boites" in alertes(emails)[0]["text"]
    assert "TXT" in alertes(emails)[0]["text"] and "MX" in alertes(emails)[0]["text"]
    reverifier(db, 4)
    assert len(alertes(emails)) == 1
    reverifier(db, 6)
    assert len(alertes(emails)) == 2
    assert alertes(emails)[1]["subject"] != alertes(emails)[0]["subject"]


def test_alerte_precise_l_enregistrement_en_cause(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    emails.clear()
    dns[("exemple.fr", "MX")] = ["mx.autre-fournisseur.fr"]
    reverifier(db, 2)
    texte = alertes(emails)[0]["text"].split("--")[0]
    assert "MX" in texte and "TXT" not in texte


def test_pas_d_alerte_quand_la_verification_manuelle_echoue(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    domaine = domaine_verifie(client, cle, dns)
    emails.clear()
    dns.clear()
    for _ in range(3):
        client.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle))
    assert alertes(emails) == []


def test_alerte_sans_adresse_de_contact_ignoree(client, emails, dns, mailgun_domaines, db):
    from app.models.key import Key

    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    db.query(Key).update({Key.contact_email: None})
    db.commit()
    emails.clear()
    dns.clear()
    reverifier(db, 2)
    assert alertes(emails) == []
    assert db.query(CustomDomain).one().dns_failures == 1


def test_echec_dns_signale_dans_le_tableau_de_bord(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    assert client.get("/domains", headers=entetes(cle)).json()[0]["dns_failing"] is False
    dns.clear()
    reverifier(db, 2)
    assert client.get("/domains", headers=entetes(cle)).json()[0]["dns_failing"] is True


def test_reclamation_non_verifiee_ne_bloque_pas_les_destinations(client, emails, dns, mailgun_domaines):
    squatteur = inscrire(client, plan="pack")
    ajouter(client, squatteur, "example.com")
    cle = inscrire(client, plan="pack")
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    assert reponse.status_code == 200, reponse.text


def test_pas_d_alerte_hors_offre_pack(client, emails, dns, mailgun_domaines, db):
    from app.models.key import Key

    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    emails.clear()
    dns.clear()
    for jours in (2, 4, 6):
        reverifier(db, jours)
    assert alertes(emails) == []


@pytest.mark.parametrize("brut", ["a\n.example.com", "exemple\n.fr"])
def test_domaine_avec_saut_de_ligne_refuse(brut):
    with pytest.raises(HTTPException) as refus:
        domain_service.normalize_domain(brut)
    assert refus.value.detail == "INVALID_DOMAIN"


def test_desactivation_gele_les_domaines_existants(client, emails, dns, mailgun_domaines, db, monkeypatch):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    en_attente = ajouter(client, cle, "attente.fr").json()
    publier(dns, en_attente)
    appels_avant = len(mailgun_domaines)
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_ENABLED", False)

    verification = client.post(f"/domains/{en_attente['id']}/verify", headers=entetes(cle))
    assert verification.status_code == 503 and verification.json()["detail"] == "CUSTOM_DOMAINS_UNAVAILABLE"
    catch_all = client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": "alice@example.com"})
    assert catch_all.status_code == 503
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "domain_id": domaine["id"], "local_part": "boutique"})
    assert alias.status_code == 503
    assert domain_service.reverify_domains(db, maintenant() + timedelta(days=2)) == 0
    assert len(mailgun_domaines) == appels_avant
    assert db.query(Alias).filter(Alias.domain_id.isnot(None)).count() == 0
    assert db.query(CustomDomain).filter(CustomDomain.id == en_attente["id"]).one().verified_at is None
    assert client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": False}).status_code == 200


def test_domaine_d_un_autre_inutilisable(client, emails, dns, mailgun_domaines, db):
    cle = inscrire(client, plan="pack")
    domaine = domaine_verifie(client, cle, dns)
    autre = inscrire(client, plan="pack")
    destination_confirmee(client, autre, emails)
    appels_avant = len(mailgun_domaines)

    alias = client.post("/alias", headers=entetes(autre), json={"destination_email": "alice@example.com", "domain_id": domaine["id"], "local_part": "boutique"})
    assert alias.status_code == 404
    catch_all = client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(autre), json={"enabled": True, "destination_email": "alice@example.com"})
    assert catch_all.status_code == 404
    assert client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(autre), json={"enabled": False}).status_code == 404
    assert client.delete(f"/domains/{domaine['id']}", headers=entetes(autre)).status_code == 404
    assert db.query(CustomDomain).count() == 1
    assert db.query(CustomDomain).one().catch_all is False
    assert db.query(Alias).filter(Alias.domain_id.isnot(None)).count() == 0
    assert len(mailgun_domaines) == appels_avant


def _domaine_perdu(client, db, ancien, dns, emails):
    domaine = domaine_verifie(client, ancien, dns)
    destination_confirmee(client, ancien, emails, "ancien@example.com")
    cree = client.post("/alias", headers=entetes(ancien), json={"destination_email": "ancien@example.com", "domain_id": domaine["id"], "local_part": "contact"})
    assert cree.status_code == 200, cree.text
    dns.clear()
    for jour in range(1, 4):
        domain_service.reverify_domains(db, domain_service._utc_now() + timedelta(days=jour, minutes=jour))
    db.expire_all()
    assert db.get(CustomDomain, domaine["id"]).verified_at is None
    return domaine, cree.json()


def test_le_nouveau_titulaire_d_un_domaine_recupere_ses_adresses(client, emails, dns, mailgun_domaines, db):
    ancien = inscrire(client, plan="pack")
    _, alias_ancien = _domaine_perdu(client, db, ancien, dns, emails)
    nouveau = inscrire(client, plan="pack")
    destination_confirmee(client, nouveau, emails, "nouveau@example.org")
    repris = domaine_verifie(client, nouveau, dns)
    db.expire_all()
    assert db.get(Alias, alias_ancien["id"]) is None
    pris = client.post("/alias", headers=entetes(nouveau), json={"destination_email": "nouveau@example.org", "domain_id": repris["id"], "local_part": "contact"})
    libre = client.post("/alias", headers=entetes(nouveau), json={"destination_email": "nouveau@example.org", "domain_id": repris["id"], "local_part": "libre"})
    assert (pris.status_code, libre.status_code) == (200, 200)
    emails.clear()
    assert recevoir(client, "contact@exemple.fr").json() == {"status": "forwarded"}
    assert [e["to"] for e in emails] == ["nouveau@example.org"]
    assert [a["alias_email"] for a in client.get("/alias", headers=entetes(ancien)).json() if a["domain_id"] is not None] == []


def test_une_adresse_d_une_ancienne_reclamation_n_est_pas_acceptee(client, emails, dns, mailgun_domaines, db):
    from app.core.keys import stored_key_id
    from app.models.key import Key
    from app.services import recipient_service

    ancien = inscrire(client, plan="pack")
    _domaine_perdu(client, db, ancien, dns, emails)
    nouveau = inscrire(client, plan="pack")
    proprietaire = db.query(Key).filter(Key.key_id == stored_key_id(nouveau)).one()
    db.add(CustomDomain(key_id=proprietaire.id, domain="exemple.fr", verification_token="c" * 32, verified_at=domain_service._utc_now()))
    db.commit()
    assert recipient_service.decide(db, "contact@exemple.fr").accept is False


def test_catch_all_plein_refuse_des_la_session_smtp(client, emails, dns, mailgun_domaines, db, monkeypatch):
    from app.services import recipient_service

    monkeypatch.setattr(config, "CATCH_ALL_MAX_ALIASES_PER_KEY", 1)
    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    assert recevoir(client, "premier@exemple.fr", expediteur="Mallory <m@attaquant.example>").json() == {"status": "forwarded"}
    assert recipient_service.decide(db, "premier@exemple.fr").accept is True
    assert recipient_service.decide(db, "client-legitime@exemple.fr").accept is False


def test_verification_dns_ne_garde_pas_de_connexion_a_la_base(client, dns, mailgun_domaines, monkeypatch):
    from app.db.session import engine

    cle = inscrire(client, plan="pack")
    domaine = ajouter(client, cle).json()
    tenues = []

    def resolution_lente(nom, type_):
        tenues.append((engine.pool.checkedout(), type_))
        return None

    monkeypatch.setattr(domain_service, "_resolve", resolution_lente)
    reponse = client.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle))
    assert reponse.status_code == 200
    assert reponse.json()["lookup_failed"] is True
    assert tenues == [(0, "TXT")]


def test_controle_periodique_sans_connexion_tenue_pendant_le_dns(client, dns, mailgun_domaines, db, monkeypatch):
    from app.db.session import engine

    cle = inscrire(client, plan="pack")
    domaine_verifie(client, cle, dns)
    tenues = []
    reel = domain_service._resolve

    def mesurer(nom, type_):
        tenues.append(engine.pool.checkedout())
        return reel(nom, type_)

    monkeypatch.setattr(domain_service, "_resolve", mesurer)
    db.close()
    from app.db.session import SessionLocal

    session = SessionLocal()
    try:
        assert domain_service.reverify_domains(session, domain_service._utc_now() + timedelta(days=2)) == 1
    finally:
        session.close()
    assert tenues and max(tenues) == 0, tenues
