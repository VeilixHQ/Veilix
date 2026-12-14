import os
import subprocess
import sys

import pytest
from starlette.requests import Request

from app.core import config, limiter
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
