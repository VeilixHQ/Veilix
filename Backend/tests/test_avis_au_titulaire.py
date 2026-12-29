import re
from datetime import timedelta

import pytest

from app.core.envelope import CONTACT_EMAIL, seal
from app.models.alias_move import AliasMove, AliasMoveItem
from app.models.delivery import DestinationHealth
from app.models.destination import DestinationVerification
from app.models.key import Key
from app.services import email_service, move_service, notice_service
from tests.conftest import entetes, nouvelle_cle
from tests.test_deplacement_d_alias import ANCIENNE, NOUVELLE, _ajouter, _boites, compte
from tests.test_domaines_personnalises import dns, domaine_verifie, domaines_actifs
from tests.test_recuperation import moyen

__all__ = ["compte", "dns", "domaines_actifs"]

VOLEUR = "voleur@example.org"


def _avis(emails, sujet="Vos alias Veilix"):
    return [e for e in emails if e["subject"].startswith(sujet)]


def _boites_prevenues(emails, sujet="Vos alias Veilix"):
    return sorted(e["to"] for e in _avis(emails, sujet) if not e["to"].startswith("contact-"))


def _contact(emails, sujet="Vos alias Veilix"):
    return [e for e in _avis(emails, sujet) if e["to"].startswith("contact-")]


def _lien(message):
    trouve = re.search(r"/action#t=(\S+)", message["text"])
    return trouve and trouve[1]


def _lien_de(emails, adresse):
    [message] = [e for e in _avis(emails) if e["to"] == adresse]
    return _lien(message)


def _deplacer_tout(client, cle, source, cible):
    boites = _boites(client, cle)
    return client.post(f"/destinations/{boites[source]['id']}/move", headers=entetes(cle), json={"to": boites[cible]["id"]})


def _destinations(client, cle):
    return [a["destination_email"] for a in client.get("/alias", headers=entetes(cle)).json()]


@pytest.fixture
def vol(client, compte, emails):
    cle = compte["cle"]
    _ajouter(client, cle, emails, VOLEUR)
    emails.clear()
    assert _deplacer_tout(client, cle, ANCIENNE, VOLEUR).status_code == 200
    return cle


def test_les_deux_boites_et_le_contact_apprennent_le_deplacement(client, compte, emails):
    assert _deplacer_tout(client, compte["cle"], ANCIENNE, NOUVELLE).status_code == 200
    assert _boites_prevenues(emails) == [ANCIENNE, NOUVELLE] and len(_contact(emails)) == 1
    texte = _avis(emails)[0]["text"]
    assert "3 alias" in texte and "a•••@example.com" in texte and "n•••@example.com" in texte
    assert ANCIENNE not in texte and NOUVELLE not in texte


def test_le_deplacement_un_par_un_ne_donne_qu_un_avis_et_un_lien_pour_tous(client, compte, emails):
    for alias in compte["alias"]:
        assert client.patch(f"/alias/{alias['id']}/destination", headers=entetes(compte["cle"]), json={"destination_id": compte["boites"][NOUVELLE]["id"]}).status_code == 200
    jeton = _lien_de(emails, ANCIENNE)
    assert client.post("/action/preview", json={"token": jeton}).json()["count"] == 3
    assert client.post("/action/apply", json={"token": jeton}).json()["done"] is True
    assert _destinations(client, compte["cle"]) == [ANCIENNE] * 3


def test_l_ancienne_boite_annule_le_deplacement(client, vol, emails):
    jeton = _lien_de(emails, ANCIENNE)
    apercu = client.post("/action/preview", json={"token": jeton})
    assert apercu.json() == {"kind": "undo", "alias_email": "", "sender": None, "done": False, "count": 3, "destination": "a•••@example.com"}
    assert _destinations(client, vol) == [VOLEUR] * 3
    emails.clear()
    assert client.post("/action/apply", json={"token": jeton}).json()["count"] == 3
    assert _destinations(client, vol) == [ANCIENNE] * 3
    assert _boites_prevenues(emails, "Déplacement d'alias annulé") == sorted([ANCIENNE, VOLEUR])
    assert client.post("/action/preview", json={"token": jeton}).json()["done"] is True
    emails.clear()
    assert client.post("/action/apply", json={"token": jeton}).json()["done"] is True and emails == []


def test_seuls_l_ancienne_boite_et_le_contact_recoivent_le_lien(vol, emails):
    assert _lien_de(emails, VOLEUR) is None and NOUVELLE not in _boites_prevenues(emails)
    assert _lien_de(emails, ANCIENNE) and _lien(_contact(emails)[0])


def test_l_annulation_marche_apres_retrait_de_la_boite_et_renouvellement_de_la_cle(client, vol, emails, db):
    jeton = _lien_de(emails, ANCIENNE)
    assert client.delete(f"/destinations/{_boites(client, vol)[ANCIENNE]['id']}", headers=entetes(vol)).status_code == 200
    nouvelle = nouvelle_cle()
    assert client.post("/key/rotate", headers=entetes(vol), json={"key_id": nouvelle}).status_code == 200
    assert client.post("/action/apply", json={"token": jeton}).status_code == 200
    assert _destinations(client, nouvelle) == [ANCIENNE] * 3
    assert _boites(client, nouvelle)[ANCIENNE]["verified"] is True


def test_l_annulation_retrouve_les_alias_deplaces_une_seconde_fois(client, vol, emails):
    jeton = _lien_de(emails, ANCIENNE)
    assert _deplacer_tout(client, vol, VOLEUR, NOUVELLE).status_code == 200
    assert client.post("/action/apply", json={"token": jeton}).status_code == 200
    assert _destinations(client, vol) == [ANCIENNE] * 3


def test_la_boite_du_voleur_ne_peut_pas_annuler_le_retour(client, vol, emails):
    emails.clear()
    assert _deplacer_tout(client, vol, VOLEUR, ANCIENNE).status_code == 200
    assert _lien_de(emails, VOLEUR) is None and VOLEUR in _boites_prevenues(emails)


def test_meme_quand_la_bonne_boite_a_du_etre_ajoutee_de_nouveau(client, vol, emails):
    client.delete(f"/destinations/{_boites(client, vol)[ANCIENNE]['id']}", headers=entetes(vol))
    _ajouter(client, vol, emails, "retour@example.com")
    emails.clear()
    assert _deplacer_tout(client, vol, VOLEUR, "retour@example.com").status_code == 200
    assert _lien_de(emails, VOLEUR) is None


def test_un_lien_modifie_expire_ou_d_un_compte_supprime_est_refuse(client, vol, emails, db):
    jeton = _lien_de(emails, ANCIENNE)
    autre = move_service.undo_url(db.query(AliasMove).one(), VOLEUR).partition("#t=")[2]
    for faux in (jeton[:-1] + ("0" if jeton[-1] != "0" else "1"), jeton.replace("undo.1.", "undo.2.", 1), autre, "undo.1.aaaa." + "0" * 32):
        assert client.post("/action/apply", json={"token": faux}).json()["detail"] == "ACTION_INVALID"
    db.query(AliasMove).update({AliasMove.expires_at: AliasMove.expires_at - timedelta(days=7)})
    db.commit()
    for chemin in ("preview", "apply"):
        assert client.post(f"/action/{chemin}", json={"token": jeton}).json()["detail"] == "ACTION_EXPIRED"
    assert move_service.purge_expired() == 1 and db.query(AliasMoveItem).count() == 0
    assert _destinations(client, vol) == [VOLEUR] * 3


def test_une_boite_suspendue_ne_revient_pas(client, vol, emails, db):
    from app.core.encryption import hash_email

    db.query(DestinationVerification).filter(DestinationVerification.email_hmac == hash_email(ANCIENNE)).update({DestinationVerification.verified_at: None})
    db.add(DestinationHealth(email_hmac=hash_email(ANCIENNE), state="suspended", reason="hard_bounce"))
    db.commit()
    assert client.post("/action/apply", json={"token": _lien_de(emails, ANCIENNE)}).json()["detail"] == "DESTINATION_NOT_VERIFIED"
    assert _destinations(client, vol) == [VOLEUR] * 3


def test_le_catch_all_revient_aussi(client, compte, emails, dns, domaines_actifs, db):
    cle = compte["cle"]
    domaine = domaine_verifie(client, cle, dns)
    assert client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": ANCIENNE}).status_code == 200
    emails.clear()
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    assert client.post("/action/apply", json={"token": _lien_de(emails, ANCIENNE)}).json()["count"] == 4
    assert client.get("/domains", headers=entetes(cle)).json()[0]["catch_all_destination"] == ANCIENNE


def test_aucun_avis_quand_rien_ne_change(client, compte, emails):
    numero = compte["alias"][0]["id"]
    assert client.patch(f"/alias/{numero}/destination", headers=entetes(compte["cle"]), json={"destination_id": compte["boites"][ANCIENNE]["id"]}).status_code == 200
    assert _deplacer_tout(client, compte["cle"], NOUVELLE, ANCIENNE).status_code == 200
    assert emails == []


def test_un_envoi_impossible_n_annule_pas_le_deplacement(client, compte, monkeypatch):
    def panne(*_, **__):
        raise RuntimeError()

    monkeypatch.setattr(email_service, "send_message", panne)
    monkeypatch.setattr(notice_service, "RETRY_DELAYS", ())
    assert _deplacer_tout(client, compte["cle"], ANCIENNE, NOUVELLE).status_code == 200
    assert _boites(client, compte["cle"])[NOUVELLE]["aliases"] == 3


@pytest.mark.parametrize("action,sujet", [
    (lambda c, h: c.post("/recovery", headers=h, json=moyen()), "Un fichier de récupération"),
    (lambda c, h: c.post("/api-tokens", headers=h, json={"name": "x"}), "Une clé d'API"),
    (lambda c, h: c.get("/account/export", headers=h), "Les données de votre compte"),
], ids=["recuperation", "api", "export"])
def test_un_nouvel_acces_ou_un_export_previent_le_titulaire(client, compte, emails, action, sujet):
    assert action(client, entetes(compte["cle"])).status_code in (200, 201)
    assert _boites_prevenues(emails, sujet) == [ANCIENNE, NOUVELLE] and len(_contact(emails, sujet)) == 1


def test_les_avis_sont_bornes_par_jour(client, compte, emails):
    for _ in range(7):
        client.get("/account/export", headers=entetes(compte["cle"]))
    assert len(_contact(emails, "Les données")) == 5


def test_des_renouvellements_refuses_ne_bloquent_pas_le_titulaire(client, compte):
    h = entetes(compte["cle"])
    for _ in range(4):
        assert client.post("/key/rotate", headers=h, json={"key_id": compte["cle"]}).json()["detail"] == "KEY_TAKEN"
    assert client.post("/key/rotate", headers=h, json={"key_id": nouvelle_cle()}).status_code == 200


def test_les_renouvellements_reussis_restent_limites(client, compte):
    cle, codes = compte["cle"], []
    for _ in range(4):
        nouvelle = nouvelle_cle()
        reponse = client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle})
        codes.append(reponse.status_code)
        cle = nouvelle if reponse.status_code == 200 else cle
    assert codes == [200, 200, 200, 429]


def _annuler(client, jeton):
    return client.post("/action/apply", json={"token": jeton}).json()


def test_une_ancienne_boite_piratee_n_annule_qu_une_fois(client, compte, emails):
    cle = compte["cle"]
    _deplacer_tout(client, cle, ANCIENNE, NOUVELLE)
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 3
    assert "ne pourra plus annuler" in _contact(emails, "Déplacement d'alias annulé")[0]["text"]
    emails.clear()
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    assert _lien_de(emails, ANCIENNE) is None
    assert _annuler(client, _lien(_contact(emails)[0]))["count"] == 3


def test_un_alias_leurre_ne_supprime_pas_le_lien(client, compte, emails):
    cle = compte["cle"]
    _ajouter(client, cle, emails, VOLEUR)
    leurre = client.post("/alias", headers=entetes(cle), json={"destination_email": VOLEUR, "label": "x"}).json()
    assert client.patch(f"/alias/{leurre['id']}/destination", headers=entetes(cle), json={"destination_id": _boites(client, cle)[ANCIENNE]["id"]}).status_code == 200
    emails.clear()
    assert _deplacer_tout(client, cle, ANCIENNE, VOLEUR).status_code == 200
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 4


def test_la_boite_du_voleur_ne_reprend_que_ses_propres_alias(client, vol, emails):
    cle = vol
    leurre = client.post("/alias", headers=entetes(cle), json={"destination_email": VOLEUR, "label": "x"}).json()
    _ajouter(client, cle, emails, "sure@example.com")
    boites = _boites(client, cle)
    emails.clear()
    vole = client.get("/alias", headers=entetes(cle)).json()
    victime = next(a for a in vole if a["id"] != leurre["id"])
    assert client.patch(f"/alias/{victime['id']}/destination", headers=entetes(cle), json={"destination_id": boites["sure@example.com"]["id"]}).status_code == 200
    assert _lien_de(emails, VOLEUR) is None
    emails.clear()
    assert _deplacer_tout(client, cle, VOLEUR, "sure@example.com").status_code == 200
    jeton = _lien_de(emails, VOLEUR)
    assert client.post("/action/preview", json={"token": jeton}).json()["count"] == 1
    assert _annuler(client, jeton)["count"] == 1
    assert sorted(_destinations(client, cle)) == ["sure@example.com"] * 3 + [VOLEUR]


def test_les_deplacements_vers_des_boites_differentes_sont_bornes(client, compte, emails, monkeypatch):
    cle, numero = compte["cle"], compte["alias"][0]["id"]
    monkeypatch.setattr(move_service, "MOVES_PER_HOUR", 1)
    boites = _boites(client, cle)
    deplacer = lambda cible: client.patch(f"/alias/{numero}/destination", headers=entetes(cle), json={"destination_id": boites[cible]["id"]})
    assert deplacer(NOUVELLE).status_code == 200
    refus = deplacer(ANCIENNE)
    assert (refus.status_code, refus.json()["detail"]) == (429, "MOVE_LIMIT")
    assert _destinations(client, cle).count(NOUVELLE) == 1
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 3


def test_un_avis_en_panne_est_renvoye(monkeypatch):
    essais = []

    def envoi(adresse, moment):
        essais.append(adresse)
        if len(essais) < 3:
            raise RuntimeError()

    class Immediat:
        def __init__(self, delai, fonction, arguments):
            self.start = lambda: fonction(*arguments)

    monkeypatch.setattr(notice_service.threading, "Timer", Immediat)
    notice_service._send(["a@example.com", "b@example.com"], envoi)
    assert essais == ["a@example.com", "b@example.com", "a@example.com", "b@example.com"]


@pytest.fixture
def sans_contact(compte, db):
    db.query(Key).update({Key.contact_email: None, Key.contact_email_hmac: None})
    db.commit()
    return compte["cle"]


def _renouveler(client, cle):
    nouvelle = nouvelle_cle()
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle}).status_code == 200
    return nouvelle


def test_un_second_vol_sans_contact_reste_annulable(client, sans_contact, emails):
    for _ in range(3):
        emails.clear()
        assert _deplacer_tout(client, sans_contact, ANCIENNE, NOUVELLE).status_code == 200
        assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 3
    assert "renouvelez d'abord votre clé" in _avis(emails, "Déplacement d'alias annulé")[0]["text"]


@pytest.mark.parametrize("contact", [False, True], ids=["sans contact", "contact pirate"])
def test_apres_renouvellement_de_la_cle_la_boite_piratee_n_annule_plus(client, sans_contact, emails, db, contact):
    if contact:
        cle = db.query(Key).one()
        cle.contact_email = seal(db, cle.id, ANCIENNE, CONTACT_EMAIL)[0]
        db.commit()
    _deplacer_tout(client, sans_contact, ANCIENNE, NOUVELLE)
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 3
    cle = _renouveler(client, sans_contact)
    emails.clear()
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    assert _lien_de(emails, ANCIENNE) is None
    [avis] = [e for e in _avis(emails) if e["to"] == ANCIENNE]
    assert "ne contient donc plus de lien" in avis["text"]
    assert not any("ne contient donc plus" in e["text"] for e in _avis(emails) if e["to"] == NOUVELLE)
    assert _destinations(client, cle) == [NOUVELLE] * 3


@pytest.mark.parametrize("contact", [False, True], ids=["sans contact", "contact"])
def test_un_voleur_qui_renouvelle_la_cle_avant_l_annulation_ne_supprime_pas_le_lien(client, sans_contact, emails, db, contact):
    if contact:
        compte = db.query(Key).one()
        compte.contact_email = seal(db, compte.id, ANCIENNE, CONTACT_EMAIL)[0]
        db.commit()
    _deplacer_tout(client, sans_contact, ANCIENNE, NOUVELLE)
    cle = _renouveler(client, sans_contact)
    for _ in range(3):
        assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 3
        emails.clear()
        assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 3
    assert _destinations(client, cle) == [ANCIENNE] * 3


def test_le_renouvellement_de_la_cle_libere_les_deplacements(client, compte, monkeypatch):
    monkeypatch.setattr(move_service, "MOVES_PER_HOUR", 1)
    assert _deplacer_tout(client, compte["cle"], ANCIENNE, NOUVELLE).status_code == 200
    assert _deplacer_tout(client, compte["cle"], NOUVELLE, ANCIENNE).status_code == 429
    cle = _renouveler(client, compte["cle"])
    assert _deplacer_tout(client, cle, NOUVELLE, ANCIENNE).status_code == 200


def test_changer_la_boite_du_catch_all_previent_et_s_annule(client, compte, emails, dns, domaines_actifs):
    cle = compte["cle"]
    domaine = domaine_verifie(client, cle, dns)
    regler = lambda boite: client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": boite})
    assert client.post("/alias", headers=entetes(cle), json={"destination_email": NOUVELLE}).status_code == 200
    emails.clear()
    assert regler(ANCIENNE).status_code == 200 and regler(ANCIENNE).status_code == 200
    assert _avis(emails) == []
    assert client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": False}).status_code == 200
    assert regler(NOUVELLE).status_code == 200
    assert "toutes les adresses d'un de vos domaines" in _contact(emails)[0]["text"]
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 1
    assert client.get("/domains", headers=entetes(cle)).json()[0]["catch_all_destination"] == ANCIENNE


def test_recreer_un_alias_supprime_previent(client, compte, emails, dns, domaines_actifs):
    cle = compte["cle"]
    domaine = domaine_verifie(client, cle, dns)
    creer = lambda boite: client.post("/alias", headers=entetes(cle), json={"destination_email": boite, "domain_id": domaine["id"], "local_part": "banque"})
    premier = creer(ANCIENNE)
    assert premier.status_code == 200
    emails.clear()
    assert client.delete(f"/alias/{premier.json()['id']}", headers=entetes(cle)).status_code == 200
    assert creer(NOUVELLE).status_code == 200
    sujet = "Un alias supprimé d'un de vos domaines"
    assert _boites_prevenues(emails, sujet) == [ANCIENNE, NOUVELLE] and len(_contact(emails, sujet)) == 1


def test_une_boite_qui_recoit_encore_un_catch_all_ne_se_retire_pas(client, compte, emails, dns, domaines_actifs):
    cle = compte["cle"]
    domaine = domaine_verifie(client, cle, dns)
    regler = lambda boite, actif=True: client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": actif, "destination_email": boite})
    assert regler(ANCIENNE).status_code == 200
    _ajouter(client, cle, emails, VOLEUR)
    assert client.post("/alias", headers=entetes(cle), json={"destination_email": VOLEUR}).status_code == 200
    boites = _boites(client, cle)
    for alias in compte["alias"]:
        assert client.patch(f"/alias/{alias['id']}/destination", headers=entetes(cle), json={"destination_id": boites[NOUVELLE]["id"]}).status_code == 200
    retirer = lambda: client.delete(f"/destinations/{boites[ANCIENNE]['id']}", headers=entetes(cle))
    refus = retirer()
    assert refus.status_code == 409 and refus.json()["detail"] == "DESTINATION_IN_USE"
    assert regler(ANCIENNE, False).status_code == 200 and retirer().status_code == 409
    emails.clear()
    assert regler(VOLEUR).status_code == 200
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 1
    assert client.get("/domains", headers=entetes(cle)).json()[0]["catch_all_destination"] == ANCIENNE
    assert regler(ANCIENNE, False).status_code == 200 and regler(NOUVELLE).status_code == 200
    assert retirer().status_code == 200 and ANCIENNE not in _boites(client, cle)


def _avis_pour(emails, adresse):
    return [e for e in _avis(emails) if e["to"] == adresse]


@pytest.mark.parametrize("contact", [False, True], ids=["sans contact", "contact"])
def test_un_detour_par_une_boite_du_titulaire_laisse_un_lien(client, compte, emails, db, contact):
    cle = compte["cle"]
    if not contact:
        db.query(Key).update({Key.contact_email: None, Key.contact_email_hmac: None})
        db.commit()
    _ajouter(client, cle, emails, VOLEUR)
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    emails.clear()
    assert _deplacer_tout(client, cle, NOUVELLE, VOLEUR).status_code == 200
    assert _lien_de(emails, NOUVELLE) is None and _lien_de(emails, VOLEUR) is None
    [avis] = _avis_pour(emails, ANCIENNE)
    assert "de la boîte n•••@example.com vers la boîte v•••@example.org" in avis["text"]
    assert "tout remettre dans la boîte a•••@example.com" in avis["text"]
    assert _annuler(client, _lien(avis))["count"] == 3
    assert _destinations(client, cle) == [ANCIENNE] * 3


def test_un_aller_retour_avant_le_vol_laisse_un_lien(client, sans_contact, emails):
    cle = sans_contact
    _ajouter(client, cle, emails, VOLEUR)
    for _ in range(2):
        assert client.post("/alias", headers=entetes(cle), json={"destination_email": NOUVELLE}).status_code == 200
    assert _deplacer_tout(client, cle, NOUVELLE, ANCIENNE).status_code == 200
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    emails.clear()
    assert _deplacer_tout(client, cle, NOUVELLE, VOLEUR).status_code == 200
    assert _lien_de(emails, NOUVELLE) is None
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 5
    assert _destinations(client, cle) == [ANCIENNE] * 5


def test_un_detour_par_deux_boites_remonte_a_la_premiere(client, sans_contact, emails):
    cle = sans_contact
    for adresse in ("etape@example.net", VOLEUR):
        _ajouter(client, cle, emails, adresse)
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    assert _deplacer_tout(client, cle, NOUVELLE, "etape@example.net").status_code == 200
    emails.clear()
    assert _deplacer_tout(client, cle, "etape@example.net", VOLEUR).status_code == 200
    assert _boites_prevenues(emails) == sorted([ANCIENNE, "etape@example.net", VOLEUR])
    assert _lien_de(emails, "etape@example.net") is None
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 3
    assert _destinations(client, cle) == [ANCIENNE] * 3


def test_une_boite_qui_ne_peut_plus_annuler_n_est_pas_prevenue_des_suites(client, compte, emails):
    cle = compte["cle"]
    _ajouter(client, cle, emails, VOLEUR)
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    assert _annuler(client, _lien_de(emails, ANCIENNE))["count"] == 3
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    emails.clear()
    assert _deplacer_tout(client, cle, NOUVELLE, VOLEUR).status_code == 200
    assert _avis_pour(emails, ANCIENNE) == [] and _lien(_contact(emails)[0])


def test_un_retour_vers_la_boite_d_origine_ne_donne_qu_un_avis(client, compte, emails):
    cle = compte["cle"]
    assert _deplacer_tout(client, cle, ANCIENNE, NOUVELLE).status_code == 200
    emails.clear()
    assert _deplacer_tout(client, cle, NOUVELLE, ANCIENNE).status_code == 200
    assert len(_avis_pour(emails, ANCIENNE)) == 1 and _lien_de(emails, ANCIENNE) is None


def test_une_boite_confirmee_de_nouveau_ne_donne_pas_de_lien_a_une_boite_plus_recente(client, vol, emails, db):
    from datetime import datetime, timezone

    from app.core.encryption import hash_email

    db.query(AliasMove).update({AliasMove.expires_at: AliasMove.created_at})
    db.commit()
    emails.clear()
    assert _deplacer_tout(client, vol, VOLEUR, NOUVELLE).status_code == 200
    assert _lien_de(emails, VOLEUR) is None
    db.query(DestinationVerification).filter(DestinationVerification.email_hmac == hash_email(NOUVELLE)).update({DestinationVerification.verified_at: datetime.now(timezone.utc).replace(tzinfo=None)})
    db.commit()
    emails.clear()
    assert _deplacer_tout(client, vol, NOUVELLE, ANCIENNE).status_code == 200
    assert _avis_pour(emails, VOLEUR) == []
    assert _destinations(client, vol) == [ANCIENNE] * 3
