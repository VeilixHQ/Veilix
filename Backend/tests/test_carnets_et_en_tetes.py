import io
import threading
import time
import zipfile

import pytest

from app.services import privacy

ADRESSE, ALIAS = "alice.martin@example.com", "al@alias.fr"
CARTE = b"BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Alice\r\n%s\r\nEND:VCARD\r\n"
LIGNE = b"EMAIL;TYPE=INTERNET;TYPE=HOME;TYPE=pref;X-ABLABEL=Adresse personnelle:alice.mar%stin@example.com"
REPLIS = {"espace": b"\r\n ", "tabulation": b"\r\n\t", "saut simple": b"\n "}
CARTES = {
    **{nom: CARTE % (LIGNE % repli) for nom, repli in REPLIS.items()},
    "quoted-printable": CARTE % b"EMAIL;ENCODING=QUOTED-PRINTABLE:alice.mar=\r\ntin@example.com",
    "quoted-printable indente": CARTE % b"EMAIL;ENCODING=QUOTED-PRINTABLE:alice.mar=\r\n tin@example.com",
    "quoted-printable code": CARTE % b"EMAIL;ENCODING=QUOTED-PRINTABLE:=61lice.martin=\r\n=40example.com",
    "utf-16": (CARTE % (LIGNE % b"\r\n ")).decode().encode("utf-16"),
}


def _nettoyeur(owner=None):
    return privacy.Scrubber({ADRESSE: ALIAS}, owner=owner)


def _zip(nom, contenu):
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(nom, contenu)
    return tampon.getvalue()


@pytest.mark.parametrize("nom", CARTES)
@pytest.mark.parametrize("fichier,genre", [("alice.vcf", "text/vcard"), ("alice.vcf", "application/octet-stream"), ("alice.bin", "application/octet-stream")])
def test_une_carte_repliee_ne_livre_jamais_l_adresse(nom, fichier, genre):
    gardee, verdict = _nettoyeur().screen((fichier, CARTES[nom], genre), 0)
    if gardee is None:
        assert verdict == privacy.REVEALS
    else:
        lisible = gardee[1].replace(b"\x00", b"").replace(b"\r\n ", b"").replace(b"\r\n\t", b"").replace(b"\n ", b"")
        assert b"martin" not in lisible and ALIAS.encode() in lisible


@pytest.mark.parametrize("nom", REPLIS)
def test_une_carte_ordinaire_est_gardee_avec_l_alias(nom):
    gardee, verdict = _nettoyeur().screen(("alice.vcf", CARTES[nom], "text/vcard"), 0)
    assert verdict is None and ALIAS.encode() in gardee[1]


def test_une_carte_sans_adresse_reste_intacte():
    carte = CARTE % b"NOTE:une note\r\n  sur deux lignes\r\nPHOTO;ENCODING=b:AAAA\r\n BBBB"
    assert _nettoyeur().screen(("bob.vcf", carte, "text/vcard"), 0) == (("bob.vcf", carte, "text/vcard"), None)


@pytest.mark.parametrize("nom", CARTES)
def test_dans_un_zip_aussi(nom):
    assert _nettoyeur().screen(("a.zip", _zip("alice.vcf", CARTES[nom]), "application/zip"), 0) == (None, privacy.REVEALS)


def test_un_agenda_replie_dans_un_zip():
    agenda = b"BEGIN:VCALENDAR\r\nATTENDEE;CN=Alice;PARTSTAT=ACCEPTED;ROLE=REQ-PARTICIPANT:mailto:alice.mar\r\n tin@example.com\r\nEND:VCALENDAR\r\n"
    assert _nettoyeur().screen(("a.zip", _zip("a.ics", agenda), "application/zip"), 0) == (None, privacy.REVEALS)


@pytest.mark.parametrize("forme", [
    '"alice.martin"@example.com', "alice.martin @ example.com", "alice.martin(perso)@example.com", "alice.martin(a (b) c)@(d)example.com",
    "alice.martin@\r\n example.com", "alice . martin@example . com", '"alice\\.martin"@example.com', "Alice <alice.martin@example.com>",
])
def test_en_tete_d_un_message_joint(forme):
    message = f"From: {forme}\r\nSubject: x\r\nContent-Type: text/plain\r\n\r\nBonjour\r\n".encode()
    assert _nettoyeur().screen(("a.eml", message, "message/rfc822"), 0)[1] == privacy.REVEALS or ALIAS.encode() in _nettoyeur().screen(("a.eml", message, "message/rfc822"), 0)[0][1]
    assert _nettoyeur().assess(message) == privacy.REVEALS


def test_un_en_tete_sans_rapport_passe():
    message = b"From: Bob (alice) <bob@example.com>\r\nTo: martin@example.com\r\nSubject: Alice Martin\r\nContent-Type: text/plain\r\n\r\nBonjour\r\n"
    assert _nettoyeur().assess(message) is None


def test_une_petite_piece_n_attend_pas_les_grosses(monkeypatch):
    monkeypatch.setattr(privacy, "INSPECTION_WAIT_SECONDS", 0.2)
    for numero in (1, 2):
        privacy.HEAVY.enter(numero)
    try:
        assert _nettoyeur(3).assess(b"Bonjour") is None
        assert _nettoyeur(3).assess(CARTES["espace"]) == privacy.REVEALS
        with pytest.raises(privacy.Busy):
            _nettoyeur(3).assess(b"x" * (privacy.LIGHT_INSPECTED_BYTES + 1))
    finally:
        for numero in (1, 2):
            privacy.HEAVY.leave(numero)


def test_un_compte_n_occupe_pas_toutes_les_places(monkeypatch):
    monkeypatch.setattr(privacy, "INSPECTION_WAIT_SECONDS", 0.2)
    grosse = b"x" * (privacy.LIGHT_INSPECTED_BYTES + 1)
    privacy.HEAVY.enter(1)
    try:
        with pytest.raises(privacy.Busy):
            _nettoyeur(1).assess(grosse)
        assert _nettoyeur(2).assess(grosse) is None
    finally:
        privacy.HEAVY.leave(1)
    assert _nettoyeur(1).assess(grosse) is None


def test_une_place_liberee_sert_celui_qui_attend():
    privacy.HEAVY.enter(1)
    threading.Timer(0.3, privacy.HEAVY.leave, (1,)).start()
    debut = time.monotonic()
    assert _nettoyeur(1).assess(b"x" * (privacy.LIGHT_INSPECTED_BYTES + 1)) is None
    assert 0.2 < time.monotonic() - debut < 5


def test_une_petite_archive_qui_gonfle_passe_par_la_voie_lente():
    archive = _zip("n.txt", b"Rien\n" * 2_000_000)
    assert len(archive) < privacy.LIGHT_INSPECTED_BYTES and _nettoyeur().assess(archive) is None
    assert _nettoyeur().assess(_zip("n.txt", b"Rien\n" * 2_000_000 + ADRESSE.encode())) == privacy.REVEALS


@pytest.mark.parametrize("decalage", range(-60, 61, 12))
def test_une_adresse_repliee_a_cheval_sur_deux_tranches(decalage):
    debut = b"x" * (privacy.UNFOLD_WINDOW + decalage - 20)
    assert _nettoyeur().assess(debut + LIGNE % b"\r\n " + b"y" * 500) == privacy.REVEALS


@pytest.mark.parametrize("motif", [b"\n ", b"=\n", b"= \n", b"=", b"(\n ", b"=\r\n "])
def test_un_contenu_repetitif_reste_rapide(motif):
    debut = time.monotonic()
    _nettoyeur().assess(motif * (20_000_000 // len(motif)))
    assert time.monotonic() - debut < 15


@pytest.mark.parametrize("motif", ["(", ")", "()", '"', "\\", " ", "(a"])
def test_un_en_tete_repetitif_reste_rapide(motif):
    debut = time.monotonic()
    privacy._header_views(motif * 500_000)
    assert time.monotonic() - debut < 3


@pytest.mark.parametrize("contenu", [
    b"Contact : alice.martin=40example.com",
    b"Contact : =61lice.martin=40example=2Ecom",
    b"{\\rtf1\\ansi Contact : alice.martin\\'40example.com}",
    b"{\\rtf1\\ansi Contact : \\'61lice.martin\\'40example\\'2ecom}",
], ids=["qp arobase", "qp lettres", "rtf arobase", "rtf lettres"])
def test_adresse_codee_caractere_par_caractere_reconnue(contenu):
    assert _nettoyeur().reveals(contenu)
    assert not _nettoyeur().reveals(contenu.replace(b"lice", b"nna"))


AGENDA = b"BEGIN:VCALENDAR\r\nVERSION:1.0\r\nBEGIN:VEVENT\r\n%s\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
COUPURE_INDENTEE = b"ATTENDEE;ENCODING=QUOTED-PRINTABLE:mailto:alice.mar=%s\r\n tin=40example.com"


@pytest.mark.parametrize("marge", [b"", b" ", b"\t "])
@pytest.mark.parametrize("fichier,genre", [("a.ics", "text/calendar"), ("a.vcs", "application/octet-stream"), ("a.vcf", "text/vcard")])
def test_une_coupure_indentee_n_est_pas_abimee_au_depliage(marge, fichier, genre):
    assert _nettoyeur().screen((fichier, AGENDA % (COUPURE_INDENTEE % marge), genre), 0) == (None, privacy.REVEALS)


@pytest.mark.parametrize("fichier,genre", [("a.ics", "text/calendar"), ("a.vcf", "text/vcard")])
def test_une_coupure_indentee_a_cote_d_une_ligne_repliee(fichier, genre):
    lignes = b"ATTENDEE;CN=Alice:mailto:alice.mar\r\n tin@example.com\r\n" + COUPURE_INDENTEE % b""
    assert _nettoyeur().screen((fichier, AGENDA % lignes, genre), 0) == (None, privacy.REVEALS)


def test_un_agenda_replie_apres_un_signe_egal_reste_lisible():
    agenda = AGENDA % b"URL:https://exemple.org/reunion?salle=\r\n 12\r\nATTENDEE;CN=Alice:mailto:alice.mar\r\n tin@example.com"
    gardee, verdict = _nettoyeur().screen(("a.ics", agenda, "text/calendar"), 0)
    assert verdict is None
    assert gardee[1] == AGENDA % b"URL:https://exemple.org/reunion?salle=\r\n 12\r\nATTENDEE;CN=Alice:mailto:al@alias.fr"


def test_l_organisateur_reste_redirige_quand_sa_ligne_est_repliee_apres_un_signe_egal():
    agenda = AGENDA % b"ORGANIZER;CN=\r\n Bob:mailto:bob@exemple.org"
    assert b"ORGANIZER;CN=Bob:mailto:reponse@alias.fr" in privacy.redirect_organizer(("a.ics", agenda, "text/calendar"), "bob@exemple.org", "reponse@alias.fr")[1]


@pytest.mark.parametrize("decalage", range(-6, 7))
def test_une_coupure_indentee_a_cheval_sur_deux_tranches(decalage, monkeypatch):
    monkeypatch.setattr(privacy, "UNFOLD_WINDOW", 64)
    debut = b"NOTE:" + b"x" * (64 + decalage - 5 - len(b"alice.mar=")) + b"alice.mar= \t\r\n tin@example.com\r\nFIN:1\r\n x\r\n"
    assert privacy._without_folding(debut, privacy._HARD_FOLDING, rb"\1") == debut.replace(b"1\r\n x", b"1x")


@pytest.mark.parametrize("graine", range(4))
def test_depliage_par_tranches_comme_en_entier(graine, monkeypatch):
    import random

    monkeypatch.setattr(privacy, "UNFOLD_WINDOW", 5)
    tirage = random.Random(graine)
    for _ in range(3000):
        texte = b"".join(tirage.choice([b"a", b"=", b" ", b"\t", b"\r", b"\n", b"\r\n", b"\r\n ", b"= \r\n\t"]) for _ in range(tirage.randrange(30)))
        assert privacy._without_folding(texte, privacy._HARD_FOLDING, rb"\1") == privacy._HARD_FOLDING.sub(rb"\1", texte)
        assert privacy._without_folding(texte) == privacy._FOLDING.sub(b"", texte)


@pytest.mark.parametrize("repli", [b"\r\r\n ", b"\r\r\n\t", b"\n\r\n ", b"\r\n\r\n "])
def test_un_repli_aux_fins_de_ligne_doublees(repli):
    carte = CARTE % (LIGNE % repli)
    assert _nettoyeur().assess(carte) == privacy.REVEALS
    assert _nettoyeur().screen(("a.zip", _zip("alice.vcf", carte), "application/zip"), 0) == (None, privacy.REVEALS)


@pytest.mark.parametrize("repli", [b"\r\r\n ", b"\r\r\r\n\t"])
def test_un_agenda_aux_fins_de_ligne_doublees_est_nettoye(repli):
    agenda = AGENDA % (b"ATTENDEE;CN=Alice:mailto:alice.mar%stin@example.com" % repli)
    gardee, verdict = _nettoyeur().screen(("a.ics", agenda, "text/calendar"), 0)
    assert verdict is None and gardee[1] == AGENDA % b"ATTENDEE;CN=Alice:mailto:al@alias.fr"


def test_des_fins_de_ligne_sans_repli_restent_rapides():
    debut = time.monotonic()
    assert _nettoyeur().assess(b"\n" * 20_000_000) is None
    assert _nettoyeur().assess(b"\r\n" * 10_000_000 + b"x") is None
    assert time.monotonic() - debut < 15


RTF = b"{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\f0\\fs22 Contact : %s\\par}"
TEXTES_RTF = {
    "code unicode": b"alice.martin\\u64?example.com",
    "code unicode et espace": b"alice.martin\\u64 ?example.com",
    "code unicode et repli ansi": b"alice.martin\\u64\\'40example.com",
    "code unicode sans repli": b"\\uc0 alice.martin\\u64 example.com",
    "code unicode negatif": b"alice.martin\\u-65472?example.com",
    "lettres unicode": b"".join(b"\\u%d?" % lettre for lettre in ADRESSE.encode()),
    "groupe": b"alice.martin{\\b @}example.com",
    "mot de commande": b"alice.martin\\b0 @\\b example.com",
    "mot de commande colle": b"alice.martin\\b0@example.com",
    "saut de ligne du fichier": b"alice.mar\r\ntin@exam\nple.com",
    "saut dans un code": b"alice.martin\\'4\r\n0example.com",
    "groupes imbriques": b"{{alice}{.}{{martin}}}{\\*\\x @}{example{.com}}",
    "code ansi et groupe": b"alice.martin{\\'40}example.com",
    "symbole ignore": b"alice.mar\\-tin@example.com",
}


@pytest.mark.parametrize("nom", TEXTES_RTF)
def test_un_texte_rtf_est_lu_comme_il_s_affiche(nom):
    document = RTF % TEXTES_RTF[nom]
    assert _nettoyeur().assess(document) == privacy.REVEALS
    assert _nettoyeur().screen(("lettre.rtf", document, "application/rtf"), 0) == (None, privacy.REVEALS)
    assert _nettoyeur().screen(("a.zip", _zip("lettre.rtf", document), "application/zip"), 0) == (None, privacy.REVEALS)
    assert _nettoyeur().assess(document.replace(b"lice", b"nna").replace(b"\\u108?\\u105?\\u99?\\u101?", b"\\u110?\\u110?\\u97?")) is None


def test_un_long_rtf_est_lu_jusqu_au_bout():
    document = RTF % (b"Bonjour tout le monde. " * 120_000 + TEXTES_RTF["saut de ligne du fichier"] + b" Au revoir. " * 120_000)
    assert len(document) > 3 * privacy.UNFOLD_WINDOW and _nettoyeur().assess(document) == privacy.REVEALS


def test_un_rtf_ordinaire_passe():
    document = RTF % (b"Bonjour {\\b Alice} Martin,\\par\r\nvoici l\\'e9t\\'e9 \\u8364? et bob@example.com.\\line " * 2000)
    piece = ("lettre.rtf", document, "application/rtf")
    assert _nettoyeur().screen(piece, 0) == (piece, None)


@pytest.mark.parametrize("motif", [b"\\u64?", b"\\u", b"\\u-", b"{\\b ", b"\\'", b"\\a1 ", b"\\\\", b"{}", b"\\u64\\u64"])
def test_un_rtf_repetitif_reste_rapide(motif):
    debut = time.monotonic()
    _nettoyeur().assess(b"{\\rtf1 " + motif * (8_000_000 // len(motif)) + b"}")
    assert time.monotonic() - debut < 15


TEXTES_A_CODES = {
    "json": b'{"contact": "alice.martin\\u0040example.com"}',
    "json en majuscules": b'{"contact": "alice\\u002Emartin\\u0040example\\u002Ecom"}',
    "json tout code": b'{"contact": "%s"}' % b"".join(b"\\u%04x" % lettre for lettre in ADRESSE.encode()),
    "octet": b'contact = "alice.martin\\x40example.com"',
    "accolades": b"contact = 'alice.martin\\u{40}example.com'",
    "long": b'contact = "alice.martin\\U00000040example.com"',
    "barre": b'{"contact": "alice.martin@example.com"}'.replace(b"@", b"\\u0040").replace(b".com", b"\\u002ecom"),
}


@pytest.mark.parametrize("nom", TEXTES_A_CODES)
def test_un_texte_aux_caracteres_codes_est_decode(nom):
    contenu = TEXTES_A_CODES[nom]
    assert _nettoyeur().screen(("contacts.json", contenu, "application/json"), 0) == (None, privacy.REVEALS)
    assert _nettoyeur().screen(("a.zip", _zip("contacts.json", contenu), "application/zip"), 0) == (None, privacy.REVEALS)
    assert _nettoyeur().assess(contenu.replace(b"lice", b"nna").replace(b"\\u006c\\u0069\\u0063\\u0065", b"\\u006e")) is None


def test_un_json_ordinaire_passe():
    contenu = b'{"nom": "Ren\\u00e9", "chemin": "C:\\\\users\\\\xavier", "contact": "bob\\u0040example.com", "u": "\\u12"}' * 5000
    piece = ("contacts.json", contenu, "application/json")
    assert _nettoyeur().screen(piece, 0) == (piece, None)


@pytest.mark.parametrize("motif", [b"\\u0040", b"\\x40", b"\\u{40}", b"\\u", b"\\x", b"\\u{", b"\\U0000004"])
def test_des_codes_repetes_restent_rapides(motif):
    debut = time.monotonic()
    _nettoyeur().assess(motif * (8_000_000 // len(motif)))
    assert time.monotonic() - debut < 15


FORMES = {
    "guillemets": '"alice.martin"@example.com',
    "espaces": "alice.martin @ example.com",
    "commentaire": "alice.martin(perso)@example.com",
    "cinq niveaux": "alice.martin(a(b(c(d(e)))))@example.com",
    "douze niveaux": "alice.martin" + "(a" * 12 + ")" * 12 + "@example.com",
    "trois cents niveaux": "alice.martin" + "(" * 300 + ")" * 300 + "@example.com",
    "parenthese fermante echappee": "alice.martin(a\\)b)@example.com",
    "parenthese ouvrante echappee": "alice.martin(a\\(b)@example.com",
    "barre echappee": "alice.martin(a\\\\)@example.com",
    "guillemet dans un commentaire": 'alice.martin(a"b)@example.com',
    "commentaire dans le domaine": "alice.martin@(a(b(c(d(e(f))))))example.com",
    "mot code dans un commentaire": "alice.martin(=?utf-8?q?=29?=)@example.com",
    "mot code": "=?utf-8?q?alice=2Emartin=40example=2Ecom?=",
    "mot code en base64": "=?utf-8?b?YWxpY2UubWFydGluQGV4YW1wbGUuY29t?=",
    "mots codes": "=?utf-8?q?alice.mar?=\r\n =?utf-8?q?tin@example.com?=",
    "commentaire replie": "alice.martin(a\r\n b)@example.com",
    "points espaces": "alice . martin@example . com",
}
GENRE = "Content-Type: text/plain\r\n"


def _message(champ, forme, genre=""):
    return f"{champ}: {forme}\r\nSubject: x\r\n{genre}\r\nBonjour\r\n".encode()


def _dans_un_message(interieur, genre="message/rfc822", codage=""):
    debut = f"MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: {genre}\r\n{codage}\r\n".encode()
    return debut + interieur + b"\r\n--b--\r\n"


def _en_tete_de_partie(champ, forme):
    return f"MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n{champ}: {forme}\r\n\r\ny\r\n--b--\r\n".encode()


@pytest.mark.parametrize("nom", FORMES)
@pytest.mark.parametrize("champ", ["From", "X-Autre"])
def test_en_tete_d_un_message_sans_type(nom, champ):
    message = _message(champ, FORMES[nom])
    assert _nettoyeur().assess(message) == privacy.REVEALS
    assert _nettoyeur().screen(("a.eml", message, "message/rfc822"), 0) == (None, privacy.REVEALS)
    assert _nettoyeur().screen(("message-1.eml", message, "application/octet-stream"), 0) == (None, privacy.REVEALS)
    assert _nettoyeur().screen(("a.zip", _zip("a.eml", message), "application/zip"), 0) == (None, privacy.REVEALS)


@pytest.mark.parametrize("nom", FORMES)
@pytest.mark.parametrize("genre", ["", GENRE])
def test_en_tete_d_un_message_dans_un_message(nom, genre):
    message = _message("From", FORMES[nom], genre)
    assert _nettoyeur().assess(_dans_un_message(message)) == privacy.REVEALS
    assert _nettoyeur().assess(_dans_un_message(_dans_un_message(message))) == privacy.REVEALS
    assert _nettoyeur().assess(_dans_un_message(message, "application/octet-stream")) == privacy.REVEALS
    assert _nettoyeur().assess(_zip("a.eml", _dans_un_message(message))) == privacy.REVEALS


@pytest.mark.parametrize("nom", FORMES)
@pytest.mark.parametrize("champ", ["Content-Description", "Content-ID", "X-Autre"])
def test_en_tete_d_une_partie(nom, champ):
    assert _nettoyeur().assess(_en_tete_de_partie(champ, FORMES[nom])) == privacy.REVEALS
    assert _nettoyeur().assess(_dans_un_message(_en_tete_de_partie(champ, FORMES[nom]))) == privacy.REVEALS


@pytest.mark.parametrize("nom", ["cinq niveaux", "douze niveaux", "trois cents niveaux", "parenthese fermante echappee", "parenthese ouvrante echappee", "guillemet dans un commentaire", "mot code dans un commentaire", "commentaire dans le domaine"])
def test_commentaires_d_un_message_qui_a_un_type(nom):
    message = _message("From", FORMES[nom], GENRE)
    assert _nettoyeur().assess(message) == privacy.REVEALS
    assert _nettoyeur().screen(("a.eml", message, "message/rfc822"), 0) == (None, privacy.REVEALS)


@pytest.mark.parametrize("debut", ["", "\r\n", "\n\n", "From bob@exemple.org Sat Jan  3 01:05:34 2026\r\n", "Received: par ici\r\n\tpuis par la\r\n", "Content-Type : text/plain\r\n", "X-A: 1\r\n" * 3000])
def test_un_message_sans_type_est_reconnu_a_ses_en_tetes(debut):
    message = debut.encode() + _message("To", FORMES["commentaire"])
    assert _nettoyeur().assess(message) == privacy.REVEALS
    assert _nettoyeur().assess(_zip("a", _zip("b", _zip("c.eml", message)))) is not None


def _cle(adresse):
    import base64

    brut = base64.b64encode(b"\x99\x01\x0d\x04" + bytes(range(256)) + b"\xb4\x20Alice <" + adresse.encode() + b">" + bytes(range(200))).decode()
    return "\r\n ".join(brut[debut:debut + 70] for debut in range(0, len(brut), 70))


@pytest.mark.parametrize("genre", ["", GENRE])
@pytest.mark.parametrize("champ", ["Autocrypt", "X-Cle"])
def test_cle_publique_dans_un_en_tete(genre, champ):
    message = "From: al@alias.fr\r\nSubject: x\r\n%s%s: addr=al@alias.fr; keydata=\r\n %s\r\n\r\nBonjour\r\n"
    assert _nettoyeur().assess((message % (genre, champ, _cle(ADRESSE))).encode()) == privacy.REVEALS
    assert _nettoyeur().assess(_dans_un_message((message % (genre, champ, _cle(ADRESSE))).encode())) == privacy.REVEALS
    assert _nettoyeur().assess((message % (genre, champ, _cle("bob@example.com"))).encode()) is None


def test_un_message_signe_ordinaire_passe():
    import base64
    import random

    tirage = random.Random(7)
    signature = base64.b64encode(tirage.randbytes(256)).decode()
    message = (
        "DKIM-Signature: v=1; a=rsa-sha256; d=exemple.org; s=s1;\r\n\tbh=%s;\r\n\tb=%s\r\n\t%s\r\n"
        "Received: from a.exemple.org (a.exemple.org [192.0.2.1]) (using TLSv1.3 (256/256 bits))\r\n\tby mx.exemple.org (Postfix) with ESMTPS id 4ABC; Mon, 5 Jan 2026 10:00:00 +0100 (CET)\r\n"
        "From: \"Bob (compta)\" <bob@exemple.org>\r\nTo: al@alias.fr\r\nSubject: =?utf-8?q?Re=3A_facture?=\r\nMessage-ID: <1@exemple.org>\r\n"
        "MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nBonjour\r\n"
    ) % (base64.b64encode(tirage.randbytes(32)).decode(), signature[:70], signature[70:])
    piece = ("message-1.eml", message.encode(), "application/octet-stream")
    assert _nettoyeur().screen(piece, 0) == (piece, None)


@pytest.mark.parametrize("niveaux", [40, 400, 1500, 2500])
def test_messages_tres_imbriques(niveaux):
    message = b"Content-Type: message/rfc822\r\n\r\n" * niveaux + _message("From", FORMES["commentaire"])
    assert _nettoyeur().assess(message) is not None
    assert _nettoyeur().screen(("a.eml", message, "message/rfc822"), 0)[0] is None


@pytest.mark.parametrize("graine", range(4))
def test_le_debut_d_un_message_est_reconnu_comme_par_le_motif_complet(graine):
    import random

    tirage = random.Random(graine)
    morceaux = [b"From ", b"From", b"Subject", b"X-A", b":", b" ", b"\t", b"\r", b"\n", b"\r\n", b"a", b"\x00", b"\xe9"]
    for _ in range(4000):
        texte = b"".join(tirage.choice(morceaux) for _ in range(tirage.randrange(14)))
        trouve = privacy._HEAD.match(texte)
        attendu = trouve is not None and privacy._KNOWN_FIELD.search(texte, *trouve.span(1)) is not None
        assert (privacy._message_head(texte) is not None) == attendu, texte


MULTIPLE = b"From: al@alias.fr\r\nSubject: x\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=c\r\n\r\n%s\r\n--c\r\n%sContent-Type: text/plain\r\n\r\nBonjour\r\n--c--\r\n%s\r\n"
A_COTE = {
    "avant les parties": lambda texte: MULTIPLE % (texte, b"", b""),
    "apres les parties": lambda texte: MULTIPLE % (b"", b"", texte),
    "premiere ligne d'une partie": lambda texte: MULTIPLE % (b"", b" " + texte + b"\r\n", b""),
    "premiere ligne du message": lambda texte: b" " + texte + b"\r\nFrom: al@alias.fr\r\nContent-Type: text/plain\r\n\r\nBonjour\r\n",
}


@pytest.mark.parametrize("code", ["base64", "hex"])
@pytest.mark.parametrize("endroit", sorted(A_COTE))
def test_texte_code_a_cote_des_parties_d_un_message(endroit, code):
    import base64

    coder = base64.b64encode if code == "base64" else lambda texte: texte.hex().encode()
    assert _nettoyeur().assess(A_COTE[endroit](coder(ADRESSE.encode()))) == privacy.REVEALS
    assert _nettoyeur().assess(_dans_un_message(A_COTE[endroit](coder(ADRESSE.encode())))) == privacy.REVEALS
    assert _nettoyeur().assess(A_COTE[endroit](coder(b"bob.durand@example.com"))) is None


def test_ligne_d_enveloppe_deplacee():
    import base64

    message = b"Subject: x\r\nFrom %s\r\nContent-Type: text/plain\r\n\r\nBonjour\r\n"
    assert _nettoyeur().assess(message % base64.b64encode(ADRESSE.encode())) == privacy.REVEALS
    assert _nettoyeur().assess(message % base64.b64encode(b"bob.durand@example.com")) is None


def test_un_message_en_plusieurs_parties_ordinaire_passe():
    message = MULTIPLE % (b"This is a multi-part message in MIME format.", b"", b"")
    piece = ("message-1.eml", message, "application/octet-stream")
    assert _nettoyeur().screen(piece, 0) == (piece, None)


PARAMETRES = {
    "morceaux": 'attachment; filename*0="alice.mar"; filename*1="tin@example.com"',
    "morceaux codes": "attachment; filename*0*=utf-8''alice.mar; filename*1*=tin%40example.com",
    "code": "attachment; filename*=utf-8''alice%2Emartin%40example%2Ecom",
    "morceaux replies": 'attachment;\r\n filename*0="alice.mar";\r\n filename*1="tin@example.com"',
}


@pytest.mark.parametrize("nom", PARAMETRES)
@pytest.mark.parametrize("champ", ["Content-Disposition", "Content-Type"])
def test_parametre_decoupe_dans_un_message_joint(nom, champ):
    valeur = PARAMETRES[nom] if champ == "Content-Disposition" else PARAMETRES[nom].replace("attachment;", "application/pdf;").replace("filename", "name")
    assert _nettoyeur().assess(_en_tete_de_partie(champ, valeur)) == privacy.REVEALS
    assert _nettoyeur().assess(f"{champ}: {valeur}\r\nSubject: x\r\n\r\nBonjour\r\n".encode()) == privacy.REVEALS
    assert _nettoyeur().assess(_en_tete_de_partie(champ, valeur.replace("mar", "mer"))) is None


@pytest.mark.parametrize("genre", ["", GENRE])
def test_des_en_tetes_sans_rapport_passent(genre):
    message = f"From: Bob (alice) <bob@example.com>\r\nTo: martin@example.com (ami (proche))\r\nSubject: Alice Martin\r\nX-Note: alice.martin(@example.com\r\n{genre}\r\nBonjour\r\n".encode()
    piece = ("a.eml", message, "message/rfc822")
    assert _nettoyeur().screen(piece, 0) == (piece, None)
    assert _nettoyeur().assess(_dans_un_message(message)) is None
    assert _nettoyeur().assess(_en_tete_de_partie("Content-Description", "Bob (alice) martin")) is None


@pytest.mark.parametrize("debut", [b"Subject: compte rendu\r\nDate: lundi\r\n\r\n", b"date: 2026-01-05\nto: tous\n", b"From: Bob\n", b"Objet : rien\r\n\r\n"])
def test_un_gros_texte_qui_commence_comme_un_message_passe(debut):
    piece = ("notes.txt", debut + b"Une ligne de notes sans rapport.\r\n" * 150_000, "text/plain")
    assert _nettoyeur().screen(piece, 0) == (piece, None)


def test_un_gros_carnet_sans_l_adresse_passe():
    fiche = b"BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Bob %d\r\nEMAIL;TYPE=INTERNET:bob%d@example.com\r\nNOTE:from: to: subject:\r\nPHOTO;ENCODING=b:" + b"QUJD" * 18 + b"\r\n " + b"QUJD" * 18 + b"\r\nEND:VCARD\r\n"
    carnet = b"".join(fiche % (numero, numero) for numero in range(12_000))
    piece = ("contacts.vcf", carnet, "text/vcard")
    assert len(carnet) > 2 * 1024 * 1024 and _nettoyeur().screen(piece, 0) == (piece, None)


@pytest.mark.parametrize("valeur", ["(" * 250_000 + ")" * 250_000, "(\\" * 250_000, '("' * 250_000, "=?utf-8?q?a?=(" * 40_000, "(a)" * 170_000, '"(' * 250_000 + ')"' * 250_000])
def test_des_commentaires_demesures_restent_rapides(valeur):
    debut = time.monotonic()
    privacy._header_views(valeur)
    assert time.monotonic() - debut < 3
    debut = time.monotonic()
    _nettoyeur().assess(f"From: {valeur}\r\nSubject: x\r\n\r\nBonjour\r\n".encode())
    assert time.monotonic() - debut < 10
