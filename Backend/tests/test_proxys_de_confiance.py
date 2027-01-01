import os
import subprocess
import sys

import pytest
from starlette.requests import Request

from app.core import config, limiter, rate_limit
from tests.conftest import BACKEND


def _requete(pair, entetes=(("x-real-ip", "203.0.113.7"),)):
    return Request({"type": "http", "headers": [(k.encode(), v.encode()) for k, v in entetes], "client": (pair, 1234)})


@pytest.fixture
def derriere_le_proxy(monkeypatch):
    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    return monkeypatch


@pytest.mark.parametrize("pair", ["127.0.0.1", "::1", "172.18.0.1", "10.0.3.4", "192.168.1.20", "::ffff:172.17.0.1"])
def test_en_tete_cru_quand_le_pair_est_un_proxy_local_ou_docker(derriere_le_proxy, pair):
    assert limiter.client_ip(_requete(pair)) == "203.0.113.7"


@pytest.mark.parametrize("pair", ["198.51.100.20", "2001:db8::5", "testclient"])
def test_en_tete_ignore_quand_le_pair_n_est_pas_un_proxy_de_confiance(derriere_le_proxy, pair):
    assert limiter.client_ip(_requete(pair)) == pair


def test_en_tete_forge_par_un_client_direct_ignore_par_la_limite(client, derriere_le_proxy):
    from fastapi.testclient import TestClient

    from app.main import app
    from tests.conftest import nouvelle_cle

    direct = TestClient(app, client=("198.51.100.20", 40000))
    codes = [
        direct.post("/key/register", json={"key_id": nouvelle_cle()}, headers={"X-Real-IP": f"203.0.113.{i}"}).status_code
        for i in range(21)
    ]
    assert 429 not in codes[:20]
    assert codes[20] == 429


def test_liste_des_proxys_de_confiance_configurable(derriere_le_proxy):
    derriere_le_proxy.setattr(limiter, "TRUSTED_PROXIES", config.parse_networks("198.51.100.0/24"))
    assert limiter.client_ip(_requete("198.51.100.20")) == "203.0.113.7"
    assert limiter.client_ip(_requete("172.18.0.1")) == "172.18.0.1"


def _configuration(**reglages):
    env = dict(os.environ, **reglages)
    script = "from app.core import config, limiter; print(sorted(str(n) for n in config.TRUSTED_PROXIES))"
    return subprocess.run([sys.executable, "-c", script], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)


def test_proxys_de_confiance_par_defaut():
    env = {k: v for k, v in os.environ.items() if k != "TRUSTED_PROXIES"}
    resultat = subprocess.run(
        [sys.executable, "-c", "from app.core import config; print(' '.join(sorted(str(n) for n in config.TRUSTED_PROXIES)))"],
        cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60,
    )
    assert resultat.returncode == 0, resultat.stderr
    assert set(resultat.stdout.split()) == {"127.0.0.0/8", "::1/128", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"}


def test_proxys_de_confiance_lus_depuis_la_variable():
    resultat = _configuration(TRUSTED_PROXIES=" 172.20.0.0/16 , 127.0.0.1 ")
    assert resultat.returncode == 0, resultat.stderr
    assert resultat.stdout.strip() == "['127.0.0.1/32', '172.20.0.0/16']"


def test_proxy_de_confiance_invalide_refuse_au_demarrage():
    resultat = _configuration(TRUSTED_PROXIES="172.20.0.0/16,pas-un-reseau")
    assert resultat.returncode != 0
    assert "TRUSTED_PROXIES" in resultat.stderr


def _derriere_caddy():
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app, client=("127.0.0.1", 40000))


def test_limite_par_ip_non_contournee_par_un_prefixe_ipv6_plus_large(client, derriere_le_proxy):
    client = _derriere_caddy()
    codes = [
        client.post("/key/check-code", json={"access_code": "VEILIX-PRIV-AAAAA-BBBBB"}, headers={"X-Real-IP": f"2001:db8:1:{numero:x}::1"}).status_code
        for numero in range(41)
    ]
    assert 429 not in codes[:40]
    assert codes[40] == 429
    assert client.post("/key/check-code", json={"access_code": "VEILIX-PRIV-AAAAA-BBBBB"}, headers={"X-Real-IP": "2001:db8:2::1"}).status_code == 200


def test_plafond_global_des_inscriptions_par_heure(client, derriere_le_proxy, monkeypatch):
    from tests.conftest import code_d_acces, corps_d_inscription, nouvelle_cle

    client = _derriere_caddy()
    monkeypatch.setattr(config, "REGISTER_GLOBAL_PER_HOUR", 2)
    refus = client.post("/key/register", json={"key_id": nouvelle_cle(), "accept_terms": True}, headers={"X-Real-IP": "198.51.100.1"})
    assert refus.status_code == 403
    codes = [
        client.post("/key/register", json=corps_d_inscription(nouvelle_cle(), code_d_acces()), headers={"X-Real-IP": f"198.51.100.{10 + numero}"}).status_code
        for numero in range(3)
    ]
    assert codes == [200, 200, 429]


def _inscrire_depuis(client, adresse):
    from tests.conftest import corps_d_inscription, nouvelle_cle

    corps = {**corps_d_inscription(nouvelle_cle(), None), "contact_email": "nouveau@example.com"}
    corps.pop("access_code", None)
    return client.post("/key/register", json=corps, headers={"X-Real-IP": adresse}).status_code


@pytest.fixture
def inscriptions_ouvertes(monkeypatch, stripe):
    from datetime import timedelta

    from app.services import beta_service

    monkeypatch.setattr(config, "PUBLIC_BETA_AT", beta_service.now_utc() - timedelta(days=2))
    monkeypatch.setattr(config, "REGISTER_GLOBAL_PER_HOUR", 10)
    return _derriere_caddy()


def test_quelques_adresses_ne_bloquent_pas_les_nouveaux_inscrits(client, derriere_le_proxy, inscriptions_ouvertes):
    codes = [_inscrire_depuis(inscriptions_ouvertes, f"198.{rang % 3}.100.1") for rang in range(30)]
    assert codes.count(200) == 3 + 5
    assert _inscrire_depuis(inscriptions_ouvertes, "203.0.113.7") == 200


def test_un_grand_reseau_ipv6_ne_compte_pas_comme_autant_de_nouveaux_inscrits(client, derriere_le_proxy, inscriptions_ouvertes):
    codes = [_inscrire_depuis(inscriptions_ouvertes, f"2001:db8:1:{rang:x}::1") for rang in range(20)]
    assert codes.count(200) == 1 + 5
    assert _inscrire_depuis(inscriptions_ouvertes, "2001:db8:2::1") == 200


def test_plafond_des_inscriptions_conserve_pour_les_nouveaux_inscrits(client, derriere_le_proxy, inscriptions_ouvertes):
    codes = [_inscrire_depuis(inscriptions_ouvertes, f"198.{rang}.100.1") for rang in range(12)]
    assert codes == [200] * 10 + [429] * 2


def test_inscription_refusee_ne_prend_aucune_place(client, derriere_le_proxy, inscriptions_ouvertes):
    refus = {"key_id": "a" * 64, "access_code": "VEILIX-PRIV-AAAAA-BBBBB", "accept_terms": True}
    assert inscriptions_ouvertes.post("/key/register", json=refus, headers={"X-Real-IP": "198.51.100.1"}).status_code == 403
    codes = [_inscrire_depuis(inscriptions_ouvertes, "198.51.100.1") for _ in range(8)]
    assert codes == [200] * 6 + [429] * 2


@pytest.mark.parametrize("bloc", ["2001:db8:{:x}::1", "198.51.{}.1"])
def test_un_grand_bloc_ne_ferme_pas_les_inscriptions(client, derriere_le_proxy, inscriptions_ouvertes, bloc):
    derriere_le_proxy.setattr(config, "REGISTER_GLOBAL_PER_HOUR", 20)
    codes = [_inscrire_depuis(inscriptions_ouvertes, bloc.format(rang)) for rang in range(24)]
    assert codes == [200] * (5 + 10) + [429] * 9
    assert [_inscrire_depuis(inscriptions_ouvertes, "192.0.2.9") for _ in range(6)] == [200] + [429] * 5
    assert [_inscrire_depuis(inscriptions_ouvertes, adresse) for adresse in ("2001:dba:1::1", "203.0.113.7")] == [200, 200]


def test_un_refus_laisse_au_reseau_sa_premiere_place(client, derriere_le_proxy, inscriptions_ouvertes):
    codes = [_inscrire_depuis(inscriptions_ouvertes, f"2001:db8:{rang:x}::1") for rang in range(8)]
    assert codes == [200] * (2 + 5) + [429]
    assert rate_limit.count("register-first", "2001:db8:6::/48", 3600) == 1
    assert rate_limit.count("register-first", "2001:db8:7::/48", 3600) == 0


@pytest.mark.parametrize("reseau, bloc", [
    ("203.0.113.7", "203.0.0.0/16"),
    ("2001:db8:1::/48", "2001:db8::/32"),
    ("2001::/16", "2001::/16"),
    ("testclient", "testclient"),
])
def test_grand_bloc_d_un_reseau(reseau, bloc):
    assert rate_limit.block_of(reseau) == bloc
