import base64
import random
import time
import tracemalloc
import zlib

import pytest

from app.services import pdf_text, privacy
from app.services.privacy import REVEALS, UNVERIFIABLE, Scrubber

ADRESSE = "prenom.nom@example.com"


def _hexa(valeur: bytes) -> bytes:
    return b"<" + valeur.hex().encode() + b">"


def _table(texte: str, largeur: int, plages: bool = False) -> tuple[dict, bytes]:
    codes = {lettre: rang for rang, lettre in enumerate(dict.fromkeys(texte), start=1)}
    lignes = []
    for lettre, code in codes.items():
        source = _hexa(code.to_bytes(largeur))
        cible = _hexa(lettre.encode("utf-16-be"))
        lignes.append(source + b" " + source + b" " + cible if plages else source + b" " + cible)
    genre = b"range" if plages else b"char"
    corps = b"/CIDInit /ProcSet findresource begin begincmap 1 begincodespacerange " + _hexa(b"\x00" * largeur) + b" " + _hexa(b"\xff" * largeur)
    corps += b" endcodespacerange " + str(len(lignes)).encode() + b" beginbf" + genre + b"\n" + b"\n".join(lignes) + b"\nendbf" + genre + b" endcmap"
    return codes, corps


def _pdf(*flux: bytes) -> bytes:
    corps = b"%PDF-1.7\n"
    for numero, contenu in enumerate(flux, start=1):
        serre = zlib.compress(contenu)
        corps += b"%d 0 obj <</Filter/FlateDecode/Length %d>> stream\n" % (numero, len(serre)) + serre + b"\nendstream endobj\n"
    return corps + b"%%EOF"


def _verdict(contenu: bytes) -> str | None:
    return Scrubber({ADRESSE: "alias@alias.veilix.fr"}).assess(contenu)


def _morceaux(codes: dict, texte: str, largeur: int, taille: int) -> list[bytes]:
    brut = [codes[lettre].to_bytes(largeur) for lettre in texte]
    return [b"".join(brut[debut:debut + taille]) for debut in range(0, len(brut), taille)]


@pytest.mark.parametrize("largeur", [1, 2])
@pytest.mark.parametrize("plages", [False, True])
@pytest.mark.parametrize("taille", [1, 5, 100])
def test_adresse_ecrite_en_numeros_de_glyphes_reperee(largeur, plages, taille):
    codes, table = _table("Contact : " + ADRESSE, largeur, plages)
    morceaux = [_hexa(m) for m in _morceaux(codes, "Contact : " + ADRESSE, largeur, taille)]
    tableau = b"BT /F1 12 Tf [" + b" -12 ".join(morceaux) + b"] TJ ET"
    separes = b"BT /F1 12 Tf " + b" Tj 3 0 Td ".join(morceaux) + b" Tj ET"
    for page in (tableau, separes):
        assert _verdict(_pdf(page, table)) == REVEALS
        assert _verdict(_pdf(table, page)) == REVEALS


def test_ligature_et_majuscules_reperees():
    adresse = "fiona@example.com"
    codes, table = _table("ONA@EXMPLC", 2)
    table = table.replace(b"endbfchar", b"<0063> <00660069>\nendbfchar").replace(b" beginbfchar", b" beginbfchar", 1)
    page = b"BT <0063" + b"".join(codes[lettre].to_bytes(2).hex().encode() for lettre in "ONA@EXAMPLE")
    table = table.replace(b"endbfchar", b"<0064> <002e>\nendbfchar")
    page += b"0064" + b"".join(codes[lettre].to_bytes(2).hex().encode() for lettre in "COM") + b"> Tj ET"
    assert Scrubber({adresse: "a@b.fr"}).assess(_pdf(page, table)) == REVEALS


def test_pdf_sans_l_adresse_conserve():
    texte = "Contact : quelqu.un@example.org"
    codes, table = _table(texte, 2)
    page = b"BT [" + _hexa(b"".join(_morceaux(codes, texte, 2, 100))) + b"] TJ ET"
    assert _verdict(_pdf(page, table)) is None


@pytest.mark.parametrize("ecrite", [
    b"(prenom.nom\\100example.com) Tj",
    b"<</Author (" + b"".join(b"\\%03o" % octet for octet in b"\xfe\xff" + ADRESSE.encode("utf-16-be")) + b")>>",
])
def test_adresse_en_echappements_octaux_reperee(ecrite):
    assert _verdict(b"%PDF-1.4\n1 0 obj " + ecrite + b" endobj\n%%EOF") == REVEALS
    assert _verdict(_pdf(ecrite)) == REVEALS


@pytest.mark.parametrize("table", [
    b"begincmap beginbfrange " + b"<0000> <ffff> <0041>\n" * 200_000 + b"endbfrange",
    b"begincmap beginbfchar " + b"<0001> <0041>\n" * 1_200_000 + b"endbfchar",
])
def test_table_demesuree_traitee_en_temps_borne(table):
    debut = time.perf_counter()
    assert _verdict(_pdf(table, b"(a) Tj")) == UNVERIFIABLE
    assert time.perf_counter() - debut < 8


def test_nombreuses_polices_et_long_texte_en_temps_borne(monkeypatch):
    tables = [_table(ADRESSE[rang % 5:] + chr(200 + rang), 2)[1] for rang in range(40)]
    page = b"BT (" + b"ab" * 500_000 + b") Tj ET"
    debut = time.perf_counter()
    assert _verdict(_pdf(page, *tables)) is None
    assert time.perf_counter() - debut < 8
    monkeypatch.setattr(privacy, "MAX_INSPECTED_BYTES", 20_000_000)
    assert _verdict(_pdf(page, *tables)) == UNVERIFIABLE


def test_parentheses_hostiles_en_temps_borne():
    for motif in (b"(", b"(a", b"(a(b)", b"\\(", b"<", b"(a(b"):
        debut = time.perf_counter()
        pdf_text.shown_codes(motif * 400_000 + b") Tj", privacy._pdf_literal)
        assert time.perf_counter() - debut < 5, motif


OUVERTURES = [b"(", b"\\(", b"(a", b"(\\(", b"((a", b"[", b"[(", b"<", b"<<", b"<00", b"begincodespacerange", b"beginbfchar", b"beginbfrange", b"beginbfrange <00> <01>", b"beginbfrange<00><01>[", b"stream\n", b"] ", b"\\"]


@pytest.mark.parametrize("motif", OUVERTURES)
@pytest.mark.parametrize("entoure", [False, True])
def test_blocs_jamais_fermes_lus_en_temps_lineaire(motif, entoure):
    corps = b"begincmap " + motif * (2_000_000 // len(motif)) + (b"((" if entoure else b"") + b" Tj"
    debut = time.perf_counter()
    for contenu in (_pdf(corps), b"%PDF-1.4\n" + corps):
        _verdict(contenu)
    assert time.perf_counter() - debut < 6, motif


@pytest.mark.parametrize("motif", [b"(", b"[(", b"<00>", b"[<00>]", b"(a)Tj "])
def test_petit_pdf_tres_compresse_ecarte_aussitot(motif):
    piece = _pdf(motif * (60_000_000 // len(motif)) + b" Tj")
    assert len(piece) < 400_000
    nettoyeur, budget = Scrubber({ADRESSE: "alias@alias.veilix.fr"}), privacy.message_budget()
    debut = time.perf_counter()
    assert [nettoyeur.assess(piece, budget) for _ in range(5)] == [UNVERIFIABLE] * 5
    assert time.perf_counter() - debut < 4


def test_long_document_a_crenage_reste_verifiable():
    texte = ("Compte rendu de la réunion, page suivante. " * 24_000)[:1_000_000]
    codes, table = _table(texte + ADRESSE, 2)
    page = b"BT [" + b" -12 ".join(_hexa(m) for m in _morceaux(codes, texte, 2, 3)) + b"] TJ ET"
    fin = b"BT " + _hexa(b"".join(_morceaux(codes, ADRESSE, 2, 100))) + b" Tj ET"
    debut = time.perf_counter()
    assert _verdict(_pdf(page, table, *[_table("abc" + chr(300 + n), 2)[1] for n in range(9)])) is None
    assert _verdict(_pdf(page, fin, table)) == REVEALS
    assert time.perf_counter() - debut < 12


@pytest.mark.parametrize("motif", [b"(" + b"a" * 30 + b") ", b"(ab cd ef gh ij kl mn op qr st uv w) ", b"[<0001>-3<0002>] TJ aaaa bbbb cccc "])
def test_pire_message_accepte_borne_en_temps(motif):
    piece = _pdf(motif * (24_000_000 // len(motif)) + b" Tj")
    nettoyeur, budget = Scrubber({ADRESSE: "alias@alias.veilix.fr"}), privacy.message_budget()
    debut = time.perf_counter()
    for _ in range(8):
        nettoyeur.assess(piece, budget)
    assert time.perf_counter() - debut < 30


def test_images_et_octets_quelconques_n_empechent_jamais_l_inspection():
    hasard = random.Random(8)
    for taille in (1_000, 100_000, 300_000):
        for _ in range(12):
            contenu = b"%PDF-1.4\n1 0 obj <</Subtype/Image/Filter/DCTDecode>> stream\n" + hasard.randbytes(taille) + b"\nendstream endobj\n%%EOF"
            assert _verdict(contenu) is None
    assert _verdict(b"%PDF-1.4 (a\\8b\\9c\\18) Tj [(\\8)] TJ") is None


def test_une_erreur_imprevue_ecarte_la_piece_sans_bloquer_la_reponse(monkeypatch, caplog):
    monkeypatch.setattr(Scrubber, "_inspect_pdf", lambda *_: (_ for _ in ()).throw(ValueError("secret")))
    with caplog.at_level("ERROR"):
        assert _verdict(b"%PDF-1.4 rien") == UNVERIFIABLE
    assert "ValueError" in caplog.text and "secret" not in caplog.text


def test_le_cout_du_decodage_est_partage_par_tout_le_message():
    tables = [_table(ADRESSE[rang % 5:] + chr(200 + rang), 2)[1] for rang in range(30)]
    piece = _pdf(b"BT (" + b"ab" * 500_000 + b") Tj ET", *tables)
    nettoyeur, budget = Scrubber({ADRESSE: "alias@alias.veilix.fr"}), privacy.message_budget()
    debut = time.perf_counter()
    verdicts = [nettoyeur.assess(piece, budget) for _ in range(20)]
    assert time.perf_counter() - debut < 12
    assert verdicts[0] is None and verdicts[-1] == UNVERIFIABLE


def _pic_memoire(piece: bytes):
    tracemalloc.start()
    try:
        return _verdict(piece), tracemalloc.get_traced_memory()[1] / 1_000_000
    finally:
        tracemalloc.stop()


def _cmap(corps: bytes) -> bytes:
    return b"begincmap 1 begincodespacerange <0000> <ffff> endcodespacerange " + corps


PLAGE = b"beginbfrange <0000> <ffff> <%s> endbfrange"
MEMOIRE = {
    "cible longue": [_cmap(PLAGE % (b"0041" * 2_000))],
    "cible tres longue": [_cmap(PLAGE % (b"0041" * 200_000))],
    "cible permise": [_cmap(PLAGE % (b"0041" * 250))],
    "cible en liste": [_cmap(b"beginbfrange <0000> <ffff> [" + (b"<" + b"0041" * 2_000 + b">") * 3_000 + b"] endbfrange")],
    "cible de caractere": [_cmap(b"beginbfchar " + b"".join(b"<%04x><" % n + b"0041" * 2_000 + b">" for n in range(3_000)) + b" endbfchar")],
    "nombreuses tables": [_cmap(PLAGE % (b"%04x" % n)) for n in range(65, 465)],
    "chaines nombreuses": [b"(aaaa) " * 1_700_000 + b" Tj"],
    "chaines hexadecimales": [b"<00>" * 1_900_000 + b" Tj"],
    "sortie longue": [_cmap(PLAGE % (b"0041" * 100)), b"BT (" + b"ab" * 5_000_000 + b") Tj ET"],
    "forme normalisee": [_cmap(b"beginbfrange <0000> <0001> <fdfa> endbfrange beginbfchar <6162> <" + b"fdfa" * 200 + b"> endbfchar"), b"BT (" + b"ab" * 5_000_000 + b") Tj ET"],
}


@pytest.mark.parametrize("cas", MEMOIRE)
def test_table_hostile_bornee_en_memoire(cas):
    piece = _pdf(*MEMOIRE[cas])
    assert len(piece) < 100_000
    debut = time.perf_counter()
    assert _verdict(piece) in (None, UNVERIFIABLE)
    assert time.perf_counter() - debut < 10
    verdict, pic = _pic_memoire(piece)
    assert verdict in (None, UNVERIFIABLE)
    assert pic < 150, (cas, pic)


def test_adresse_trouvee_a_la_jonction_de_deux_passages():
    from app.services import pdf_text

    _, table = _table(ADRESSE + "x", 2)
    [(largeur, codes)] = pdf_text.parse_cmap(table, [10**9], [10**6])
    inverse = {texte: code for code, texte in codes.items()}
    
    def coder(texte):
        return b"".join(inverse[lettre].to_bytes(2) for lettre in texte)

    for avant in range(pdf_text.PASSAGE_CHARACTERS - 60, pdf_text.PASSAGE_CHARACTERS + 10, 7):
        contenu = coder("x") * avant + coder(ADRESSE) + coder("x") * 3_000
        assert any(ADRESSE in texte for texte in pdf_text.readable([contenu], [(largeur, codes)], [10**9])), avant
    unite = coder("x") * 3 + coder(ADRESSE)
    for longueur in (1, len(ADRESSE) + 3, 5_000):
        contenu = (unite * (longueur // (len(ADRESSE) + 3) + 1))
        assert ADRESSE in next(iter(pdf_text.readable([contenu], [(largeur, codes)], [10**9])))


def test_la_meme_table_repetee_ne_compte_qu_une_fois():
    codes, table = _table(ADRESSE, 2)
    table += b" beginbfrange <1000> <1fff> <4e00> endbfrange"
    page = b"BT " + _hexa(b"".join(_morceaux(codes, ADRESSE, 2, 100))) + b" Tj ET"
    assert _verdict(_pdf(*[table] * 200, page)) == REVEALS


def test_courriel_joint_aux_parties_innombrables_ecarte_aussitot():
    entete = b"Content-Type: multipart/mixed; boundary=x\n\n"
    partie = b"--x\nContent-Type: text/plain\n\n%s\n"
    debut = time.perf_counter()
    verdict, pic = _pic_memoire(entete + partie % b"a" * 200_000)
    assert verdict == UNVERIFIABLE and pic < 60
    assert _verdict(entete + partie % b"a" * 5_000) == UNVERIFIABLE
    assert time.perf_counter() - debut < 10
    assert _verdict(entete + partie % b"a" * 500 + b"--x--") is None
    assert _verdict(entete + partie % b"a" * 500 + partie % ADRESSE.encode() + b"--x--") == REVEALS


def test_courriels_emboites_aux_lignes_innombrables_ecartes_aussitot():
    emboites = b"".join(b"Content-Type: multipart/mixed; boundary=b%d\n\n--b%d\n" % (n, n) for n in range(300))
    debut = time.perf_counter()
    assert _verdict(emboites + b"\nb\n" * 3_000_000) == UNVERIFIABLE
    assert time.perf_counter() - debut < 5


@pytest.mark.parametrize("motif", [b'"a', b"a ", b"a@b.fr, ", b"(", b"=?utf-8?q?a?= ", b"=?", b"=?utf-8?q?", b"\n ", b"?= "])
def test_en_tete_geant_d_un_courriel_joint_lu_en_temps_lineaire(motif):
    debut = time.perf_counter()
    _verdict(b"Content-Type: text/plain\nTo: " + motif * (4_000_000 // len(motif)) + b"\n\na")
    assert time.perf_counter() - debut < 5


@pytest.mark.parametrize("ecrit", [
    b"=?utf-8?q?prenom=2Enom?= <x>",
    b"=?UTF-8?B?" + base64.b64encode(ADRESSE.encode()) + b"?=",
    b"=?utf-8?q?" + ADRESSE.encode()[:6] + b"?=\n =?utf-8*fr?q?" + ADRESSE.encode()[6:].replace(b"@", b"=40") + b"?=",
    b"=?iso-8859-1?Q?" + ADRESSE.encode().replace(b"@", b"=40") + b"?=",
])
def test_adresse_encodee_dans_un_en_tete_de_courriel_joint(ecrit):
    attendu = None if b"<x>" in ecrit else REVEALS
    assert _verdict(b"Content-Type: text/plain\nX-Autre: " + ecrit + b"\n\na") == attendu


def test_deux_grosses_inspections_au_plus_en_meme_temps(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor

    en_cours, maximum = [], []

    def inspecter(*_):
        en_cours.append(1)
        maximum.append(len(en_cours))
        time.sleep(0.05)
        en_cours.pop()
        raise ValueError()

    monkeypatch.setattr(Scrubber, "_inspect", inspecter)
    with ThreadPoolExecutor(8) as executeur:
        assert set(executeur.map(_verdict, [b"a" * (privacy.LIGHT_INSPECTED_BYTES + 1)] * 12)) == {UNVERIFIABLE}
    assert max(maximum) == 2
