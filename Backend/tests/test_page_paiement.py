import threading
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest

from app.core import config
from app.services import beta_service, billing_service
from tests.conftest import entetes
from tests.outils_paiement import PRIX, abonner, compte_de, envoyer_evenement, inscrire_sans_code


@pytest.fixture
def lance(monkeypatch):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))
    return monkeypatch


def appels_prix(stripe):
    return [chemin for methode, chemin, _ in stripe.appels if methode == "GET" and chemin.startswith("prices/")]


def test_offres_lues_chez_stripe(client, stripe):
    reponse = client.get("/billing/offres")
    assert reponse.status_code == 200
    assert reponse.json() == {
        "open": True,
        "custom_domains": False,
        "pack": {"total": 100, "taken": 0, "remaining": 100},
        "offers": [
            {"id": "pro-mensuel", "plan": "pro", "interval": "monthly", "amount": 450, "currency": "eur"},
            {"id": "pro-annuel", "plan": "pro", "interval": "yearly", "amount": 3600, "currency": "eur"},
            {"id": "pack", "plan": "pack", "interval": "yearly", "amount": 4900, "currency": "eur"},
        ],
    }
    assert sorted(appels_prix(stripe)) == sorted(f"prices/{prix}" for prix in PRIX.values())


def test_offres_gardees_en_cache(client, stripe):
    client.get("/billing/offres")
    client.get("/billing/offres")
    assert len(appels_prix(stripe)) == len(PRIX)


def test_offres_signalent_les_domaines_personnalises(client, stripe, monkeypatch):
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_ENABLED", True)
    assert client.get("/billing/offres").json()["custom_domains"] is True


def test_offres_fermees_sans_configuration(client):
    reponse = client.get("/billing/offres")
    assert reponse.status_code == 200
    assert reponse.json()["open"] is False
    assert reponse.json()["offers"] == []


def test_offres_vides_si_stripe_est_injoignable(client, stripe, monkeypatch):
    from app.services import billing_service

    def panne(*args, **kwargs):
        raise httpx.ConnectError("panne")

    monkeypatch.setattr(billing_service._CLIENT, "request", panne)
    reponse = client.get("/billing/offres")
    assert reponse.status_code == 200
    assert reponse.json()["open"] is True
    assert reponse.json()["offers"] == []


def test_offre_ignoree_si_le_prix_ne_correspond_pas(client, stripe):
    stripe.prix[PRIX["pack"]]["recurring"] = {"interval": "month"}
    offres = client.get("/billing/offres").json()["offers"]
    assert [offre["id"] for offre in offres] == ["pro-mensuel", "pro-annuel"]


@pytest.mark.parametrize("langue", ["fr", "en"])
def test_session_suit_la_langue_et_revient_sur_la_page_de_retour(client, lance, stripe, langue):
    cle = inscrire_sans_code(client)
    reponse = client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly", "lang": langue})
    assert reponse.status_code == 200
    envoyee = stripe.derniere_session()
    assert envoyee["locale"] == langue
    assert envoyee["return_url"] == f"{config.FRONTEND_URL}/paiement/retour?session_id={{CHECKOUT_SESSION_ID}}"
    assert "payment_method_types" not in " ".join(envoyee)


def test_session_en_francais_par_defaut(client, lance, stripe):
    cle = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"})
    assert stripe.derniere_session()["locale"] == "fr"


def test_langue_inconnue_refusee(client, lance, stripe):
    cle = inscrire_sans_code(client)
    reponse = client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "lang": "de"})
    assert reponse.status_code == 422


def test_etat_de_la_session_pour_la_page_de_retour(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"})
    reponse = client.get("/billing/session/cs_1", headers=entetes(cle))
    assert reponse.status_code == 200
    assert reponse.json() == {"status": "open", "access": False, "subscription_status": None}

    compte = compte_de(db, cle)
    stripe.sessions["cs_1"]["status"] = "complete"
    stripe.abonnement("sub_1", compte.stripe_customer_id, PRIX["pro_mensuel"], statut="trialing")
    assert client.get("/billing/session/cs_1", headers=entetes(cle)).json()["access"] is False
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_1"})
    assert client.get("/billing/session/cs_1", headers=entetes(cle)).json() == {"status": "complete", "access": True, "subscription_status": "trialing"}


def test_etat_de_la_session_ne_donne_jamais_l_acces_sans_webhook(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"})
    stripe.sessions["cs_1"]["status"] = "complete"
    client.get("/billing/session/cs_1", headers=entetes(cle))
    compte = compte_de(db, cle)
    assert (compte.status, compte.subscription_status) == ("pending_payment", None)


def test_session_d_un_autre_compte_introuvable(client, lance, stripe):
    proprietaire = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(proprietaire), json={"plan": "pro"})
    curieux = inscrire_sans_code(client, contact="autre@example.com")
    assert client.get("/billing/session/cs_1", headers=entetes(curieux)).status_code == 404


@pytest.mark.parametrize("identifiant", ["cs_inconnu", "pi_123", "cs_1%2Fexpire", "x" * 300])
def test_identifiant_de_session_invalide_ou_inconnu(client, lance, stripe, identifiant):
    cle = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"})
    avant = len(stripe.appels)
    reponse = client.get(f"/billing/session/{identifiant}", headers=entetes(cle))
    assert reponse.status_code == 404
    if not identifiant.startswith("cs_inconnu"):
        assert len(stripe.appels) == avant


def test_etat_de_session_sans_cle(client, stripe):
    assert client.get("/billing/session/cs_1").status_code in (401, 403, 422)


def test_second_abonnement_simultane_annule_et_rembourse(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_premier")
    stripe.abonnement("sub_double", client_stripe, PRIX["pro_mensuel"], statut="active")

    reponse = envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": client_stripe, "subscription": "sub_double"})
    assert reponse.json() == {"status": "canceled"}
    assert stripe.abonnements["sub_double"]["status"] == "canceled"
    assert [r["payment_intent"] for r in stripe.remboursements] == ["pi_auto_sub_double"]
    compte = compte_de(db, cle)
    assert (compte.stripe_subscription_id, compte.subscription_status, compte.status) == ("sub_premier", "active", "active")


def test_meme_abonnement_rejoue_reste_accepte(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_premier")
    reponse = envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": client_stripe, "subscription": "sub_premier"})
    assert reponse.json() == {"status": "updated"}
    assert not stripe.remboursements


def test_nouvel_abonnement_apres_resiliation_accepte(client, db, lance, stripe):
    from tests.outils_paiement import resilier

    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_ancien")
    resilier(client, stripe, "sub_ancien", identifiant, client_stripe)
    stripe.abonnement("sub_nouveau", client_stripe, PRIX["pro_mensuel"], statut="active")
    reponse = envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": client_stripe, "subscription": "sub_nouveau"})
    assert reponse.json() == {"status": "updated"}
    assert compte_de(db, cle).stripe_subscription_id == "sub_nouveau"


def recherches_de_sessions(stripe):
    return [chemin for methode, chemin, _ in stripe.appels if methode == "GET" and chemin.startswith("checkout/sessions?")]


def test_premier_paiement_sans_recherche_d_anciennes_sessions(client, lance, stripe):
    cle = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 200
    assert recherches_de_sessions(stripe) == []
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"}).status_code == 200
    assert len(recherches_de_sessions(stripe)) == 1


def test_l_ancienne_session_se_ferme_pendant_la_creation_de_la_nouvelle(client, lance, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 200
    rendez_vous = threading.Barrier(2, timeout=3)

    def ensemble(method, url, **options):
        if method == "POST" and "checkout/sessions" in url:
            rendez_vous.wait()
        return stripe.request(method, url, **options)

    monkeypatch.setattr(billing_service._CLIENT, "request", ensemble)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"}).status_code == 200
    assert [session["status"] for session in stripe.sessions.values()] == ["expired", "open"]


def test_la_reponse_attend_la_fermeture_de_l_ancienne_session(client, lance, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 200
    creee = threading.Event()

    def fermeture_lente(method, url, **options):
        if url.endswith("/expire"):
            creee.wait(3)
        reponse = stripe.request(method, url, **options)
        if method == "POST" and url.endswith("checkout/sessions"):
            creee.set()
        return reponse

    monkeypatch.setattr(billing_service._CLIENT, "request", fermeture_lente)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"}).status_code == 200
    assert stripe.sessions["cs_1"]["status"] == "expired"


def test_creation_refusee_par_stripe_ferme_quand_meme_l_ancienne_session(client, lance, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 200

    def creation_en_panne(method, url, **options):
        if method == "POST" and url.endswith("checkout/sessions"):
            raise httpx.ConnectError("panne")
        return stripe.request(method, url, **options)

    monkeypatch.setattr(billing_service._CLIENT, "request", creation_en_panne)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"}).status_code == 502
    assert stripe.sessions["cs_1"]["status"] == "expired"


def test_l_etat_du_paiement_donne_la_cle_publique(client, lance, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    assert client.get("/billing/status", headers=entetes(cle)).json()["publishable_key"] == "pk_test_veilix"
    monkeypatch.setattr(config, "STRIPE_SECRET_KEY", "")
    assert client.get("/billing/status", headers=entetes(cle)).json()["publishable_key"] is None


def caisse(client, cle, **corps):
    return client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "yearly", **corps})


def etats(stripe):
    return [session["status"] for session in stripe.sessions.values()]


def test_la_session_preparee_est_reprise_sans_rappeler_stripe(client, lance, stripe):
    cle = inscrire_sans_code(client)
    premiere = caisse(client, cle)
    avant = len(stripe.appels)
    seconde = caisse(client, cle)
    assert premiere.status_code == seconde.status_code == 200
    assert seconde.json() == premiere.json()
    assert len(stripe.appels) == avant
    assert etats(stripe) == ["open"]


def test_deux_demandes_simultanees_donnent_une_seule_session(client, lance, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    en_cours = threading.Event()

    def lente(method, url, **options):
        if method == "POST" and url.endswith("checkout/sessions"):
            en_cours.set()
            threading.Event().wait(0.3)
        return stripe.request(method, url, **options)

    monkeypatch.setattr(billing_service._CLIENT, "request", lente)
    reponses = []
    premiere = threading.Thread(target=lambda: reponses.append(caisse(client, cle)))
    premiere.start()
    assert en_cours.wait(3)
    reponses.append(caisse(client, cle))
    premiere.join(5)
    assert [reponse.status_code for reponse in reponses] == [200, 200]
    assert reponses[0].json() == reponses[1].json()
    assert etats(stripe) == ["open"]
    assert stripe.clients == 1


@pytest.mark.parametrize("changement", [{"interval": "monthly"}, {"plan": "pack"}, {"lang": "en"}, {"renew": True}])
def test_une_demande_differente_ferme_la_session_preparee(client, lance, stripe, changement):
    cle = inscrire_sans_code(client)
    premiere = caisse(client, cle).json()["client_secret"]
    seconde = caisse(client, cle, **changement).json()["client_secret"]
    assert seconde != premiere
    assert etats(stripe) == ["expired", "open"]


def test_revenir_a_la_premiere_offre_ne_rend_pas_une_session_fermee(client, lance, stripe):
    cle = inscrire_sans_code(client)
    premiere = caisse(client, cle).json()["client_secret"]
    caisse(client, cle, interval="monthly")
    assert caisse(client, cle).json()["client_secret"] != premiere
    assert etats(stripe) == ["expired", "expired", "open"]


def test_une_session_preparee_ne_sert_pas_a_un_autre_compte(client, lance, stripe):
    premiere = caisse(client, inscrire_sans_code(client)).json()["client_secret"]
    seconde = caisse(client, inscrire_sans_code(client, contact="autre@example.com")).json()["client_secret"]
    assert seconde != premiere


def test_une_session_preparee_ne_dure_pas(client, lance, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    premiere = caisse(client, cle).json()["client_secret"]
    maintenant = billing_service.time.monotonic()
    monkeypatch.setattr(billing_service.time, "monotonic", lambda: maintenant + billing_service.PREPARED_SECONDS + 1)
    assert caisse(client, cle).json()["client_secret"] != premiere
    assert etats(stripe) == ["expired", "open"]


def test_une_session_payee_n_est_jamais_reprise(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    premiere = caisse(client, cle).json()["client_secret"]
    stripe.sessions["cs_1"]["status"] = "complete"
    assert client.get("/billing/session/cs_1", headers=entetes(cle)).json()["status"] == "complete"
    assert caisse(client, cle).json()["client_secret"] != premiere


def test_apres_un_abonnement_la_session_preparee_est_oubliee(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1")
    assert caisse(client, cle, interval="monthly").status_code == 409
    assert billing_service._PREPARED == {}


def test_un_compte_suspendu_ne_recupere_pas_sa_session_preparee(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    assert caisse(client, cle).status_code == 200
    compte = compte_de(db, cle)
    compte.status = "suspended"
    db.commit()
    assert caisse(client, cle).status_code == 403


def test_un_pack_epuise_ne_rend_pas_la_session_preparee(client, lance, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    assert caisse(client, cle, plan="pack").status_code == 200
    monkeypatch.setattr(billing_service.pack_service, "availability", lambda db: {"total": 100, "taken": 100, "remaining": 0})
    assert caisse(client, cle, plan="pack").status_code == 409


def test_seules_les_creations_comptent_dans_la_limite(client, lance, stripe):
    cle = inscrire_sans_code(client)
    assert {caisse(client, cle).status_code for _ in range(25)} == {200}
    codes = [caisse(client, cle, renew=True).status_code for _ in range(20)]
    assert codes == [200] * 19 + [429]
    assert len(stripe.sessions) == 20


def test_un_compte_supprime_ne_laisse_pas_de_session_preparee(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    assert caisse(client, cle).status_code == 200
    beta_service.delete_account(db, compte_de(db, cle))
    assert billing_service._PREPARED == {}


def test_une_demande_en_attente_ne_retient_pas_la_base(client, db, lance, stripe):
    from app.db.session import engine

    compte = compte_de(db, inscrire_sans_code(client))
    db.commit()
    verrou = billing_service._CHECKOUT_LOCKS[compte.id % billing_service.CHECKOUT_LOCKS]
    db.commit()
    occupees = engine.pool.checkedout()
    resultat = []
    with verrou:
        attente = threading.Thread(target=lambda: resultat.append(billing_service.checkout_session(db, compte, "pro", "yearly")))
        compte.id
        attente.start()
        threading.Event().wait(0.3)
        assert attente.is_alive()
        assert engine.pool.checkedout() == occupees
    attente.join(5)
    assert resultat[0]["client_secret"]


def test_la_limite_est_verifiee_sans_retenir_la_base(client, db, lance, stripe):
    from app.db.session import engine

    compte = compte_de(db, inscrire_sans_code(client))
    db.commit()
    libre = engine.pool.checkedout()
    observees = []
    billing_service.checkout_session(db, compte, "pro", "yearly", before_creation=lambda: observees.append(engine.pool.checkedout()))
    assert observees == [libre]


def test_une_attente_trop_longue_est_refusee(client, db, lance, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    identifiant = compte_de(db, cle).id
    db.commit()
    monkeypatch.setattr(billing_service, "CHECKOUT_WAIT_SECONDS", 0.05)
    with billing_service._CHECKOUT_LOCKS[identifiant % billing_service.CHECKOUT_LOCKS]:
        assert caisse(client, cle).status_code == 502
    assert caisse(client, cle).status_code == 200


def test_un_compte_supprime_pendant_l_attente_est_refuse(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant = compte_de(db, cle).id
    db.commit()
    reponses = []
    with billing_service._CHECKOUT_LOCKS[identifiant % billing_service.CHECKOUT_LOCKS]:
        attente = threading.Thread(target=lambda: reponses.append(caisse(client, cle)))
        attente.start()
        threading.Event().wait(0.4)
        beta_service.delete_account(db, compte_de(db, cle))
    attente.join(5)
    assert reponses[0].status_code == 401
    assert stripe.sessions == {}


def test_les_appels_a_stripe_gardent_la_meme_connexion(monkeypatch):
    connexions = set()

    class Reponse(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_GET(self):
            connexions.add(self.client_address)
            corps = b'{"id": "price_1"}'
            self.send_response(200)
            self.send_header("Content-Length", str(len(corps)))
            self.end_headers()
            self.wfile.write(corps)

        def log_message(self, *args):
            return None

    serveur = ThreadingHTTPServer(("127.0.0.1", 0), Reponse)
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    try:
        monkeypatch.setattr(config, "STRIPE_API_URL", f"http://127.0.0.1:{serveur.server_port}")
        for _ in range(3):
            assert billing_service._request("GET", "prices/price_1") == {"id": "price_1"}
    finally:
        serveur.shutdown()
        serveur.server_close()
    assert len(connexions) == 1


def test_un_compte_ne_peut_pas_accumuler_les_demandes_en_attente(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant = compte_de(db, cle).id
    db.commit()
    codes = []
    with billing_service._CHECKOUT_LOCKS[identifiant % billing_service.CHECKOUT_LOCKS]:
        attentes = [threading.Thread(target=lambda: codes.append(caisse(client, cle).status_code)) for _ in range(8)]
        for attente in attentes:
            attente.start()
        for _ in range(40):
            if len(codes) == 4:
                break
            threading.Event().wait(0.05)
        assert codes == [429] * 4
    for attente in attentes:
        attente.join(5)
    assert sorted(codes) == [200] * 4 + [429] * 4
    assert etats(stripe) == ["open"]
    assert caisse(client, cle).status_code == 200


def clients_crees(stripe):
    return [donnees for methode, chemin, donnees in stripe.appels if methode == "POST" and chemin == "customers"]


def test_les_factures_portent_la_mention_de_tva(client, stripe, lance):
    cle = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"}).status_code == 200
    assert [donnees["invoice_settings[footer]"] for donnees in clients_crees(stripe)] == ["TVA non applicable, art. 293 B du CGI"]


def test_le_pied_de_facture_se_regle_sur_le_serveur(client, stripe, lance):
    lance.setattr(config, "INVOICE_FOOTER", "Exemple EI, SIRET 000. TVA non applicable, art. 293 B du CGI")
    cle = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"})
    assert [donnees["invoice_settings[footer]"] for donnees in clients_crees(stripe)] == ["Exemple EI, SIRET 000. TVA non applicable, art. 293 B du CGI"]
