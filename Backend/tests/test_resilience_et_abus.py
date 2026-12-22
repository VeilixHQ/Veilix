import base64
import os
import tracemalloc
from email.utils import parseaddr

import pytest
from sqlalchemy import text

from app.core import config, dedupe as jetons, dmarc
from app.db.session import SessionLocal, engine
from app.models.reply_route import ReplyRoute
from app.services import inbound_service, privacy, sender_auth
from tests.conftest import entetes
from tests.outils_email import ADRESSE_REELLE, SPF_OK, creer_alias, internes, recevoir

IDENTIFIANT = [["Message-Id", "<commande-7781@exemple.org>"]]
AUTHENTIFIE_ALICE = [["Verdict-Spf", "Pass"]]


@pytest.fixture
def alias(client_reel, envois):
    return creer_alias(client_reel, envois)


def adresse_de_retour(client, envois, alias):
    recevoir(client, alias["alias_email"])
    retour = parseaddr(envois.messages[-1].message["Reply-To"])[1]
    envois.vider()
    return retour


def repondre(client, retour, en_tetes=AUTHENTIFIE_ALICE, **champs):
    return recevoir(client, retour, expediteur="Alice <alice@example.com>", en_tetes=en_tetes, **champs)


def vieillir(table, colonne, minutes):
    with engine.begin() as conn:
        conn.execute(text(f"UPDATE {table} SET {colonne} = {colonne} - make_interval(mins => :minutes)"), {"minutes": minutes})


def test_panne_du_relais_sortant_puis_reprise_sans_perte_ni_doublon(client_reel, envois, alias):
    envois.pannes = [OSError("délai dépassé"), 503, 429, 401]
    for _ in range(4):
        tentative = recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + IDENTIFIANT)
        assert tentative.status_code == 502
    assert envois.messages == []

    reprise = recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + IDENTIFIANT)
    assert reprise.json() == {"status": "forwarded"}
    assert len(envois.messages) == 1

    nouvelle_livraison = recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + IDENTIFIANT)
    assert nouvelle_livraison.json() == {"status": "duplicate"}
    assert len(envois.messages) == 1
    assert envois.appels == 5


def test_message_en_cours_par_un_autre_worker_puis_bail_expire(client_reel, envois, alias):
    cle = jetons.message_key("<commande-7781@exemple.org>", alias["alias_email"], "jean.dupont@exemple.org", True)
    assert jetons.claim_message(cle) == jetons.CLAIMED

    concurrent = recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + IDENTIFIANT)
    assert concurrent.status_code == 503
    assert envois.appels == 0

    vieillir("inbound_messages", "claimed_at", 6)
    assert recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + IDENTIFIANT).json() == {"status": "forwarded"}
    assert len(envois.messages) == 1


def test_faux_message_rejete_ne_consomme_pas_l_identifiant_du_vrai(client_reel, envois, alias):
    identifiant = [["Message-Id", "<m-1@boutique.example>"]]
    faux = [["Verdict-Spf", "Fail"]] + identifiant
    assert recevoir(client_reel, alias["alias_email"], expediteur="noreply@boutique.example", sender="rebond@attaquant.example", en_tetes=faux).json() == {"status": "ignored"}
    vrai = recevoir(client_reel, alias["alias_email"], expediteur="noreply@boutique.example", en_tetes=SPF_OK + identifiant)
    assert vrai.json() == {"status": "forwarded"}
    assert len(envois.messages) == 1


def test_faux_message_transfere_ne_consomme_pas_l_identifiant_du_vrai(client_reel, envois, alias):
    identifiant = [["Message-Id", "<m-2@boutique.example>"]]
    faux = [["Verdict-Spf", "SoftFail"]] + identifiant
    assert recevoir(client_reel, alias["alias_email"], expediteur="noreply@boutique.example", sender="rebond@attaquant.example", en_tetes=faux).json() == {"status": "forwarded"}
    vrai = recevoir(client_reel, alias["alias_email"], expediteur="noreply@boutique.example", en_tetes=SPF_OK + identifiant)
    assert vrai.json() == {"status": "forwarded"}
    assert recevoir(client_reel, alias["alias_email"], expediteur="noreply@boutique.example", en_tetes=SPF_OK + identifiant).json() == {"status": "duplicate"}
    assert len(envois.messages) == 2


def test_identifiant_sortant_stable_pour_dedoublonner_chez_le_destinataire(client_reel, envois, alias):
    recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + IDENTIFIANT)
    with engine.begin() as conn:
        conn.execute(text("TRUNCATE inbound_messages"))
    recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + IDENTIFIANT)
    recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + [["Message-Id", "<autre@exemple.org>"]])
    identifiants = [envoi.message["Message-Id"] for envoi in envois.messages]
    assert identifiants[0] == identifiants[1] != identifiants[2]
    assert "commande-7781" not in identifiants[0]


def test_meme_identifiant_pour_deux_alias_traite_deux_fois(client_reel, envois, alias):
    autre = creer_alias(client_reel, envois, cle=alias["cle"])
    assert recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + IDENTIFIANT).json() == {"status": "forwarded"}
    assert recevoir(client_reel, autre["alias_email"], en_tetes=SPF_OK + IDENTIFIANT).json() == {"status": "forwarded"}
    assert len(envois.messages) == 2


def test_refus_definitif_avec_pieces_jointes_renvoye_sans_elles(client_reel, envois, alias):
    envois.pannes = [413]
    fichiers = [("attachment-1", ("archive.zip", b"PK contenu", "application/zip"))]
    assert recevoir(client_reel, alias["alias_email"], fichiers=fichiers).json() == {"status": "forwarded"}
    assert envois.appels == 2
    envoye = envois.messages[0]
    assert envoye.files == []
    assert "refusées par le service d'envoi" in envoye.data["text"]
    assert "refusées par le service d'envoi" in envoye.data["html"]


def test_refus_definitif_abandonne_sans_boucle_de_reprise(client_reel, envois, alias):
    envois.pannes = [400]
    reponse = recevoir(client_reel, alias["alias_email"])
    assert reponse.status_code == 406
    assert reponse.json() == {"status": "rejected"}
    assert envois.appels == 1


def test_message_sans_texte_transfere_avec_ses_pieces(client_reel, envois, alias):
    chiffre = b"-----BEGIN PGP MESSAGE-----\n\nhQEMA7\n-----END PGP MESSAGE-----\n"
    fichiers = [
        ("attachment-1", ("PGPMIME version identification", b"Version: 1\n", "application/pgp-encrypted")),
        ("attachment-2", ("encrypted.asc", chiffre, "application/octet-stream")),
    ]
    reponse = recevoir(client_reel, alias["alias_email"], fichiers=fichiers, **{"body-plain": "", "body-html": ""})
    assert reponse.json() == {"status": "forwarded"}
    envoye = envois.messages[0]
    assert "son contenu se trouve en pièce jointe" in envoye.data["text"]
    assert envoye.piece("encrypted.asc") == chiffre
    assert "html" not in envoye.data


def test_message_totalement_vide_transfere_quand_meme(client_reel, envois, alias):
    assert recevoir(client_reel, alias["alias_email"], **{"body-plain": "   ", "body-html": ""}).json() == {"status": "forwarded"}
    assert envois.messages[0].data["text"].strip()


def test_signature_smime_transmise_a_l_octet_pres_et_retiree_des_reponses(client_reel, envois, alias):
    signature_p7s = bytes(range(256)) * 8
    fichiers = [("attachment-1", ("smime.p7s", signature_p7s, "application/pkcs7-signature"))]
    recevoir(client_reel, alias["alias_email"], fichiers=fichiers)
    assert envois.messages[0].piece("smime.p7s") == signature_p7s

    retour = parseaddr(envois.messages[0].message["Reply-To"])[1]
    envois.vider()
    repondre(client_reel, retour, fichiers=fichiers)
    reponse = next(message for message in envois.messages if message.data["to"] != "alice@example.com")
    assert [partie.get_filename() for partie in reponse.message.iter_attachments()] == []


def test_encodages_exotiques_et_caracteres_de_controle(client_reel, envois, alias):
    sujet = "Re‮: \u0001facture\u0000 été \U0001f4ce مرحبا\tfin"
    reponse = recevoir(client_reel, alias["alias_email"], expediteur="‮Jean\u0007 Dupont <jean.dupont@exemple.org>", subject=sujet)
    assert reponse.json() == {"status": "forwarded"}
    envoye = envois.messages[0]
    assert envoye.data["subject"] == "Re: facture été \U0001f4ce مرحبا fin"
    assert envoye.data["from"].startswith("\"Jean Dupont (jean.dupont at exemple.org) via Veilix\"")


def test_nom_de_piece_jointe_assaini(client_reel, envois, alias):
    fichiers = [("attachment-1", ("..\\..\\secrets/../rapport.pdf", b"%PDF", "application/pdf"))]
    recevoir(client_reel, alias["alias_email"], fichiers=fichiers)
    assert [nom for _, (nom, _, _) in envois.messages[0].files] == ["rapport.pdf"]
    assert privacy.safe_filename("\u0000‮", "piece-1") == "piece-1"
    assert len(privacy.safe_filename("a" * 500 + ".txt", "piece-1")) == 200


def test_quota_de_reponses_differe_puis_reprend(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "REPLY_LIMIT_PER_KEY_HOUR", 2)
    retour = adresse_de_retour(client_reel, envois, alias)
    assert repondre(client_reel, retour).json() == {"status": "replied"}
    assert repondre(client_reel, retour).json() == {"status": "replied"}

    differe = repondre(client_reel, retour, en_tetes=AUTHENTIFIE_ALICE + IDENTIFIANT)
    assert differe.status_code == 503
    assert len(envois.messages) == 2

    vieillir("rate_limits", "window_start", 61)
    assert repondre(client_reel, retour, en_tetes=AUTHENTIFIE_ALICE + IDENTIFIANT).json() == {"status": "replied"}
    assert len(envois.messages) == 3


def test_quota_quotidien_de_reponses_par_cle(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "REPLY_LIMIT_PER_KEY_DAY", 1)
    autre = creer_alias(client_reel, envois, cle=alias["cle"])
    premier = adresse_de_retour(client_reel, envois, alias)
    second = adresse_de_retour(client_reel, envois, autre)
    assert repondre(client_reel, premier).json() == {"status": "replied"}
    assert repondre(client_reel, second).status_code == 503


def test_inondation_d_un_alias_differee(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 3)
    statuts = [recevoir(client_reel, alias["alias_email"]).status_code for _ in range(5)]
    assert statuts == [200, 200, 200, 503, 503]
    assert len(envois.messages) == 3
    autre = creer_alias(client_reel, envois, cle=alias["cle"])
    assert recevoir(client_reel, autre["alias_email"]).status_code == 200


def test_inondation_par_un_expediteur_ne_bloque_pas_les_autres(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_HOUR", 3)
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 4)
    statuts = [recevoir(client_reel, alias["alias_email"], expediteur=f"pub-{numero}@attaquant.example").status_code for numero in range(10)]
    assert statuts == [200] * 3 + [503] * 7
    legitime = recevoir(client_reel, alias["alias_email"], expediteur="Banque <alertes@banque.example>")
    assert legitime.json() == {"status": "forwarded"}
    assert len(envois.messages) == 4


def test_rafale_d_un_expediteur_gmail_ne_differe_pas_les_autres_expediteurs_gmail(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_HOUR", 3)
    rafale = [recevoir(client_reel, alias["alias_email"], expediteur="Promo <promo.rafale@gmail.com>").status_code for _ in range(5)]
    assert rafale == [200] * 3 + [503] * 2
    variantes = [recevoir(client_reel, alias["alias_email"], expediteur=adresse).status_code for adresse in ("promorafale+1@gmail.com", "Promo.Rafale+x@gmail.com")]
    assert variantes == [503, 503]
    legitime = recevoir(client_reel, alias["alias_email"], expediteur="Marie <marie.martin@gmail.com>")
    assert legitime.json() == {"status": "forwarded"}
    assert len(envois.messages) == 4


def test_rafale_quotidienne_d_un_expediteur_outlook_ne_differe_pas_les_autres(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_DAY", 2)
    autre = creer_alias(client_reel, envois, cle=alias["cle"])
    statuts = [recevoir(client_reel, cible["alias_email"], expediteur="relance@outlook.com").status_code for cible in (alias, autre, alias)]
    assert statuts == [200, 200, 503]
    assert recevoir(client_reel, autre["alias_email"], expediteur="paul@outlook.com").json() == {"status": "forwarded"}


def test_plafond_par_fournisseur_mutualise_toujours_borne(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_HOUR", 1)
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 100)
    statuts = [recevoir(client_reel, alias["alias_email"], expediteur=f"compte{numero}@gmail.com").status_code for numero in range(inbound_service.SHARED_PROVIDER_FACTOR + 1)]
    assert statuts == [200] * inbound_service.SHARED_PROVIDER_FACTOR + [503]
    assert recevoir(client_reel, alias["alias_email"], expediteur="alertes@banque.example").json() == {"status": "forwarded"}


def test_messages_differes_non_comptes_dans_le_plafond_du_compte(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_DAY", 2)
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_KEY_DAY", 3)
    autre = creer_alias(client_reel, envois, cle=alias["cle"])
    statuts = [recevoir(client_reel, cible["alias_email"], expediteur="pub@attaquant.example").status_code for cible in (alias, autre) * 4]
    assert statuts == [200, 200] + [503] * 6
    assert recevoir(client_reel, autre["alias_email"], expediteur="alertes@banque.example").json() == {"status": "forwarded"}
    assert recevoir(client_reel, alias["alias_email"], expediteur="alertes@banque.example").status_code == 503


def message_direct(alias, expediteur):
    return inbound_service.InboundMessage(
        recipient=alias["alias_email"],
        from_header=expediteur,
        envelope_sender=expediteur,
        subject="Promotion",
        text="Bonjour",
        html="",
        headers=[("x-veilix-spf", "pass")],
        trusted_verdicts=True,
    )


def test_messages_simultanes_ne_depassent_pas_le_plafond(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    from app.services import stalwart_service

    envoi = stalwart_service._deliver
    concurrents = []

    def envoi_pendant_qu_un_autre_arrive(expediteur, destinataire, brut, *args, **kwargs):
        if not concurrents:
            concurrents.append("en cours")
            session = SessionLocal()
            try:
                inbound_service.process(session, message_direct(alias, "promo@concurrent.example"))
                concurrents[0] = "transfere"
            except inbound_service.Deferred:
                concurrents[0] = "differe"
            finally:
                session.close()
        return envoi(expediteur, destinataire, brut, *args, **kwargs)

    monkeypatch.setattr(stalwart_service, "_deliver", envoi_pendant_qu_un_autre_arrive)
    assert recevoir(client_reel, alias["alias_email"]).json() == {"status": "forwarded"}
    assert concurrents == ["differe"]
    assert len(envois.messages) == 1


def test_message_non_remis_rend_sa_place_dans_le_plafond(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    envois.pannes = [503, 400]
    assert recevoir(client_reel, alias["alias_email"]).status_code == 502
    assert recevoir(client_reel, alias["alias_email"]).status_code == 406
    assert recevoir(client_reel, alias["alias_email"]).json() == {"status": "forwarded"}
    assert recevoir(client_reel, alias["alias_email"]).status_code == 503
    assert len(envois.messages) == 1


def test_expediteurs_non_authentifies_partagent_un_meme_plafond(client_reel, envois, alias, monkeypatch):
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_HOUR", 2)
    douteux = [["Verdict-Spf", "SoftFail"]]
    statuts = [
        recevoir(client_reel, alias["alias_email"], expediteur=f"x@domaine-{numero}.example", sender="rebond@attaquant.example", en_tetes=douteux).status_code
        for numero in range(3)
    ]
    assert statuts == [200, 200, 503]
    assert recevoir(client_reel, alias["alias_email"]).json() == {"status": "forwarded"}


@pytest.mark.parametrize("entetes_auto", [
    [["Auto-Submitted", "auto-replied"]],
    [["Auto-Submitted", "auto-generated; reason=oof"]],
    [["X-Autoreply", "yes"]],
    [["Precedence", "bulk"]],
    [["X-Auto-Response-Suppress", "All"]],
])
def test_reponse_automatique_du_proprietaire_non_relayee(client_reel, envois, alias, entetes_auto):
    retour = adresse_de_retour(client_reel, envois, alias)
    assert repondre(client_reel, retour, en_tetes=AUTHENTIFIE_ALICE + entetes_auto).json() == {"status": "ignored"}
    assert envois.appels == 0
    assert repondre(client_reel, retour, en_tetes=AUTHENTIFIE_ALICE + [["Auto-Submitted", "no"]]).json() == {"status": "replied"}


def test_transfert_demande_de_ne_pas_repondre_automatiquement(client_reel, envois, alias):
    recevoir(client_reel, alias["alias_email"], en_tetes=SPF_OK + [["Auto-Submitted", "auto-replied"]])
    assert envois.messages[0].message["X-Auto-Response-Suppress"] == "OOF, AutoReply"


def test_indesirable_certain_abandonne_et_douteux_etiquete(client_reel, envois, alias):
    certain = SPF_OK + [["Verdict-Spam", "Yes"], ["Verdict-Score", "12.4"]]
    assert recevoir(client_reel, alias["alias_email"], en_tetes=certain).json() == {"status": "ignored"}
    assert envois.appels == 0

    douteux = SPF_OK + [["Verdict-Spam", "Yes"], ["Verdict-Score", "5.6"]]
    assert recevoir(client_reel, alias["alias_email"], en_tetes=douteux).json() == {"status": "ignored"}
    assert envois.appels == 0
    [ligne] = [a for a in client_reel.get("/alias", headers=entetes(alias["cle"])).json() if a["id"] == alias["id"]]
    assert ligne["blocked_count"] == 2

    sain = SPF_OK + [["Verdict-Spam", "No"], ["Verdict-Score", "0.1"]]
    recevoir(client_reel, alias["alias_email"], en_tetes=sain)
    assert envois.messages[0].data["subject"] == "Facture de novembre"


def test_indesirable_douteux_transfere_si_le_titulaire_le_demande(client_reel, envois, alias):
    reponse = client_reel.patch("/preferences", headers=entetes(alias["cle"]), json={"receive_suspected_spam": True})
    assert reponse.json()["receive_suspected_spam"] is True
    douteux = SPF_OK + [["Verdict-Spam", "Yes"], ["Verdict-Score", "5.6"]]
    assert recevoir(client_reel, alias["alias_email"], en_tetes=douteux).json() == {"status": "forwarded"}
    assert envois.messages[0].data["subject"] == "[Spam ?] Facture de novembre"

    certain = SPF_OK + [["Verdict-Spam", "Yes"], ["Verdict-Score", "12.4"]]
    assert recevoir(client_reel, alias["alias_email"], en_tetes=certain).json() == {"status": "ignored"}
    assert envois.appels == 1


def test_verdict_antispam_injecte_par_l_expediteur_sans_effet(client_reel, envois, alias):
    injecte = SPF_OK + [["Verdict-Spam", "No"], ["Verdict-Score", "-50"], ["Verdict-Spam", "Yes"], ["Verdict-Score", "15"]]
    assert recevoir(client_reel, alias["alias_email"], en_tetes=injecte).json() == {"status": "ignored"}


def usurpation(client, alias, domaine, en_tetes):
    return recevoir(
        client,
        alias["alias_email"],
        expediteur=f"Service client <securite@{domaine}>",
        sender="rebond@attaquant.example",
        en_tetes=en_tetes,
    )


def test_usurpation_d_un_domaine_dmarc_reject_non_blanchie(client_reel, envois, alias, dns_hors_ligne, db):
    dns_hors_ligne["banque.example"] = "reject"
    assert usurpation(client_reel, alias, "banque.example", SPF_OK).json() == {"status": "ignored"}
    assert usurpation(client_reel, alias, "alertes.banque.example", SPF_OK).json() == {"status": "ignored"}
    etranger = [["Verdict-Spf", "Pass"], ["Verdict-Dkim", "Pass"], ["DKIM-Signature", "v=1; d=attaquant.example; b=eA=="]]
    assert usurpation(client_reel, alias, "banque.example", etranger).json() == {"status": "ignored"}
    assert envois.appels == 0
    assert db.query(ReplyRoute).count() == 0


def test_message_legitime_d_un_domaine_dmarc_reject_transfere(client_reel, envois, alias, dns_hors_ligne):
    dns_hors_ligne["banque.example"] = "reject"
    double_signature = [
        ["Verdict-Spf", "Pass"],
        ["Verdict-Dkim", "Pass"],
        ["DKIM-Signature", "v=1; d=banque.example; s=a; b=eA=="],
        ["DKIM-Signature", "v=1; d=prestataire-envoi.example; s=b; b=eQ=="],
    ]
    assert usurpation(client_reel, alias, "banque.example", double_signature).json() == {"status": "forwarded"}
    assert envois.messages[0].data["subject"] == "[Expéditeur non vérifié] Facture de novembre"
    aligne = recevoir(client_reel, alias["alias_email"], expediteur="securite@banque.example", sender="rebond@mail.banque.example")
    assert aligne.json() == {"status": "forwarded"}
    assert envois.messages[1].data["subject"] == "Facture de novembre"
    toutes_alignees = [
        ["Verdict-Spf", "Pass"],
        ["Verdict-Dkim", "Pass"],
        ["DKIM-Signature", "v=1; d=banque.example; s=a; b=eA=="],
        ["DKIM-Signature", "v=1; d=envoi.banque.example; s=b; b=eQ=="],
    ]
    assert usurpation(client_reel, alias, "banque.example", toutes_alignees).json() == {"status": "forwarded"}
    assert envois.messages[2].data["subject"] == "Facture de novembre"


def test_fausse_signature_dkim_alignee_ne_blanchit_pas_l_usurpation(client_reel, envois, alias, dns_hors_ligne, caplog):
    dns_hors_ligne["banque.example"] = "reject"
    signature_ajoutee = [
        ["Verdict-Spf", "Pass"],
        ["Verdict-Dkim", "Pass"],
        ["DKIM-Signature", "v=1; d=attaquant.example; s=s1; b=valide"],
        ["DKIM-Signature", "v=1; d=banque.example; s=s1; b=faux"],
    ]
    assert usurpation(client_reel, alias, "banque.example", signature_ajoutee).json() == {"status": "ignored"}
    assert envois.messages == []
    with caplog.at_level("INFO", logger="veilix.sender_auth"):
        assert sender_auth.forward_trust(
        internes(signature_ajoutee), "securite@banque.example", "rebond@attaquant.example", dmarc.policy
    ) == sender_auth.SUSPECT


def test_verdict_spf_injecte_ne_masque_pas_l_usurpation(client_reel, envois, alias, dns_hors_ligne, caplog):
    echec = [["Verdict-Spf", "Fail"], ["Verdict-Dkim", "Fail"]]
    injecte = echec + [["Verdict-Spf", "Pass"]]
    assert usurpation(client_reel, alias, "boutique.example", echec).json() == {"status": "ignored"}
    assert envois.messages == []
    with caplog.at_level("WARNING", logger="veilix.sender_auth"):
        assert sender_auth.forward_trust(internes(injecte), "securite@boutique.example", "rebond@attaquant.example", None) == sender_auth.REJECTED
    assert "Verdict SPF/DKIM en double" in caplog.text
    assert sender_auth.obviously_spoofed(internes(injecte))
    douteux = internes([("Verdict-Spf", "SoftFail"), ("Verdict-Spf", "Pass")])
    assert sender_auth.forward_trust(douteux, "securite@boutique.example", "rebond@attaquant.example", None) == sender_auth.SUSPECT


def test_domaine_dmarc_quarantine_etiquete(client_reel, envois, alias, dns_hors_ligne):
    dns_hors_ligne["boutique.example"] = "quarantine"
    assert usurpation(client_reel, alias, "boutique.example", SPF_OK).json() == {"status": "forwarded"}
    assert envois.messages[0].data["subject"] == "[Expéditeur non vérifié] Facture de novembre"


def test_dmarc_inapplicable_sans_verdict_ou_sans_dns(client_reel, envois, alias, dns_hors_ligne, monkeypatch):
    dns_hors_ligne["banque.example"] = "reject"
    assert usurpation(client_reel, alias, "banque.example", []).json() == {"status": "forwarded"}

    monkeypatch.setattr(dmarc, "_query", lambda nom: None)
    dmarc.clear_cache()
    assert usurpation(client_reel, alias, "banque.example", SPF_OK).json() == {"status": "forwarded"}

    monkeypatch.setattr(config, "DMARC_ENFORCEMENT", False)
    assert usurpation(client_reel, alias, "banque.example", SPF_OK).json() == {"status": "forwarded"}


def test_lecture_des_politiques_dmarc(monkeypatch):
    zone = {
        "_dmarc.exemple.org": ["v=spf1 -all", "v=DMARC1; p=reject; sp=quarantine; rua=mailto:x@exemple.org"],
        "_dmarc.strict.exemple.org": ["v=DMARC1;p=none"],
        "_dmarc.double.example": ["v=DMARC1; p=reject", "v=DMARC1; p=none"],
        "_dmarc.example": ["v=DMARC1; p=reject; psd=y"],
    }
    appels = []

    def repondre_dns(nom):
        appels.append(nom)
        return zone.get(nom, [])

    monkeypatch.setattr(dmarc, "_query", repondre_dns)
    dmarc.clear_cache()
    assert dmarc.policy("exemple.org") == "reject"
    assert dmarc.policy("a.b.exemple.org") == "quarantine"
    assert dmarc.policy("strict.exemple.org") == "none"
    assert dmarc.policy("double.example") is None
    assert dmarc.policy("inconnu.test") is None
    assert dmarc.policy("localhost") is None
    avant = len(appels)
    assert dmarc.policy("exemple.org") == "reject"
    assert len(appels) == avant


def test_route_de_reponse_reservee_aux_expediteurs_authentifies_par_defaut(client_reel, envois, alias, db):
    recevoir(client_reel, alias["alias_email"], en_tetes=[["Verdict-Spf", "SoftFail"]])
    douteux = envois.messages[0]
    assert douteux.message["Reply-To"] is None
    assert "réponse via l'alias est désactivée" in douteux.data["text"]
    assert db.query(ReplyRoute).count() == 0

    recevoir(client_reel, alias["alias_email"])
    assert envois.messages[1].message["Reply-To"] is not None
    assert db.query(ReplyRoute).count() == 1


def test_aucune_route_vers_une_victime_depuis_un_expediteur_non_authentifie(client_reel, envois, alias, db):
    for victime in ("victime-1@cible.example", "victime-2@cible.example"):
        recevoir(client_reel, alias["alias_email"], expediteur=victime, sender="rebond@attaquant.example", en_tetes=[["Verdict-Spf", "SoftFail"]])
        assert envois.messages[-1].message["Reply-To"] is None
    assert db.query(ReplyRoute).count() == 0


def test_nettoyage_de_l_adresse_reelle_insensible_a_la_casse_et_aux_encodages():
    nettoyeur = privacy.Scrubber({ADRESSE_REELLE: "a1@alias.veilix-tests.fr"})
    assert nettoyeur.text("ALICE@Example.COM, alice%40example.com, alice=40example.com") == ", ".join(["a1@alias.veilix-tests.fr"] * 3)
    assert nettoyeur.text("malice@example.com.evil") == "ma1@alias.veilix-tests.fr.evil"
    assert nettoyeur.content(b"X-To: <Alice@example.com>") == b"X-To: <a1@alias.veilix-tests.fr>"
    assert nettoyeur.text("") == ""
    assert privacy.Scrubber({}).text("alice@example.com") == "alice@example.com"


def test_boucle_comptee_meme_avec_un_en_tete_forge():
    assert sender_auth.hops([["X-Veilix-Hops", "2"], ["x-veilix-hops", "abc"]]) == 2
    assert sender_auth.hops([["X-Veilix-Hops", "999999999999"]]) == 99
    assert sender_auth.hops([]) == 0


def test_compteur_de_boucle_ignore_les_chiffres_non_ascii():
    assert sender_auth.hops([["X-Veilix-Hops", "²"]]) == 1
    assert sender_auth.hops([["X-Veilix-Hops", "١"], ["X-Veilix-Hops", "2"]]) == 2


def test_piece_base64_volumineuse_inspectee_sans_exploser_la_memoire():
    brut = base64.b64encode(os.urandom(6 * 1024 * 1024))
    piece = b"\r\n".join(brut[i:i + 76] for i in range(0, len(brut), 76))
    nettoyeur = privacy.Scrubber({ADRESSE_REELLE: "alias@alias.veilix.fr"}, protected=(ADRESSE_REELLE,))
    tracemalloc.start()
    try:
        gardee = nettoyeur.attachment(("piece.txt", piece, "text/plain"), 1)
        _, pic = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert gardee is not None
    assert pic < 6 * len(piece)


def test_compteur_de_sauts_demesure_borne_sans_erreur():
    from app.services import sender_auth

    assert sender_auth.hops([["X-Veilix-Hops", "9" * 5000]]) == 99
