import re
import time
from datetime import timedelta

import pytest

from app.core import config, limiter
from app.services import beta_service, cancellation_service, contract_service
from tests.outils_paiement import abonner, changer_statut, compte_de, inscrire_sans_code

DEMANDE = {"name": "Camille Martin", "payment_email": "paiement@example.com", "reference": ""}
LIEN = re.compile(r"/resiliation#t=(\S+)")


@pytest.fixture(autouse=True)
def lance(monkeypatch):
    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))


@pytest.fixture
def abonne(client, db, stripe, emails):
    cle = inscrire_sans_code(client, contact="contact@example.com")
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_1")
    stripe.adresses[client_stripe] = "paiement@example.com"
    stripe.abonnements["sub_1"]["created"] = int(time.time())
    contract_service.send_notices(db)
    emails.clear()
    return cle, identifiant, client_stripe


def demander(client, ip="203.0.113.1", **valeurs):
    return client.post("/billing/resiliation/demande", json={**DEMANDE, **valeurs}, headers={"X-Real-IP": ip})


def jeton(emails):
    return LIEN.search(emails[-1]["text"]).group(1)


def apercu(client, valeur):
    return client.post("/billing/resiliation/apercu", json={"token": valeur})


def confirmer(client, valeur):
    return client.post("/billing/resiliation", json={"token": valeur})


def test_la_demande_seule_ne_resilie_rien_et_envoie_un_lien_au_payeur(client, stripe, emails, abonne):
    reponse = demander(client)
    assert reponse.status_code == 200 and reponse.json() == {"status": "received"}
    [message] = emails
    assert message["to"] == "paiement@example.com" and "Pro mensuel" in message["text"] and "sub_1" in message["text"]
    assert "/en/cancellation#t=" in message["text"]
    assert not stripe.abonnements["sub_1"].get("cancel_at_period_end")


def test_le_lien_montre_le_contrat_puis_resilie_a_la_fin_de_la_periode(client, db, stripe, emails, abonne):
    cle, *_ = abonne
    demander(client)
    lien = jeton(emails)
    vu = apercu(client, lien).json()
    assert (vu["offer"], vu["reference"], vu["state"]) == ("pro-mensuel", "sub_1", "active") and vu["ends_on"]
    assert not stripe.abonnements["sub_1"].get("cancel_at_period_end")
    fait = confirmer(client, lien).json()
    assert (fait["state"], fait["ends_on"]) == ("ending", vu["ends_on"])
    assert stripe.abonnements["sub_1"]["cancel_at_period_end"] is True and stripe.abonnements["sub_1"]["status"] == "active"
    assert compte_de(db, cle).status == "active" and stripe.remboursements == []
    emails.clear()
    contract_service.send_notices(db)
    assert len(emails) == 1 and "résiliation" in emails[0]["subject"].lower()


def test_confirmer_deux_fois_ne_change_rien(client, stripe, emails, abonne):
    demander(client)
    lien = jeton(emails)
    premiere = confirmer(client, lien).json()
    stripe.appels.clear()
    assert confirmer(client, lien).json() == premiere
    assert not [appel for appel in stripe.appels if appel[0] == "POST"]


def test_un_abonnement_deja_resilie_ne_recoit_pas_de_lien(client, stripe, emails, abonne):
    fin = stripe.abonnements["sub_1"]["items"]["data"][0]["current_period_end"]
    stripe.abonnements["sub_1"].update(cancel_at_period_end=True, cancel_at=fin)
    demander(client)
    [message] = emails
    assert "déjà résilié" in message["text"] and "#t=" not in message["text"]


def test_un_abonnement_termine_est_dit_termine(client, stripe, emails, abonne):
    demander(client)
    lien = jeton(emails)
    stripe.abonnements["sub_1"]["status"] = "canceled"
    assert apercu(client, lien).json()["state"] == "ended"
    assert confirmer(client, lien).json()["state"] == "ended"


@pytest.mark.parametrize("statut", ["trialing", "past_due", "unpaid"])
def test_un_essai_ou_un_impaye_se_resilie_aussi(client, stripe, emails, abonne, statut):
    _, identifiant, client_stripe = abonne
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, statut)
    demander(client)
    lien, attente = jeton(emails), statut != "trialing"
    assert apercu(client, lien).json()["payment_pending"] is attente
    corps = confirmer(client, lien).json()
    assert (corps["state"], corps["payment_pending"]) == ("ending", attente)


def test_deux_contrats_au_meme_e_mail_ont_chacun_leur_lien(client, db, stripe, emails, abonne):
    cle = inscrire_sans_code(client, contact="autre@example.com")
    _, client_stripe = abonner(client, db, stripe, cle, "sub_2", "pack")
    stripe.adresses[client_stripe] = "paiement@example.com"
    emails.clear()
    demander(client)
    [message] = emails
    liens = LIEN.findall(message["text"])
    assert len(set(liens)) == 2 and "Pack de lancement" in message["text"]
    confirmer(client, liens[1])
    assert [bool(stripe.abonnements[nom].get("cancel_at_period_end")) for nom in ("sub_1", "sub_2")] == [False, True]


def test_une_adresse_inconnue_recoit_la_meme_reponse_et_le_support_est_prevenu(client, stripe, emails, abonne):
    connue = demander(client)
    emails.clear()
    inconnue = demander(client, payment_email="inconnu@example.com", reference="sub_1", ip="203.0.113.2")
    assert (inconnue.status_code, inconnue.json()) == (connue.status_code, connue.json())
    messages = {e["to"]: e["text"] for e in emails}
    assert set(messages) == {"inconnu@example.com", "support@veilix.fr"}
    assert "#t=" not in "".join(messages.values()) and "support@veilix.fr" in messages["inconnu@example.com"]
    assert "sub_1" not in messages["inconnu@example.com"]
    assert [e["to"] for e in emails] == ["support@veilix.fr", "inconnu@example.com"]
    for attendu in ("Camille Martin", "inconnu@example.com", "sub_1"):
        assert attendu in messages["support@veilix.fr"]


def test_une_panne_de_stripe_confie_la_demande_au_support(client, stripe, emails, abonne):
    stripe.pannes.add("GET customers")
    assert demander(client).status_code == 200
    assert [e["to"] for e in emails] == ["support@veilix.fr"] and "paiement@example.com" in emails[0]["text"]


def test_une_demande_non_transmise_n_est_pas_annoncee_au_client(client, stripe, emails, abonne, monkeypatch):
    from app.services import email_service

    def panne(*_):
        raise email_service.SendError("panne")

    monkeypatch.setattr(email_service, "send_cancellation_to_support", panne)
    assert demander(client, payment_email="inconnu@example.com").status_code == 200
    assert emails == []


def test_un_e_mail_au_client_non_parti_confie_la_demande_au_support(client, stripe, emails, abonne, monkeypatch):
    from app.services import email_service

    envoyer = email_service.send_message

    def panne(data, files=None):
        if data["to"] == "paiement@example.com":
            raise email_service.SendError("panne")
        envoyer(data, files)

    monkeypatch.setattr(email_service, "send_message", panne)
    assert demander(client).status_code == 200
    assert [e["to"] for e in emails] == ["support@veilix.fr"]


def test_un_jeton_modifie_expire_ou_etranger_est_refuse(client, stripe, emails, abonne):
    from app.services import action_service

    valide = cancellation_service.make_token("sub_1")
    autre = cancellation_service.make_token("sub_2").rsplit(".", 1)[1]
    perime = cancellation_service.make_token("sub_1", now=beta_service.now_utc() - timedelta(days=8))
    for faux in ("", "sub_1", valide[:-1] + ("0" if valide[-1] != "0" else "1"), f"{valide.rsplit('.', 1)[0]}.{autre}", perime, action_service.make_token("off", 1)):
        for route in (apercu, confirmer):
            assert route(client, faux).status_code in (400, 422), faux
    assert not stripe.abonnements["sub_1"].get("cancel_at_period_end")
    assert confirmer(client, valide).status_code == 200


def test_une_panne_pendant_la_confirmation_n_annonce_pas_la_resiliation(client, stripe, emails, abonne):
    demander(client)
    lien = jeton(emails)
    stripe.pannes.add("POST subscriptions")
    assert confirmer(client, lien).status_code == 502
    stripe.pannes.clear()
    assert confirmer(client, lien).json()["state"] == "ending"


def test_les_demandes_sont_limitees_par_adresse_ip_et_par_boite(client, stripe, emails, abonne):
    assert [demander(client, ip=f"203.0.113.{n}").status_code for n in range(1, 5)] == [200, 200, 200, 429]
    codes = [demander(client, ip="198.51.100.7", payment_email=f"client{n}@example.com").status_code for n in range(6)]
    assert codes == [200] * 5 + [429]


def test_les_adresses_inconnues_ne_recoivent_plus_rien_au_dela_du_plafond(client, stripe, emails, monkeypatch):
    monkeypatch.setattr(cancellation_service, "UNKNOWN_REPLIES_PER_DAY", 1)
    for n in (1, 2):
        demander(client, ip=f"203.0.113.{n}", payment_email=f"inconnu{n}@example.com")
    assert [e["to"] for e in emails].count("support@veilix.fr") == 2
    assert [e["to"] for e in emails if e["to"] != "support@veilix.fr"] == ["inconnu1@example.com"]


@pytest.mark.parametrize("valeurs", [{"name": "Voir https://piege.example"}, {"payment_email": "pas-une-adresse"}, {"reference": "x" * 81}, {"reference": "voir\npiege"}])
def test_une_demande_piegee_est_refusee(client, stripe, emails, valeurs):
    assert demander(client, **valeurs).status_code == 422 and emails == []


def test_avant_l_ouverture_du_paiement_les_routes_repondent_ferme(client, stripe, monkeypatch):
    monkeypatch.setattr(config, "STRIPE_SECRET_KEY", "")
    lien = cancellation_service.make_token("sub_1")
    assert {demander(client).status_code, apercu(client, lien).status_code, confirmer(client, lien).status_code} == {503}


def test_les_journaux_ne_contiennent_ni_nom_ni_adresse(client, stripe, abonne, caplog):
    stripe.pannes.add("GET customers")
    demander(client)
    assert "Camille" not in caplog.text and "paiement@" not in caplog.text
