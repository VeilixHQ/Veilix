import json
import re
from datetime import timedelta

import anyio
import pytest
from sqlalchemy import text

from app.core import config
from app.models.launch import LaunchSignup
from app.services import beta_service, launch_service
from tests.conftest import migrations_rejouees_depuis


@pytest.fixture
def lancement(monkeypatch):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() + timedelta(days=30))
    monkeypatch.setattr(config, "LAUNCH_NOTIFY_ENABLED", False)
    return monkeypatch


def inscrire_liste(client, email, **autres):
    return client.post("/launch/signup", json={"email": email, "consent": True, **autres})


def lien_de_retrait(email):
    return re.search(r"https://app\.veilix\.test/beta#retrait=(\S+)", email["text"]).group(1)


def lien_d_inscription(email):
    return re.search(r"https://app\.veilix\.test/beta#inscription=(\S+)", email["text"]).group(1)


def inscrire_et_confirmer(client, emails, email):
    debut = len(emails)
    assert inscrire_liste(client, email).status_code == 202
    [demande] = [e for e in emails[debut:] if e["to"] == email]
    assert client.post("/launch/confirm", json={"token": lien_d_inscription(demande)}).status_code == 200
    return emails[-1]


def test_inscription_enregistre_une_adresse_chiffree_et_confirme(client, emails, db, lancement):
    bienvenue = inscrire_et_confirmer(client, emails, "lea@example.com")
    lignes = db.query(LaunchSignup).all()
    assert len(lignes) == 1
    assert "lea@example.com" not in lignes[0].email
    assert [e["to"] for e in emails] == ["lea@example.com", "lea@example.com"]
    assert "liste d'attente" in bienvenue["text"]
    assert lien_de_retrait(bienvenue)


def test_inscription_attend_la_confirmation_de_l_adresse(client, emails, db, lancement):
    assert inscrire_liste(client, "cible@example.com").status_code == 202
    [demande] = emails
    assert demande["to"] == "cible@example.com"
    assert lien_d_inscription(demande)
    assert "retrait=" not in demande["text"]
    assert db.query(LaunchSignup).one().confirmed_at is None
    assert launch_service.count(db) == 0


def test_confirmation_a_usage_unique_et_jeton_verifie(client, emails, db, lancement):
    inscrire_liste(client, "lea@example.com")
    jeton = lien_d_inscription(emails[0])
    identifiant = jeton.split(".")[0]
    assert client.post("/launch/confirm", json={"token": f"{identifiant}.{'0' * 32}"}).status_code == 404
    assert client.post("/launch/confirm", json={"token": "١.0123456789abcdef0123456789abcdef"}).status_code == 404
    assert launch_service.count(db) == 0
    assert client.post("/launch/confirm", json={"token": jeton}).status_code == 200
    assert client.post("/launch/confirm", json={"token": jeton}).status_code == 200
    assert launch_service.count(db) == 1
    assert len(emails) == 2


def test_une_demande_en_attente_n_est_pas_renvoyee_puis_expire(client, emails, db, lancement):
    inscrire_liste(client, "cible@example.com")
    inscrire_liste(client, "cible@example.com")
    assert len(emails) == 1
    ancienne = lien_d_inscription(emails[0])
    db.query(LaunchSignup).update({LaunchSignup.created_at: LaunchSignup.created_at - timedelta(days=8)})
    db.commit()
    assert client.post("/launch/confirm", json={"token": ancienne}).status_code == 404
    inscrire_liste(client, "autre@example.com")
    assert db.query(LaunchSignup).count() == 1
    inscrire_liste(client, "cible@example.com")
    assert [e["to"] for e in emails] == ["cible@example.com", "autre@example.com", "cible@example.com"]


def test_seules_les_adresses_confirmees_sont_prevenues(client, emails, db, lancement, stripe):
    inscrire_et_confirmer(client, emails, "oui@example.com")
    inscrire_liste(client, "jamais@example.com")
    lancement.setattr(config, "LAUNCH_NOTIFY_ENABLED", True)
    emails.clear()
    assert launch_service.notify_launch(db, config.LAUNCH_AT + timedelta(minutes=1)) == 1
    assert [e["to"] for e in emails] == ["oui@example.com"]


def test_une_meme_adresse_n_est_inscrite_qu_une_fois(client, emails, db, lancement):
    inscrire_et_confirmer(client, emails, "camille.martin@gmail.com")
    inscrire_liste(client, "camillemartin+lancement@gmail.com")
    assert db.query(LaunchSignup).count() == 1
    assert len(emails) == 2


def test_consentement_obligatoire_et_champ_piege(client, emails, db, lancement):
    assert client.post("/launch/signup", json={"email": "sans@example.com", "consent": False}).status_code == 400
    assert inscrire_liste(client, "robot@example.com", website="https://spam.example").status_code == 202
    assert db.query(LaunchSignup).count() == 0
    assert emails == []


def test_liste_close_des_que_l_inscription_est_ouverte(client, emails, db, lancement, stripe):
    lancement.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=1))
    assert inscrire_liste(client, "tard@example.com").status_code == 409
    assert db.query(LaunchSignup).count() == 0


def test_liste_reste_ouverte_tant_que_le_paiement_n_est_pas_pret(client, emails, db, lancement):
    lancement.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=1))
    inscrire_et_confirmer(client, emails, "patient@example.com")
    assert launch_service.notify_launch(db, beta_service.now_utc()) == 0
    assert db.query(LaunchSignup).count() == 1


def test_retrait_par_le_lien_de_l_e_mail(client, emails, db, lancement):
    jeton = lien_de_retrait(inscrire_et_confirmer(client, emails, "partir@example.com"))
    assert client.post("/launch/leave", json={"token": jeton}).status_code == 200
    assert db.query(LaunchSignup).count() == 0
    assert client.post("/launch/leave", json={"token": jeton}).status_code == 404


def test_retrait_refuse_un_jeton_falsifie(client, emails, db, lancement):
    identifiant = lien_de_retrait(inscrire_et_confirmer(client, emails, "reste@example.com")).split(".")[0]
    assert client.post("/launch/leave", json={"token": f"{identifiant}.{'0' * 32}"}).status_code == 404
    assert client.post("/launch/leave", json={"token": "abc"}).status_code == 404
    assert db.query(LaunchSignup).count() == 1


def test_e_mail_d_ouverture_desactivable(client, emails, db, lancement, stripe):
    inscrire_et_confirmer(client, emails, "attente@example.com")
    apres = config.LAUNCH_AT + timedelta(minutes=1)
    assert launch_service.notify_launch(db, apres) == 0
    assert db.query(LaunchSignup).count() == 1


def test_e_mail_d_ouverture_puis_effacement(client, emails, db, lancement, stripe):
    inscrire_et_confirmer(client, emails, "un@example.com")
    inscrire_et_confirmer(client, emails, "deux@example.com")
    lancement.setattr(config, "LAUNCH_NOTIFY_ENABLED", True)
    assert launch_service.notify_launch(db, config.LAUNCH_AT - timedelta(minutes=1)) == 0
    emails.clear()
    assert launch_service.notify_launch(db, config.LAUNCH_AT + timedelta(minutes=1)) == 2
    assert sorted(e["to"] for e in emails) == ["deux@example.com", "un@example.com"]
    assert all(e["subject"] == "Veilix est ouvert" for e in emails)
    assert db.query(LaunchSignup).count() == 0


def test_beta_publique_supprimee():
    assert beta_service.PHASES == ("private",)
    assert beta_service.capacity("public", config.LAUNCH_AT + timedelta(days=1)) is None
    assert not hasattr(config, "BETA_PUBLIC_ENABLED")


def test_inscription_comptee_par_canal_une_seule_fois(client, emails, db, lancement):
    from app.models.acquisition import AcquisitionDaily

    inscrire_liste(client, "ia@example.com", channel="chatgpt.com")
    inscrire_liste(client, "ia@example.com", channel="chatgpt.com")
    inscrire_liste(client, "pub@example.com", channel="googleads")
    lignes = {(r.channel, r.event): r.count for r in db.query(AcquisitionDaily).all()}
    assert lignes == {("chatgpt", "waitlist"): 1, ("googleads", "waitlist"): 1}


@pytest.mark.parametrize("jeton", ["²²²", "1.é", "١.0123456789abcdef0123456789abcdef", "1.0123456789abcdef0123456789abcdef\n"])
def test_retrait_refuse_un_jeton_non_ascii_sans_erreur_interne(client, jeton):
    assert client.post("/launch/leave", json={"token": jeton}).status_code == 404


def chronologie_d_une_requete(monkeypatch, chemin, corps):
    from app.main import app
    from app.services import email_service

    chronologie = []
    monkeypatch.setattr(email_service.stalwart_service, "send_message", lambda data, files=None, signer=None: chronologie.append("e-mail"))
    contenu = json.dumps(corps).encode()
    corps_lu = False

    async def recevoir():
        nonlocal corps_lu
        if corps_lu:
            await anyio.sleep_forever()
        corps_lu = True
        return {"type": "http.request", "body": contenu, "more_body": False}

    async def envoyer(message):
        if message["type"] == "http.response.start":
            chronologie.append(message["status"])
        elif message["type"] == "http.response.body" and not message.get("more_body"):
            chronologie.append("réponse envoyée")

    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
        "path": chemin, "raw_path": chemin.encode(), "query_string": b"", "root_path": "",
        "headers": [(b"host", b"testserver"), (b"content-type", b"application/json"), (b"content-length", str(len(contenu)).encode())],
        "client": ("203.0.113.9", 4321), "server": ("testserver", 80),
    }
    anyio.run(app, scope, recevoir, envoyer)
    return chronologie


def test_reponse_envoyee_avant_tout_e_mail_que_l_adresse_soit_nouvelle_ou_non(monkeypatch, lancement):
    corps = {"email": "lea@example.com", "consent": True}
    assert chronologie_d_une_requete(monkeypatch, "/launch/signup", corps) == [202, "réponse envoyée", "e-mail"]
    assert chronologie_d_une_requete(monkeypatch, "/launch/signup", corps) == [202, "réponse envoyée"]


def test_les_inscriptions_deja_enregistrees_restent_confirmees_apres_la_migration(client, emails, db, lancement):
    inscrire_et_confirmer(client, emails, "ancienne@example.com")
    db.commit()
    with migrations_rejouees_depuis("0037_copies_relais"):
        db.execute(text("UPDATE launch_signups SET created_at = created_at - interval '30 days'"))
        db.commit()
    db.expire_all()
    ligne = db.query(LaunchSignup).one()
    assert ligne.confirmed_at == ligne.created_at
    assert launch_service.count(db) == 1


def test_desinscription_en_un_clic_depuis_la_messagerie(client, emails, db, lancement):
    lancement.setattr(config, "API_HOST", "api.veilix.test")
    bienvenue = inscrire_et_confirmer(client, emails, "clic@example.com")
    entete = bienvenue["h:List-Unsubscribe"]
    assert bienvenue["h:List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    adresse = re.fullmatch(r"<https://api\.veilix\.test(/launch/leave/\S+)>", entete).group(1)
    assert adresse.endswith(lien_de_retrait(bienvenue))
    reponse = client.post(adresse, content="List-Unsubscribe=One-Click", headers={"Content-Type": "application/x-www-form-urlencoded"})
    assert reponse.status_code == 200
    assert db.query(LaunchSignup).count() == 0
    assert client.post(adresse, content="List-Unsubscribe=One-Click").status_code == 200


def test_sans_hote_d_api_pas_d_en_tete_de_desinscription(client, emails, db, lancement):
    lancement.setattr(config, "API_HOST", "")
    bienvenue = inscrire_et_confirmer(client, emails, "sans@example.com")
    assert "h:List-Unsubscribe" not in bienvenue


def test_une_adresse_illisible_ne_bloque_pas_les_autres(client, emails, db, lancement, stripe):
    for nom in ("un", "deux", "trois"):
        inscrire_et_confirmer(client, emails, f"{nom}@example.com")
    premiere, deuxieme, _ = db.query(LaunchSignup).order_by(LaunchSignup.id).all()
    abimee, premiere.email = premiere.id, deuxieme.email
    db.commit()
    lancement.setattr(config, "LAUNCH_NOTIFY_ENABLED", True)
    emails.clear()
    assert launch_service.notify_launch(db, config.LAUNCH_AT + timedelta(minutes=1)) == 2
    assert sorted(e["to"] for e in emails) == ["deux@example.com", "trois@example.com"]
    assert [ligne.id for ligne in db.query(LaunchSignup)] == [abimee]


def test_des_adresses_illisibles_en_tete_ne_retiennent_pas_la_liste(client, emails, db, lancement, stripe):
    for nom in ("un", "deux", "trois"):
        inscrire_et_confirmer(client, emails, f"{nom}@example.com")
    for ligne in db.query(LaunchSignup).order_by(LaunchSignup.id).limit(2):
        ligne.email = "illisible"
    db.commit()
    lancement.setattr(config, "LAUNCH_NOTIFY_ENABLED", True)
    lancement.setattr(launch_service, "BATCH_SIZE", 1)
    emails.clear()
    assert launch_service.notify_launch(db, config.LAUNCH_AT + timedelta(minutes=1)) == 1
    assert [e["to"] for e in emails] == ["trois@example.com"]
