from datetime import timedelta

import pytest

from app.core import config

INVITATION = "lien-secret-de-test"


@pytest.fixture
def beta(monkeypatch):
    reglages = {
        "BETA_PRIVATE_INVITE_TOKEN": INVITATION,
        "BETA_PRIVATE_SEATS": 2,
        "BETA_PRIVATE_OPENS_AT": None,
        "BETA_PRIVATE_SIGNUPS_CLOSE_AT": None,
        "BETA_PRIVATE_ENDS_AT": None,
        "BETA_CODE_VALID_DAYS": 7,
        "LAUNCH_AT": None,
    }
    for nom, valeur in reglages.items():
        monkeypatch.setattr(config, nom, valeur)


@pytest.fixture
def adresse_ip(monkeypatch):
    from app.core import limiter

    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    return lambda n: {"X-Real-IP": f"198.51.{n // 250}.{n % 250 + 1}"}


@pytest.mark.parametrize("bruit", [
    {"consent": True, "invitation": "mauvais-lien"},
    {"consent": True},
    {"consent": False, "invitation": INVITATION},
])
def test_requetes_refusees_ne_ferment_pas_la_beta(client, beta, emails, adresse_ip, bruit):
    for numero in range(config.BETA_SIGNUP_GLOBAL_PER_HOUR + 5):
        reponse = client.post("/beta/signup", json={"email": f"bruit{numero}@example.com", **bruit}, headers=adresse_ip(numero))
        assert reponse.status_code in (400, 403, 409)
    reponse = client.post("/beta/signup", json={"email": "invite@example.com", "consent": True, "invitation": INVITATION}, headers=adresse_ip(5000))
    assert reponse.status_code == 202, reponse.text


def test_inscriptions_repetees_ne_ferment_pas_la_beta(client, beta, emails, adresse_ip):
    corps = {"email": "deja@example.com", "consent": True, "invitation": INVITATION}
    for numero in range(config.BETA_SIGNUP_GLOBAL_PER_HOUR + 5):
        assert client.post("/beta/signup", json=corps, headers=adresse_ip(numero)).status_code == 202
    reponse = client.post("/beta/signup", json={"email": "invite@example.com", "consent": True, "invitation": INVITATION}, headers=adresse_ip(5000))
    assert reponse.status_code == 202, reponse.text


def test_plafond_global_de_la_beta_toujours_applique(client, beta, emails, adresse_ip):
    for numero in range(config.BETA_SIGNUP_GLOBAL_PER_HOUR):
        corps = {"email": f"candidat{numero}@example.com", "consent": True, "invitation": INVITATION}
        assert client.post("/beta/signup", json=corps, headers=adresse_ip(numero)).status_code == 202
    corps = {"email": "un-de-trop@example.com", "consent": True, "invitation": INVITATION}
    assert client.post("/beta/signup", json=corps, headers=adresse_ip(5000)).status_code == 429


def test_requetes_refusees_ne_ferment_pas_la_liste_de_lancement(client, emails, monkeypatch, adresse_ip):
    from app.services import beta_service

    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() + timedelta(days=30))
    monkeypatch.setattr(config, "PUBLIC_BETA_AT", None)
    for numero in range(config.BETA_SIGNUP_GLOBAL_PER_HOUR + 5):
        corps = {"email": f"bruit{numero}@example.com", "consent": False}
        assert client.post("/launch/signup", json=corps, headers=adresse_ip(numero)).status_code == 400
    assert emails == []
    reponse = client.post("/launch/signup", json={"email": "curieux@example.com", "consent": True}, headers=adresse_ip(5000))
    assert reponse.status_code == 202, reponse.text


def test_plafond_global_du_lancement_toujours_applique(client, emails, monkeypatch, adresse_ip):
    from app.services import beta_service

    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() + timedelta(days=30))
    monkeypatch.setattr(config, "PUBLIC_BETA_AT", None)
    for numero in range(config.BETA_SIGNUP_GLOBAL_PER_HOUR):
        corps = {"email": f"curieux{numero}@example.com", "consent": True}
        assert client.post("/launch/signup", json=corps, headers=adresse_ip(numero)).status_code == 202
    assert client.post("/launch/signup", json={"email": "un-de-trop@example.com", "consent": True}, headers=adresse_ip(5000)).status_code == 429


def _alertes(emails):
    return [e for e in emails if "support@veilix.fr" in e["to"] and "plafond" in e["subject"]]


def test_le_support_est_prevenu_une_fois_a_la_moitie_du_plafond(db, emails, monkeypatch):
    from app.core import rate_limit
    from app.services import beta_service

    monkeypatch.setattr(config, "REGISTER_GLOBAL_PER_HOUR", 4)
    rate_limit.record("register-global", "all", 3600)
    assert beta_service.tick(db)["registrations_watched"] == 0
    rate_limit.record("register-global", "all", 3600)
    assert [beta_service.tick(db)["registrations_watched"] for _ in range(2)] == [1, 0]
    [avis] = _alertes(emails)
    assert "2 inscriptions" in avis["text"] and "plafond de 4" in avis["text"]


def test_une_alerte_de_plafond_non_partie_est_renvoyee(db, emails, monkeypatch):
    from app.core import rate_limit
    from app.services import beta_service, email_service, launch_service

    def panne(*_):
        raise RuntimeError

    monkeypatch.setattr(config, "REGISTER_GLOBAL_PER_HOUR", 2)
    rate_limit.record("register-global", "all", 3600)
    with monkeypatch.context() as coupure:
        coupure.setattr(email_service, "send_registrations_busy_to_support", panne, raising=False)
        assert launch_service.watch_registrations(beta_service.now_utc()) == 0
    assert launch_service.watch_registrations(beta_service.now_utc()) == 1
    assert len(_alertes(emails)) == 1
