import re
from datetime import timedelta

import pytest

from app.core import config, envelope
from app.db.session import SessionLocal
from app.models.interest import InterestSignup
from app.services import beta_service, email_service, interest_service, reencryption_service
from tests.test_facturation_durcie import lance

__all__ = ["lance"]

SUJETS = ["Veilix, une adresse différente par site", "Pourquoi votre adresse circule", "Dernier message : essayer, ou en rester là"]


@pytest.fixture
def ouvert(lance, stripe):
    return lance


def inscrire(client, email, **autres):
    return client.post("/interest/signup", json={"email": email, "consent": True, **autres})


def jeton(email, nom):
    return re.search(rf"https://app\.veilix\.test/pas-encore-decide#{nom}=(\S+)", email["text"]).group(1)


def inscrire_et_confirmer(client, emails, email="lea@example.com"):
    assert inscrire(client, email).status_code == 202
    assert client.post("/interest/confirm", json={"token": jeton(emails[-1], "inscription")}).status_code == 200


def messages(emails):
    return [e["subject"] for e in emails if e["subject"] in SUJETS]


def test_trois_messages_en_dix_jours_puis_l_adresse_est_effacee(client, emails, db, ouvert):
    inscrire_et_confirmer(client, emails)
    ligne = db.query(InterestSignup).one()
    assert ligne.email.startswith(envelope.SERVICE_PREFIX) and "example.com" not in ligne.email
    debut = ligne.confirmed_at
    for jours, attendus in ((0, 1), (0, 1), (2, 1), (3, 2), (9, 2), (10, 3), (30, 3)):
        interest_service.send_due(db, debut + timedelta(days=jours, minutes=1))
        assert len(messages(emails)) == attendus, jours
    assert messages(emails) == SUJETS
    assert db.query(InterestSignup).count() == 0


def test_rien_ne_part_sans_confirmation_et_l_adresse_est_effacee_sous_sept_jours(client, emails, db, ouvert):
    inscrire(client, "cible@example.com")
    cree = db.query(InterestSignup).one().created_at
    interest_service.send_due(db, cree + timedelta(days=6))
    assert db.query(InterestSignup).count() == 1
    interest_service.send_due(db, cree + timedelta(days=7, minutes=1))
    assert db.query(InterestSignup).count() == 0
    assert messages(emails) == []


def test_le_lien_expire_et_les_jetons_ne_s_echangent_pas(client, emails, db, ouvert):
    inscrire(client, "cible@example.com")
    confirmation = jeton(emails[-1], "inscription")
    assert client.post("/interest/leave", json={"token": confirmation}).status_code == 404
    assert client.post("/launch/confirm", json={"token": confirmation}).status_code == 404
    db.query(InterestSignup).update({InterestSignup.created_at: InterestSignup.created_at - timedelta(days=8)})
    db.commit()
    assert client.post("/interest/confirm", json={"token": confirmation}).status_code == 404


def test_le_retrait_efface_l_adresse_en_un_clic_ou_par_la_page(client, emails, db, ouvert):
    ouvert.setattr(config, "API_HOST", "api.veilix.test")
    for adresse, chemin in (("un@example.com", "page"), ("deux@example.com", "clic")):
        inscrire_et_confirmer(client, emails, adresse)
        interest_service.send_due(db)
        message = emails[-1]
        retrait = jeton(message, "retrait")
        assert message["h:List-Unsubscribe"] == f"<https://api.veilix.test/interest/leave/{retrait}>"
        reponse = client.post("/interest/leave", json={"token": retrait}) if chemin == "page" else client.post(f"/interest/leave/{retrait}")
        assert reponse.status_code == 200
        db.expire_all()
        assert db.query(InterestSignup).count() == 0
        assert client.post("/interest/leave", json={"token": retrait}).status_code == 404


def test_une_panne_reprend_plus_tard_puis_l_adresse_est_effacee_au_quatorzieme_jour(client, emails, db, ouvert):
    inscrire_et_confirmer(client, emails)
    debut = db.query(InterestSignup).one().confirmed_at

    def panne(*_, **__):
        raise email_service.SendError("panne")

    with pytest.MonkeyPatch.context() as coupure:
        coupure.setattr(email_service, "send_interest_message", panne)
        assert interest_service.send_due(db, debut) == 0
        assert interest_service.send_due(db, debut + timedelta(minutes=5)) == 0
    assert db.query(InterestSignup).one().messages_sent == 0
    assert interest_service.send_due(db, debut + timedelta(minutes=30)) == 0
    assert interest_service.send_due(db, debut + timedelta(hours=2)) == 1
    interest_service.send_due(db, debut + timedelta(days=14))
    assert db.query(InterestSignup).count() == 0


def test_une_demande_qui_n_a_pas_pu_partir_peut_etre_refaite(client, emails, db, ouvert):
    def panne(*_, **__):
        raise email_service.SendError("panne")

    with pytest.MonkeyPatch.context() as coupure:
        coupure.setattr(email_service, "send_interest_confirm", panne)
        assert inscrire(client, "lea@example.com").status_code == 202
    assert db.query(InterestSignup).count() == 0
    assert inscrire(client, "lea@example.com").status_code == 202
    assert db.query(InterestSignup).count() == 1 and len(emails) == 1


def test_un_retrait_pendant_l_envoi_n_arrete_pas_les_suivants(client, emails, db, ouvert):
    inscrire_et_confirmer(client, emails, "un@example.com")
    inscrire_et_confirmer(client, emails, "deux@example.com")
    premier = db.query(InterestSignup).order_by(InterestSignup.next_at).first().id
    envoyer = email_service.send_interest_message

    def retirer_puis_envoyer(*arguments):
        with SessionLocal() as autre:
            autre.query(InterestSignup).filter(InterestSignup.id == premier).delete()
            autre.commit()
        envoyer(*arguments)

    ouvert.setattr(email_service, "send_interest_message", retirer_puis_envoyer)
    interest_service.send_due(db)
    assert sorted(e["to"] for e in emails if e["subject"] == SUJETS[0]) == ["deux@example.com", "un@example.com"]
    db.expire_all()
    assert db.query(InterestSignup).one().messages_sent == 1


def test_consentement_piege_doublon_et_reponse_identique(client, emails, db, ouvert):
    assert client.post("/interest/signup", json={"email": "sans@example.com", "consent": False}).status_code == 400
    assert inscrire(client, "robot@example.com", website="https://spam.example").status_code == 202
    assert db.query(InterestSignup).count() == 0
    premiere, seconde = inscrire(client, "camille.martin@gmail.com"), inscrire(client, "camillemartin+x@gmail.com")
    assert (premiere.status_code, premiere.json()) == (seconde.status_code, seconde.json())
    assert db.query(InterestSignup).count() == 1 and len(emails) == 1


def test_ferme_avant_l_ouverture(client, emails, db, monkeypatch, stripe):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() + timedelta(days=3))
    assert inscrire(client, "tot@example.com").status_code == 409
    assert db.query(InterestSignup).count() == 0 and emails == []


@pytest.mark.parametrize("etape", range(3))
def test_messages_bilingues_avec_un_moyen_de_partir(emails, etape):
    email_service.send_interest_message("lea@example.com", etape, "https://app.veilix.test/lien", "https://api.veilix.test/x")
    francais, separateur, anglais = emails[0]["text"].partition("\n\n--\n\n")
    assert separateur and francais.startswith("Bonjour,") and anglais.startswith("Hello,")
    assert ("https://app.veilix.test/lien" in francais and "https://app.veilix.test/lien" in anglais) == (etape < 2)
    assert emails[0]["h:List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"


def test_l_adresse_reste_lisible_apres_le_renouvellement_de_la_cle_de_service(client, emails, db, ouvert):
    inscrire_et_confirmer(client, emails)
    avant = db.query(InterestSignup).one().email
    reencryption_service.rotate_service_dek(db)
    db.expire_all()
    assert db.query(InterestSignup).one().email != avant
    assert interest_service.send_due(db) == 1
    assert emails[-1]["to"] == "lea@example.com"
