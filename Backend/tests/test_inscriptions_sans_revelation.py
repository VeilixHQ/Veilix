from tests.test_beta_e2e_et_anti_abus import beta, envoyes_a, postuler
from tests.test_liste_lancement import inscrire_liste, lancement


def _empreinte(reponse):
    return reponse.status_code, reponse.json(), reponse.headers.get("content-type")


def test_liste_de_lancement_repond_pareil_pour_une_adresse_deja_inscrite(client, emails, lancement):
    nouvelle = inscrire_liste(client, "deja.inscrite@example.com")
    doublon = inscrire_liste(client, "deja.inscrite@example.com")
    inconnue = inscrire_liste(client, "jamais.vue@example.com")
    assert _empreinte(nouvelle) == _empreinte(doublon) == _empreinte(inconnue)
    assert nouvelle.status_code == 202
    assert [e["to"] for e in emails].count("deja.inscrite@example.com") == 1


def test_beta_repond_pareil_pour_une_adresse_deja_inscrite(client, emails, beta):
    nouvelle = postuler(client, "beta.inscrite@example.com")
    doublon = postuler(client, "beta.inscrite@example.com")
    inconnue = postuler(client, "beta.jamais.vue@example.com")
    assert _empreinte(nouvelle) == _empreinte(doublon) == _empreinte(inconnue)
    assert nouvelle.status_code == 202
    assert len(envoyes_a(emails, "beta.inscrite@example.com")) == 1
