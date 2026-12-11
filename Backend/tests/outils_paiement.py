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
    en_panne: bool = False

    def request(self, method, url, auth=None, data=None, headers=None, timeout=None):
        chemin = url.split("/v1/", 1)[1]
        self.appels.append((method, chemin, dict(data or {})))
        if self.en_panne:
            return httpx.Response(500, json={"error": {"message": "panne"}})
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
            if method == "DELETE":
                abonnement["status"] = "canceled"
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
