import httpx

from app.services import pwned_service

REPONSE = "0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n00D4F6E8FA6EECAD2A3AA415EEC418D38EC:0\r\n"


def test_prefixe_transmis_en_majuscules_et_reponse_relayee(client, monkeypatch):
    demandes = []

    def faux_appel(prefix):
        demandes.append(prefix)
        return REPONSE

    monkeypatch.setattr(pwned_service, "fetch_range", faux_appel)
    reponse = client.get("/tools/pwned-passwords/21bd1")
    assert reponse.status_code == 200
    assert reponse.text == REPONSE
    assert reponse.headers["cache-control"] == "no-store"
    assert demandes == ["21BD1"]


def test_seul_un_prefixe_de_cinq_caracteres_hexadecimaux_est_accepte(client, monkeypatch):
    monkeypatch.setattr(pwned_service, "fetch_range", lambda prefix: REPONSE)
    for prefixe in ["21BD", "21BD12", "GGGGG", "motdepasse"]:
        assert client.get(f"/tools/pwned-passwords/{prefixe}").status_code == 400


def test_service_indisponible(client, monkeypatch):
    def en_panne(prefix):
        raise httpx.ConnectError("hors ligne")

    monkeypatch.setattr(pwned_service, "fetch_range", en_panne)
    assert client.get("/tools/pwned-passwords/21BD1").status_code == 502


def test_prefixe_suivi_d_un_saut_de_ligne_refuse_sans_appel(client, monkeypatch):
    def interdit(prefix):
        raise AssertionError("appel inattendu")

    monkeypatch.setattr(pwned_service, "fetch_range", interdit)
    for prefixe in ["ABCDE%0A", "ABCDE%0D%0A", "%0AABCDE"]:
        reponse = client.get(f"/tools/pwned-passwords/{prefixe}")
        assert reponse.status_code == 400
        assert reponse.json()["detail"] == "Préfixe invalide"
