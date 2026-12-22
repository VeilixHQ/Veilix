import base64
import gzip
import io
import lzma
import tarfile
import zipfile
import zlib
from pathlib import Path

import pytest

from tests.outils_stalwart import ADRESSE_REELLE, RESULTATS_OK, livraison, livrer, message_brut
from tests.test_stalwart import ACCEPTE, _reponse_avec_piece, alias, client_stalwart, smtp, stalwart, transferer

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

CLES = Path(__file__).resolve().parent / "donnees" / "pgp"
SECRET = f"Contact : {ADRESSE_REELLE}\n".encode() * 3


def _nettoyeur(protegees=None):
    from app.services import privacy

    return privacy.Scrubber({ADRESSE_REELLE: "a1@alias.veilix-tests.fr", "reply+abc@alias.veilix-tests.fr": "jean@exemple.org"}, protected=protegees or (ADRESSE_REELLE,))


def _zip(entrees: dict[str, bytes], prefixe: bytes = b"") -> bytes:
    tampon = io.BytesIO()
    tampon.write(prefixe)
    with zipfile.ZipFile(tampon, "a" if prefixe else "w", zipfile.ZIP_DEFLATED) as archive:
        for nom, contenu in entrees.items():
            archive.writestr(nom, contenu)
    return tampon.getvalue()


def _tar_gz(entrees: dict[str, bytes]) -> bytes:
    tampon = io.BytesIO()
    with tarfile.open(fileobj=tampon, mode="w:gz") as archive:
        for nom, contenu in entrees.items():
            info = tarfile.TarInfo(nom)
            info.size = len(contenu)
            archive.addfile(info, io.BytesIO(contenu))
    return tampon.getvalue()


def _gzip_n_fois(contenu: bytes, fois: int) -> bytes:
    for _ in range(fois):
        contenu = gzip.compress(contenu)
    return contenu


IMBRICATIONS = {
    "gzip quatre fois": _gzip_n_fois(SECRET, 4),
    "gzip six fois": _gzip_n_fois(SECRET, 6),
    "docx dans trois zip": _zip({"a.zip": _zip({"b.zip": _zip({"cv.docx": _zip({"word/document.xml": SECRET})})})}),
    "zip quatre fois": _zip({"d.zip": _zip({"c.zip": _zip({"b.zip": _zip({"n.bin": SECRET})})})}),
    "tar.gz puis zip puis docx": _tar_gz({"documents.zip": _zip({"lettre.docx": _zip({"word/document.bin": SECRET})})}),
    "zip puis tar.gz puis zip": _zip({"p.tar.gz": _tar_gz({"docs.zip": _zip({"n.bin": SECRET})})}),
}


@pytest.mark.parametrize("nom", sorted(IMBRICATIONS))
def test_archive_imbriquee_au_dela_de_la_profondeur_inspectee_jamais_transmise(nom):
    contenu = IMBRICATIONS[nom]
    assert ADRESSE_REELLE.encode() not in contenu
    assert _nettoyeur().assess(contenu) is not None


def test_archive_imbriquee_sans_adresse_au_dela_de_la_profondeur_refusee_comme_invérifiable():
    from app.services import privacy

    neutre = _gzip_n_fois(b"Rien a signaler.\n", 5)
    assert _nettoyeur().assess(neutre) == privacy.UNVERIFIABLE


def test_archive_a_deux_niveaux_sans_adresse_conservee():
    assert _nettoyeur().assess(_zip({"b.zip": _zip({"n.txt": b"Rien a signaler.\n"})})) is None


def test_reponse_avec_gzip_quatre_fois_retiree(client_stalwart, stalwart, alias, smtp):
    reponse = _reponse_avec_piece(smtp, stalwart, alias, "notes.gz", _gzip_n_fois(SECRET, 4), "application/gzip")
    assert reponse.pieces() == {}
    [avis] = stalwart.envoyes_a(ADRESSE_REELLE)
    assert "notes.gz" in avis.texte()


SOUS_ADRESSES = {
    "etiquette": "Contact : alice+boutique@example.com",
    "majuscules": "Contact : Alice+Perso@Example.COM",
    "url": "https://exemple.org/?mail=alice%2Bperso%40example.com",
    "entite": "alice+perso&#64;example.com",
}


@pytest.mark.parametrize("nom", sorted(SOUS_ADRESSES))
def test_sous_adresse_de_l_adresse_reelle_reconnue_et_remplacee(nom):
    valeur = SOUS_ADRESSES[nom]
    nettoyeur = _nettoyeur()
    assert nettoyeur.assess(valeur.encode()) is not None
    assert "example.com" not in nettoyeur.text(valeur).lower()
    assert b"example.com" not in nettoyeur.content(valeur.encode()).lower()


def test_adresse_de_base_reconnue_quand_la_destination_porte_une_etiquette():
    from app.services import privacy

    nettoyeur = privacy.Scrubber({"alice+veilix@example.com": "a1@alias.veilix-tests.fr"}, protected=("alice+veilix@example.com",))
    assert nettoyeur.text("Ecrivez a alice@example.com ou alice+autre@example.com") == "Ecrivez a a1@alias.veilix-tests.fr ou a1@alias.veilix-tests.fr"
    assert nettoyeur.reveals(b"alice@example.com") is True


def test_sous_adresse_d_une_autre_personne_non_touchee():
    nettoyeur = _nettoyeur()
    assert nettoyeur.text("bob+x@example.com et alice@exemple.org") == "bob+x@example.com et alice@exemple.org"
    assert nettoyeur.reveals(b"bob+x@example.com") is False


def test_adresse_de_reponse_sans_extension_aux_etiquettes():
    assert _nettoyeur().text("reply+zzz@alias.veilix-tests.fr") == "reply+zzz@alias.veilix-tests.fr"


def test_sous_adresse_retiree_du_corps_et_du_html_de_la_reponse(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias)
    retour = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    brut = message_brut(retour, expediteur=ADRESSE_REELLE, sujet="Re: Facture", texte="Ecrivez-moi plutot a alice+perso@example.com", html="<p>Ou a <b>alice+perso@example.com</b></p>", pieces=[("notes.txt", b"alice+perso@example.com", "text/plain")])
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    assert livrer(smtp, livraison(retour, brut, resultats=resultats)).code == ACCEPTE
    [reponse] = stalwart.envoyes_a("jean.dupont@exemple.org")
    assert b"@example.com" not in reponse.brut


def _pdf(flux: bytes, filtre: bytes = b"/FlateDecode") -> bytes:
    return b"%PDF-1.4\n4 0 obj\n<< /Filter " + filtre + b" >>\nstream\n" + flux + b"\nendstream\nendobj\n%%EOF"


FORMATS_REVELATEURS = {
    "pdf chaine hexa": ("d.pdf", b"%PDF-1.4\n1 0 obj\n<< /Author <" + ADRESSE_REELLE.encode().hex().encode() + b"> >>\nendobj\n%%EOF", "application/pdf"),
    "pdf texte TJ avec crenage": ("d.pdf", _pdf(zlib.compress(b"BT /F1 12 Tf [(alic) -12 (e@exam) 3 (ple.com)] TJ ET")), "application/pdf"),
    "pdf flux ASCII85": ("d.pdf", _pdf(base64.a85encode(SECRET) + b"~>", b"/ASCII85Decode"), "application/pdf"),
    "pdf flux ASCII85 puis Flate": ("d.pdf", _pdf(base64.a85encode(zlib.compress(SECRET)) + b"~>", b"[/ASCII85Decode /FlateDecode]"), "application/pdf"),
    "pdf flux hexadecimal": ("d.pdf", _pdf(SECRET.hex().encode() + b">", b"/ASCIIHexDecode"), "application/pdf"),
    "pdf avec en-tete decale": ("d.pdf", b"\n\n" + _pdf(zlib.compress(SECRET)), "application/pdf"),
    "lzma seul": ("n.lzma", lzma.compress(SECRET, format=lzma.FORMAT_ALONE), "application/octet-stream"),
    "zip avec prefixe": ("a.zip", _zip({"n.bin": SECRET}, prefixe=b"\x00\x00JUNK"), "application/zip"),
    "utf-32": ("n.bin", ADRESSE_REELLE.encode("utf-32-le"), "application/octet-stream"),
    "fichier hexadecimal": ("n.txt", SECRET.hex().encode(), "application/octet-stream"),
    "fichier hexadecimal en lignes": ("n.txt", b"\n".join(SECRET.hex().encode()[i:i + 64] for i in range(0, len(SECRET) * 2, 64)), "text/plain"),
    "fichier base32": ("n.b32", base64.b32encode(SECRET), "application/octet-stream"),
    "fichier base85": ("n.b85", base64.b85encode(SECRET), "application/octet-stream"),
    "fichier ascii85": ("n.a85", base64.a85encode(SECRET), "application/octet-stream"),
    "html piece jointe entites": ("page.bin", b"<p>&#97;lice&#64;example.com</p>", "application/octet-stream"),
    "html piece jointe balises": ("page.html", b"<p>alice<span title='a>b'>@exam</span>ple.com</p>", "text/html"),
}


@pytest.mark.parametrize("nom", sorted(FORMATS_REVELATEURS))
def test_format_peu_courant_revelant_l_adresse_retire(nom):
    piece = FORMATS_REVELATEURS[nom]
    assert ADRESSE_REELLE.encode() not in piece[1]
    retenue, verdict = _nettoyeur().screen(piece, 1)
    assert retenue is None and verdict is not None


def test_fichier_encode_volumineux_inspecte_en_temps_borne():
    import time

    contenu = base64.b85encode(bytes(range(256)) * 40_000)
    debut = time.perf_counter()
    _nettoyeur().screen(("n.b85", contenu, "application/octet-stream"), 1)
    assert time.perf_counter() - debut < 0.5


def test_texte_ordinaire_sans_adresse_conserve():
    piece = ("notes.txt", "Compte rendu de la réunion du 3 mars. Rien à signaler.\n".encode() * 200, "text/plain")
    assert _nettoyeur().screen(piece, 1)[1] is None


def test_pdf_ordinaire_sans_adresse_conserve():
    piece = ("d.pdf", _pdf(zlib.compress(b"BT [(Bonjour) -12 (madame)] TJ ET")), "application/pdf")
    assert _nettoyeur().screen(piece, 1)[1] is None


HTML_REVELATEURS = {
    "balise avec chevron dans un attribut": '<p>alice<span title="a>b">@exam</span>ple.com</p>',
    "commentaire avec chevron": "<p>alice<!-- a > b -->@example.com</p>",
    "trait d'union conditionnel": "<p>alice&shy;@example.com</p>",
    "espace sans chasse": "<p>alice&#8203;@example.com</p>",
    "marque de direction": "<p>alice&#8206;@example.com</p>",
    "entite a zeros": "<p>alice&#0000000064;example.com</p>",
}


@pytest.mark.parametrize("nom", sorted(HTML_REVELATEURS))
def test_corps_html_revelant_l_adresse_remplace_par_le_texte(nom):
    html, repli = _nettoyeur().html(HTML_REVELATEURS[nom])
    assert html == ""
    assert "example.com" not in repli


def test_texte_sans_balises_garde_le_texte_d_une_balise_non_fermee():
    from app.services import privacy

    assert privacy.html_to_text("<p>Bonjour</p><p>a < b") == "Bonjour\na < b"
    assert privacy.html_to_text('<a href="x>y">lien</a> et <b>gras</b>') == "lien et gras"


def _signature(nom: str) -> bytes:
    return (CLES / nom).read_bytes()


SIGNATURES = {
    "signature detachee": ("OpenPGP_signature.asc", lambda: _signature("signature_fpr.asc"), "application/pgp-signature"),
    "signature au nom de l'adresse": ("OpenPGP_signature.asc", lambda: _signature("signature_mail.asc"), "application/pgp-signature"),
    "signature mal typee": ("signature.asc", lambda: _signature("signature_fpr.asc"), "application/octet-stream"),
    "signature s/mime": ("smime.p7s", lambda: bytes(range(256)) * 8, "application/pkcs7-signature"),
    "signature s/mime ancienne": ("smime.p7s", lambda: bytes(range(256)) * 8, "application/x-pkcs7-signature"),
}


@pytest.mark.parametrize("nom", sorted(SIGNATURES))
def test_signature_du_titulaire_jamais_transmise_au_correspondant(client_stalwart, stalwart, alias, smtp, nom):
    fichier, fabrique, type_mime = SIGNATURES[nom]
    reponse = _reponse_avec_piece(smtp, stalwart, alias, fichier, fabrique(), type_mime)
    assert reponse.pieces() == {}
    assert b"BEGIN PGP SIGNATURE" not in reponse.brut
    assert "pièces jointes n'ont pas été transmises" not in reponse.texte()
    [avis] = stalwart.envoyes_a(ADRESSE_REELLE)
    assert "signature électronique" in avis.texte() and "digital signature" in avis.texte()


def _reponse_signee_pgp_mime(retour: str) -> bytes:
    corps = b"Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 7bit\r\n\r\nBonjour, bien recu.\r\n"
    limite = "sig-limite"
    return (
        f"From: Alice Martin <{ADRESSE_REELLE}>\r\nTo: {retour}\r\nSubject: Re: Facture\r\n"
        "Message-ID: <signee@example.com>\r\nMIME-Version: 1.0\r\n"
        f'Content-Type: multipart/signed; micalg=pgp-sha512; protocol="application/pgp-signature"; boundary="{limite}"\r\n\r\n'
        f"--{limite}\r\n"
    ).encode() + corps + (
        f"\r\n--{limite}\r\n"
        'Content-Type: application/pgp-signature; name="OpenPGP_signature.asc"\r\n'
        'Content-Disposition: attachment; filename="OpenPGP_signature.asc"\r\n\r\n'
    ).encode() + _signature("signature_fpr.asc") + f"\r\n--{limite}--\r\n".encode()


def test_reponse_pgp_mime_signee_transmise_sans_signature(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias)
    retour = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    assert livrer(smtp, livraison(retour, _reponse_signee_pgp_mime(retour), resultats=resultats)).code == ACCEPTE
    [reponse] = stalwart.envoyes_a("jean.dupont@exemple.org")
    assert "Bonjour, bien recu." in reponse.texte()
    assert reponse.pieces() == {}
    assert b"BEGIN PGP SIGNATURE" not in reponse.brut


def test_signature_en_ligne_retiree_du_texte_de_la_reponse(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias)
    retour = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    texte = "-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA512\n\nBonjour, bien recu.\n" + _signature("signature_fpr.asc").decode()
    brut = message_brut(retour, expediteur=ADRESSE_REELLE, sujet="Re: Facture", texte=texte, html=None)
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    assert livrer(smtp, livraison(retour, brut, resultats=resultats)).code == ACCEPTE
    [reponse] = stalwart.envoyes_a("jean.dupont@exemple.org")
    assert reponse.texte().strip().startswith("Bonjour, bien recu.")
    assert b"PGP SIGN" not in reponse.brut


def test_avis_de_signature_retiree_au_plus_une_fois_par_jour(client_stalwart, stalwart, alias, smtp):
    fichier, fabrique, type_mime = SIGNATURES["signature detachee"]
    _reponse_avec_piece(smtp, stalwart, alias, fichier, fabrique(), type_mime)
    assert len(stalwart.envoyes_a(ADRESSE_REELLE)) == 1
    _reponse_avec_piece(smtp, stalwart, alias, fichier, fabrique(), type_mime)
    assert stalwart.envoyes_a(ADRESSE_REELLE) == []


def test_signature_d_un_correspondant_transferee_au_titulaire(client_stalwart, stalwart, alias, smtp):
    signature = _signature("signature_fpr.asc")
    brut = message_brut(alias["alias_email"], pieces=[("OpenPGP_signature.asc", signature, "application/pgp-signature")])
    assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.pieces() == {"OpenPGP_signature.asc": signature}


def test_texte_sans_signature_en_ligne():
    from app.services import privacy

    texte = "Avant\n-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA256\n\nCorps\n-----BEGIN PGP SIGNATURE-----\n\nabc\n-----END PGP SIGNATURE-----\nApres"
    assert privacy.without_signatures(texte) == ("Avant\nCorps\n\nApres", True)
    assert privacy.without_signatures("Bonjour") == ("Bonjour", False)
    assert privacy.without_signatures("x\n-----BEGIN PGP SIGNATURE-----\nsans fin") == ("x\n", True)


PDF_CHIFFRES = {
    "dictionnaire de fin": b"%PDF-1.4\n1 0 obj\n<< /Filter /Standard /V 2 /R 3 >>\nendobj\ntrailer\n<< /Root 2 0 R /Encrypt 1 0 R >>\n%%EOF",
    "flux de references": b"%PDF-1.7\n5 0 obj\n<< /Type /XRef /Encrypt 1 0 R /Length 4 >>\nstream\n\x00\x01\x02\x03\nendstream\nendobj\n%%EOF",
    "nom echappe": b"%PDF-1.4\ntrailer\n<< /Root 2 0 R /Enc#72ypt 1 0 R >>\n%%EOF",
}


@pytest.mark.parametrize("nom", sorted(PDF_CHIFFRES))
def test_pdf_protege_par_mot_de_passe_retire_comme_inverifiable(nom):
    from app.services import privacy

    retenue, verdict = _nettoyeur().screen(("d.pdf", PDF_CHIFFRES[nom], "application/pdf"), 1)
    assert retenue is None and verdict == privacy.UNVERIFIABLE


def test_archive_dont_une_entree_est_illisible_retiree_comme_inverifiable():
    from app.services import privacy

    archive = bytearray(_zip({"ok.txt": b"bonjour", "notes.txt": b"x" * 400 + SECRET}))
    position = archive.find(b"PK\x01\x02", archive.find(b"PK\x01\x02") + 4)
    archive[position + 16] ^= 1
    assert ADRESSE_REELLE.encode() not in archive
    retenue, verdict = _nettoyeur().screen(("a.zip", bytes(archive), "application/zip"), 1)
    assert retenue is None and verdict == privacy.UNVERIFIABLE


def test_archive_tronquee_retiree_comme_inverifiable():
    from app.services import privacy

    archive = _zip({"notes.txt": b"x" * 400 + SECRET})
    retenue, verdict = _nettoyeur().screen(("a.zip", archive[: len(archive) - 30], "application/zip"), 1)
    assert retenue is None and verdict == privacy.UNVERIFIABLE


def _docx(corps: str) -> bytes:
    document = f'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>{corps}</w:p></w:body></w:document>'
    return _zip({"[Content_Types].xml": b"<Types/>", "word/document.xml": document.encode()})


def test_adresse_decoupee_entre_deux_segments_word_jamais_transmise():
    local, domaine = ADRESSE_REELLE.split("@")
    piece = ("cv.docx", _docx(f"<w:r><w:t>{local}</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>@{domaine}</w:t></w:r>"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    assert ADRESSE_REELLE.encode() not in zipfile.ZipFile(io.BytesIO(piece[1])).read("word/document.xml")
    retenue, verdict = _nettoyeur().screen(piece, 1)
    assert retenue is None and verdict is not None


def test_adresse_decoupee_par_des_balises_dans_une_archive_jamais_transmise():
    local, domaine = ADRESSE_REELLE.split("@")
    piece = ("pages.zip", _zip({"page.xml": f"<a><b>{local}</b><c>@{domaine}</c></a>".encode()}), "application/zip")
    retenue, verdict = _nettoyeur().screen(piece, 1)
    assert retenue is None and verdict is not None


def test_document_word_sans_adresse_conserve():
    piece = ("cv.docx", _docx("<w:r><w:t>Bonjour</w:t></w:r><w:r><w:t> madame</w:t></w:r>"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    retenue, verdict = _nettoyeur().screen(piece, 1)
    assert retenue is not None and verdict is None


def _nettoyeur_idn(adresse: str):
    from app.services import privacy

    return privacy.Scrubber({adresse: "a1@alias.veilix-tests.fr"}, protected=(adresse,))


@pytest.mark.parametrize("stockee, citee", [
    ("hans@müller-privat.de", "hans@xn--mller-privat-dlb.de"),
    ("hans@xn--mller-privat-dlb.de", "hans@müller-privat.de"),
    ("hans@müller-privat.de", "Hans@XN--MLLER-PRIVAT-DLB.DE"),
])
def test_adresse_a_domaine_accentue_retiree_sous_ses_deux_formes(stockee, citee):
    nettoyeur = _nettoyeur_idn(stockee)
    texte = nettoyeur.text(f"Le 3 mars, <{citee}> a écrit :")
    assert "mller" not in texte.lower() and "müller" not in texte.lower()
    assert "a1@alias.veilix-tests.fr" in texte
    html, repli = nettoyeur.html(f"<p>À : {citee}</p>")
    assert "mller" not in (html + repli).lower() and "müller" not in (html + repli).lower()
    assert nettoyeur.content(f"To: {citee}\n".encode()) == b"To: a1@alias.veilix-tests.fr\n"


@pytest.mark.parametrize("expediteur, titulaire, attendu", [
    ("hans@xn--mller-privat-dlb.de", "hans@müller-privat.de", True),
    ("hans@müller-privat.de", "hans@xn--mller-privat-dlb.de", True),
    ("alice@example.com", "alice@example.com", True),
    ("hans@muller-privat.de", "hans@müller-privat.de", False),
    ("autre@xn--mller-privat-dlb.de", "hans@müller-privat.de", False),
    ("", "", False),
])
def test_titulaire_reconnu_quelle_que_soit_la_forme_de_son_domaine(expediteur, titulaire, attendu):
    from app.services import inbound_service

    assert inbound_service.same_mailbox(expediteur, titulaire) is attendu


@pytest.mark.parametrize("reference", ["cid:part1.AbCd12.EfGh34@example.com", "CID:part1.AbCd12%40example.com", "cid:logo@EXAMPLE.com"])
def test_reference_d_image_integree_ne_revele_pas_le_domaine_du_titulaire(client_stalwart, stalwart, alias, smtp, reference):
    transferer(smtp, alias)
    retour = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    brut = message_brut(retour, expediteur=ADRESSE_REELLE, sujet="Re: Facture", texte="Voici le logo.", html=f'<p>Voici le logo.</p><img src="{reference}" alt="logo">')
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    assert livrer(smtp, livraison(retour, brut, resultats=resultats)).code == ACCEPTE
    [reponse] = stalwart.envoyes_a("jean.dupont@exemple.org")
    assert b"example.com" not in reponse.brut.lower()
    assert b"Voici le logo." in reponse.brut


def test_references_d_images_integrees_restent_distinctes_et_stables():
    from app.services import privacy

    html = '<img src="cid:a@example.com"><img src="cid:b@example.com"><img src=cid:a@example.com>'
    neutre = privacy.neutral_content_ids(html)
    references = [morceau.split('"')[0].split(">")[0] for morceau in neutre.split("cid:")[1:]]
    assert "example.com" not in neutre
    assert references[0] == references[2] != references[1]
    assert privacy.neutral_content_ids("<p>sans image</p>") == "<p>sans image</p>"
    assert privacy.neutral_content_ids("") == ""


@pytest.mark.parametrize("stockee, citee", [
    ("x@straße.de", "x@xn--strae-oqa.de"),
    ("x@xn--strae-oqa.de", "x@straße.de"),
    ("x@straße.de", "x@STRASSE.de"),
])
def test_adresse_a_domaine_en_eszett_retiree_sous_ses_ecritures(stockee, citee):
    nettoyeur = _nettoyeur_idn(stockee)
    texte = nettoyeur.text(f"Le 3 mars, <{citee}> a écrit :").lower()
    assert "stra" not in texte
    assert "a1@alias.veilix-tests.fr" in texte
