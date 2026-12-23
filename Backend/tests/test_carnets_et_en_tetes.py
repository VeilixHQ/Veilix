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
