import hashlib
import hmac
import json
import time
from dataclasses import dataclass, field

import httpx

SECRET_WEBHOOK = "whsec_test"
PRIX = {"pro_mensuel": "price_pro_m", "pro_annuel": "price_pro_a", "pack": "price_pack"}


@dataclass
class FauxStripe:
    appels: list[tuple[str, str, dict]] = field(default_factory=list)
    abonnements: dict[str, dict] = field(default_factory=dict)
    clients: int = 0

    def request(self, method, url, auth=None, data=None, headers=None, timeout=None):
        chemin = url.split("/v1/", 1)[1]
        self.appels.append((method, chemin, dict(data or {})))
        if chemin == "customers":
            self.clients += 1
            return httpx.Response(200, json={"id": f"cus_{self.clients}"})
        if chemin == "checkout/sessions":
            return httpx.Response(200, json={"id": "cs_1", "url": "https://checkout.stripe.test/c/cs_1"})
        if chemin == "billing_portal/sessions":
            return httpx.Response(200, json={"url": "https://billing.stripe.test/p/1"})
        if chemin.startswith("subscriptions/"):
            abonnement = self.abonnements.get(chemin.split("/", 1)[1])
            if abonnement is None:
                return httpx.Response(404, json={"error": {"message": "inconnu"}})
            return httpx.Response(200, json=abonnement)
        return httpx.Response(400, json={"error": {"message": "chemin inconnu"}})

    def abonnement(self, identifiant, client, prix, statut="trialing", fin=None):
        self.abonnements[identifiant] = {
            "id": identifiant,
            "customer": client,
            "status": statut,
            "metadata": {},
            "items": {"data": [{"price": {"id": prix}, "current_period_end": fin or int(time.time()) + 14 * 86400}]},
        }
        return self.abonnements[identifiant]

    def derniere_session(self) -> dict:
        return [donnees for _, chemin, donnees in self.appels if chemin == "checkout/sessions"][-1]


def signer(corps: bytes, horodatage: int | None = None, secret: str = SECRET_WEBHOOK) -> str:
    horodatage = horodatage or int(time.time())
    signature = hmac.new(secret.encode(), f"{horodatage}.".encode() + corps, hashlib.sha256).hexdigest()
    return f"t={horodatage},v1={signature}"


def envoyer_evenement(client, type_, objet, **options):
    corps = json.dumps({"id": "evt_1", "type": type_, "data": {"object": objet}}).encode()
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
