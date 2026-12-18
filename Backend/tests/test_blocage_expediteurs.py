import pytest

from app.models.blocked_sender import BlockedSender
from tests.conftest import entetes, inscrire
from tests.test_reception_et_reponses import alias_actif, recevoir

__all__ = ["alias_actif"]


def bloquer(client, alias, valeur):
    return client.post(f"/alias/{alias['id']}/blocked-senders", headers=entetes(alias["cle"]), json={"sender": valeur})


def alias_de(client, alias):
    return next(a for a in client.get("/alias", headers=entetes(alias["cle"])).json() if a["id"] == alias["id"])


def test_expediteur_bloque_n_est_plus_transfere(client, emails, alias_actif):
    assert bloquer(client, alias_actif, "Jean.Dupont@exemple.org").status_code == 200
    reponse = recevoir(client, alias_actif["alias_email"])
    assert reponse.json() == {"status": "blocked"}
    assert emails == []
    donnees = alias_de(client, alias_actif)
    assert donnees["blocked_count"] == 1
    assert donnees["forwarded_count"] == 0
    liste = client.get(f"/alias/{alias_actif['id']}/blocked-senders", headers=entetes(alias_actif["cle"])).json()
    assert liste[0]["sender"] == "jean.dupont@exemple.org"
    assert liste[0]["blocked_count"] == 1


def test_blocage_d_un_domaine_et_de_ses_sous_domaines(client, emails, alias_actif):
    assert bloquer(client, alias_actif, "exemple.org").json()["sender"] == "@exemple.org"
    assert recevoir(client, alias_actif["alias_email"]).json() == {"status": "blocked"}
    assert recevoir(client, alias_actif["alias_email"], expediteur="Promo <promo@news.exemple.org>").json() == {"status": "blocked"}
    assert recevoir(client, alias_actif["alias_email"], expediteur="Ami <ami@autre.fr>").json() == {"status": "forwarded"}


def test_autres_expediteurs_toujours_transferes_et_comptes(client, emails, alias_actif):
    bloquer(client, alias_actif, "spam@pub.fr")
    assert recevoir(client, alias_actif["alias_email"]).json() == {"status": "forwarded"}
    assert alias_de(client, alias_actif)["forwarded_count"] == 1


def test_expediteur_stocke_chiffre(client, alias_actif, db):
    bloquer(client, alias_actif, "secret@exemple.org")
    ligne = db.query(BlockedSender).one()
    assert "secret" not in ligne.pattern_encrypted
    assert len(ligne.pattern_hmac) == 64


def test_debloquer_retablit_le_transfert(client, emails, alias_actif):
    bloc = bloquer(client, alias_actif, "jean.dupont@exemple.org").json()
    supprime = client.delete(f"/alias/{alias_actif['id']}/blocked-senders/{bloc['id']}", headers=entetes(alias_actif["cle"]))
    assert supprime.status_code == 200
    assert recevoir(client, alias_actif["alias_email"]).json() == {"status": "forwarded"}


def test_alias_coupe_compte_les_messages_bloques(client, emails, alias_actif):
    client.patch(f"/alias/{alias_actif['id']}/disable", headers=entetes(alias_actif["cle"]))
    assert recevoir(client, alias_actif["alias_email"]).json() == {"status": "ignored"}
    assert alias_de(client, alias_actif)["blocked_count"] == 1


@pytest.mark.parametrize("valeur, code", [("", 422), ("pas une adresse", 400), ("@", 422), ("a@", 422), ("exemple", 400), ("-mauvais.fr", 400), ("x" * 300 + ".fr", 400)])
def test_valeurs_invalides_refusees(client, alias_actif, valeur, code):
    reponse = bloquer(client, alias_actif, valeur)
    assert reponse.status_code == code


def test_impossible_de_bloquer_sur_l_alias_d_un_autre(client, alias_actif):
    autre = inscrire(client)
    reponse = client.post(f"/alias/{alias_actif['id']}/blocked-senders", headers=entetes(autre), json={"sender": "a@b.fr"})
    assert reponse.status_code == 404


def test_supprimer_l_alias_supprime_ses_blocages(client, alias_actif, db):
    bloquer(client, alias_actif, "a@b.fr")
    client.delete(f"/alias/{alias_actif['id']}", headers=entetes(alias_actif["cle"]))
    assert db.query(BlockedSender).count() == 0


@pytest.mark.parametrize("motif, expediteur", [
    ("@exemple.org", "news@exemple.org."),
    ("news@exemple.org", "news@exemple.org."),
    ("@exemple.org", "promo@news.exemple.org."),
    ("@exämple.com", "a@xn--exmple-cua.com"),
    ("@xn--exmple-cua.com", "a@exämple.com"),
    ("a@exämple.com", "a@xn--exmple-cua.com."),
])
def test_blocage_insensible_au_point_final_et_a_la_forme_du_domaine(client, emails, alias_actif, motif, expediteur):
    assert bloquer(client, alias_actif, motif).status_code == 200
    assert recevoir(client, alias_actif["alias_email"], expediteur=f"Expéditeur <{expediteur}>").json() == {"status": "blocked"}
    assert emails == []


@pytest.mark.parametrize("motif, expediteur", [
    ("jean.dupont@exemple.org", "jean.dupont+promo@exemple.org"),
    ("jean.dupont@exemple.org", "Jean.Dupont+Promo+2@Exemple.org"),
    ("jean.dupont+promo@exemple.org", "jean.dupont+promo@exemple.org"),
])
def test_blocage_d_une_adresse_couvre_ses_sous_adresses(client, emails, alias_actif, motif, expediteur):
    assert bloquer(client, alias_actif, motif).status_code == 200
    assert recevoir(client, alias_actif["alias_email"], expediteur=f"Jean <{expediteur}>").json() == {"status": "blocked"}
    assert emails == []


@pytest.mark.parametrize("motif, expediteur", [
    ("jean.dupont+promo@exemple.org", "jean.dupont@exemple.org"),
    ("jean.dupont+promo@exemple.org", "jean.dupont+autre@exemple.org"),
    ("jean.dupont@exemple.org", "jean.dupontx@exemple.org"),
    ("jean@exemple.org", "+jean@exemple.org"),
])
def test_blocage_d_une_sous_adresse_ne_couvre_pas_les_autres(client, emails, alias_actif, motif, expediteur):
    assert bloquer(client, alias_actif, motif).status_code == 200
    assert recevoir(client, alias_actif["alias_email"], expediteur=f"Jean <{expediteur}>").json() == {"status": "forwarded"}


@pytest.mark.parametrize("motif, enveloppe", [
    ("@spam.example", "rebonds@spam.example"),
    ("rebonds@spam.example", "rebonds@spam.example"),
    ("rebonds@spam.example", "rebonds+x@spam.example"),
])
def test_blocage_couvre_l_expediteur_d_enveloppe(client, emails, alias_actif, motif, enveloppe):
    assert bloquer(client, alias_actif, motif).status_code == 200
    reponse = recevoir(client, alias_actif["alias_email"], expediteur="Promo <promo@autre.example>", sender=enveloppe)
    assert reponse.json() == {"status": "blocked"}
    assert emails == []
