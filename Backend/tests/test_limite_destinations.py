from sqlalchemy import text

from app.db.session import SessionLocal, engine
from app.models.destination import DestinationVerification
from app.models.key import Key
from app.services import email_service
from tests.conftest import entetes, inscrire


def creer(client, cle, destination):
    return client.post("/alias", headers=entetes(cle), json={"destination_email": destination})


def compte(client, cle):
    return client.get("/key/me", headers=entetes(cle)).json()


def definir_plan(db, plan):
    db.query(Key).update({Key.plan: plan})
    db.commit()


def test_pro_limite_a_trois_boites_de_destination(client):
    cle = inscrire(client)
    for i in range(3):
        assert creer(client, cle, f"boite{i}@example.com").status_code == 200
    refus = creer(client, cle, "quatrieme@example.com")
    assert refus.status_code == 403
    assert refus.json()["detail"] == "DESTINATION_LIMIT"
    donnees = compte(client, cle)
    assert donnees["destinations_used"] == 3
    assert donnees["destination_limit"] == 3


def test_une_destination_deja_utilisee_reste_autorisee(client):
    cle = inscrire(client)
    for i in range(3):
        creer(client, cle, f"boite{i}@example.com")
    assert creer(client, cle, "boite1@example.com").status_code == 200
    assert creer(client, cle, "BOITE2@example.com".lower()).status_code == 200
    assert compte(client, cle)["aliases_used"] == 5


def test_refus_de_destination_ne_consomme_pas_de_credit(client, db):
    cle = inscrire(client, plan="credits")
    db.query(Key).update({Key.credits: 10})
    db.commit()
    for i in range(3):
        assert creer(client, cle, f"boite{i}@example.com").status_code == 200
    assert creer(client, cle, "boite9@example.com").status_code == 403
    db.expire_all()
    assert db.query(Key).one().credits == 7


def test_pack_limite_a_dix_boites_de_destination(client, db):
    cle = inscrire(client, plan="pack")
    for i in range(10):
        assert creer(client, cle, f"boite{i}@example.com").status_code == 200
    assert creer(client, cle, "onzieme@example.com").status_code == 403
    assert compte(client, cle)["destination_limit"] == 10


def test_supprimer_un_alias_libere_la_boite(client):
    cle = inscrire(client)
    ids = [creer(client, cle, f"boite{i}@example.com").json()["id"] for i in range(3)]
    client.delete(f"/alias/{ids[0]}", headers=entetes(cle))
    assert creer(client, cle, "nouvelle@example.com").status_code == 200


def ajouter_puis_retirer(client, cle, adresse):
    ajout = client.post("/destinations", headers=entetes(cle), json={"email": adresse})
    if ajout.status_code != 200:
        return ajout
    boite = next(item["id"] for item in ajout.json() if item["email"] == adresse)
    assert client.delete(f"/destinations/{boite}", headers=entetes(cle)).status_code == 200
    return ajout


def confirmations_envoyees_a(emails, adresse):
    return len([e for e in emails if e["to"] == adresse])


def test_retirer_puis_rajouter_une_boite_ne_remet_pas_les_envois_a_zero(client, emails):
    cle = inscrire(client)
    codes = [ajouter_puis_retirer(client, cle, "victime@example.com").status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    assert confirmations_envoyees_a(emails, "victime@example.com") == 3


def test_plafond_par_adresse_tous_comptes_confondus(client, emails):
    comptes = [inscrire(client) for _ in range(3)]
    for cle in comptes:
        for _ in range(2):
            assert ajouter_puis_retirer(client, cle, "victime@example.com").status_code == 200
    quatrieme = inscrire(client)
    assert [ajouter_puis_retirer(client, quatrieme, "victime@example.com").status_code for _ in range(2)] == [200, 200]
    assert confirmations_envoyees_a(emails, "victime@example.com") == 7


def test_boites_en_attente_retirees_comptees_dans_le_plafond(client, emails):
    cle = inscrire(client)
    for numero in range(5):
        assert ajouter_puis_retirer(client, cle, f"cible{numero}@example.com").status_code == 200
    refus = client.post("/destinations", headers=entetes(cle), json={"email": "cible5@example.com"})
    assert refus.status_code == 429
    assert refus.json()["detail"] == "Trop d'adresses en attente de confirmation. Réessayez plus tard."
    assert confirmations_envoyees_a(emails, "cible5@example.com") == 0


def test_envoi_de_confirmation_en_echec_ne_consomme_pas_de_renvoi(client, emails, monkeypatch):
    cle = inscrire(client)
    capturer = email_service.stalwart_service.send_message
    pannes = [3]

    def relais_en_panne(data, files=None, signer=None):
        if pannes[0] > 0:
            pannes[0] -= 1
            raise email_service.SendError("relais indisponible")
        capturer(data, files, signer)

    monkeypatch.setattr(email_service.stalwart_service, "send_message", relais_en_panne)
    echecs = [client.post("/destinations", headers=entetes(cle), json={"email": "victime@example.com"}).status_code for _ in range(3)]
    assert echecs == [502] * 3
    codes = [ajouter_puis_retirer(client, cle, "victime@example.com").status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]
    assert confirmations_envoyees_a(emails, "victime@example.com") == 3


def test_le_plafond_de_l_adresse_laisse_un_premier_envoi_a_chaque_compte(client, emails):
    for _ in range(3):
        cle = inscrire(client)
        for _ in range(2):
            assert ajouter_puis_retirer(client, cle, "victime@example.com").status_code == 200
    assert confirmations_envoyees_a(emails, "victime@example.com") == 6
    emails.clear()
    dernier = inscrire(client)
    assert [ajouter_puis_retirer(client, dernier, "victime@example.com").status_code for _ in range(3)] == [200] * 3
    assert confirmations_envoyees_a(emails, "victime@example.com") == 1
    with engine.begin() as conn:
        conn.execute(text("UPDATE rate_limits SET window_start = window_start - interval '25 hours' WHERE bucket LIKE 'dest-confirm:%'"))
    codes = [ajouter_puis_retirer(client, dernier, "victime@example.com").status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    assert confirmations_envoyees_a(emails, "victime@example.com") == 3


def test_deux_comptes_n_empechent_pas_une_personne_de_confirmer_sa_boite(client, emails):
    for cle in (inscrire(client), inscrire(client)):
        for _ in range(3):
            assert ajouter_puis_retirer(client, cle, "victime@example.com").status_code == 200
    emails.clear()
    victime = inscrire(client)
    ajout = client.post("/destinations", headers=entetes(victime), json={"email": "victime@example.com"})
    assert ajout.status_code == 200
    assert [e["to"] for e in emails] == ["victime@example.com"]
    alias = client.post("/alias", headers=entetes(inscrire(client)), json={"destination_email": "victime@example.com"})
    assert alias.json()["confirmation_sent"] is True


def test_le_plafond_de_l_adresse_ne_revele_pas_les_autres_comptes(client, emails):
    for cle in (inscrire(client), inscrire(client)):
        for _ in range(3):
            ajouter_puis_retirer(client, cle, "cible@example.com")
    tiers = inscrire(client)
    sollicitee = client.post("/destinations", headers=entetes(tiers), json={"email": "cible@example.com"})
    neuve = client.post("/destinations", headers=entetes(tiers), json={"email": "jamais.vue@example.com"})
    assert sollicitee.status_code == neuve.status_code == 200
    session = SessionLocal()
    try:
        session.query(DestinationVerification).update({DestinationVerification.last_sent_at: None})
        session.commit()
    finally:
        session.close()
    [boite] = [b for b in sollicitee.json() if b["email"] == "cible@example.com"]
    assert client.post(f"/destinations/{boite['id']}/resend", headers=entetes(tiers)).status_code == 200


def test_limite_de_destinations_verifiee_sous_le_verrou(client, db, monkeypatch):
    import threading

    from fastapi import HTTPException

    from app.core.keys import stored_key_id
    from app.db.session import SessionLocal
    from app.services import destination_service

    cle = inscrire(client)
    key_id = db.query(Key).filter(Key.key_id == stored_key_id(cle)).one().id
    original = destination_service._entries
    concurrente: dict = {}

    def ajout_concurrent():
        session = SessionLocal()
        try:
            destination_service.add_destination(session, key_id, "seconde@example.com", 1)
            concurrente["resultat"] = "ajoutee"
        except HTTPException as refus:
            concurrente["resultat"] = refus.detail
        finally:
            session.close()

    def lister_puis_laisser_passer_une_requete(session, cle_id):
        resultat = original(session, cle_id)
        if "fil" not in concurrente:
            concurrente["fil"] = threading.Thread(target=ajout_concurrent)
            concurrente["fil"].start()
            concurrente["fil"].join(timeout=2)
        return resultat

    monkeypatch.setattr(destination_service, "_entries", lister_puis_laisser_passer_une_requete)
    session = SessionLocal()
    try:
        destination_service.add_destination(session, key_id, "premiere@example.com", 1)
    finally:
        session.close()
    concurrente["fil"].join(timeout=10)
    assert concurrente["resultat"] == "DESTINATION_LIMIT"
    monkeypatch.setattr(destination_service, "_entries", original)
    assert len(original(db, key_id)) == 1
