import hashlib
import hmac
import json
import re
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass, field
from urllib.parse import parse_qs

import httpx

SECRET_WEBHOOK = "whsec_test"
PRIX = {"pro_mensuel": "price_pro_m", "pro_annuel": "price_pro_a", "pack": "price_pack"}


def presenter_facture(facture):
    presentee = {nom: valeur for nom, valeur in facture.items() if nom not in ("subscription", "prix", "payment_intent")}
    presentee["parent"] = {"type": "subscription_details", "subscription_details": {"subscription": facture.get("subscription"), "metadata": {}}}
    ligne = {"amount": facture.get("amount_paid", 0), "pricing": {"type": "price_details", "price_details": {"price": facture.get("prix")}}}
    presentee.setdefault("lines", {"object": "list", "data": [ligne]})
    return presentee


@dataclass
class FauxStripe:
    appels: list[tuple[str, str, dict]] = field(default_factory=list)
    abonnements: dict[str, dict] = field(default_factory=dict)
    sessions: dict[str, dict] = field(default_factory=dict)
    factures: dict[str, dict] = field(default_factory=dict)
    remboursements: list[dict] = field(default_factory=list)
    verrou_remboursement: threading.Lock = field(default_factory=threading.Lock)
    remboursements_attendus: int = 0
    remboursement_recu: threading.Condition = field(default_factory=threading.Condition)
    remboursement_bloque: str = ""
    essais_bloques: float = float("inf")
    remboursements_en_cours: set[str] = field(default_factory=set)
    cles_remboursements: list[str | None] = field(default_factory=list)
    clients: int = 0
    cles_clients: list[str] = field(default_factory=list)
    clients_supprimes: set[str] = field(default_factory=set)
    clients_inconnus: set[str] = field(default_factory=set)
    evenements: list[dict] = field(default_factory=list)
    cartes: dict[str, str] = field(default_factory=dict)
    pannes: set[str] = field(default_factory=set)
    refus: set[str] = field(default_factory=set)
    encombres: set[str] = field(default_factory=set)
    codes: dict[str, int] = field(default_factory=dict)
    motif_refus: str = "charge_disputed"
    statut_remboursement: str = "succeeded"
    banque: str = "accepte"
    avoir: int = 0
    intentions: dict[str, dict] = field(default_factory=dict)
    adresses: dict[str, str] = field(default_factory=dict)
    empreintes: dict[str, str] = field(default_factory=dict)
    cles_modifications: list[str | None] = field(default_factory=list)
    prix: dict[str, dict] = field(default_factory=lambda: {
        PRIX["pro_mensuel"]: {"id": PRIX["pro_mensuel"], "unit_amount": 450, "currency": "eur", "recurring": {"interval": "month", "interval_count": 1}, "active": True},
        PRIX["pro_annuel"]: {"id": PRIX["pro_annuel"], "unit_amount": 3600, "currency": "eur", "recurring": {"interval": "year", "interval_count": 1}, "active": True},
        PRIX["pack"]: {"id": PRIX["pack"], "unit_amount": 4900, "currency": "eur", "recurring": {"interval": "year", "interval_count": 1}, "active": True},
    })

    def request(self, method, url, auth=None, data=None, headers=None, timeout=None):
        chemin = url.split("/v1/", 1)[1]
        self.appels.append((method, chemin, dict(data or {})))
        chemin, _, requete = chemin.partition("?")
        filtres = {nom: valeurs[0] for nom, valeurs in parse_qs(requete).items()}
        if f"{method} {chemin.split('/')[0]}" in self.pannes:
            raise httpx.ConnectError("panne simulée")
        if f"{method} {chemin.split('/')[0]}" in self.encombres:
            return httpx.Response(429, json={"error": {"code": "rate_limit"}})
        code = next((code for debut, code in self.codes.items() if f"{method} {chemin}?{requete}".startswith(debut)), None)
        if code:
            return httpx.Response(code, json={"error": {"code": "erreur_simulee"}})
        inconnu = chemin.split("/")[1] if chemin.startswith("customers/") else filtres.get("customer")
        if inconnu in self.clients_inconnus:
            return httpx.Response(400, json={"error": {"code": "resource_missing"}})
        if chemin == "events":
            trouves = [e for e in self.evenements if e["type"] == filtres["type"] and e["created"] >= int(filtres.get("created[gte]", 0))]
            debut = next((rang for rang, e in enumerate(trouves, 1) if e["id"] == filtres.get("starting_after")), 0)
            fin = debut + int(filtres["limit"])
            return httpx.Response(200, json={"object": "list", "data": trouves[debut:fin], "has_more": fin < len(trouves)})
        if chemin == "customers/search":
            complet = filtres.get("expand[]") == "data.subscriptions"
            return self._recherche(filtres, "email", self.adresses, lambda client: self._fiche(client, complet))
        if chemin == "charges/search":
            return self._recherche(filtres, "payment_method_details.card.fingerprint", self.empreintes, self._paiement)
        if chemin == "charges":
            client = filtres.get("customer")
            return httpx.Response(200, json={"object": "list", "data": [self._paiement(client)] if client in self.empreintes else [], "has_more": False})
        if chemin == "customers":
            self.clients += 1
            self.cles_clients.append((headers or {}).get("Idempotency-Key"))
            return httpx.Response(200, json={"id": f"cus_{self.clients}"})
        if chemin.startswith("customers/") and method == "GET":
            return httpx.Response(200, json={"id": chemin.split("/")[1], "email": self.adresses.get(chemin.split("/")[1])})
        if chemin.startswith("customers/") and method == "DELETE":
            client = chemin.split("/")[1]
            if client in self.clients_supprimes:
                return httpx.Response(404, json={"error": {"code": "resource_missing"}})
            self.clients_supprimes.add(client)
            return httpx.Response(200, json={"id": client, "deleted": True})
        if filtres.get("customer") in self.clients_supprimes and chemin in ("checkout/sessions", "payment_methods"):
            return httpx.Response(400, json={"error": {"code": "resource_missing"}})
        if chemin == "payment_methods":
            trouvees = [self._carte(carte, client) for carte, client in self.cartes.items() if client == filtres.get("customer")]
            return httpx.Response(200, json={"object": "list", "data": trouvees, "has_more": False})
        if chemin.startswith("payment_methods/") and chemin.endswith("/detach"):
            if chemin.split("/")[1] in self.refus:
                return httpx.Response(400, json={"error": {"code": "payment_method_unexpected_state"}})
            self.cartes.pop(chemin.split("/")[1])
            return httpx.Response(200, json={"id": chemin.split("/")[1], "customer": None})
        if chemin.startswith("payment_methods/") and method == "GET":
            carte = chemin.split("/")[1]
            if carte not in self.cartes:
                return httpx.Response(404, json={"error": {"code": "resource_missing"}})
            return httpx.Response(200, json=self._carte(carte, self.cartes[carte]))
        if chemin == "checkout/sessions" and method == "POST":
            identifiant = f"cs_{len(self.sessions) + 1}"
            self.sessions[identifiant] = {"id": identifiant, "customer": (data or {}).get("customer"), "status": "open", "client_secret": f"{identifiant}_secret_test"}
            return httpx.Response(200, json=self.sessions[identifiant])
        if chemin == "checkout/sessions":
            trouvees = [s for s in self.sessions.values() if s["customer"] == filtres.get("customer") and filtres.get("status") in (None, s["status"])]
            return httpx.Response(200, json={"object": "list", "data": trouvees, "has_more": False})
        if chemin.startswith("prices/") and method == "GET":
            prix = self.prix.get(chemin.split("/", 1)[1])
            if prix is None:
                return httpx.Response(404, json={"error": {"code": "resource_missing"}})
            return httpx.Response(200, json=prix)
        if chemin.startswith("checkout/sessions/") and method == "GET":
            session = self.sessions.get(chemin.split("/")[2])
            if session is None:
                return httpx.Response(404, json={"error": {"code": "resource_missing"}})
            return httpx.Response(200, json=session)
        if chemin.startswith("checkout/sessions/") and chemin.endswith("/expire"):
            session = self.sessions.get(chemin.split("/")[2])
            if session is None:
                return httpx.Response(404, json={"error": {"code": "resource_missing"}})
            if session["status"] != "open":
                return httpx.Response(400, json={"error": {"message": "session non ouverte"}})
            session["status"] = "expired"
            return httpx.Response(200, json=session)
        if chemin == "billing_portal/sessions":
            demande = self.abonnements.get((data or {}).get("flow_data[subscription_cancel][subscription]"))
            if demande and demande.get("cancel_at_period_end"):
                return httpx.Response(400, json={"error": {"type": "invalid_request_error"}})
            return httpx.Response(200, json={"url": "https://billing.stripe.test/p/1"})
        if chemin == "invoices":
            trouvees = [
                f for f in self.factures.values()
                if filtres.get("subscription") in (None, f.get("subscription"))
                and filtres.get("customer") in (None, f.get("customer"))
                and filtres.get("status") in (None, f["status"])
            ]
            return httpx.Response(200, json={"object": "list", "data": [presenter_facture(f) for f in trouvees], "has_more": False})
        if chemin == "invoice_payments":
            intention, facture = filtres.get("payment[payment_intent]"), filtres.get("invoice")
            trouves = [
                {"id": f"inpay_{f['id']}", "invoice": f["id"], "status": "paid", "payment": {"type": "payment_intent", "payment_intent": f["payment_intent"]}}
                for f in self.factures.values()
                if f.get("payment_intent") and f["status"] == "paid" and intention in (None, f["payment_intent"]) and facture in (None, f["id"])
            ]
            return httpx.Response(200, json={"object": "list", "data": trouves, "has_more": False})
        if chemin == "invoices/create_preview":
            return httpx.Response(200, json=self.apercu(dict(data or {})))
        if chemin.startswith("payment_intents/"):
            return httpx.Response(200, json=self.intentions[chemin.split("/", 1)[1]])
        if chemin.startswith("invoices/"):
            _, identifiant, *action = chemin.split("/")
            facture = self.factures.get(identifiant)
            if facture is None:
                return httpx.Response(404, json={"error": {"code": "resource_missing"}})
            if action:
                depart, arrivee = {"finalize": ("draft", "open"), "void": ("open", "void")}[action[0]]
                if facture["status"] != depart:
                    return httpx.Response(400, json={"error": {"code": "invoice_not_editable"}})
                facture["status"] = arrivee
                if arrivee == "void":
                    self.abonnements[facture["subscription"]].pop("pending_update", None)
            return httpx.Response(200, json=presenter_facture(facture))
        if chemin == "refunds" and method == "GET":
            depuis = int(filtres.get("created[gte]", 0))
            trouves = [r for r in self.remboursements if filtres.get("payment_intent") in (None, r.get("payment_intent")) and int(r.get("created", 0)) >= depuis]
            return httpx.Response(200, json={"object": "list", "data": trouves, "has_more": False})
        if chemin == "refunds" and method == "POST":
            if dict(data or {}).get("payment_intent") in self.refus:
                return httpx.Response(400, json={"error": {"code": self.motif_refus}})
            cle = (headers or {}).get("Idempotency-Key")
            with self.verrou_remboursement:
                self.cles_remboursements.append(cle)
                with self.remboursement_recu:
                    self.remboursement_recu.notify_all()
                if self.remboursement_bloque and len(self.cles_remboursements) <= self.essais_bloques:
                    return httpx.Response(429 if self.remboursement_bloque == "lock_timeout" else 409, json={"error": {"code": self.remboursement_bloque}})
                if cle in self.remboursements_en_cours:
                    return httpx.Response(409, json={"error": {"type": "idempotency_error", "code": "idempotency_key_in_use"}})
                if cle:
                    self.remboursements_en_cours.add(cle)
            with self.remboursement_recu:
                self.remboursement_recu.wait_for(lambda: len(self.cles_remboursements) >= self.remboursements_attendus, timeout=10)
            with self.verrou_remboursement:
                self.remboursements_en_cours.discard(cle)
                remboursement = next((r for r in self.remboursements if cle and r.get("idempotence") == cle), None)
                if remboursement is None:
                    remboursement = {"id": f"re_{len(self.remboursements) + 1}", "status": self.statut_remboursement, **dict(data or {}), "created": int(time.time()), "idempotence": cle}
                    self.remboursements.append(remboursement)
            return httpx.Response(200, json=remboursement)
        if chemin == "subscriptions/search":
            nom, valeur, exclu = re.fullmatch(r'metadata\["([^"]+)"\]:"([^"]+)"(?: AND -status:"([a-z]+)")?', filtres["query"]).groups()
            trouves = [self.presenter_abonnement(a) for a in self.abonnements.values() if a["metadata"].get(nom) == valeur and a["status"] != exclu]
            return self._page(filtres, trouves)
        if chemin == "subscriptions":
            trouves = [a for a in self.abonnements.values() if a["customer"] == filtres.get("customer")]
            return httpx.Response(200, json={"object": "list", "data": trouves, "has_more": False})
        if chemin.startswith("subscriptions/"):
            abonnement = self.abonnements.get(chemin.split("/", 1)[1])
            if abonnement is None:
                return httpx.Response(404, json={"error": {"message": "inconnu"}})
            if method == "DELETE":
                abonnement["status"] = "canceled"
            if method == "POST":
                self.cles_modifications.append((headers or {}).get("Idempotency-Key"))
                self.modifier(abonnement, dict(data or {}))
            return httpx.Response(200, json=self.presenter_abonnement(abonnement))
        return httpx.Response(400, json={"error": {"message": "chemin inconnu"}})

    def _carte(self, carte, client):
        return {"id": carte, "type": "card", "card": {"fingerprint": self.empreintes.get(client)}}

    def _paiement(self, client):
        return {"id": f"ch_{client}", "customer": client, "payment_method_details": {"card": {"fingerprint": self.empreintes[client]}}}

    def _fiche(self, client, complet):
        fiche = {"id": client, "email": self.adresses[client]}
        if complet:
            siens = [self.presenter_abonnement(a) for a in self.abonnements.values() if a["customer"] == client and a["status"] not in ("canceled", "incomplete_expired")]
            fiche["subscriptions"] = {"object": "list", "data": siens, "has_more": False}
        return fiche

    def _page(self, filtres, trouves):
        debut, taille = int(filtres.get("page", 0)), int(filtres["limit"])
        suite = debut + taille < len(trouves)
        return httpx.Response(200, json={"object": "search_result", "data": trouves[debut:debut + taille], "has_more": suite, "next_page": str(debut + taille) if suite else None})

    def _recherche(self, filtres, champ, valeurs, presenter):
        demande = filtres["query"]
        trouves = [presenter(client) for client, valeur in valeurs.items() if demande.lower() == f'{champ}:"{valeur}"'.lower()]
        return self._page(filtres, trouves)

    def presenter_abonnement(self, abonnement):
        articles = [{**article, "price": {**self.prix.get(article["price"]["id"], {}), **article["price"]}} for article in abonnement["items"]["data"]]
        return {**abonnement, "items": {"data": articles}}

    def _solde(self, abonnement, prix, essai_fini):
        plein = self.prix[prix]["unit_amount"]
        if abonnement["status"] == "trialing":
            return (plein, 0) if essai_fini else (0, 0)
        return plein, self.avoir

    def apercu(self, demande):
        abonnement = self.abonnements[demande["subscription"]]
        prix = demande["subscription_details[items][0][price]"]
        essai_fini = demande.get("subscription_details[trial_end]") == "now"
        plein, avoir = self._solde(abonnement, prix, essai_fini)
        if abonnement.get("cancel_at") and demande.get("subscription_details[cancel_at_period_end]") != "false":
            plein //= 2
        fin = int(time.time()) + 365 * 86400 if plein else abonnement["items"]["data"][0]["current_period_end"]
        lignes = [{"amount": plein, "period": {"end": fin}, "pricing": {"price_details": {"price": prix}}}]
        if avoir:
            lignes.insert(0, {"amount": -avoir, "period": {"end": fin - 86400}, "pricing": {"price_details": {"price": abonnement["items"]["data"][0]["price"]["id"]}}})
        return {"amount_due": plein - avoir, "currency": "eur", "lines": {"data": lignes}}

    def modifier(self, abonnement, demande):
        abonnement["metadata"] |= {nom[9:-1]: valeur for nom, valeur in demande.items() if nom.startswith("metadata[")}
        if "pause_collection[behavior]" in demande:
            abonnement["pause_collection"] = {"behavior": demande["pause_collection[behavior]"]}
        if demande.get("pause_collection") == "":
            abonnement["pause_collection"] = None
        prix = demande.get("items[0][price]")
        if prix is None and demande.get("cancel_at_period_end") == "true":
            abonnement |= {"cancel_at_period_end": True, "cancel_at": abonnement["items"]["data"][0]["current_period_end"]}
        if prix is None:
            return
        article = abonnement["items"]["data"][0]
        assert demande["items[0][id]"] == article["id"]
        if demande["proration_behavior"] == "none":
            article["price"] = {"id": prix}
            abonnement |= {"cancel_at_period_end": False, "cancel_at": None}
            return
        assert demande["payment_behavior"] == "pending_if_incomplete"
        plein, avoir = self._solde(abonnement, prix, demande.get("trial_end") == "now")
        identifiant = self.facture_payee(abonnement["id"], montant=plein - avoir, intention=f"pi_passage_{len(self.factures)}", prix=prix)
        facture = self.factures[identifiant]
        lignes = [{"amount": plein, "pricing": {"price_details": {"price": prix}}}]
        if avoir:
            origine = max((f for f in self.factures.values() if f["subscription"] == abonnement["id"] and f["id"] != identifiant and f["status"] != "void"), key=lambda f: f.get("created", 0))
            provenance = {"proration_details": {"credited_items": {"invoice": origine["id"]}}}
            lignes.insert(0, {"amount": -avoir, "pricing": {"price_details": {"price": article["price"]["id"]}}, "parent": {"type": "subscription_item_details", "subscription_item_details": provenance}})
        facture |= {"billing_reason": "subscription_update", "created": int(time.time()), "lines": {"data": lignes}}
        if self.banque != "accepte" and plein:
            intention = facture["payment_intent"]
            etat = {"verifie": "requires_action", "refuse": "requires_payment_method"}[self.banque]
            self.intentions[intention] = {"id": intention, "status": etat}
            facture |= {"status": "open", "amount_paid": 0, "confirmation_secret": {"type": "payment_intent", "client_secret": f"{intention}_secret_test"}}
            abonnement["pending_update"] = {"expires_at": int(time.time()) + 82800}
            abonnement["latest_invoice"] = presenter_facture(facture)
            return
        self.appliquer_passage(abonnement["id"])

    def appliquer_passage(self, identifiant):
        abonnement = self.abonnements[identifiant]
        facture = self.factures[abonnement["latest_invoice"]["id"] if isinstance(abonnement["latest_invoice"], dict) else abonnement["latest_invoice"]]
        if facture["status"] == "open":
            facture |= {"status": "paid", "amount_paid": sum(ligne["amount"] for ligne in facture["lines"]["data"])}
        article = abonnement["items"]["data"][0]
        article["price"] = {"id": PRIX["pack"]}
        abonnement.pop("pending_update", None)
        abonnement |= {"cancel_at_period_end": False, "cancel_at": None}
        abonnement["latest_invoice"] = facture["id"]
        if facture["amount_paid"]:
            abonnement["status"] = "active"
            article["current_period_end"] = int(time.time()) + 365 * 86400

    def renouveler(self, identifiant):
        abonnement = self.abonnements[identifiant]
        article = abonnement["items"]["data"][0]
        article["current_period_end"] += 365 * 86400
        abonnement["status"] = "active"
        return self.facture_payee(identifiant, montant=self.prix[article["price"]["id"]]["unit_amount"], intention=f"pi_renouvellement_{len(self.factures)}")

    def abonnement(self, identifiant, client, prix, statut="trialing", fin=None):
        self.abonnements[identifiant] = {
            "id": identifiant,
            "customer": client,
            "status": statut,
            "created": int(time.time()),
            "metadata": {},
            "items": {"data": [{"id": f"si_{identifiant}", "price": {"id": prix}, "current_period_end": fin or int(time.time()) + 14 * 86400}]},
        }
        if statut == "trialing" and client not in self.cartes.values():
            self.cartes[f"pm_{identifiant}"] = client
            self.empreintes.setdefault(client, f"empreinte_{client}")
        if statut == "active":
            facture = f"in_auto_{identifiant}"
            self.factures[facture] = {"id": facture, "amount_paid": 4800, "payment_intent": f"pi_auto_{identifiant}", "status": "paid", "subscription": identifiant, "customer": client, "currency": "eur", "prix": prix}
            self.abonnements[identifiant]["latest_invoice"] = facture
        return self.abonnements[identifiant]

    def facture_payee(self, abonnement, montant=4800, intention="pi_1", prix=None):
        prix = prix or self.abonnements[abonnement]["items"]["data"][0]["price"]["id"]
        identifiant = f"in_{sum(1 for nom in self.factures if not nom.startswith('in_auto_')) + 1}"
        self.factures[identifiant] = {"id": identifiant, "amount_paid": montant, "payment_intent": intention, "status": "paid", "subscription": abonnement, "customer": self.abonnements[abonnement]["customer"], "currency": "eur", "prix": prix}
        self.abonnements[abonnement]["latest_invoice"] = identifiant
        return identifiant

    def derniere_session(self) -> dict:
        return [donnees for _, chemin, donnees in self.appels if chemin == "checkout/sessions"][-1]


def signer(corps: bytes, horodatage: int | None = None, secret: str = SECRET_WEBHOOK) -> str:
    horodatage = horodatage or int(time.time())
    signature = hmac.new(secret.encode(), f"{horodatage}.".encode() + corps, hashlib.sha256).hexdigest()
    return f"t={horodatage},v1={signature}"


def envoyer_evenement(client, type_, objet, livemode=False, **options):
    corps = json.dumps({"id": "evt_1", "type": type_, "livemode": livemode, "data": {"object": objet}}).encode()
    return client.post("/billing/webhook", content=corps, headers={"Stripe-Signature": signer(corps, **options), "Content-Type": "application/json"})


RETOUR_BETA = {"features_tried": ["creation"], "alias_lifecycle": "oui", "forwarding_ok": "oui", "problem": "", "unclear": "", "recommend": 9, "recommend_why": ""}


def compte_de(db, cle):
    from app.core.keys import stored_key_id
    from app.models.key import Key

    db.expire_all()
    return db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()


def inscrire_sans_code(client, contact="nouveau@example.com", headers=None):
    from tests.conftest import nouvelle_cle

    cle = nouvelle_cle()
    reponse = client.post("/key/register", json={"key_id": cle, "contact_email": contact, "accept_terms": True}, headers=headers or {})
    assert reponse.status_code == 200, reponse.text
    return cle


def abonner(client, db, stripe, cle, abonnement, offre="pro", statut="active", headers=None):
    from tests.conftest import entetes

    corps = {"plan": offre, "interval": "monthly"}
    session = client.post("/billing/checkout", headers={**entetes(cle), **(headers or {})}, json=corps)
    assert session.status_code == 200, session.text
    compte = compte_de(db, cle)
    stripe.abonnement(abonnement, compte.stripe_customer_id, PRIX["pack"] if offre == "pack" else PRIX["pro_mensuel"], statut=statut)
    evenement = {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": abonnement}
    assert envoyer_evenement(client, "checkout.session.completed", evenement).json() == {"status": "updated"}
    return compte.id, compte.stripe_customer_id


def changer_statut(client, stripe, abonnement, identifiant, client_stripe, statut, type_="customer.subscription.updated"):
    stripe.abonnements[abonnement]["status"] = statut
    objet = {"id": abonnement, "customer": client_stripe, "metadata": {"veilix_key": str(identifiant)}}
    return envoyer_evenement(client, type_, objet)


def resilier(client, stripe, abonnement, identifiant, client_stripe):
    return changer_statut(client, stripe, abonnement, identifiant, client_stripe, "canceled", "customer.subscription.deleted")


def rendre_admin(db, cle):
    from app.core.keys import stored_key_id
    from app.models.key import Key

    db.query(Key).filter(Key.key_id == stored_key_id(cle)).update({Key.is_admin: True})
    db.commit()


@contextmanager
def place_prise(identifiant):
    from app.services import billing_service

    with billing_service._TURNS_GUARD:
        verrou = billing_service._TURNS.setdefault(identifiant, billing_service.Turn()).lock
    try:
        with verrou:
            yield
    finally:
        billing_service._TURNS.pop(identifiant, None)
