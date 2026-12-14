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


def _faux_service(monkeypatch, corps):
    lus = []

    def morceaux():
        for morceau in corps:
            lus.append(len(morceau))
            yield morceau

    def repondre(requete):
        assert requete.url.host == "api.pwnedpasswords.com"
        assert requete.headers["add-padding"] == "true"
        return httpx.Response(200, content=morceaux())

    monkeypatch.setattr(pwned_service, "TRANSPORT", httpx.MockTransport(repondre))
    return lus


def test_reponse_lue_par_le_vrai_client_http(client, monkeypatch):
    _faux_service(monkeypatch, [REPONSE.encode()[:20], REPONSE.encode()[20:]])
    reponse = client.get("/tools/pwned-passwords/21BD1")
    assert reponse.status_code == 200
    assert reponse.text == REPONSE


def test_reponse_trop_volumineuse_coupee_en_cours_de_lecture(client, monkeypatch):
    morceau = b"A" * 65536

    def sans_fin():
        while True:
            yield morceau

    lus = _faux_service(monkeypatch, sans_fin())
    assert client.get("/tools/pwned-passwords/21BD1").status_code == 502
    assert sum(lus) <= pwned_service.MAX_RESPONSE_BYTES + len(morceau)


def test_reponse_trop_lente_abandonnee_apres_le_delai_total(client, monkeypatch):
    horloge = [0.0]

    def maintenant():
        horloge[0] += 1.0
        return horloge[0]

    monkeypatch.setattr(pwned_service, "monotonic", maintenant)
    lus = _faux_service(monkeypatch, (b"0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n" for _ in range(1000)))
    assert client.get("/tools/pwned-passwords/21BD1").status_code == 502
    assert len(lus) <= pwned_service.TOTAL_TIMEOUT_SECONDS + 1
