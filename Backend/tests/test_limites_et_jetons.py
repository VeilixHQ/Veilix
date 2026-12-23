import re
import time
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi import HTTPException

from app.core import config, rate_limit
from app.core.envelope import CONTEXTS
from app.models.api_token import ApiToken
from app.models.key import Key
from app.models.reply_route import ReplyRoute
from app.services import domain_service, key_service, pgp_service, reencryption_service, reply_service
from tests.conftest import BACKEND, entetes, inscrire, jeton_de, lien_de_confirmation, nouvelle_cle
from tests.outils_stalwart import ADRESSE_REELLE, creer_alias, livraison, livrer, message_brut
from tests.test_stalwart import ACCEPTE, alias, client_stalwart, smtp, stalwart, transferer

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]


def test_un_alias_n_epuise_pas_le_quota_des_autres(client_stalwart, stalwart, alias, smtp, monkeypatch):
    autre = creer_alias(client_stalwart, stalwart, cle=alias["cle"])
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_DAY", 2)
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_KEY_DAY", 4)
    codes = [transferer(smtp, alias).code for _ in range(4)]
    assert codes[:2] == [ACCEPTE] * 2 and codes[2] == codes[3] == 451
    avis = [remise for remise in stalwart.envoyes_a(ADRESSE_REELLE) if "volume inhabituel" in str(remise.message["Subject"])]
    assert len(avis) == 1
    assert transferer(smtp, autre).code == ACCEPTE


def test_la_revocation_d_un_jeton_reste_possible_apres_epuisement(client, monkeypatch):
    monkeypatch.setattr(rate_limit, "DAILY_LIMIT", 3)
    cle = inscrire(client, plan="pack")
    vole = client.post("/api-tokens", headers=entetes(cle), json={"name": "volé"}).json()
    porteur = {"Authorization": f"Bearer {vole['token']}"}
    while client.patch("/alias/999999/disable", headers=porteur).status_code != 429:
        pass
    assert client.delete(f"/api-tokens/{vole['id']}", headers=entetes(cle)).status_code == 200
    assert client.get("/alias", headers=porteur).status_code == 401


def test_les_gestes_de_protection_restent_possibles_apres_epuisement(client, emails, monkeypatch):
    cle = inscrire(client, plan="pack")
    h = entetes(cle)
    premier, second = (client.post("/alias", headers=h, json={"destination_email": "alice@example.com"}).json()["id"] for _ in range(2))
    porteur = {"Authorization": f"Bearer {client.post('/api-tokens', headers=h, json={'name': 'volé'}).json()['token']}"}
    monkeypatch.setattr(rate_limit, "DAILY_LIMIT", 6)
    while client.patch("/alias/999999/disable", headers=porteur).status_code != 429:
        pass
    assert client.post("/alias", headers=h, json={"destination_email": "alice@example.com"}).status_code == 429
    assert client.patch(f"/alias/{premier}/disable", headers=h).status_code == 200
    assert client.delete(f"/alias/{second}", headers=h).status_code == 200
    assert client.delete("/pgp", headers=h).status_code == 200
    assert client.delete(f"/alias/{premier}", headers=porteur).status_code == 429


def test_un_jeton_ne_peut_pas_deviner_la_boite(client, emails):
    cle = inscrire(client, plan="pack")
    client.post("/destinations", headers=entetes(cle), json={"email": "vraie.adresse@example.com"})
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    porteur = {"Authorization": f"Bearer {client.post('/api-tokens', headers=entetes(cle), json={'name': 'x'}).json()['token']}"}

    def essai(adresse):
        return client.post("/alias", headers=porteur, json={"destination_email": adresse}).status_code

    assert essai("vraie.adresse@example.com") == 200
    assert [essai(f"v{n}@example.com") for n in range(5)] == [403] * 5
    assert essai("vraie.adresse@example.com") == 403
    assert client.post("/alias", headers=porteur, json={"label": "boîte par défaut"}).status_code == 200


@pytest.fixture
def requete_en_vol(client, db, monkeypatch):
    cle = inscrire(client, plan="pack")
    compte = key_service.get_key_by_id(db, cle)
    db.info[key_service.PRESENTED_KEY] = compte.key_id
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle_cle()}).status_code == 200
    return compte


def test_une_requete_partie_avant_la_rotation_n_aboutit_pas(requete_en_vol, db, monkeypatch, emails):
    from app.services import alias_service, destination_service

    compte = requete_en_vol
    numero = compte.id
    emails.clear()
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_ENABLED", True)
    monkeypatch.setattr(domain_service, "_require_pack", lambda _: None)
    monkeypatch.setattr(pgp_service, "_require_pack", lambda _: None)
    monkeypatch.setattr(pgp_service, "_load", lambda _: type("Cert", (), {"fingerprint": "AB"}))
    for action in (
        lambda: alias_service.create_alias(db, numero, "intrus@example.net"),
        lambda: destination_service.add_destination(db, numero, "intrus@example.net", None),
        lambda: destination_service.set_default(db, numero, "0" * 64),
        lambda: pgp_service.set_public_key(db, db.get(Key, numero), "clé"),
        lambda: domain_service.add_domain(db, db.get(Key, numero), "intrus.example"),
        lambda: destination_service.request_confirmation(db, numero, "intrus@example.net", "0" * 64),
        lambda: pgp_service.set_options(db, db.get(Key, numero), enabled=False),
        lambda: pgp_service.remove_public_key(db, db.get(Key, numero)),
    ):
        with pytest.raises(HTTPException) as refus:
            action()
        assert refus.value.status_code == 401
    assert emails == []


def test_un_jeton_revoque_pendant_la_requete_n_aboutit_pas(client, db, emails):
    from app.services import alias_service

    cle = inscrire(client, plan="pack")
    client.post("/api-tokens", headers=entetes(cle), json={"name": "x"})
    jeton = db.query(ApiToken).one()
    numero, db.info[key_service.PRESENTED_TOKEN] = jeton.key_id, jeton.id
    db.delete(jeton)
    db.commit()
    with pytest.raises(HTTPException) as refus:
        alias_service.create_alias(db, numero, "alice@example.com")
    assert refus.value.status_code == 401


def _fil(db):
    db.expire_all()
    return db.query(ReplyRoute).one()


@pytest.fixture(autouse=True)
def purge_jamais_passee(monkeypatch):
    monkeypatch.setattr(reply_service, "_purged_on", None)


def test_les_fils_de_reponse_expirent_apres_trente_jours(client_stalwart, stalwart, alias, smtp, db, monkeypatch):
    transferer(smtp, alias)
    export = client_stalwart.get("/account/export", headers=entetes(alias["cle"])).json()
    [echange] = export["aliases"][0]["reply_threads"]
    assert len(echange["message_ids"]["owner"]) == 1 and echange["correspondent"] == export["aliases"][0]["correspondents"][0]
    assert reply_service.purge_threads() == 0
    assert _fil(db).thread is not None
    aujourd_hui = reply_service._today()
    assert echange["last_message_on"] == aujourd_hui.isoformat()
    monkeypatch.setattr(reply_service, "_today", lambda: aujourd_hui + timedelta(days=29))
    assert reply_service.purge_threads() == 0
    monkeypatch.setattr(reply_service, "_today", lambda: aujourd_hui + timedelta(days=30))
    assert reply_service.purge_threads() == 1
    assert reply_service.purge_threads() == 0
    route = _fil(db)
    assert route.thread is None and route.sender_email
    assert client_stalwart.get("/account/export", headers=entetes(alias["cle"])).json()["aliases"][0]["reply_threads"] == []


def test_un_ancien_fil_sans_echeance_en_recoit_une(client_stalwart, alias, smtp, db, monkeypatch):
    from app.core.envelope import REPLY_THREAD, seal
    from app.models.alias import Alias

    transferer(smtp, alias)
    route = _fil(db)
    proprietaire = db.get(Alias, route.alias_id).key_id
    route.thread = seal(db, proprietaire, '{"owner":["<a@b>"],"correspondent":[]}', REPLY_THREAD)[0]
    db.commit()
    assert reply_service.purge_threads() == 0
    stocke = reply_service._stored_thread(db, proprietaire, _fil(db))
    assert stocke == {"owner": ["<a@b>"], "correspondent": [], "day": date.isoformat(reply_service._today())}


def test_un_fil_illisible_n_arrete_pas_la_purge(client_stalwart, stalwart, alias, smtp, db, monkeypatch, caplog):
    transferer(smtp, alias)
    livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"], expediteur="autre@exemple.org")))
    db.expire_all()
    premier, second = db.query(ReplyRoute).order_by(ReplyRoute.id)
    premier.thread = "v4:abime"
    db.commit()
    numero = second.id
    db.rollback()
    aujourd_hui = reply_service._today()
    monkeypatch.setattr(reply_service, "_today", lambda: aujourd_hui + timedelta(days=30))
    with caplog.at_level("ERROR"):
        assert reply_service.purge_threads() == 1
    assert "illisibles" in caplog.text
    db.expire_all()
    assert db.get(ReplyRoute, numero).thread is None


def test_creer_un_alias_et_ajouter_une_boite_en_meme_temps(client, emails, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor

    from app.services import destination_service

    cle = inscrire(client, plan="pack")
    envoi = destination_service._send_confirmation
    monkeypatch.setattr(destination_service, "_send_confirmation", lambda *a: (time.sleep(0.15), envoi(*a)))

    def alias_(n):
        return client.post("/alias", headers=entetes(cle), json={"destination_email": f"a{n}@example.com"}).status_code

    def boite(n):
        return client.post("/destinations", headers=entetes(cle), json={"email": f"b{n}@example.com"}).status_code

    with ThreadPoolExecutor(4) as executeur:
        codes = [f.result() for f in [executeur.submit(action, n) for n in range(2) for action in (alias_, boite)]]
    assert codes == [200] * 4


def test_message_a_une_adresse_de_service_transmis_a_l_exploitation(client_stalwart, stalwart, smtp, monkeypatch):
    boite = "postmaster@mx.veilix-tests.fr"
    monkeypatch.setattr(config, "ROLE_MAILBOX", boite)
    recu = f"abuse@{config.DOMAIN}"
    assert livrer(smtp, livraison(recu, message_brut(recu, sujet="Signalement"))).code == ACCEPTE
    [remise] = stalwart.envoyes_a(boite)
    [piece] = list(remise.message.iter_attachments())
    assert piece.get_filename() == "message.eml" and b"Signalement" in piece.get_payload(decode=True)
    lourd = message_brut(recu, texte="x" * 70 + "\n" + ("y" * 70 + "\n") * 40000)
    assert livrer(smtp, livraison(recu, lourd)).code == ACCEPTE
    [piece] = list(stalwart.envoyes_a(boite)[-1].message.iter_attachments())
    assert len(piece.get_payload(decode=True)) == 1024 * 1024


def test_renouvellement_des_cles_de_compte(client_stalwart, stalwart, alias, smtp, db):
    transferer(smtp, alias)
    client_stalwart.post(f"/alias/{alias['id']}/blocked-senders", headers=entetes(alias["cle"]), json={"sender": "spam@example.net"})
    avant = client_stalwart.get("/account/export", headers=entetes(alias["cle"])).json()
    compte = db.query(Key).one()
    numero, enveloppe, destination = compte.id, compte.dek_wrapped, db.execute(reencryption_service.text("SELECT destination_email FROM aliases")).scalar()
    db.rollback()
    assert reencryption_service.rotate_account_dek(db, numero) >= 5
    reencryption_service.rotate_service_dek(db)
    db.expire_all()
    assert db.query(Key).one().dek_wrapped != enveloppe
    assert db.execute(reencryption_service.text("SELECT destination_email FROM aliases")).scalar() != destination
    db.rollback()
    assert client_stalwart.get("/account/export", headers=entetes(alias["cle"])).json() == avant
    assert transferer(smtp, alias).code == ACCEPTE


def test_le_renouvellement_couvre_tous_les_champs_chiffres():
    assert {contexte for _, _, contexte, _ in reencryption_service.ROTATED_FIELDS} == CONTEXTS
    assert all(f"{table}.{colonne}" == contexte for table, colonne, contexte, _ in reencryption_service.ROTATED_FIELDS)


def test_un_echec_de_renouvellement_ne_change_rien(client_stalwart, alias, db, monkeypatch):
    compte = db.query(Key).one()
    numero, enveloppe = compte.id, compte.dek_wrapped
    db.rollback()
    monkeypatch.setattr(reencryption_service, "reseal", lambda *_: (_ for _ in ()).throw(RuntimeError("panne")))
    with pytest.raises(RuntimeError):
        reencryption_service.rotate_account_dek(db, numero)
    assert db.query(Key).one().dek_wrapped == enveloppe
    assert client_stalwart.get("/alias", headers=entetes(alias["cle"])).status_code == 200


def test_le_fichier_d_exemple_liste_toutes_les_variables():
    source = (Path(BACKEND) / "app/core/config.py").read_text(encoding="utf-8")
    lues = set(re.findall(r'(?:getenv|_env_flag|_env_datetime)\(\s*"([A-Z_]+)"', source))
    listees = set(re.findall(r"^([A-Z_]+)=", (Path(BACKEND) / ".env.example").read_text(encoding="utf-8"), re.M))
    assert lues - listees == set()


OUVERTES_AUX_JETONS = {
    ("GET", "/alias"),
    ("POST", "/alias"),
    ("PATCH", "/alias/{alias_id}"),
    ("DELETE", "/alias/{alias_id}"),
    ("PATCH", "/alias/{alias_id}/disable"),
    ("PATCH", "/alias/{alias_id}/enable"),
    ("PUT", "/alias/{alias_id}/sites"),
    ("GET", "/alias/{alias_id}/blocked-senders"),
    ("POST", "/alias/{alias_id}/blocked-senders"),
    ("DELETE", "/alias/{alias_id}/blocked-senders/{block_id}"),
    ("GET", "/domains"),
    ("GET", "/key/me"),
    ("GET", "/pgp"),
    ("GET", "/preferences"),
}
RESERVEES_AUX_ADMINISTRATEURS = {"/admin", "/stats"}


def _controles(dependant) -> set[str]:
    noms = {getattr(dependant.call, "__name__", "")}
    for enfant in dependant.dependencies:
        noms |= _controles(enfant)
    return noms


def _routes():
    from fastapi.routing import APIRoute

    from app.main import app

    for entree in app.routes:
        routeur = getattr(entree, "original_router", None)
        for route in routeur.routes if routeur else [entree]:
            if isinstance(route, APIRoute):
                yield route, _controles(route.dependant)


def test_seules_les_routes_prevues_acceptent_un_jeton():
    ouvertes = {
        (methode, route.path)
        for route, controles in _routes()
        if "get_current_key" in controles and "require_key_header" not in controles and "require_admin" not in controles
        for methode in route.methods
    }
    assert ouvertes == OUVERTES_AUX_JETONS


def test_toutes_les_routes_d_administration_verifient_l_acces():
    controlees = [(route.path, controles) for route, controles in _routes() if "/" + route.path.split("/")[1] in RESERVEES_AUX_ADMINISTRATEURS]
    assert controlees
    for chemin, controles in controlees:
        assert controles & {"require_admin", "require_stats_token"}, (chemin, controles)


@pytest.mark.parametrize("methode, chemin", sorted(entree for entree in OUVERTES_AUX_JETONS if "{alias_id}" in entree[1]))
def test_un_alias_d_un_autre_compte_reste_introuvable(client_stalwart, alias, db, methode, chemin):
    from app.models.alias import Alias

    voisin = inscrire(client_stalwart, plan="pack")
    jeton = client_stalwart.post("/api-tokens", headers=entetes(voisin), json={"name": "x"}).json()["token"]
    adresse = chemin.format(alias_id=alias["id"], block_id=1)
    corps = {"sender": "a@example.org"} if chemin.endswith("blocked-senders") else {"sites": ["example.org"]} if chemin.endswith("sites") else {"label": "x"}
    for acces in (entetes(voisin), {"Authorization": f"Bearer {jeton}"}):
        reponse = client_stalwart.request(methode, adresse, headers=acces, json=None if methode in ("GET", "DELETE") else corps)
        assert reponse.status_code == 404, (methode, chemin)
    assert db.query(Alias).filter(Alias.id == alias["id"]).one().status == "active"
