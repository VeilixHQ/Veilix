import os
import subprocess

import pytest
import sys
from pathlib import Path

from tests.conftest import entetes, inscrire

BACKEND = Path(__file__).resolve().parent.parent
DEPLOY = BACKEND.parent / "deploy" / "app"
CLE_MAITRESSE_SCALEWAY = {"KEK_PROVIDER": "scaleway", "KEK_SCALEWAY_KEY_ID": "cle-de-test", "KEK_SCALEWAY_SECRET_KEY": "secret-de-test"}


RECEPTION_DE_PRODUCTION = {"STALWART_INBOUND_HOST": "veilix-api"}


def demarrer_la_configuration(**reglages):
    env = dict(os.environ, **RECEPTION_DE_PRODUCTION)
    env.update(reglages)
    return subprocess.run([sys.executable, "-c", "import app.core.config"], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)


def test_en_tetes_de_securite(client):
    reponse = client.get("/")
    assert reponse.headers["x-content-type-options"] == "nosniff"
    assert reponse.headers["x-frame-options"] == "DENY"
    assert reponse.headers["referrer-policy"] == "no-referrer"
    assert reponse.headers["cache-control"] == "no-store"
    assert "strict-transport-security" not in reponse.headers


def test_seul_get_lit_une_donnee(client, emails):
    cle = inscrire(client)
    emails.clear()
    for chemin in ("/", "/beta/status", "/billing/retractation", "/account/export"):
        reponse = client.head(chemin, headers=entetes(cle))
        assert (reponse.status_code, reponse.headers["allow"], reponse.content) == (405, "GET", b"")
        assert reponse.headers["x-content-type-options"] == "nosniff"
    assert emails == []


def test_cors_refuse_une_origine_etrangere(client):
    reponse = client.options("/key/verify", headers={"Origin": "https://pirate.example", "Access-Control-Request-Method": "POST"})
    assert reponse.status_code == 400
    assert "access-control-allow-origin" not in reponse.headers


def test_cors_accepte_le_site_sans_cookies(client):
    reponse = client.options("/key/verify", headers={"Origin": "https://app.veilix.test", "Access-Control-Request-Method": "POST"})
    assert reponse.status_code == 200
    assert reponse.headers["access-control-allow-origin"] == "https://app.veilix.test"
    assert "access-control-allow-credentials" not in reponse.headers


def test_en_production_documentation_masquee_et_hsts_actif():
    script = (
        "from fastapi.testclient import TestClient\n"
        "from app.main import app\n"
        "c = TestClient(app)\n"
        "print(c.get('/docs').status_code, c.get('/redoc').status_code, c.get('/openapi.json').status_code)\n"
        "print(c.get('/').headers.get('strict-transport-security'))\n"
    )
    env = dict(os.environ, **RECEPTION_DE_PRODUCTION, APP_ENV="production", CLIENT_IP_HEADER="X-Real-IP", **CLE_MAITRESSE_SCALEWAY)
    resultat = subprocess.run([sys.executable, "-c", script], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)
    assert resultat.returncode == 0, resultat.stderr
    codes, hsts = resultat.stdout.strip().splitlines()
    assert codes == "404 404 404"
    assert hsts == "max-age=31536000; includeSubDomains"


def test_ip_cliente_ignore_les_en_tetes_par_defaut(client):
    from tests.conftest import nouvelle_cle

    codes = [
        client.post("/key/register", json={"key_id": nouvelle_cle()}, headers={"X-Real-IP": f"10.0.0.{i}", "X-Forwarded-For": f"10.0.1.{i}"}).status_code
        for i in range(21)
    ]
    assert 429 not in codes[:20]
    assert codes[20] == 429


def test_ip_cliente_lue_depuis_l_en_tete_du_proxy_si_configure(monkeypatch):
    from starlette.requests import Request

    from app.core import limiter

    requete = Request({"type": "http", "headers": [(b"x-real-ip", b"203.0.113.7")], "client": ("10.0.0.1", 1234)})
    assert limiter.client_ip(requete) == "10.0.0.1"
    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    assert limiter.client_ip(requete) == "203.0.113.7"
    sans_entete = Request({"type": "http", "headers": [], "client": ("10.0.0.1", 1234)})
    assert limiter.client_ip(sans_entete) == "10.0.0.1"


def _requete(entetes):
    from starlette.requests import Request

    return Request({"type": "http", "headers": [(k.encode(), v.encode()) for k, v in entetes], "client": ("10.0.0.1", 1234)})


def test_x_forwarded_for_ne_retient_que_l_adresse_ajoutee_par_le_proxy(monkeypatch):
    from app.core import limiter

    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Forwarded-For")
    assert limiter.client_ip(_requete([("x-forwarded-for", "1.2.3.4, 203.0.113.7")])) == "203.0.113.7"
    assert limiter.client_ip(_requete([("x-forwarded-for", "203.0.113.7")])) == "203.0.113.7"


def test_ip_invalide_dans_l_en_tete_est_ignoree(monkeypatch):
    from app.core import limiter

    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    for valeur in ("pas-une-ip", "203.0.113.7, 1.2.3.4", "' OR 1=1", "a" * 300):
        assert limiter.client_ip(_requete([("x-real-ip", valeur)])) == "10.0.0.1"
    assert limiter.client_ip(_requete([("x-real-ip", " 2001:db8::1 ")])) == "2001:db8::1"


def test_variation_d_ecriture_d_une_ip_ne_change_pas_de_compartiment(monkeypatch):
    from app.core import limiter

    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    assert limiter.client_ip(_requete([("x-real-ip", "2001:DB8:0:0::1")])) == "2001:db8::1"
    assert limiter.client_ip(_requete([("x-real-ip", "::ffff:203.0.113.7")])) == "203.0.113.7"


def test_ipv6_d_un_meme_reseau_partage_un_compartiment(monkeypatch):
    from app.core import limiter

    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    premier = limiter.rate_bucket(_requete([("x-real-ip", "2001:db8:1:2::1")]))
    second = limiter.rate_bucket(_requete([("x-real-ip", "2001:db8:1:2:ffff::9")]))
    autre = limiter.rate_bucket(_requete([("x-real-ip", "2001:db8:1:3::1")]))
    assert premier == second == "2001:db8:1:2::/64"
    assert autre != premier
    assert limiter.rate_bucket(_requete([("x-real-ip", "203.0.113.7")])) == "203.0.113.7"
    assert limiter.rate_bucket(_requete([("x-real-ip", "::ffff:203.0.113.7")])) == "203.0.113.7"


def test_limite_par_ip_partagee_par_les_adresses_d_un_meme_reseau_ipv6(client, monkeypatch):
    from fastapi import HTTPException

    from app.core import limiter, rate_limit

    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    limite = rate_limit.ip_limit("essai-ipv6", 1, 60)
    limite(_requete([("x-real-ip", "2001:db8:1:2::1")]))
    limite(_requete([("x-real-ip", "2001:db8:1:3::1")]))
    with pytest.raises(HTTPException) as refus:
        limite(_requete([("x-real-ip", "2001:db8:1:2:abcd::7")]))
    assert refus.value.status_code == 429


def test_production_refuse_de_demarrer_sans_secrets():
    env = {k: v for k, v in os.environ.items() if k not in ("HMAC_SECRET",)}
    env.update(APP_ENV="production", HMAC_SECRET="", **CLE_MAITRESSE_SCALEWAY)
    resultat = subprocess.run([sys.executable, "-c", "import app.core.config"], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)
    assert resultat.returncode != 0
    assert "Configuration de production incomplète" in resultat.stderr


@pytest.mark.parametrize("reglages, message", [
    ({"FRONTEND_URL": "http://localhost:3000"}, "FRONTEND_URL"),
    ({"CORS_ORIGINS": "https://veilix.fr,http://localhost:3000"}, "CORS_ORIGINS"),
    ({"FRONTEND_URL": "http://veilix.fr"}, "FRONTEND_URL"),
    ({"CLIENT_IP_HEADER": ""}, "CLIENT_IP_HEADER"),
    ({"ENCRYPTION_KEY": "abc"}, "ENCRYPTION_KEY"),
    ({"ENCRYPTION_KEY": "clé invalide !"}, "ENCRYPTION_KEY"),
    ({"KEK_PROVIDER": "scaleway", "KEK_SCALEWAY_KEY_ID": "cle-1", "KEK_SCALEWAY_SECRET_KEY": "jeton", "KEK_SCALEWAY_API": "http://api.scaleway.com"}, "KEK_SCALEWAY_API"),
    ({"KEK_PROVIDER": "transit", "KEK_TRANSIT_ADDR": "http://bao:8200", "KEK_TRANSIT_TOKEN": "jeton"}, "KEK_TRANSIT_ADDR"),
])
def test_production_refuse_une_configuration_locale(reglages, message):
    env = dict(os.environ, **RECEPTION_DE_PRODUCTION, APP_ENV="production", CLIENT_IP_HEADER="X-Real-IP", FRONTEND_URL="https://veilix.fr", CORS_ORIGINS="https://veilix.fr", **CLE_MAITRESSE_SCALEWAY)
    env.update(reglages)
    resultat = subprocess.run([sys.executable, "-c", "import app.core.config"], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)
    assert resultat.returncode != 0
    assert message in resultat.stderr


@pytest.mark.parametrize("fournisseur", [
    CLE_MAITRESSE_SCALEWAY,
    {"KEK_PROVIDER": "transit", "KEK_TRANSIT_ADDR": "https://bao.veilix.test:8200", "KEK_TRANSIT_TOKEN": "jeton"},
])
def test_production_demarre_avec_une_configuration_complete(fournisseur):
    env = dict(os.environ, **RECEPTION_DE_PRODUCTION, APP_ENV="production", CLIENT_IP_HEADER="X-Real-IP", FRONTEND_URL="https://veilix.fr", CORS_ORIGINS="https://veilix.fr,https://www.veilix.fr")
    env.update(fournisseur)
    resultat = subprocess.run([sys.executable, "-c", "import app.core.config"], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)
    assert resultat.returncode == 0, resultat.stderr


PRODUCTION_COMPLETE = {"CLIENT_IP_HEADER": "X-Real-IP", "FRONTEND_URL": "https://veilix.fr", "CORS_ORIGINS": "https://veilix.fr"}


def test_production_refuse_une_cle_maitresse_locale():
    resultat = demarrer_la_configuration(APP_ENV="production", KEK_PROVIDER="local", **PRODUCTION_COMPLETE)
    assert resultat.returncode != 0
    assert "KEK_PROVIDER" in resultat.stderr


def test_staging_garde_les_controles_de_production_avec_une_cle_locale():
    assert demarrer_la_configuration(APP_ENV="staging", KEK_PROVIDER="local", **PRODUCTION_COMPLETE).returncode == 0
    refus = demarrer_la_configuration(APP_ENV="staging", KEK_PROVIDER="local", **dict(PRODUCTION_COMPLETE, CLIENT_IP_HEADER=""))
    assert refus.returncode != 0
    assert "CLIENT_IP_HEADER" in refus.stderr


@pytest.mark.parametrize("valeur", ["prod", "prodution", "live", ""])
def test_environnement_inconnu_refuse(valeur):
    resultat = demarrer_la_configuration(APP_ENV=valeur, **CLE_MAITRESSE_SCALEWAY, **PRODUCTION_COMPLETE)
    assert resultat.returncode != 0
    assert "APP_ENV" in resultat.stderr


def test_gabarit_de_production_place_la_cle_maitresse_chez_scaleway():
    lignes = (DEPLOY / "env.example").read_text(encoding="utf-8").splitlines()
    assert "KEK_PROVIDER=scaleway" in lignes
    assert "APP_ENV=production" in lignes


def test_la_pile_impose_un_environnement_explicite_a_l_api():
    compose = (DEPLOY / "compose.yml").read_text(encoding="utf-8")
    service_api = compose.split("\n  api:\n", 1)[1].split("\n  web:\n", 1)[0]
    assert "APP_ENV: ${APP_ENV:?}" in service_api


def test_aucun_journal_d_acces_avec_les_ip():
    import logging

    import app.main

    assert logging.getLogger("uvicorn.access").disabled is True


def test_api_renvoie_une_csp_qui_interdit_tout(client):
    reponse = client.get("/beta/status")
    csp = reponse.headers["content-security-policy"]
    assert "default-src 'none'" in csp
    assert "frame-ancestors 'none'" in csp
    assert reponse.headers["x-content-type-options"] == "nosniff"


def test_erreur_interne_garde_les_en_tetes_de_securite(monkeypatch):
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services import pwned_service

    def panne(prefixe):
        raise RuntimeError("panne")

    monkeypatch.setattr(pwned_service, "password_range", panne)
    reponse = TestClient(app, raise_server_exceptions=False).get("/tools/pwned-passwords/ABCDE")
    assert reponse.status_code == 500
    assert reponse.text == "Internal Server Error"
    assert reponse.headers["x-content-type-options"] == "nosniff"
    assert reponse.headers["cache-control"] == "no-store"
    assert "default-src 'none'" in reponse.headers["content-security-policy"]


def test_pre_vol_cors_garde_les_en_tetes_de_securite(client):
    reponse = client.options("/key/verify", headers={"Origin": "https://app.veilix.test", "Access-Control-Request-Method": "POST"})
    assert reponse.status_code == 200
    assert reponse.headers["x-content-type-options"] == "nosniff"
    assert reponse.headers["cache-control"] == "no-store"
    assert reponse.headers["x-frame-options"] == "DENY"


REGLAGES_REELS = {
    "KEK_PROVIDER": "scaleway",
    "KEK_SCALEWAY_KEY_ID": "cle-reelle",
    "KEK_SCALEWAY_SECRET_KEY": "secret-reel",
    "KEK_TRANSIT_ADDR": "https://coffre.example",
    "KEK_TRANSIT_TOKEN": "jeton-reel",
    "STRIPE_SECRET_KEY": "sk_live_reelle",
    "STRIPE_WEBHOOK_SECRET": "whsec_reel",
    "STRIPE_API_URL": "https://api.stripe.com",
    "CLIENT_IP_HEADER": "X-Real-IP",
    "ADMIN_ALLOWED_IPS": "198.51.100.7",
    "STATS_API_TOKEN": "jeton-statistiques-reel",
    "CUSTOM_DOMAINS_ENABLED": "true",
    "STALWART_INBOUND_HOST": "veilix-prod-api",
}


def test_les_tests_ignorent_les_reglages_reels_d_un_fichier_env(tmp_path):
    (tmp_path / ".env").write_text("".join(f"{nom}={valeur}\n" for nom, valeur in REGLAGES_REELS.items()), encoding="utf-8")
    script = (
        "import tests.conftest\n"
        "from app.core import config\n"
        "print(config.KEK_PROVIDER, bool(config.KEK_SCALEWAY_SECRET_KEY or config.KEK_TRANSIT_TOKEN), bool(config.STRIPE_SECRET_KEY or config.STRIPE_WEBHOOK_SECRET))\n"
        "print(config.STRIPE_API_URL, repr(config.CLIENT_IP_HEADER), config.CUSTOM_DOMAINS_ENABLED, repr(config.STALWART_INBOUND_HOST))\n"
        "print(len(config.ADMIN_ALLOWED_IPS), repr(config.STATS_API_TOKEN))\n"
    )
    env = {nom: valeur for nom, valeur in os.environ.items() if nom not in REGLAGES_REELS}
    env["PYTHONPATH"] = str(BACKEND)
    resultat = subprocess.run([sys.executable, "-c", script], cwd=tmp_path, env=env, capture_output=True, text=True, timeout=60)
    assert resultat.returncode == 0, resultat.stderr
    cle, secrets_cle, secrets_paiement = resultat.stdout.splitlines()[0].split()
    assert (cle, secrets_cle, secrets_paiement) == ("local", "False", "False")
    url_stripe, entete_ip, domaines, reception = resultat.stdout.splitlines()[1].split()
    assert url_stripe.endswith(".invalid")
    assert (entete_ip, domaines, reception) == ("''", "False", "''")
    assert resultat.stdout.splitlines()[2].split() == ["0", "''"]


def _charger_les_reglages_de_test(**reglages):
    env = {nom: valeur for nom, valeur in os.environ.items() if nom not in ("TEST_DATABASE_URL", "DATABASE_URL")}
    env.update(reglages, PYTHONPATH=str(BACKEND))
    return subprocess.run([sys.executable, "-c", "import tests.conftest"], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)


def test_les_tests_exigent_une_base_explicite():
    resultat = _charger_les_reglages_de_test(DATABASE_URL="postgresql://veilix:secret@db.example:5432/veilix")
    assert resultat.returncode != 0
    assert "TEST_DATABASE_URL" in resultat.stderr


@pytest.mark.parametrize("base", ["veilix", "production_test", "test"])
def test_les_tests_refusent_une_base_hors_de_l_espace_de_test(base):
    resultat = _charger_les_reglages_de_test(TEST_DATABASE_URL=f"postgresql://veilix:secret@127.0.0.1:5432/{base}")
    assert resultat.returncode != 0
    assert "veilix_test" in resultat.stderr


@pytest.mark.parametrize("hote", ["db.example", "10.0.0.5", "veilix-prod-db"])
def test_les_tests_refusent_une_base_sur_un_serveur_distant(hote):
    resultat = _charger_les_reglages_de_test(TEST_DATABASE_URL=f"postgresql://veilix:secret@{hote}:5432/veilix_test")
    assert resultat.returncode != 0
    assert "TEST_DATABASE_ALLOW_REMOTE" in resultat.stderr


@pytest.mark.parametrize("option", ["dbname=veilix", "hostaddr=10.0.0.5", "service=prod", "port=6432", "host=db.example", "host=/var/run/postgresql,db.example"])
def test_les_tests_refusent_une_option_qui_change_de_base(option):
    assert _charger_les_reglages_de_test(TEST_DATABASE_URL=f"postgresql://veilix:secret@127.0.0.1:5432/veilix_test?{option}").returncode != 0


@pytest.mark.parametrize("variable", ["PGHOST", "PGHOSTADDR", "PGSERVICE"])
def test_les_tests_refusent_une_variable_qui_change_de_serveur(variable):
    resultat = _charger_les_reglages_de_test(TEST_DATABASE_URL="postgresql://veilix@/veilix_test", **{variable: "127.0.0.1"})
    assert resultat.returncode != 0 and variable in resultat.stderr


def test_les_tests_acceptent_un_serveur_distant_designe_explicitement():
    resultat = _charger_les_reglages_de_test(TEST_DATABASE_URL="postgresql://veilix:secret@db.example:5432/veilix_test", TEST_DATABASE_ALLOW_REMOTE="1")
    assert resultat.returncode == 0, resultat.stderr


@pytest.mark.parametrize("url", ["postgresql://veilix:secret@localhost:5432/veilix_test", "postgresql://veilix:secret@[::1]:5432/veilix_test", "postgresql://veilix@/veilix_test?host=/var/run/postgresql"])
def test_les_tests_acceptent_une_base_locale(url):
    assert _charger_les_reglages_de_test(TEST_DATABASE_URL=url).returncode == 0


@pytest.mark.parametrize("base", ["veilix_test", "veilix_test_comp", "veilix_test_gw1"])
def test_les_tests_acceptent_les_bases_veilix_test(base):
    assert _charger_les_reglages_de_test(TEST_DATABASE_URL=f"postgresql://veilix:secret@127.0.0.1:5432/{base}").returncode == 0


def test_en_tete_d_ip_repete_la_ligne_ajoutee_par_le_proxy_fait_foi(monkeypatch):
    from app.core import limiter

    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    assert limiter.client_ip(_requete([("x-real-ip", "203.0.113.99"), ("x-real-ip", "198.51.100.7")])) == "198.51.100.7"
    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Forwarded-For")
    assert limiter.client_ip(_requete([("x-forwarded-for", "203.0.113.99"), ("x-forwarded-for", "1.2.3.4, 198.51.100.7")])) == "198.51.100.7"
    assert limiter.client_ip(_requete([("x-forwarded-for", "198.51.100.7, 1.2.3.4"), ("x-forwarded-for", "203.0.113.99")])) == "203.0.113.99"


@pytest.mark.parametrize("methode", ["GET", "POST", "PUT", "PATCH", "DELETE"])
def test_cors_autorise_chaque_methode_utilisee_par_le_site(client, methode):
    reponse = client.options("/pgp", headers={"Origin": "https://app.veilix.test", "Access-Control-Request-Method": methode, "Access-Control-Request-Headers": "content-type,x-veilix-key-id"})
    assert reponse.status_code == 200
    assert methode in reponse.headers["access-control-allow-methods"]


def test_redirection_barre_finale_respecte_https_du_proxy(client):
    cle = inscrire(client)
    reponse = client.get("/alias/", headers={**entetes(cle), "X-Forwarded-Proto": "https"}, follow_redirects=False)
    assert reponse.status_code == 307
    assert reponse.headers["location"].startswith("https://")


def test_redirection_barre_finale_ignore_un_proto_non_digne_de_confiance(client, monkeypatch):
    from app.core import limiter

    monkeypatch.setattr(limiter, "TRUSTED_PROXIES", [])
    cle = inscrire(client)
    reponse = client.get("/alias/", headers={**entetes(cle), "X-Forwarded-Proto": "https"}, follow_redirects=False)
    assert reponse.status_code == 307
    assert reponse.headers["location"].startswith("http://")


def test_api_pose_permissions_policy_et_coop(client):
    reponse = client.get("/")
    assert "permissions-policy" in reponse.headers
    assert reponse.headers["cross-origin-opener-policy"] == "same-origin"


def test_racine_ne_divulgue_pas_la_version(client):
    corps = client.get("/").json()
    assert corps["status"] == "Veilix running"
    assert "version" not in corps
    assert "architecture" not in corps
