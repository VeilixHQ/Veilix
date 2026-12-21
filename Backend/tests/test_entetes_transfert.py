import pytest

from app.services import email_service
from app.services.inbound_service import list_unsubscribe
from tests.conftest import entetes
from tests.outils_email import SPF_OK, recevoir
from tests.test_reception_et_reponses import alias_actif

DESABONNEMENT = [["List-Unsubscribe", "<mailto:stop@exemple.org>, <https://exemple.org/stop?u=1>"], ["List-Unsubscribe-Post", "List-Unsubscribe=One-Click"]]


def test_lettre_authentifiee_garde_le_lien_https_et_le_clic_unique(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"], en_tetes=SPF_OK + DESABONNEMENT)
    envoye = emails[0]
    assert envoye["h:List-Unsubscribe"] == "<https://exemple.org/stop?u=1>"
    assert envoye["h:List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert "stop@exemple.org" not in envoye["h:List-Unsubscribe"]


def test_lien_mailto_seul_n_est_pas_transmis(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"], en_tetes=SPF_OK + [["List-Unsubscribe", "<mailto:stop@exemple.org>"]])
    assert "h:List-Unsubscribe" not in emails[0]
    assert "h:List-Unsubscribe-Post" not in emails[0]


@pytest.mark.parametrize("verdicts", [[["Verdict-Spf", "SoftFail"]], [["Verdict-Spf", "Pass"], ["Verdict-Spam", "Yes"], ["Verdict-Score", "5"]]])
def test_message_non_authentifie_ou_signale_sans_desabonnement(client, emails, alias_actif, verdicts):
    client.patch("/preferences", headers=entetes(alias_actif["cle"]), json={"receive_suspected_spam": True})
    recevoir(client, alias_actif["alias_email"], en_tetes=verdicts + DESABONNEMENT)
    assert emails
    assert all("h:List-Unsubscribe" not in envoye for envoye in emails)


def test_analyse_des_entetes_de_desabonnement():
    assert list_unsubscribe([("List-Unsubscribe", "<https://a.fr/x>, <https://a.fr/x>")]) == ("<https://a.fr/x>", False)
    assert list_unsubscribe([("List-Unsubscribe", "<https://a.fr/x>"), ("List-Unsubscribe", "<https://b.fr/y>")]) == (None, False)
    assert list_unsubscribe([("List-Unsubscribe", "<http://a.fr/x>")]) == (None, False)
    assert list_unsubscribe([("List-Unsubscribe", "<https://a.fr/x\r\nBcc: z@z.fr>")]) == (None, False)
    assert list_unsubscribe([("List-Unsubscribe", "<https://a.fr/" + "x" * 1200 + ">")]) == (None, False)
    entetes = [("List-Unsubscribe", "<https://a.fr/x>"), ("List-Unsubscribe-Post", "List-Unsubscribe=One-Click"), ("List-Unsubscribe-Post", "List-Unsubscribe=One-Click")]
    assert list_unsubscribe(entetes) == ("<https://a.fr/x>", False)


def test_mails_systeme_repondent_au_support(emails):
    email_service.send_beta_reactivated("aymanhadra13@gmail.com")
    envoye = emails[-1]
    assert envoye["h:Reply-To"] == email_service.SUPPORT_ADDRESS
    assert envoye["h:Auto-Submitted"] == "auto-generated"
    assert envoye["h:X-Auto-Response-Suppress"] == "All"
