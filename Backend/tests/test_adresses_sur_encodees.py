import io
import time
import tracemalloc
import zipfile
from urllib.parse import quote, unquote

import pytest

from app.services import privacy
from tests.outils_stalwart import ADRESSE_REELLE, RESULTATS_OK, livraison, livrer, message_brut
from tests.test_stalwart import alias, client_stalwart, smtp, stalwart, transferer

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

ALIAS = "a1b2c3d4e5f6@alias.veilix-tests.fr"
RESULTATS_DU_TITULAIRE = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
PASSERELLE = "https://urldefense.proofpoint.com/v2/url?u=https-3A__boutique.test_-3Fd-3Dalice-2540example.com&d=x"


def _lien(niveaux: int) -> str:
    lien = ADRESSE_REELLE
    for niveau in range(niveaux):
        lien = f"https://passerelle-{niveau}.test/?u={quote(lien, safe='')}"
    return lien


def _nettoyeur() -> privacy.Scrubber:
    return privacy.Scrubber({ADRESSE_REELLE: ALIAS})


def _decode(valeur: str) -> str:
    for _ in range(10):
        valeur = unquote(valeur)
    return valeur.replace("\u200b", "").lower()


def _zip(contenu: bytes) -> bytes:
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("note.txt", contenu)
    return tampon.getvalue()


@pytest.mark.parametrize("niveaux", [1, 2, 3, 5, 9, 14])
def test_lien_encode_plusieurs_fois_ne_revele_pas_l_adresse(niveaux):
    texte = _nettoyeur().text(f"Bonjour, voir {_lien(niveaux)} merci")
    assert ADRESSE_REELLE not in _decode(texte)
    assert texte.startswith("Bonjour, voir ") and texte.endswith(" merci")


@pytest.mark.parametrize("niveaux", [1, 2, 3])
def test_lien_html_encode_plusieurs_fois_ne_revele_pas_l_adresse(niveaux):
    html, texte = _nettoyeur().html(f'<p>Bonjour <a href="{_lien(niveaux)}">lien</a></p>')
    assert ADRESSE_REELLE not in _decode(html) and ADRESSE_REELLE not in _decode(texte)
    assert "Bonjour" in html + texte


@pytest.mark.parametrize("invisible", ["\u200b", "\u2061", "\u034f", "\u180e", "\u202a", "\u2066"])
def test_adresse_coupee_par_un_caractere_invisible_remplacee(invisible):
    texte = _nettoyeur().text(f"Écrivez à ali{invisible}ce@exam{invisible}ple.com demain")
    assert texte == f"Écrivez à {ALIAS} demain"


def test_lien_reecrit_par_une_passerelle_ne_revele_pas_l_adresse():
    assert _nettoyeur().text(f"Voir {PASSERELLE} ici") == f"Voir {privacy.REMOVED_LINK} ici"
    html, texte = _nettoyeur().html(f'<a href="{PASSERELLE}">lien</a>')
    assert "alice-2540" not in html + texte


@pytest.mark.parametrize("texte", [
    "Remise de 20 % et 100%25 garantie",
    "https://boutique.test/?q=caf%25C3%25A9&retour=https%253A%252F%252Fautre.test",
    "https://urldefense.proofpoint.com/v2/url?u=https-3A__boutique.test_page&d=x",
    "famille\u200d et mot\u00adcoupé",
])
def test_texte_sans_adresse_inchange(texte):
    assert _nettoyeur().text(texte) == texte


@pytest.mark.parametrize("nom,contenu,type_mime", [
    ("note.txt", _lien(2).encode(), "text/plain"),
    ("page.html", f'<a href="{_lien(2)}">x</a>'.encode(), "text/html"),
    ("note.txt", "ali\u200bce@example.com".encode(), "text/plain"),
    ("note.txt", PASSERELLE.encode(), "text/plain"),
    ("note.txt", _lien(12).encode(), "text/plain"),
    ("archive.zip", _zip(_lien(2).encode()), "application/zip"),
])
def test_piece_sur_encodee_retenue(nom, contenu, type_mime):
    propre, motif = _nettoyeur().screen((nom, contenu, type_mime), 0)
    assert propre is None and motif == privacy.REVEALS


@pytest.mark.parametrize("motif", ["%25", "% ", "%25 ", "%2525 ", "a%41\u200b ", "%25" * 7 + " "])
def test_corps_charge_en_pourcents_traite_rapidement(motif):
    corps = motif * (2 * 1024 * 1024 // len(motif)) + " " + _lien(2)
    debut = time.perf_counter()
    texte = _nettoyeur().text(corps)
    assert time.perf_counter() - debut < 8
    assert ADRESSE_REELLE not in _decode(texte[-400:])


@pytest.mark.parametrize("motif", [b"%25", b"%", b"urldefense -25"])
def test_piece_compressee_chargee_en_pourcents_reste_legere(motif):
    piece = _zip(motif * (12 * 1024 * 1024 // len(motif)))
    tracemalloc.start()
    try:
        _nettoyeur().screen(("archive.zip", piece, "application/zip"), 0)
        sommet = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert sommet < 120 * 1024 * 1024


def test_echappement_a_cheval_sur_deux_fenetres_decode(monkeypatch):
    for fenetre in range(3, 12):
        monkeypatch.setattr(privacy, "DECODE_WINDOW", fenetre)
        assert privacy._unquoted_bytes(b"ab%2540cd%41%42%%43-%4") == b"ab%40cdAB%C-%4"
        assert privacy._undashed_bytes(b"ab-2540cd-41") == b"ab%2540cd%41"


def test_reponse_ne_revele_pas_l_adresse_sur_encodee(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias)
    retour = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    lien = _lien(2)
    brut = message_brut(
        retour, expediteur=ADRESSE_REELLE, sujet=f"Re: {lien}", texte=f"Voir {lien}", html=f'<a href="{lien}">lien</a>',
        pieces=[("note.txt", lien.encode(), "text/plain")],
    )
    assert livrer(smtp, livraison(retour, brut, resultats=RESULTATS_DU_TITULAIRE)).code == 250
    [envoye] = stalwart.envoyes_a("jean.dupont@exemple.org")
    for partie in (str(envoye.message["Subject"]), envoye.texte(), envoye.html() or "", *(contenu.decode() for contenu in envoye.pieces().values())):
        assert ADRESSE_REELLE not in _decode(partie)
