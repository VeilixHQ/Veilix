from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError

from app.core.encryption import hash_email
from app.core.envelope import ALIAS_DESTINATION, seal
from app.core.rate_limit import DAILY_LIMIT, enforce_daily_limit
from app.models.alias import Alias
from app.models.destination import DestinationVerification
from app.models.key import Key
from app.services.alias_service import _generate_alias_email
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation

SIGNES_COURTS = "23456789abcdefghijkmnpqrstuvwxyz"


def creer_alias(client, cle, destination="alice@example.com"):
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": destination})
    assert reponse.status_code == 200, reponse.text
    return reponse.json()


def test_destination_chiffree_en_base_et_lisible_par_son_proprietaire(client, db):
    cle = inscrire(client)
    alias = creer_alias(client, cle)
    enregistrement = db.query(Alias).one()
    assert enregistrement.destination_email.startswith("v4:")
    assert "alice" not in enregistrement.destination_email
    assert enregistrement.email_hmac == hash_email("alice@example.com")
    assert alias["destination_email"] == "alice@example.com"


def test_alias_aleatoire_sur_le_domaine(client):
    cle = inscrire(client)
    premier = creer_alias(client, cle)["alias_email"]
    second = creer_alias(client, cle)["alias_email"]
    assert premier != second
    assert premier.endswith("@alias.veilix-tests.fr")
    assert "alice" not in premier


def test_alias_aleatoire_garde_douze_caracteres_par_defaut(client):
    cle = inscrire(client)
    local = creer_alias(client, cle)["alias_email"].split("@")[0]
    assert len(local) == 12
    assert set(local) <= set("0123456789abcdef")


def test_alias_court_sur_demande(client, db):
    cle = inscrire(client)
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "short": True})
    assert reponse.status_code == 200, reponse.text
    adresse = reponse.json()["alias_email"]
    local, _, domaine = adresse.partition("@")
    assert len(local) == 8
    assert set(local) <= set(SIGNES_COURTS)
    assert domaine == "alias.veilix-tests.fr"
    assert db.query(Alias).filter(Alias.alias_email == adresse).count() == 1


def test_adresses_courtes_tirees_parmi_trente_deux_signes_sans_ambiguite(db):
    tirages = {_generate_alias_email(db, short=True).split("@")[0] for _ in range(300)}
    assert len(tirages) == 300
    assert {len(local) for local in tirages} == {8}
    assert set("".join(tirages)) == set(SIGNES_COURTS)
    assert len(SIGNES_COURTS) == 32


def test_alias_court_recoit_et_se_retrouve_comme_un_alias_normal(client):
    cle = inscrire(client)
    court = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "short": True}).json()
    normal = creer_alias(client, cle)
    adresses = {a["alias_email"] for a in client.get("/alias", headers=entetes(cle)).json()}
    assert {court["alias_email"], normal["alias_email"]} <= adresses


def test_option_courte_refusee_si_elle_n_est_pas_booleenne(client):
    cle = inscrire(client)
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "short": "oui"})
    assert reponse.status_code == 422


def test_nouvelle_destination_en_attente_jusqu_a_confirmation(client, emails):
    cle = inscrire(client)
    alias = creer_alias(client, cle)
    assert alias["status"] == "pending"
    assert alias["confirmation_sent"] is True
    assert len(emails) == 1
    assert emails[0]["to"] == "alice@example.com"

    lien = lien_de_confirmation(emails[0])
    assert "#token=" in lien and "?" not in lien

    reponse = client.post("/destination/confirm", json={"token": jeton_de(lien)})
    assert reponse.status_code == 200
    assert reponse.json() == {"status": "confirmed", "activated_aliases": 1}
    assert client.get("/alias", headers=entetes(cle)).json()[0]["status"] == "active"


def test_jeton_de_confirmation_stocke_en_empreinte_et_a_usage_unique(client, emails, db):
    cle = inscrire(client)
    creer_alias(client, cle)
    jeton = jeton_de(lien_de_confirmation(emails[0]))
    enregistrement = db.query(DestinationVerification).one()
    assert enregistrement.token_hash != jeton
    assert jeton not in enregistrement.token_hash

    assert client.post("/destination/confirm", json={"token": jeton}).status_code == 200
    assert client.post("/destination/confirm", json={"token": jeton}).status_code == 400


def test_jeton_invalide_ou_expire_refuse(client, emails, db):
    cle = inscrire(client)
    creer_alias(client, cle)
    jeton = jeton_de(lien_de_confirmation(emails[0]))
    assert client.post("/destination/confirm", json={"token": "x" * 43}).status_code == 400

    db.query(DestinationVerification).update({DestinationVerification.token_expires_at: datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1)})
    db.commit()
    assert client.post("/destination/confirm", json={"token": jeton}).status_code == 400
    assert client.get("/alias", headers=entetes(cle)).json()[0]["status"] == "pending"


def test_destination_confirmee_par_un_autre_utilisateur_ne_compte_pas(client, emails):
    alice = inscrire(client)
    creer_alias(client, alice, "partage@example.com")
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})

    bob = inscrire(client)
    assert creer_alias(client, bob, "partage@example.com")["status"] == "pending"


def test_reactivation_d_un_alias_exige_une_destination_confirmee(client):
    cle = inscrire(client)
    alias = creer_alias(client, cle)
    client.patch(f"/alias/{alias['id']}/disable", headers=entetes(cle))
    reponse = client.patch(f"/alias/{alias['id']}/enable", headers=entetes(cle))
    assert reponse.json()["status"] == "pending"


def test_renvoi_de_confirmation_limite(client, emails):
    cle = inscrire(client)
    alias = creer_alias(client, cle)
    assert client.post(f"/alias/{alias['id']}/resend-confirmation", headers=entetes(cle)).status_code == 429
    assert len(emails) == 1


def test_trop_de_destinations_en_attente_bloquees(client, emails):
    cle = inscrire(client, plan="pack")
    statuts = [creer_alias(client, cle, f"dest{i}@example.com")["confirmation_sent"] for i in range(6)]
    assert statuts == [True] * 5 + [False]
    assert len(emails) == 5


def test_quota_du_plan_pro(client, db):
    cle = inscrire(client)
    proprietaire = db.query(Key).one()
    chiffre, version = seal(db, proprietaire.id, "alice@example.com", ALIAS_DESTINATION)
    db.add_all([
        Alias(key_id=proprietaire.id, alias_email=f"a{i}@alias.veilix-tests.fr", destination_email=chiffre,
              key_version=version, email_hmac=hash_email("alice@example.com"), status="active")
        for i in range(100)
    ])
    db.commit()
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "LIMIT_REACHED_PRO"


def test_plan_inconnu_refuse_par_la_base(client, db):
    inscrire(client)
    with pytest.raises(IntegrityError):
        db.query(Key).update({Key.plan: "inexistant"})
    db.rollback()


def test_limite_quotidienne_d_actions():
    cle = "b" * 64
    for _ in range(DAILY_LIMIT):
        enforce_daily_limit(cle)
    with pytest.raises(HTTPException) as erreur:
        enforce_daily_limit(cle)
    assert erreur.value.status_code == 429
    assert int(erreur.value.headers["Retry-After"]) > 0


@pytest.mark.parametrize("destination", ["pas-un-email", "a@b", "<script>@x.fr", ""])
def test_destination_invalide_refusee(client, destination):
    cle = inscrire(client)
    assert client.post("/alias", headers=entetes(cle), json={"destination_email": destination}).status_code == 422


def test_libelle_trop_long_refuse(client):
    cle = inscrire(client)
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "label": "x" * 65})
    assert reponse.status_code == 422


def _demandes_paralleles(appel, nombre=5):
    import threading

    from app.db.session import SessionLocal

    def demande():
        db = SessionLocal()
        try:
            appel(db)
        except HTTPException:
            db.rollback()
        finally:
            db.close()

    fils = [threading.Thread(target=demande) for _ in range(nombre)]
    for fil in fils:
        fil.start()
    for fil in fils:
        fil.join()


def _envois_lents(monkeypatch):
    import time as horloge

    from app.services import email_service

    envoyes = []

    def envoi_lent(destination, lien):
        horloge.sleep(0.3)
        envoyes.append(destination)

    monkeypatch.setattr(email_service, "send_destination_confirmation", envoi_lent)
    return envoyes


def _identifiant(db, cle):
    from app.core.keys import stored_key_id

    return db.query(Key).filter(Key.key_id == stored_key_id(cle)).one().id


def test_envois_de_confirmation_paralleles_vers_une_nouvelle_adresse(client, db, monkeypatch):
    from app.services import destination_service

    identifiant = _identifiant(db, inscrire(client))
    envoyes = _envois_lents(monkeypatch)
    destination = "cible@example.com"
    _demandes_paralleles(lambda session: destination_service.request_confirmation(session, identifiant, destination, hash_email(destination)))
    assert envoyes == [destination]


def test_renvois_paralleles_respectent_le_delai_entre_deux_envois(client, db, monkeypatch):
    from app.services import destination_service

    identifiant = _identifiant(db, inscrire(client))
    envoyes = _envois_lents(monkeypatch)
    destination = "cible@example.com"
    empreinte = hash_email(destination)
    destination_service.request_confirmation(db, identifiant, destination, empreinte)
    db.query(DestinationVerification).update({DestinationVerification.last_sent_at: datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=10)})
    db.commit()
    envoyes.clear()
    _demandes_paralleles(lambda session: destination_service.resend(session, identifiant, empreinte))
    assert envoyes == [destination]


def test_l_identifiant_de_boite_n_est_pas_l_empreinte_de_l_adresse(client, emails):
    premier, second = inscrire(client), inscrire(client)
    reponses = [client.post("/destinations", headers=entetes(cle), json={"email": "cible@exemple.org"}) for cle in (premier, second)]
    identifiants = [next(b["id"] for b in r.json() if b["email"] == "cible@exemple.org") for r in reponses]
    empreinte = hash_email("cible@exemple.org")
    assert empreinte not in identifiants
    assert identifiants[0] != identifiants[1]
    for cle in (premier, second):
        for route in ("/destinations", "/alias", "/account/export"):
            assert empreinte not in client.get(route, headers=entetes(cle)).text


def test_l_identifiant_de_boite_sert_aux_actions_sur_la_boite(client, emails):
    cle = inscrire(client)
    client.post("/destinations", headers=entetes(cle), json={"email": "une@exemple.org"})
    boites = client.post("/destinations", headers=entetes(cle), json={"email": "deux@exemple.org"}).json()
    deux = next(b["id"] for b in boites if b["email"] == "deux@exemple.org")
    apres = client.post(f"/destinations/{deux}/default", headers=entetes(cle)).json()
    assert next(b for b in apres if b["is_default"])["email"] == "deux@exemple.org"
    alias = client.post("/alias", headers=entetes(cle), json={"destination_id": deux})
    assert alias.status_code == 200
    autre = inscrire(client)
    assert client.post(f"/destinations/{deux}/default", headers=entetes(autre)).status_code == 404
    une = next(b["id"] for b in apres if b["email"] == "une@exemple.org")
    restantes = client.delete(f"/destinations/{une}", headers=entetes(cle)).json()
    assert [b["email"] for b in restantes] == ["deux@exemple.org"]
    assert client.delete(f"/destinations/{hash_email('deux@exemple.org')}", headers=entetes(cle)).status_code == 404


def test_creation_simultanee_du_meme_alias_renvoie_409(client, monkeypatch):
    from app.services import alias_service

    cle = inscrire(client, plan="pack")
    monkeypatch.setattr(alias_service, "_alias_address", lambda *a, **k: ("duplique@veilix.test", None))
    monkeypatch.setattr(alias_service, "_reserve_slot", lambda *a, **k: None)
    monkeypatch.setattr(alias_service, "_check_destination_limit", lambda *a, **k: None)
    premier = client.post("/alias", headers=entetes(cle), json={"destination_email": "boite@example.net"})
    assert premier.status_code == 200, premier.text
    second = client.post("/alias", headers=entetes(cle), json={"destination_email": "boite@example.net"})
    assert second.status_code == 409, second.text
    assert second.json()["detail"] == "ALIAS_TAKEN"
