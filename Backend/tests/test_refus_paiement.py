from tests.conftest import entetes
from tests.outils_paiement import inscrire_sans_code
from tests.test_retractation import DEMANDE, lance

SUPPORT = "support@veilix.fr"


def test_la_session_de_paiement_d_un_autre_compte_reste_introuvable(client, stripe):
    proprietaire = inscrire_sans_code(client)
    curieux = inscrire_sans_code(client, contact="curieux@example.com")
    for cle in (proprietaire, curieux):
        assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "yearly"}).status_code == 200
    assert client.get("/billing/session/cs_1", headers=entetes(proprietaire)).status_code == 200
    assert client.get("/billing/session/cs_1", headers=entetes(curieux)).status_code == 404


def test_le_formulaire_de_retractation_est_limite_a_cinq_envois_par_heure(client, stripe, emails):
    codes = [client.post("/billing/retractation/demande", json={**DEMANDE, "email": f"personne{numero}@example.com"}).status_code for numero in range(6)]
    assert codes == [200] * 5 + [429]
    assert len([e for e in emails if e["to"] == SUPPORT]) == 5


def test_l_etat_de_la_retractation_est_limite_a_trente_lectures_par_minute(client, stripe):
    cle = inscrire_sans_code(client)
    codes = [client.get("/billing/retractation", headers=entetes(cle)).status_code for _ in range(31)]
    assert codes == [200] * 30 + [429]
