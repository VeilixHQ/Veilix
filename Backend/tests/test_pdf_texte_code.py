import random
import time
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
