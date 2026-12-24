from sqlalchemy import inspect

from app.core import config
from app.models.acquisition import AcquisitionDaily
from app.models.alias import Alias
from app.services.acquisition_service import normalize_channel
from tests.conftest import code_d_acces, corps_d_inscription, nouvelle_cle
from tests.outils_paiement import abonner, inscrire_sans_code, rendre_admin
from tests.test_beta_e2e_et_anti_abus import beta, postuler
from tests.test_facturation_durcie import lance

JETON = "jeton-statistiques-de-test-0123456789"


def test_normalisation_des_canaux():
    assert normalize_channel("Twitter") == "x"
    assert normalize_channel("REDDIT") == "reddit"
    assert normalize_channel("") == "direct"
    assert normalize_channel(None) == "direct"
    assert normalize_channel("<script>alert(1)</script>") == "autre"
    assert normalize_channel("perplexity") == "perplexity"


def test_annuaires_et_sites_de_lancement_distingues():
    assert normalize_channel("alternativeto") == "alternativeto"
    assert normalize_channel("SaaSHub") == "saashub"
    assert normalize_channel("betalist") == "betalist"
    assert normalize_channel("hn") == "hackernews"
    assert normalize_channel("framalibre") == "framalibre"
    assert normalize_channel("linuxfr") == "linuxfr"


def test_inscription_compte_par_canal_sans_donnee_personnelle(client, db):
    for canal in ("tiktok", "tiktok", "google"):
        assert client.post("/key/register", json={**corps_d_inscription(nouvelle_cle(), code_d_acces()), "channel": canal}).status_code == 200
    assert client.post("/key/register", json=corps_d_inscription(nouvelle_cle(), code_d_acces())).status_code == 200
    lignes = {(r.channel, r.event): r.count for r in db.query(AcquisitionDaily).all()}
    assert lignes == {("tiktok", "register"): 2, ("google", "register"): 1, ("direct", "register"): 1}
    colonnes = {c["name"] for c in inspect(db.get_bind()).get_columns("acquisition_daily")}
    assert colonnes == {"id", "day", "channel", "event", "count"}


def test_liste_d_attente_comptee(client, db, beta):
    assert postuler(client, "canal@example.com", channel="reddit").status_code == 202
    ligne = db.query(AcquisitionDaily).one()
    assert (ligne.channel, ligne.event, ligne.count) == ("reddit", "waitlist", 1)


def test_liste_d_attente_beta_comptee_une_seule_fois_par_adresse(client, db, beta):
    for _ in range(3):
        assert postuler(client, "doublon@example.com", channel="reddit").status_code == 202
    ligne = db.query(AcquisitionDaily).one()
    assert (ligne.channel, ligne.event, ligne.count) == ("reddit", "waitlist", 1)


def test_inscription_refusee_non_comptee(client, db):
    assert client.post("/key/register", json={**corps_d_inscription(nouvelle_cle(), "CODE-INEXISTANT"), "channel": "x"}).status_code >= 400
    assert db.query(AcquisitionDaily).count() == 0


def test_statistiques_protegees_par_jeton(client, monkeypatch):
    monkeypatch.setattr(config, "STATS_API_TOKEN", JETON)
    client.post("/key/register", json={**corps_d_inscription(nouvelle_cle(), code_d_acces()), "channel": "x"})
    assert client.get("/stats/acquisition").status_code == 404
    assert client.get("/stats/acquisition", headers={"Authorization": "Bearer faux"}).status_code == 404
    assert client.get("/stats/acquisition", headers={"X-Stats-Token": "faux"}).status_code == 404
    assert client.get("/stats/acquisition", headers={"X-Stats-Token": JETON}).status_code == 200
    reponse = client.get("/stats/acquisition", headers={"Authorization": f"Bearer {JETON}"})
    assert reponse.status_code == 200
    assert reponse.json()["totals"] == {"x": {"waitlist": 0, "register": 1}}


def test_parcours_calcule_sans_rien_enregistrer_de_plus(client, db, monkeypatch, lance, stripe):
    monkeypatch.setattr(config, "STATS_API_TOKEN", JETON)
    inscrire_sans_code(client, contact="un@example.com")
    essai = inscrire_sans_code(client, contact="deux@example.com")
    identifiant, _ = abonner(client, db, stripe, essai, "sub_a", statut="trialing")
    db.add(Alias(key_id=identifiant, alias_email="a@alias.veilix-tests.fr", destination_email="x", email_hmac="h", forwarded_count=2))
    db.commit()
    rendre_admin(db, inscrire_sans_code(client, contact="admin@example.com"))
    reponse = client.get("/stats/acquisition", headers={"X-Stats-Token": JETON}).json()
    assert reponse["journey"] == {"accounts": 2, "payment_opened": 1, "trialing": 1, "active": 0, "ended": 0, "first_alias": 1, "first_message": 1}


def test_statistiques_desactivees_sans_jeton(client, monkeypatch):
    monkeypatch.setattr(config, "STATS_API_TOKEN", "")
    assert client.get("/stats/acquisition", headers={"Authorization": "Bearer "}).status_code == 404
