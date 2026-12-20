import logging

import pytest

from app.models.alias import Alias
from app.models.key import Key
from app.models.reply_route import ReplyRoute
from app.models.destination import DestinationVerification
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.outils_email import SPF_OK, recevoir

CORRESPONDANT = "Jean Dupont <jean.dupont@exemple.org>"


@pytest.fixture
def alias_actif(client, emails):
    cle = inscrire(client)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"}).json()
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})
    emails.clear()
    return {"cle": cle, **alias}


def adresse_de_reponse(email):
    return email["h:Reply-To"]


def test_transfert_complet_avec_html_et_pieces_jointes(client, emails, alias_actif):
    fichiers = [
        ("attachment-1", ("facture.pdf", b"%PDF-1.4 contenu", "application/pdf")),
        ("attachment-2", ("photo.png", b"\x89PNG contenu", "image/png")),
    ]
    reponse = recevoir(client, alias_actif["alias_email"], fichiers=fichiers)
    assert reponse.json() == {"status": "forwarded"}
    envoye = emails[0]
    assert envoye["to"] == "alice@example.com"
    assert envoye["from"] == f"\"Jean Dupont (jean.dupont at exemple.org) via Veilix\" <{adresse_de_reponse(envoye)}>"
    assert envoye["subject"] == "Facture de novembre"
    assert envoye["html"].startswith("<p>Bonjour, voici la facture.</p>")
    assert "Bloquer cet expéditeur" in envoye["html"] and "Désactiver cet alias" in envoye["html"]
    assert adresse_de_reponse(envoye).startswith("reply+") and adresse_de_reponse(envoye).endswith("@alias.veilix-tests.fr")
    assert [nom for _, (nom, _, _) in envoye["_files"]] == ["facture.pdf", "photo.png"]
    assert envoye["_files"][0][1][1] == b"%PDF-1.4 contenu"


def test_correspondant_stocke_chiffre_et_adresse_de_reponse_stable(client, emails, alias_actif, db):
    recevoir(client, alias_actif["alias_email"])
    recevoir(client, alias_actif["alias_email"])
    assert adresse_de_reponse(emails[0]) == adresse_de_reponse(emails[1])
    route = db.query(ReplyRoute).one()
    assert route.sender_email.startswith("v4:")
    assert "jean" not in route.sender_email
    jeton = adresse_de_reponse(emails[0]).split("+", 1)[1].split("@", 1)[0]
    assert jeton not in route.token_hash


def test_adresses_de_reponse_differentes_par_correspondant(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    recevoir(client, alias_actif["alias_email"], expediteur="paul@exemple.org")
    assert adresse_de_reponse(emails[0]) != adresse_de_reponse(emails[1])


def test_reponse_du_proprietaire_part_depuis_l_alias(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    retour = adresse_de_reponse(emails[0])
    fichiers = [("attachment-1", ("signe.pdf", b"%PDF signe", "application/pdf"))]
    reponse = recevoir(client, retour, expediteur="Alice <Alice@Example.com>", fichiers=fichiers, subject="Re: Facture")
    assert reponse.json() == {"status": "replied"}
    envoye = emails[1]
    assert envoye["from"] == alias_actif["alias_email"]
    assert envoye["to"] == "jean.dupont@exemple.org"
    assert envoye["subject"] == "Re: Facture"
    assert "h:Reply-To" not in envoye
    assert "alice@example.com" not in str({k: v for k, v in envoye.items() if k != "_files"}).lower()
    assert [nom for _, (nom, _, _) in envoye["_files"]] == ["signe.pdf"]


def test_reponse_d_un_inconnu_refusee(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    retour = adresse_de_reponse(emails[0])
    reponse = recevoir(client, retour, expediteur="pirate@exemple.org")
    assert reponse.json() == {"status": "ignored"}
    assert len(emails) == 1


@pytest.mark.parametrize("jeton", ["0" * 32, "z" * 32, "abc", "", "0" * 31 + "G"])
def test_adresse_de_reponse_inconnue_ou_invalide_ignoree(client, emails, alias_actif, jeton):
    reponse = recevoir(client, f"reply+{jeton}@mg.veilix-tests.fr", expediteur="alice@example.com")
    assert reponse.json() == {"status": "ignored"}
    assert emails == []


def test_reponse_bloquee_si_alias_desactive(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    retour = adresse_de_reponse(emails[0])
    client.patch(f"/alias/{alias_actif['id']}/disable", headers=entetes(alias_actif["cle"]))
    assert recevoir(client, retour, expediteur="alice@example.com").json() == {"status": "ignored"}
    assert len(emails) == 1


def test_cle_suspendue_ne_recoit_ni_n_envoie_plus(client, emails, alias_actif, db):
    recevoir(client, alias_actif["alias_email"])
    retour = adresse_de_reponse(emails[0])
    db.query(Key).update({Key.status: "suspended"})
    db.commit()
    assert recevoir(client, alias_actif["alias_email"]).json() == {"status": "ignored"}
    assert recevoir(client, retour, expediteur="alice@example.com").json() == {"status": "ignored"}
    assert len(emails) == 1


def test_destination_non_confirmee_jamais_servie_meme_si_alias_actif(client, emails, alias_actif, db):
    db.query(DestinationVerification).update({DestinationVerification.verified_at: None})
    db.commit()
    assert recevoir(client, alias_actif["alias_email"]).json() == {"status": "ignored"}
    assert emails == []


def test_suppression_de_l_alias_efface_les_routes_de_reponse(client, emails, alias_actif, db):
    recevoir(client, alias_actif["alias_email"])
    assert db.query(ReplyRoute).count() == 1
    client.delete(f"/alias/{alias_actif['id']}", headers=entetes(alias_actif["cle"]))
    db.expire_all()
    assert db.query(ReplyRoute).count() == 0
    retour = adresse_de_reponse(emails[0])
    assert recevoir(client, retour, expediteur="alice@example.com").json() == {"status": "ignored"}


def test_message_sans_expediteur_ignore(client, emails, alias_actif):
    assert recevoir(client, alias_actif["alias_email"], expediteur="", sender="").json() == {"status": "ignored"}
    assert emails == []


def test_pieces_jointes_trop_lourdes_remplacees_par_une_note(client, emails, alias_actif):
    gros = b"x" * (11 * 1024 * 1024)
    fichiers = [("attachment-1", ("a.bin", gros, "application/octet-stream")), ("attachment-2", ("b.bin", gros, "application/octet-stream"))]
    assert recevoir(client, alias_actif["alias_email"], fichiers=fichiers).json() == {"status": "forwarded"}
    assert emails[0]["_files"] == []
    assert "Pièces jointes non transférées" in emails[0]["text"]
    assert "Pièces jointes non transférées" in emails[0]["html"]


def test_nombre_de_pieces_jointes_limite(client, emails, alias_actif):
    fichiers = [(f"attachment-{i}", (f"f{i}.txt", b"contenu", "text/plain")) for i in range(25)]
    recevoir(client, alias_actif["alias_email"], fichiers=fichiers)
    assert len(emails[0]["_files"]) == 20


@pytest.mark.parametrize("destination", ["boucle@alias.veilix-tests.fr", "x@ALIAS.veilix-tests.fr"])
def test_adresse_veilix_refusee_comme_destination(client, destination):
    cle = inscrire(client)
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": destination})
    assert reponse.status_code == 400


def test_aucune_adresse_dans_les_journaux(client, emails, alias_actif, caplog):
    with caplog.at_level(logging.DEBUG):
        recevoir(client, alias_actif["alias_email"])
        retour = adresse_de_reponse(emails[0])
        recevoir(client, retour, expediteur="alice@example.com")
        recevoir(client, retour, expediteur="pirate@exemple.org")
    journal = caplog.text.lower()
    for fragment in ("jean.dupont", "alice@", "pirate@", alias_actif["alias_email"].split("@")[0], "reply+"):
        assert fragment not in journal


def test_sujet_et_nom_nettoyes_des_retours_a_la_ligne(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"], expediteur="Jean\r\nBcc: x@y.z <jean@exemple.org>", sender="jean@exemple.org", subject="Ligne 1\r\nBcc: cible@exemple.org")
    envoye = emails[0]
    assert "\n" not in envoye["subject"] and "\r" not in envoye["subject"]
    assert "\n" not in envoye["from"] and "\r" not in envoye["from"]


def preparer_reponse(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    emails.clear()
    return adresse_de_reponse_pour(client, alias_actif)


def adresse_de_reponse_pour(client, alias_actif):
    from app.db.session import SessionLocal
    from app.services import reply_service

    with SessionLocal() as session:
        alias = session.query(Alias).filter(Alias.id == alias_actif["id"]).one()
        return reply_service.reply_address(session, alias, "jean.dupont@exemple.org")


def repondre(client, retour, en_tetes, enveloppe="alice@example.com", expediteur="Alice <alice@example.com>"):
    return recevoir(client, retour, expediteur=expediteur, en_tetes=en_tetes, sender=enveloppe).json()


def test_reponse_sujet_nettoye_des_retours_a_la_ligne(client, emails, alias_actif):
    retour = preparer_reponse(client, emails, alias_actif)
    reponse = recevoir(client, retour, expediteur="Alice <alice@example.com>", sender="alice@example.com", subject="Re\r\nBcc: cible@exemple.org")
    assert reponse.json() == {"status": "replied"}
    envoye = emails[-1]
    assert "\n" not in envoye["subject"] and "\r" not in envoye["subject"]
    assert not any(nom.lower() in ("h:bcc", "bcc") for nom in envoye)


def test_reponse_refusee_sans_verdict_spf_dkim(client, emails, alias_actif, caplog):
    retour = preparer_reponse(client, emails, alias_actif)
    with caplog.at_level(logging.WARNING):
        assert repondre(client, retour, []) == {"status": "ignored"}
    assert "STALWART_AUTHSERV_ID" in caplog.text
    assert emails == []


@pytest.mark.parametrize("verdict", ["Fail", "SoftFail", "Neutral"])
def test_reponse_refusee_si_spf_non_valide(client, emails, alias_actif, verdict):
    retour = preparer_reponse(client, emails, alias_actif)
    assert repondre(client, retour, [["Verdict-Spf", verdict]]) == {"status": "ignored"}
    assert emails == []


@pytest.mark.parametrize("enveloppe", ["pirate@attaquant.org", "x@evilexample.com", "x@example.com.attaquant.org", ""])
def test_reponse_refusee_si_spf_valide_pour_un_autre_domaine(client, emails, alias_actif, enveloppe):
    retour = preparer_reponse(client, emails, alias_actif)
    assert repondre(client, retour, SPF_OK, enveloppe=enveloppe) == {"status": "ignored"}
    assert emails == []


def test_reponse_acceptee_avec_sous_domaine_aligne(client, emails, alias_actif):
    retour = preparer_reponse(client, emails, alias_actif)
    assert repondre(client, retour, SPF_OK, enveloppe="bounce@mail.example.com") == {"status": "replied"}


def test_reponse_acceptee_par_dkim_aligne_meme_si_spf_echoue(client, emails, alias_actif):
    retour = preparer_reponse(client, emails, alias_actif)
    entetes_dkim = [
        ["Verdict-Spf", "Fail"],
        ["Verdict-Dkim", "Pass"],
        ["DKIM-Signature", "v=1; a=rsa-sha256; d=example.com; s=s1; b=abc"],
    ]
    assert repondre(client, retour, entetes_dkim, enveloppe="pirate@attaquant.org") == {"status": "replied"}


def test_dkim_refuse_si_une_signature_vient_d_un_autre_domaine(client, emails, alias_actif):
    retour = preparer_reponse(client, emails, alias_actif)
    entetes_dkim = [
        ["Verdict-Dkim", "Pass"],
        ["DKIM-Signature", "v=1; d=attaquant.org; s=s1; b=abc"],
        ["DKIM-Signature", "v=1; d=example.com; s=s1; b=faux"],
    ]
    assert repondre(client, retour, entetes_dkim, enveloppe="pirate@attaquant.org") == {"status": "ignored"}


def test_dkim_refuse_sans_signature(client, emails, alias_actif):
    retour = preparer_reponse(client, emails, alias_actif)
    assert repondre(client, retour, [["Verdict-Dkim", "Pass"]], enveloppe="pirate@attaquant.org") == {"status": "ignored"}


def test_transfert_refuse_si_expediteur_manifestement_usurpe(client, emails, alias_actif):
    reponse = recevoir(client, alias_actif["alias_email"], en_tetes=[["Verdict-Spf", "Fail"]])
    assert reponse.json() == {"status": "ignored"}
    assert emails == []


@pytest.mark.parametrize("en_tetes", [
    [["Verdict-Spf", "Fail"], ["Verdict-Dkim", "Pass"]],
    [["Verdict-Spf", "SoftFail"]],
    [["Verdict-Spf", "Neutral"]],
    [],
])
def test_transfert_maintenu_si_pas_d_usurpation_avere(client, emails, alias_actif, en_tetes):
    reponse = recevoir(client, alias_actif["alias_email"], en_tetes=en_tetes)
    assert reponse.json() == {"status": "forwarded"}
