from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import pytest

from app.models.alias import Alias
from app.models.beta import BetaFeedback
from app.models.key import Key
from app.models.blocked_sender import BlockedSender
from app.services import sender_block_service
from tests.conftest import entetes, inscrire
from tests.test_boites_et_quota_actifs import remplir
from tests.test_domaines_personnalises import dns
from tests.test_domaines_stalwart import domaine_verifie, domaines
from tests.test_limites_et_jetons import _routes
from tests.test_stalwart import client_stalwart, stalwart

__all__ = ["client_stalwart", "dns", "domaines", "stalwart"]

CONTROLES = {"get_current_key", "get_existing_key", "require_admin", "require_stats_token"}
ROUTES_PUBLIQUES = {
    ("DELETE", "/extension/session"),
    ("GET", "/"),
    ("GET", "/beta/status"),
    ("GET", "/billing/offres"),
    ("GET", "/pack/availability"),
    ("GET", "/tools/pwned-passwords/{prefix}"),
    ("POST", "/action/apply"),
    ("POST", "/action/preview"),
    ("POST", "/beta/signup"),
    ("POST", "/billing/resiliation"),
    ("POST", "/billing/resiliation/apercu"),
    ("POST", "/billing/resiliation/demande"),
    ("POST", "/billing/retractation/demande"),
    ("POST", "/billing/webhook"),
    ("POST", "/destination/confirm"),
    ("POST", "/email/inbound/stalwart/rcpt"),
    ("POST", "/key/check-code"),
    ("POST", "/key/register"),
    ("POST", "/key/verify"),
    ("POST", "/launch/confirm"),
    ("POST", "/launch/leave"),
    ("POST", "/launch/leave/{token}"),
    ("POST", "/interest/confirm"),
    ("POST", "/interest/leave"),
    ("POST", "/interest/leave/{token}"),
    ("POST", "/interest/signup"),
    ("POST", "/launch/signup"),
    ("POST", "/recovery/challenge"),
    ("POST", "/recovery/unlock"),
}


@pytest.fixture
def deux_comptes(client):
    premier, second = inscrire(client, plan="pack"), inscrire(client, plan="pack")
    alias = [client.post("/alias", headers=entetes(cle), json={"destination_email": boite}).json()["id"] for cle, boite in ((premier, "alice@example.com"), (second, "bob@example.com"))]
    return premier, second, *alias


def test_les_routes_publiques_sont_exactement_celles_prevues():
    publiques = {(methode, route.path) for route, controles in _routes() if not controles & CONTROLES for methode in route.methods}
    assert publiques == ROUTES_PUBLIQUES


def test_un_compte_ne_revoque_pas_la_cle_d_api_d_un_autre(client, deux_comptes):
    premier, second, *_ = deux_comptes
    jeton = client.post("/api-tokens", headers=entetes(premier), json={"name": "script"}).json()
    assert client.delete(f"/api-tokens/{jeton['id']}", headers=entetes(second)).status_code == 404
    assert client.get("/alias", headers={"Authorization": f"Bearer {jeton['token']}"}).status_code == 200


def test_un_compte_n_ecarte_pas_l_alerte_d_un_autre(client, deux_comptes, db):
    _, second, alias, _ = deux_comptes
    db.query(Alias).filter(Alias.id == alias).update({Alias.leak_detected_at: datetime(2026, 1, 1)})
    db.commit()
    assert client.post(f"/alias/{alias}/leak/dismiss", headers=entetes(second)).status_code == 404
    db.expire_all()
    assert db.get(Alias, alias).leak_detected_at == datetime(2026, 1, 1)


def test_un_compte_ne_leve_pas_le_blocage_d_un_autre(client, deux_comptes, db):
    premier, second, alias, autre = deux_comptes
    bloc = client.post(f"/alias/{alias}/blocked-senders", headers=entetes(premier), json={"sender": "promo@marque.fr"}).json()["id"]
    for cible in (alias, autre):
        assert client.delete(f"/alias/{cible}/blocked-senders/{bloc}", headers=entetes(second)).status_code == 404
    assert db.query(BlockedSender).count() == 1


def test_l_export_ne_contient_que_les_retours_du_compte(client, deux_comptes, db):
    from app.services import beta_service
    from app.core.envelope import BETA_FEEDBACK_ANSWERS, seal_service

    _, second, *_ = deux_comptes
    premier_id = db.query(Key.id).order_by(Key.id).first()[0]
    db.add(BetaFeedback(key_id=premier_id, submitted_at=beta_service.now_utc(), is_final=False, answers=seal_service(db, BETA_FEEDBACK_ANSWERS, '{"problem": "secret"}')))
    db.commit()
    reponse = client.get("/account/export", headers=entetes(second))
    assert reponse.status_code == 200 and reponse.json()["beta_feedback"] == [] and "secret" not in reponse.text


def test_catch_all_refuse_la_boite_d_un_autre_compte(client_stalwart, domaines, dns):
    premier, second = inscrire(client_stalwart, plan="pack"), inscrire(client_stalwart, plan="pack")
    assert client_stalwart.post("/alias", headers=entetes(premier), json={"destination_email": "alice@example.com"}).status_code == 200
    domaine = domaine_verifie(client_stalwart, second, dns)
    reponse = client_stalwart.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(second), json={"enabled": True, "destination_email": "alice@example.com"})
    assert (reponse.status_code, reponse.json()["detail"]) == (400, "CATCH_ALL_DESTINATION_UNKNOWN")


def test_domaines_reserves_au_pack_et_a_un_domaine_verifie(client_stalwart, domaines, dns, db):
    cle = inscrire(client_stalwart, plan="pack")
    assert client_stalwart.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"}).status_code == 200
    domaine = client_stalwart.post("/domains", headers=entetes(cle), json={"domain": "boutique.fr"}).json()
    regler = lambda: client_stalwart.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": "alice@example.com"})
    assert (regler().status_code, regler().json()["detail"]) == (409, "DOMAIN_NOT_VERIFIED")
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    for reponse in (regler(), client_stalwart.post(f"/domains/{domaine['id']}/verify", headers=entetes(cle))):
        assert (reponse.status_code, reponse.json()["detail"]) == (403, "PACK_REQUIRED")


def test_reactivations_simultanees_ne_depassent_pas_le_quota(client, db):
    cle = inscrire(client, plan="pro")
    remplir(db, 99)
    remplir(db, 6, statut="disabled")
    eteints = [ligne[0] for ligne in db.query(Alias.id).filter(Alias.status == "disabled")]
    db.rollback()
    with ThreadPoolExecutor(6) as fils:
        codes = list(fils.map(lambda numero: client.patch(f"/alias/{numero}/enable", headers=entetes(cle)).status_code, eteints))
    assert sorted(codes) == [200] + [403] * 5
    assert db.query(Alias).filter(Alias.status != "disabled").count() == 100


@pytest.mark.parametrize("methode, chemin, corps", [
    ("GET", "/destinations", None),
    ("DELETE", "/pgp", None),
    ("PATCH", "/domains/1/catch-all", {"enabled": False}),
])
def test_un_jeton_accompagne_d_une_fausse_cle_est_refuse(client, methode, chemin, corps):
    cle = inscrire(client, plan="pack")
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"]
    for fausse in ("x" + "0" * 64, "x" * 64, ""):
        reponse = client.request(methode, chemin, headers={"Authorization": f"Bearer {jeton}", "X-Veilix-Key-Id": fausse}, json=corps)
        assert reponse.status_code == 401, (fausse, reponse.text)


@pytest.mark.parametrize("methode, chemin, limite", [
    ("POST", "/recovery/challenge", 60),
    ("POST", "/recovery/unlock", 20),
    ("POST", "/action/preview", 60),
    ("POST", "/action/apply", 30),
    ("POST", "/destination/confirm", 30),
    ("POST", "/interest/confirm", 20),
    ("POST", "/interest/leave", 20),
    ("POST", "/interest/leave/un-jeton", 20),
    ("POST", "/launch/confirm", 20),
    ("POST", "/launch/leave", 20),
    ("POST", "/launch/leave/un-jeton", 20),
    ("GET", "/tools/pwned-passwords/zzzzz", 30),
    ("GET", "/account/export", 10),
])
def test_limite_par_adresse_ip(client, methode, chemin, limite):
    codes = [client.request(methode, chemin, json={} if methode == "POST" else None).status_code for _ in range(limite + 1)]
    assert 429 not in codes[:limite] and codes[-1] == 429


def test_nombre_d_expediteurs_bloques_borne(client, deux_comptes, monkeypatch):
    premier, _, alias, _ = deux_comptes
    monkeypatch.setattr(sender_block_service, "MAX_BLOCKED_PER_ALIAS", 2)
    codes = [client.post(f"/alias/{alias}/blocked-senders", headers=entetes(premier), json={"sender": f"promo{rang}@marque.fr"}).status_code for rang in range(3)]
    assert codes[:2] == [200, 200] and codes[2] in (400, 403, 409)


def test_crochet_de_reception_refuse_un_corps_trop_gros(client_stalwart):
    from app.routes import mail_hook
    from tests.test_domaines_stalwart import authentification

    envoyer = lambda taille: client_stalwart.post("/email/inbound/stalwart/rcpt", headers=authentification(), content=b'{"a":"' + b"x" * taille + b'"}')
    assert envoyer(mail_hook.MAX_BODY_BYTES).status_code == 413
    assert envoyer(100).status_code != 413


@pytest.mark.parametrize("texte", ["note\x00", "note\x1b[31m", "note\x7f"])
def test_caracteres_de_controle_refuses(client, deux_comptes, texte):
    premier, _, alias, _ = deux_comptes
    assert client.patch(f"/alias/{alias}", headers=entetes(premier), json={"label": texte}).status_code == 422
    assert client.post("/api-tokens", headers=entetes(premier), json={"name": texte}).status_code == 422
    assert client.patch(f"/alias/{alias}", headers=entetes(premier), json={"label": "Été, cafés & thés 🌿"}).status_code == 200


def test_une_etape_planifiee_en_echec_n_arrete_pas_les_autres(client, db, monkeypatch):
    from app.services import beta_service, billing_service

    monkeypatch.setattr(beta_service, "expire_unused_codes", lambda *_: 1 / 0)
    monkeypatch.setattr(billing_service, "expire_past_due", lambda *_: 7)
    rapport = beta_service.tick(db)
    assert "expired" not in rapport and rapport["past_due_expired"] == 7


def test_nom_de_piece_jointe_sans_chemin():
    from app.services.privacy import safe_filename

    assert safe_filename("C:\\Users\\camille.titulaire\\facture.pdf", "x") == "facture.pdf"
    assert safe_filename("/home/camille/facture.pdf", "x") == "facture.pdf"
    assert safe_filename("C:facture.pdf", "x") == "facture.pdf"


def test_cle_pgp_en_clair_en_base_refusee_par_la_conversion(client, db):
    from app.services import reencryption_service

    inscrire(client, plan="pack")
    db.query(Key).update({Key.pgp_public_key: "-----BEGIN PGP PUBLIC KEY BLOCK-----"})
    db.commit()
    with pytest.raises(reencryption_service.VerificationError):
        reencryption_service.convert(db)
    db.rollback()
    assert reencryption_service.convert(db, reencryption_service.CLEAR_ACCEPTED) == 1
