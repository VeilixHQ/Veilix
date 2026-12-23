import base64
import gzip
import io
import struct
import time
import tracemalloc
import zipfile
import zlib

import pytest

from app.services import mime_service, pdf_text, privacy

ADRESSE = "camille.titulaire@example.com"


def _lecteur():
    return privacy.Scrubber({ADRESSE: "alias@alias.veilix-tests.fr"})


def _archive(*pieces, compression=zipfile.ZIP_DEFLATED):
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", compression) as contenu:
        for nom, donnees in pieces:
            contenu.writestr(nom, donnees)
    return tampon.getvalue()


def _flux(contenu):
    return b"stream\n" + contenu + b"\nendstream\n"


def _pdf(contenus, tables):
    return b"%PDF-1.7\n" + b"".join(map(_flux, [*tables, *contenus]))


def _table(decalage, octets):
    codes = b"".join(b"<%0*X> <%s>" % (octets * 2, rang + decalage, lettre.encode("utf-16-be").hex().encode()) for rang, lettre in enumerate(ADRESSE))
    return b"begincmap beginbfchar " + codes + b" endbfchar"


def _codes(decalage, octets):
    return b"".join((rang + decalage).to_bytes(octets) for rang in range(len(ADRESSE)))


def _montre(codes):
    return b"BT <" + codes.hex().encode() + b"> Tj ET"


def _annuaire(nombre):
    entree = privacy.ZIP_ENTRY_MAGIC + bytes(42)
    fin = privacy.ZIP_END_MAGIC + bytes(4) + struct.pack("<HHLLH", nombre & 0xFFFF, nombre & 0xFFFF, len(entree) * nombre, 30, 0)
    return privacy.ZIP_MAGIC + bytes(26) + entree * nombre + fin


def test_pdf_a_nombreux_contenus_et_nombreuses_tables():
    tables = [b"begincmap beginbfchar <%04X> <0042> endbfchar" % (rang + 1) for rang in range(512)]
    piece = _archive(("a", _pdf([b"(a)Tj "] * 19_000, tables)))
    depart = time.process_time()
    _lecteur().assess(piece, privacy.message_budget())
    assert time.process_time() - depart < 4


@pytest.mark.parametrize("octets", [1, 2])
@pytest.mark.parametrize("remplissage", [0, 3000])
def test_adresse_lue_dans_un_petit_et_un_grand_contenu(octets, remplissage):
    contenus = [_montre(b"\xc8" * octets)] * 40
    contenus.insert(20, _montre(b"\xc8" * octets * remplissage + _codes(1, octets) + b"\xc8" * octets))
    tables = [_table(100, octets), _table(1, octets)]
    assert _lecteur().assess(_pdf(contenus, tables)) == privacy.REVEALS
    assert _lecteur().assess(_pdf(contenus, tables[:1])) is None


def test_contenus_impairs_sans_decalage_des_suivants():
    contenus = [_montre(b"\x01")] * 3 + [_montre(_codes(1, 2))]
    assert _lecteur().assess(_pdf(contenus, [_table(1, 2)])) == privacy.REVEALS


@pytest.mark.parametrize("remplissage", [0, 600])
def test_dernier_code_possible_lu(remplissage):
    codes = [0xFFFF if lettre == "@" else rang + 1 for rang, lettre in enumerate(ADRESSE)]
    table = b"begincmap beginbfchar " + b"".join(b"<%04X> <%04X>" % (code, ord(lettre)) for code, lettre in zip(codes, ADRESSE)) + b" endbfchar"
    contenu = _montre(b"\x00\xc8" * remplissage + b"".join(code.to_bytes(2) for code in codes))
    assert _lecteur().assess(_pdf([contenu], [table])) == privacy.REVEALS


@pytest.mark.parametrize("avant", [0, 100, 300, 400, 511, 700])
def test_petit_contenu_jamais_coupe(avant):
    vide = b"<80> < > <81> <" + b"0078" * 256 + b">"
    table = _table(1, 1).replace(b" endbfchar", vide + b" endbfchar")
    corps = b"".join(bytes([rang + 1]) + b"\x80" * 34 for rang in range(len(ADRESSE)))
    assert len(corps) <= pdf_text.SMALL_CONTENT_BYTES
    assert _lecteur().assess(_pdf([_montre(b"\x82" * avant)] * bool(avant) + [_montre(corps)], [table])) == privacy.REVEALS


def test_documents_office_comptes_dans_le_budget_du_message():
    documents = [_archive(("word/document.xml", b"<" + b"&#%d;" % (rang + 1) * 3_000_000)) for rang in range(9)]
    lecteur, budget = _lecteur(), privacy.message_budget()
    depart = time.process_time()
    verdicts = [lecteur.screen(("a.docx", document, "application/octet-stream"), rang, budget)[1] for rang, document in enumerate(documents)]
    assert verdicts[0] is None
    assert set(verdicts[3:]) == {privacy.UNVERIFIABLE}
    assert time.process_time() - depart < 10


def test_document_office_ordinaire_transmis_et_inspection_reservee(monkeypatch):
    prises = []
    entrer = privacy.HEAVY.enter
    monkeypatch.setattr(privacy.HEAVY, "enter", lambda titulaire: (prises.append(titulaire), entrer(titulaire)))
    corps = b"<w>" + b"<t>Bonjour &amp; merci</t>" * 200_000 + b"</w>"
    element, verdict = _lecteur().screen(("a.docx", _archive(("word/document.xml", corps)), "application/octet-stream"), 1)
    assert verdict is None
    assert zipfile.ZipFile(io.BytesIO(element[1])).read("word/document.xml") == corps
    assert len(prises) == 2
    assert privacy.HEAVY._running == []


def test_adresse_a_cheval_sur_deux_tranches():
    codee = "".join(f"&#{ord(lettre)};" for lettre in ADRESSE).encode()
    for recul in (1, len(codee) // 2, len(codee) - 1):
        corps = b"<" + b"a" * (privacy.MARKUP_WINDOW - recul - 1) + b" " + codee + b" fin"
        assert _lecteur().screen(("a.html", corps, "text/html"), 1)[1] == privacy.REVEALS


DEBUT, FIN = ADRESSE[:7].encode(), ADRESSE[7:].encode()
A_CHEVAL = {
    "commentaire": b"<!--" + b"c" * 70_000 + b"-->",
    "image": b'<img src="data:image/png;base64,' + b"A" * 200_000 + b'">',
    "caracteres invisibles": "\u200b".encode() * 40_000,
    "zeros": b"&#" + b"0" * 70_000 + b"8203;",
}


@pytest.mark.parametrize("cas", A_CHEVAL)
def test_adresse_coupee_par_un_long_passage_a_cheval(cas):
    corps = b"<p>" + b"a " * ((privacy.MARKUP_WINDOW - 1000) // 2) + DEBUT + A_CHEVAL[cas] + FIN + b"</p>"
    assert _lecteur().screen(("a.html", corps, "text/html"), 1)[1] == privacy.REVEALS
    document = _archive(("word/document.xml", corps))
    assert _lecteur().screen(("a.docx", document, "application/octet-stream"), 1)[1] == privacy.REVEALS


@pytest.mark.parametrize("ouverture", [b"<!--" + b"c" * 2000 + b" <x y=' -->", b'<a title="' + b"c" * 2000 + b" 3 <x y='5\">"])
def test_tranche_qui_commence_dans_une_balise(ouverture):
    corps = b"<p>" + b"a " * ((privacy.MARKUP_WINDOW - 1000) // 2) + ouverture + b"b " * 50_000 + DEBUT + b"<b></b>" + FIN + b"</p>"
    assert _lecteur().screen(("a.html", corps, "text/html"), 1)[1] == privacy.REVEALS


@pytest.mark.parametrize("cache", ["\u200b".encode(), b"&#8203;", b"&shy;"])
def test_caractere_invisible_juste_avant_une_tranche(cache):
    debut = ADRESSE[:12].encode() + cache + ADRESSE[12:14].encode()
    remplissage = (b"a " * privacy.MARKUP_WINDOW)[:privacy.MARKUP_WINDOW - len(debut) - 3]
    corps = b"<p>" + remplissage + debut + ADRESSE[14:].encode() + b" fin</p>"
    assert _lecteur().screen(("a.html", corps, "text/html"), 1)[1] == privacy.REVEALS


@pytest.mark.parametrize("texte", [b"\\'\\'63" + ADRESSE[1:].encode(), b"l\\'\rcontact " + ADRESSE.replace("@", "\\'40").encode()])
def test_codes_rtf_apres_un_code_incomplet(texte):
    assert _lecteur().assess(b"{\\rtf1\\ansi " + texte + b"}") == privacy.REVEALS


def test_piece_refusee_sans_effet_sur_les_suivantes():
    lecteur, budget = _lecteur(), privacy.message_budget()
    assert lecteur.screen(_un_document(b"<a " + b"=" * 45_000_000 + b">"), 1, budget)[1] == privacy.UNVERIFIABLE
    revele = b"<w>" + b"a " * 25_000_000 + DEBUT + b"<b></b>" + FIN + b"</w>"
    for rang in (2, 3):
        assert lecteur.screen(_un_document(revele), rang, budget)[1] == privacy.REVEALS
    assert lecteur.screen(_un_document(b"<w>" + b"a " * 15_000_000 + b"</w>"), 4, budget)[1] is None
    assert lecteur.screen(("a.html", b"<p>Bonjour &amp; merci</p>", "text/html"), 5, budget)[1] is None


def _un_document(corps):
    return "a.docx", _archive(("word/document.xml", corps)), "application/octet-stream"


def _un_zip(*pieces):
    return "a.zip", _archive(*pieces), "application/zip"


COUTEUX = {
    "suites d'egalites": lambda: _un_document((b"<a " + b"=" * 1_000_000 + b">") * 45),
    "balises vides": lambda: _un_document(b"<>" * 24_000_000),
    "en-tetes": lambda: _un_zip(("a.eml", b"Content-Type: text/plain\n" + b"X: (a)\n" * 4_000_000)),
    "lignes": lambda: _un_zip(("a.eml", b"Content-Type: text/plain\n\n" + b"a\n" * 30_000_000)),
    "codes octaux": lambda: ("a.pdf", _pdf([zlib.compress(b"(" + b"\\101" * 15_000_000 + b")Tj", 9)], []), "application/pdf"),
    "entites rares": lambda: _un_document(b"<" + b"".join(b"&%07d" % rang + b"q" * 25 for rang in range(1_800_000))),
    "en-tetes de parties": lambda: _un_zip(*[(f"{rang}.eml", b"Content-Type: multipart/mixed; boundary=x\n\n--x\n" + b"X:\n" * 995_000) for rang in range(20)]),
    "mots encodes": lambda: _un_zip(("a.eml", b"Content-Type: text/plain\nX: " + b"=?u8?q?a?=" * 5_500_000 + b"\n\na")),
    "membres vides": lambda: _un_zip(*[(str(rang), gzip.compress(b"") * 2000) for rang in range(1500)]),
}


@pytest.mark.parametrize("cas", COUTEUX)
def test_petites_pieces_demesurees_bornees(cas):
    piece = COUTEUX[cas]()
    assert len(piece[1]) < 8_000_000
    depart = time.process_time()
    assert _lecteur().screen(piece, 1)[1] == privacy.UNVERIFIABLE
    assert time.process_time() - depart < 12


def test_gros_tableurs_ordinaires_transmis():
    ligne = b"<row>" + b'<c r="A1" s="1"><v>%d</v></c>' * 12 + b"</row>"
    lecteur, budget = _lecteur(), privacy.message_budget()
    for rang in range(3):
        feuille = b"<sheetData>" + b"".join(ligne % tuple(range(debut, debut + 12)) for debut in range(rang, 750_000, 10)) + b"</sheetData>"
        assert lecteur.screen(("a.xlsx", _archive(("xl/worksheets/sheet1.xml", feuille)), "application/octet-stream"), rang, budget)[1] is None


def test_en_tete_geant_refuse_avant_lecture(monkeypatch):
    lus = []
    monkeypatch.setattr(privacy, "message_from_bytes", lambda *arguments, **options: lus.append(1))
    assert _lecteur().assess(b"Content-Type: text/plain\r\nX: " + b"=?u8?q?a?=" * 200_000 + b"\r\n\r\na") == privacy.UNVERIFIABLE
    assert lus == []


def test_texte_de_courriel_ordinaire_avec_beaucoup_de_lignes():
    courriel = b"Content-Type: text/plain\r\n\r\n" + b"Bonjour a tous\r\n" * 700_000
    assert _lecteur().assess(courriel) is None


def test_message_recu_aux_en_tetes_demesures_refuse():
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(b"Subject: a\r\n" + b"X:\r\n" * 20_000 + b"\r\nBonjour")
    assert mime_service.parse_message(b"Subject: a\r\n" + b"X: b\r\n" * 5_000 + b"\r\nBonjour").text.strip() == "Bonjour"


def test_message_recu_avec_beaucoup_de_destinataires_lu():
    copies = b",\r\n ".join(b"personne%d@example.org" % rang for rang in range(15_000))
    assert mime_service.parse_message(b"Subject: a\r\nCc: " + copies + b"\r\n\r\nBonjour").text.strip() == "Bonjour"


def test_entite_demesuree_lue_sans_relecture():
    zeros = b"<p>&#" + b"0" * 60_000_000
    depart = time.process_time()
    assert _lecteur()._found_markup_bytes(zeros + b"99;" + ADRESSE[1:].encode())
    assert not _lecteur()._found_markup_bytes(zeros)
    assert time.process_time() - depart < 6


def test_entree_abimee_retiree_sans_erreur():
    document = bytearray(_archive(("word/document.xml", b"<w>" + bytes(range(256)) * 12 + b"</w>"), compression=zipfile.ZIP_LZMA))
    debut = document.find(b"document.xml") + 21
    document[debut:debut + 400] = b"\xff" * 400
    assert _lecteur().screen(("a.docx", bytes(document), "application/octet-stream"), 1) == (None, privacy.UNVERIFIABLE)


def test_corps_du_message_lu_meme_apres_des_pieces_couteuses():
    lecteur = _lecteur()
    lecteur._work = 0
    assert lecteur.screen(("a.html", b"<p>Bonjour</p>", "text/html"), 1)[1] == privacy.UNVERIFIABLE
    assert lecteur.screen(("a.txt", b"Bonjour", "text/plain"), 1)[1] is None
    assert lecteur.html("<p>Bonjour &amp; merci</p>") == ("<p>Bonjour &amp; merci</p>", "")


def test_annuaire_annonce_ailleurs_refuse_avant_lecture():
    annuaire = bytearray(_annuaire(300_000))
    annuaire[-6:-2] = privacy.ZIP_END_MAGIC
    assert privacy._directory_entries(bytes(annuaire)) == 300_000
    assert _lecteur().assess(bytes(annuaire)) == privacy.UNVERIFIABLE


def test_annuaire_d_archive_demesure_refuse_avant_lecture(monkeypatch):
    ouvertes = []
    ouvrir = zipfile.ZipFile
    monkeypatch.setattr(privacy.zipfile, "ZipFile", lambda *arguments, **options: (ouvertes.append(1), ouvrir(*arguments, **options))[1])
    assert _lecteur().assess(_annuaire(300_000)) == privacy.UNVERIFIABLE
    assert _lecteur().screen(("a.docx", _annuaire(300_000), "application/octet-stream"), 1)[1] == privacy.UNVERIFIABLE
    assert ouvertes == []


def test_archives_imbriquees_sans_compression_non_confondues():
    document = _archive(*[(f"partie{rang}.xml", b"<a/>") for rang in range(30)])
    assert _lecteur().assess(_archive(*[(f"{rang}.docx", document) for rang in range(80)], compression=zipfile.ZIP_STORED)) is None


def test_decodage_en_echec_compte():
    budget = [10_000_000]
    assert privacy._text_decoded(b"ABCDE" * 1000 + b"~~~~~", budget) == []
    assert budget[0] < 10_000_000
    budget = [10_000_000]
    assert privacy._text_decoded("é".encode() * 1000, budget) == []
    assert budget[0] == 10_000_000


@pytest.mark.parametrize("longueur", range(28, 38))
@pytest.mark.parametrize("nom", ["a.html", "a.docx"])
def test_texte_apres_une_esperluette_en_fin_de_tranche(longueur, nom):
    reste = ("a=1" + "z" * 40)[: longueur - len(ADRESSE)] + ADRESSE
    texte = "<p>" + ("x" * (privacy.MARKUP_WINDOW - longueur - 1) + "&" + reste).replace("camille", "cam<b></b>ille") + " fin"
    contenu = _archive(("word/document.xml", texte)) if nom == "a.docx" else texte.encode()
    assert _lecteur().screen((nom, contenu, "application/octet-stream"), 1)[1] == privacy.REVEALS
    assert _lecteur().html(texte)[0] == ""


def _hausse_de_memoire(piece):
    tracemalloc.start()
    try:
        _lecteur().assess(piece, privacy.message_budget())
        return tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()


@pytest.mark.parametrize("motif", [b"=\\nAB", b"=<br  >AB", b"= \nAB"])
def test_petits_morceaux_encodes_sans_memoire_demesuree(motif):
    contenu = b"A" * 16 + motif * (10 * 1024 * 1024 // len(motif))
    assert _hausse_de_memoire(_archive(("a", contenu))) < 8 * len(contenu)


@pytest.mark.parametrize("coupure", ["\\n", "\\r\\n", "\r\n", "<br>", "<BR />", "<bR\t/>\n> ", "=\n"])
def test_adresse_encodee_coupee_par_des_separateurs(coupure):
    encodee = base64.b64encode(("bonjour " + ADRESSE + " merci").encode()).decode()
    suite = encodee if "=" in coupure else coupure.join(encodee[rang:rang + 16] for rang in range(0, len(encodee), 16))
    assert _lecteur().assess(f"debut AAAAAAAAAAAAAAAA{coupure}{suite} fin".encode()) == privacy.REVEALS


def test_messages_joints_a_tres_nombreuses_parties_refuses():
    message = b"Content-Type: multipart/mixed; boundary=z\n\n" + b"--z\n\nx\n" * 1900 + b"--z--\n"
    depart = time.process_time()
    assert _lecteur().assess(_archive(*[(str(rang), message) for rang in range(560)]), privacy.message_budget()) == privacy.UNVERIFIABLE
    assert time.process_time() - depart < 25
    assert _lecteur().assess(message, privacy.message_budget()) is None


@pytest.mark.parametrize("etiquette", ["+", "+x", "%2b" + "x" * 64, "+a+b", "+" + "x" * 64])
@pytest.mark.parametrize("arobase", privacy.AT_FORMS)
def test_adresse_etiquetee_trouvee_meme_a_cheval(etiquette, arobase, monkeypatch):
    texte = "bonjour a" + etiquette + arobase + "ex.fr merci"
    for tranche in (1, 13, privacy.TAG_WINDOW):
        monkeypatch.setattr(privacy, "TAG_WINDOW", tranche)
        assert privacy._TaggedAddress(["a@ex.fr"], False).found(texte)
        assert privacy._TaggedAddress(["a@ex.fr"], True).found(texte.encode())
        assert not privacy._TaggedAddress(["c@ex.fr"], False).found(texte)


def test_adresse_etiquetee_trop_longue_ou_coupee_ignoree():
    for texte in ("a+" + "x" * 65 + "@ex.fr", "a+x y@ex.fr", "a+x@ex.f", ""):
        assert not privacy._TaggedAddress(["a@ex.fr"], False).found(texte)


def test_etiquettes_repetees_lues_en_temps_borne():
    lecteur = privacy.Scrubber({"a@ex.fr": "alias@alias.veilix-tests.fr"})
    depart = time.process_time()
    lecteur.assess(_archive(("a", b"a+" * (20 * 1024 * 1024))), privacy.message_budget())
    assert time.process_time() - depart < 8


def _message_imbrique(niveaux, lignes):
    brut = b"Content-Type: multipart/mixed; boundary=b0\n\n"
    for rang in range(1, niveaux):
        brut += b"--b%d\nContent-Type: multipart/mixed; boundary=b%d\n\n" % (rang - 1, rang)
    return brut + b"--b%d\n\n" % (niveaux - 1) + b"-\n" * lignes


PARTIE = b"--z\nContent-Type: text/plain; charset=x\nContent-Transfer-Encoding: base64\nContent-ID: <a@b>\nX:a\n\nYQ==\n"


@pytest.mark.parametrize("fabrique", [
    lambda: _un_zip(*[(f"{rang}.eml", _message_imbrique(300, 22_000)) for rang in range(60)]),
    lambda: _un_zip(*[(f"{rang}.eml", b"Content-Type: multipart/mixed; boundary=z\n\n" + PARTIE * 280) for rang in range(200)]),
    lambda: _un_zip(*[(str(lot), _archive(*[(str(rang), b"Content-Type: a\n\nx") for rang in range(2000)])) for lot in range(100)]),
], ids=["messages imbriques", "parties a en-tetes", "messages minuscules"])
def test_petits_messages_couteux_refuses_en_temps_borne(fabrique):
    piece = fabrique()
    depart = time.process_time()
    assert _lecteur().screen(piece, 1)[1] == privacy.UNVERIFIABLE
    assert time.process_time() - depart < 25


def _correctif(rang):
    lignes = b"".join(b"diff --git a/f%d b/f%d\r\n--- a/f%d\r\n+++ b/f%d\r\n--x;\r\n+y;\r\n" % (n, n, n, n) for n in range(150))
    return b"From: a@b.org\r\nSubject: message %d\r\nContent-Type: text/plain\r\n\r\n" % rang + lignes


def _courriel(rang):
    partie = b"--=_a\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nBonjour %d\r\n\r\n-- \r\nSignature\r\n" % rang
    return b'From: a@b.org\r\nSubject: m\r\nContent-Type: multipart/mixed; boundary="=_a"\r\n\r\n' + partie * 6 + b"--=_a--\r\n"


@pytest.mark.parametrize("message, nombre", [(_correctif, 300), (_courriel, 1000)], ids=["correctifs", "courriels en plusieurs parties"])
def test_archives_ordinaires_de_messages_acceptees(message, nombre):
    piece = _un_zip(*[(f"{rang}.eml", message(rang)) for rang in range(nombre)])
    assert _lecteur().screen(piece, 1)[1] is None


@pytest.mark.parametrize("parametre", [b"boundary=", b"boundary*=us-ascii''", b"boundary*0=", b"boundary (c)=", b"boundary\n ="])
def test_imbrication_reconnue_quelle_que_soit_l_ecriture(parametre):
    brut = _message_imbrique(300, 100_000).replace(b"boundary=", parametre)
    depart = time.process_time()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(brut)
    assert time.process_time() - depart < 1


@pytest.mark.parametrize("texte, attendu", [
    (b"a+" * 5_000_000 + b" fin", b"a+" * 5_000_000 + b" fin"),
    (b"voir A+tag@Ex.fr et a@ex.fr", b"voir z@z.fr et z@z.fr"),
    (b"voir a%2Btag%40ex.fr", b"voir z@z.fr"),
    (b"voir A@EX.FR", b"voir z@z.fr"),
], ids=["repetitions", "etiquette", "etiquette encodee", "sans etiquette"])
def test_remplacement_dans_un_fichier_texte(texte, attendu):
    lecteur = privacy.Scrubber({"a@ex.fr": "z@z.fr"})
    depart = time.process_time()
    assert lecteur.content(texte) == attendu
    assert time.process_time() - depart < 2


@pytest.mark.parametrize("entete", [
    b"multipart/mixed =?us-ascii?q?=3B_bou?= =?us-ascii?q?ndary=3Db%d?=",
    b"=?us-ascii?q?multipart/mixed?= ; boundary=b%d",
], ids=["frontiere encodee", "type encode"])
def test_imbrication_encodee_refusee_en_temps_borne(entete):
    brut = b"Content-Type: " + entete % 0 + b"\n\n"
    for rang in range(1, 250):
        brut += b"--b%d\nContent-Type: " % (rang - 1) + entete % rang + b"\n\n"
    brut += b"--b249\n\n" + b"-\n" * 100_000
    depart = time.process_time()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(brut)
    assert time.process_time() - depart < 1


@pytest.mark.parametrize("entete", [b"message/delivery-status", b"=?us-ascii?q?message/delivery-status?="])
def test_avis_de_remise_demesure_refuse_en_temps_borne(entete):
    depart = time.process_time()
    with pytest.raises(mime_service.Unparseable):
        mime_service.parse_message(b"Content-Type: " + entete + b"\n\n" + b"X:\n\n" * 500_000)
    assert time.process_time() - depart < 1


def test_avis_de_remise_ordinaire_lu():
    avis = b"Reporting-MTA: dns; mx.example.org\n\n" + b"Final-Recipient: rfc822; a@b.org\nAction: failed\nStatus: 5.1.1\n\n" * 50
    lu = mime_service.parse_message(b"Content-Type: multipart/report; boundary=z\n\n--z\n\nEchec\n--z\nContent-Type: message/delivery-status\n\n" + avis + b"--z--\n")
    assert lu.text.strip() == "Echec"


def test_nombreuses_pieces_aux_noms_accentues_lues():
    ligne = b"QUFB" * 19 + b"\n"
    partie = b'--z\nContent-Type: application/octet-stream; name="=?utf-8?q?r=C3=A9sum=C3=A9?="\nContent-Transfer-Encoding: base64\n\n' + ligne * 30_000
    lu = mime_service.parse_message(b"Content-Type: multipart/mixed; boundary=z\n\n" + partie * 20 + b"--z--\n")
    assert len(lu.attachments) == 20


@pytest.mark.parametrize("fabrique", [
    lambda: _un_zip(*[(f"{rang}.eml", b"Content-Type: multipart/mixed; boundary=z\n\n" + (b"--z\nContent-Transfer-Encoding: base64 " + b"; " * 1950 + b"\n\nx\n") * 7) for rang in range(60)]),
    lambda: _un_zip(*[(f"{rang}.eml", b"Content-Type: multipart/mixed; boundary=z\n\n" + (b"--z\nContent-Type: text/plain" + b"." * 3900 + b"\n\nx\n") * 7) for rang in range(60)]),
    lambda: _un_zip(*[(f"{rang}.eml", b"Content-Type: message/delivery-status\n\n" + b"X:\n\n" * 900) for rang in range(1000)]),
], ids=["encodages demesures", "types demesures", "avis de remise"])
def test_entetes_couteux_refuses_en_temps_borne(fabrique):
    piece = fabrique()
    depart = time.process_time()
    assert _lecteur().screen(piece, 1)[1] == privacy.UNVERIFIABLE
    assert time.process_time() - depart < 20


def test_classeurs_de_longues_references_acceptes():
    lecteur, budget = _lecteur(), privacy.message_budget()
    for rang in range(2):
        lignes = b"".join(b"<si><t>REF-2026-%014d</t></si>" % (rang * 10**8 + numero) for numero in range(1_200_000))
        assert lecteur.screen((f"{rang}.xlsx", _archive(("xl/sharedStrings.xml", b"<sst>" + lignes + b"</sst>")), "application/octet-stream"), rang + 1, budget)[1] is None


def test_suite_de_sous_adresses_devant_une_vraie_adresse_bornee():
    lecteur = privacy.Scrubber({"a@ex.fr": "alias@alias.veilix-tests.fr"})
    piege = _archive(("word/document.xml", b"&lt;" + b"a+" * (30 * 1024 * 1024) + b"b+@ex.fr"))
    debut = time.process_time()
    assert lecteur.screen(("piege.docx", piege, "application/octet-stream"), 1)[1] == privacy.UNVERIFIABLE
    assert time.process_time() - debut < 6


@pytest.mark.parametrize("ecriture", [b"camille.titulaire+boutique@example.com", b"CAMILLE.TITULAIRE%2Bboutique%40example.com"])
def test_document_rempli_de_sous_adresses_remplace(ecriture):
    corps = b"<w:t>" + (b"contact : " + ecriture + b" ") * 50_000 + b"</w:t>"
    piece, verdict = _lecteur().screen(("liste.docx", _archive(("word/document.xml", corps)), "application/octet-stream"), 1)
    assert verdict is None
    with zipfile.ZipFile(io.BytesIO(piece[1])) as contenu:
        ecrit = contenu.read("word/document.xml")
    assert ecrit.count(b"alias@alias.veilix-tests.fr") == 50_000 and b"example.com" not in ecrit


def _image(textes):
    def bloc(genre, donnees):
        return struct.pack(">I", len(donnees)) + genre + donnees + struct.pack(">I", zlib.crc32(genre + donnees))

    entete = bloc(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 0, 0, 0, 0))
    return b"\x89PNG\r\n\x1a\n" + entete + bloc(b"zTXt", b"k\x00\x00" + zlib.compress(b"legende")) * textes + bloc(b"IDAT", zlib.compress(b"\x00\x00")) + bloc(b"IEND", b"")


def test_image_aux_textes_innombrables_bornee():
    assert _lecteur().screen(("photo.png", _image(2_000), "image/png"), 1)[1] is None
    debut = time.process_time()
    assert _lecteur().screen(("piege.png", _image(600_000), "image/png"), 1)[1] == privacy.UNVERIFIABLE
    assert time.process_time() - debut < 12
