import base64
import email
import warnings
from email import policy

import pytest
from sqlalchemy import text

from app.core import envelope, kek
from app.core.keys import stored_key_id
from app.models.key import Key
from app.services import email_service
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation, migrations_rejouees_depuis
from tests.test_reception_et_reponses import recevoir

pysequoia = pytest.importorskip("pysequoia")


@pytest.fixture(scope="module")
def paire():
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        secrete = pysequoia.Cert.generate("Alice <alice@example.com>")
    return secrete, str(secrete)


@pytest.fixture
def envois_mime(monkeypatch):
    envoyes = []
    monkeypatch.setattr(email_service.stalwart_service, "send_mime", lambda to, mime, signer=None, account="": envoyes.append((to, mime, signer)))
    return envoyes


def alias_pack(client, emails, plan="pack"):
    cle = inscrire(client, plan=plan)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"}).json()
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})
    emails.clear()
    return cle, alias


def dechiffrer(secrete, mime):
    message = email.message_from_bytes(mime, policy=policy.default)
    assert message.get_content_type() == "multipart/encrypted"
    assert message.get_param("protocol") == "application/pgp-encrypted"
    controle, chiffre = message.get_payload()
    assert controle.get_content_type() == "application/pgp-encrypted"
    armure = chiffre.get_payload(decode=True)
    assert armure.startswith(b"-----BEGIN PGP MESSAGE-----")
    clair = pysequoia.decrypt(armure, decryptor=secrete.secrets.decryptor()).bytes
    return message, email.message_from_bytes(clair, policy=policy.default)


def test_cle_publique_acceptee_et_decrite(client, emails, paire):
    cle, _ = alias_pack(client, emails)
    reponse = client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    assert reponse.status_code == 200, reponse.text
    donnees = reponse.json()
    assert donnees["configured"] and donnees["enabled"]
    assert len(donnees["fingerprint"]) == 40
    assert any("alice@example.com" in uid for uid in donnees["user_ids"])


def test_panneau_pgp_affiche_meme_si_le_fournisseur_de_cles_est_en_panne(client, emails, paire, monkeypatch):
    cle, _ = alias_pack(client, emails)
    assert client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]}).status_code == 200
    envelope.forget()

    def fournisseur_en_panne(enveloppe):
        raise kek.KekError("Service de gestion des clés injoignable.")

    monkeypatch.setattr(kek, "unwrap", fournisseur_en_panne)
    reponse = client.get("/pgp", headers=entetes(cle))
    assert reponse.status_code == 200, reponse.text
    donnees = reponse.json()
    assert donnees["configured"] and donnees["enabled"]
    assert donnees["fingerprint"] is None and donnees["user_ids"] == [] and donnees["expires_at"] is None


def cle_pgp_en_base(db, cle):
    return db.execute(text("SELECT pgp_public_key, pgp_fingerprint FROM keys WHERE key_id = :key_id"), {"key_id": stored_key_id(cle)}).one()


def test_cle_publique_et_empreinte_jamais_en_clair_en_base(client, emails, db):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        secrete = pysequoia.Cert.generate("Test <dest@example.org>")
    cle, _ = alias_pack(client, emails)
    reponse = client.put("/pgp", headers=entetes(cle), json={"public_key": str(secrete)})
    assert reponse.status_code == 200, reponse.text
    empreinte = reponse.json()["fingerprint"]
    assert empreinte == str(secrete.fingerprint).lower()
    for valeur in cle_pgp_en_base(db, cle):
        assert valeur.startswith("v4:")
        assert "dest@example.org" not in valeur
        assert "BEGIN PGP" not in valeur
        assert empreinte not in valeur.lower()
    envelope.forget()
    decrite = client.get("/pgp", headers=entetes(cle)).json()
    assert decrite["user_ids"] == ["Test <dest@example.org>"]
    assert decrite["fingerprint"] == empreinte


def test_migration_chiffre_les_cles_pgp_deja_enregistrees(client, emails, envois_mime, paire, db):
    cle, alias = alias_pack(client, emails)
    empreinte = str(paire[0].fingerprint).lower()
    with migrations_rejouees_depuis("0028_identifiants_haches"):
        db.execute(
            text("UPDATE keys SET pgp_public_key = :armure, pgp_fingerprint = :empreinte, pgp_enabled = true WHERE key_id = :key_id"),
            {"armure": paire[1], "empreinte": empreinte, "key_id": stored_key_id(cle)},
        )
        db.commit()

    envelope.forget()
    cle_publique, empreinte_stockee = cle_pgp_en_base(db, cle)
    assert cle_publique.startswith("v4:") and empreinte_stockee.startswith("v4:")
    assert empreinte not in empreinte_stockee.lower()
    decrite = client.get("/pgp", headers=entetes(cle)).json()
    assert decrite["fingerprint"] == empreinte
    assert any("alice@example.com" in uid for uid in decrite["user_ids"])
    assert recevoir(client, alias["alias_email"], **{"body-plain": SECRET_DU_CORPS}).json() == {"status": "forwarded"}
    assert SECRET_DU_CORPS.encode() not in envois_mime[0][1]
    dechiffrer(paire[0], envois_mime[0][1])


def test_cle_secrete_refusee(client, emails, paire):
    cle, _ = alias_pack(client, emails)
    secrete_armure = str(paire[0].secrets)
    reponse = client.put("/pgp", headers=entetes(cle), json={"public_key": secrete_armure})
    assert reponse.json()["detail"] == "PGP_SECRET_KEY_REJECTED"


def test_cle_invalide_refusee(client, emails):
    cle, _ = alias_pack(client, emails)
    reponse = client.put("/pgp", headers=entetes(cle), json={"public_key": "-----BEGIN PGP PUBLIC KEY BLOCK-----\nn'importe quoi\n-----END PGP PUBLIC KEY BLOCK-----"})
    assert reponse.json()["detail"] == "INVALID_PGP_KEY"


def test_pgp_reserve_au_pack(client, emails, paire):
    cle, _ = alias_pack(client, emails, plan="pro")
    assert client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]}).json()["detail"] == "PACK_REQUIRED"


SECRET_DU_CORPS = "Code secret sentinelle-corps-7f3a9c2e5b1d40868e21"
SECRET_DE_LA_PIECE = b"%PDF-1.4 sentinelle-piece-c4d2a91f0b6e4733a5d8"


def _formes_visibles(secret: bytes) -> list[bytes]:
    formes = [secret]
    for decalage in range(3):
        encode = base64.b64encode(secret[decalage:])
        formes.append(encode[4:len(encode) - 4])
    return formes


def _parties_decodees(mime: bytes) -> list[bytes]:
    parties = email.message_from_bytes(mime, policy=policy.default).walk()
    return [contenu for partie in parties if not partie.is_multipart() and isinstance(contenu := partie.get_payload(decode=True), bytes)]


def test_message_transfere_chiffre_de_bout_en_bout(client, emails, envois_mime, paire):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    fichiers = [("attachment-1", ("facture.pdf", SECRET_DE_LA_PIECE, "application/pdf"))]
    reponse = recevoir(client, alias["alias_email"], fichiers=fichiers, **{"body-plain": SECRET_DU_CORPS, "body-html": f"<p>{SECRET_DU_CORPS}</p>"})
    assert reponse.json() == {"status": "forwarded"}
    assert emails == []
    destinataire, mime, _ = envois_mime[0]
    assert destinataire == "alice@example.com"
    compact = mime.replace(b"=\r\n", b"").replace(b"\r\n", b"").replace(b"\n", b"")
    decodees = _parties_decodees(mime)
    for secret in (SECRET_DU_CORPS.encode(), SECRET_DE_LA_PIECE):
        assert not [forme for forme in _formes_visibles(secret) if forme in compact]
        assert not [contenu for contenu in decodees if secret in contenu]
    assert b"%PDF" not in mime
    exterieur, interieur = dechiffrer(paire[0], mime)
    assert exterieur["To"] == "alice@example.com"
    assert exterieur["Reply-To"].startswith("reply+")
    textes = [part.get_content() for part in interieur.walk() if part.get_content_type() in ("text/plain", "text/html")]
    assert any(SECRET_DU_CORPS in texte for texte in textes)
    pieces = [part for part in interieur.walk() if part.get_filename() == "facture.pdf"]
    assert pieces and pieces[0].get_content() == SECRET_DE_LA_PIECE


def test_message_chiffre_conforme_au_format_smtp(client, emails, envois_mime, paire):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    recevoir(client, alias["alias_email"], **{"body-plain": SECRET_DU_CORPS})
    _, mime, _ = envois_mime[0]
    lignes = mime.split(b"\r\n")
    assert not [ligne for ligne in lignes if b"\n" in ligne or b"\r" in ligne]
    assert max(len(ligne) for ligne in lignes) <= 998
    message = email.message_from_bytes(mime, policy=policy.default)
    assert message.get_all("MIME-Version") == ["1.0"]
    assert all(partie.get_all("MIME-Version") is None for partie in message.iter_parts())


def test_desactiver_pgp_retablit_le_transfert_en_clair(client, emails, envois_mime, paire):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    assert client.patch("/pgp", headers=entetes(cle), json={"enabled": False}).json()["enabled"] is False
    recevoir(client, alias["alias_email"])
    assert envois_mime == [] and len(emails) == 1


def test_suppression_de_la_cle(client, emails, paire, db):
    cle, _ = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    assert client.delete("/pgp", headers=entetes(cle)).json()["configured"] is False
    db.expire_all()
    assert db.query(Key).one().pgp_public_key is None


def test_retour_au_plan_pro_retire_le_chiffrement(client, emails, envois_mime, paire, db):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    recevoir(client, alias["alias_email"])
    assert envois_mime == [] and len(emails) == 2
    assert [email["subject"] for email in emails].count("Vos messages Veilix ne sont plus chiffrés") == 1


def test_retour_au_pack_reactive_le_chiffrement(client, emails, envois_mime, paire, db):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    db.query(Key).update({Key.plan: "pack"})
    db.commit()
    recevoir(client, alias["alias_email"])
    assert emails == [] and len(envois_mime) == 1


def test_enveloppe_exterieure_ne_revele_ni_sujet_ni_expediteur(client, emails, envois_mime, paire):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    recevoir(client, alias["alias_email"])
    _, mime, _ = envois_mime[0]
    assert b"Facture de novembre" not in mime
    assert b"jean.dupont" not in mime and b"Jean Dupont" not in mime
    exterieur, _ = dechiffrer(paire[0], mime)
    assert exterieur["Subject"] == "[...]"
    assert exterieur["Reply-To"].startswith("reply+")
    assert exterieur["From"] == exterieur["Reply-To"]


def test_entetes_proteges_dans_la_partie_chiffree(client, emails, envois_mime, paire):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    recevoir(client, alias["alias_email"])
    exterieur, interieur = dechiffrer(paire[0], envois_mime[0][1])
    assert interieur.get_param("protected-headers") == "v1"
    assert interieur["Subject"] == "Facture de novembre"
    assert "jean.dupont at exemple.org" in interieur["From"] and exterieur["Reply-To"] in interieur["From"]
    assert interieur["To"] == "alice@example.com"
    assert interieur["Reply-To"] == exterieur["Reply-To"]


def parties_texte(message):
    return {part.get_content_type(): part for part in message.walk() if part.get_content_type() in ("text/plain", "text/html")}


def test_objet_chiffre_par_defaut_pour_une_nouvelle_cle(client, emails, paire):
    cle, _ = alias_pack(client, emails)
    assert client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]}).json()["protect_headers"] is True


def test_entetes_proteges_au_format_rfc_9788(client, emails, envois_mime, paire):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    recevoir(client, alias["alias_email"])
    exterieur, interieur = dechiffrer(paire[0], envois_mime[0][1])
    assert interieur.get_param("hp") == "cipher"
    exterieurs = interieur.get_all("HP-Outer")
    assert "Subject: [...]" in exterieurs
    assert f"From: {exterieur['Reply-To']}" in exterieurs
    assert f"Date: {exterieur['Date']}" in exterieurs


def test_affichage_de_secours_pour_les_messageries_sans_support(client, emails, envois_mime, paire):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    recevoir(client, alias["alias_email"], **{"subject": "Prix <promo> & remise"})
    _, interieur = dechiffrer(paire[0], envois_mime[0][1])
    parties = parties_texte(interieur)
    texte, html = parties["text/plain"], parties["text/html"]
    assert texte.get_param("hp-legacy-display") == "1" and html.get_param("hp-legacy-display") == "1"
    contenu = texte.get_content().replace("\r\n", "\n")
    assert contenu.startswith("Subject: Prix <promo> & remise\nFrom: ")
    assert "jean.dupont at exemple.org" in contenu.split("\n\n", 1)[0]
    assert contenu.split("\n\n", 1)[1].startswith("Bonjour, voici la facture.")
    assert html.get_content().startswith('<div class="header-protection-legacy-display"><pre>Subject: Prix &lt;promo&gt; &amp; remise')


def test_affichage_de_secours_place_dans_le_corps_html(client, emails, envois_mime, paire):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    recevoir(client, alias["alias_email"], **{"body-html": "<html><head><title>x</title></head><body class='m'><p>Bonjour</p></body></html>"})
    _, interieur = dechiffrer(paire[0], envois_mime[0][1])
    html = parties_texte(interieur)["text/html"].get_content()
    assert "<body class='m'><div class=\"header-protection-legacy-display\">" in html
    assert html.index("<head>") < html.index("header-protection-legacy-display")


def test_objet_visible_si_l_utilisateur_le_choisit(client, emails, envois_mime, paire):
    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    reponse = client.patch("/pgp", headers=entetes(cle), json={"protect_headers": False})
    assert reponse.status_code == 200 and reponse.json()["protect_headers"] is False
    assert reponse.json()["enabled"] is True
    recevoir(client, alias["alias_email"])
    exterieur, interieur = dechiffrer(paire[0], envois_mime[0][1])
    assert exterieur["Subject"] == "Facture de novembre"
    assert "jean.dupont at exemple.org" in exterieur["From"]
    assert interieur["Subject"] == "Facture de novembre"
    assert all(part.get_param("hp-legacy-display") is None for part in parties_texte(interieur).values())
    assert parties_texte(interieur)["text/plain"].get_content().startswith("Bonjour")


def test_mise_en_pause_conserve_le_choix_de_l_objet(client, emails, paire):
    cle, _ = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    client.patch("/pgp", headers=entetes(cle), json={"protect_headers": False})
    reponse = client.patch("/pgp", headers=entetes(cle), json={"enabled": False}).json()
    assert reponse["enabled"] is False and reponse["protect_headers"] is False


@pytest.mark.parametrize("jours, attendu", [(-3, "a expiré"), (5, "expire bientôt"), (60, None)])
def test_avis_d_expiration_de_la_cle_pgp(client, emails, envois_mime, paire, monkeypatch, jours, attendu):
    from datetime import datetime, timedelta, timezone

    from app.services import inbound_service, pgp_service

    cle, alias = alias_pack(client, emails)
    client.put("/pgp", headers=entetes(cle), json={"public_key": paire[1]})
    vraie = inbound_service._warn_pgp_expiry
    echeance = datetime.now(timezone.utc) + timedelta(days=jours)
    cert = type("Cert", (), {"expiration": echeance})()
    monkeypatch.setattr(inbound_service, "_warn_pgp_expiry", lambda db, key, _, destination: vraie(db, key, cert, destination))
    recevoir(client, alias["alias_email"])
    recevoir(client, alias["alias_email"])
    sujets = [envoi["subject"] for envoi in emails]
    assert len(envois_mime) == 2
    assert len(sujets) == (1 if attendu else 0) and all(attendu in sujet for sujet in sujets)
