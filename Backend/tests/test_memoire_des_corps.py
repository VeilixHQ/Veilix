import base64
import io
import random
import re
import threading
import time
import tracemalloc
import zipfile
from email import message_from_bytes, policy

import pytest

from app.services import inbound_service, mime_service, pgp_service, privacy, relay_service, stalwart_service
from tests.outils_stalwart import ADRESSE_REELLE, RESULTATS_OK, livraison, livrer
from tests.test_stalwart import ACCEPTE, alias, client_stalwart, smtp, stalwart, transferer

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

COURTE = "a@ex.fr"
MORCEAUX = ["a", "bc", " ", "  ", "\t", "\n", "\r", "\r\n", "\n ", "\r\n\t", "\x0b", "\x0c", "\x1c", "\x85", "\u2028", "\xa0", "é", "<br>", "</p>", "&amp;", "&#0065;", "&"]


def _nettoyeur():
    return privacy.Scrubber({COURTE: "un.alias.assez.long@alias.veilix-tests.fr"}, protected=(COURTE,))


def _pic(action):
    tracemalloc.start()
    try:
        resultat = action()
        return resultat, tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()


def _archive(contenu: bytes) -> bytes:
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("word/document.xml", contenu)
    return tampon.getvalue()


def test_document_plein_d_adresses_sans_memoire_demesuree():
    piece = ("x.docx", _archive(f"{COURTE} ".encode() * 1_500_000), "application/octet-stream")
    _, pic = _pic(lambda: _nettoyeur().screen(piece, 1))
    assert pic < 160_000_000


def test_document_aux_adresses_innombrables_refuse():
    piece = ("x.docx", _archive(f"{COURTE} ".encode() * 7_000_000), "application/octet-stream")
    assert _nettoyeur().screen(piece, 1) == (None, privacy.UNVERIFIABLE)


def test_tableur_avec_beaucoup_d_adresses_transmis():
    recu, verdict = _nettoyeur().screen(("x.csv", f"{COURTE};12\n".encode() * 100_000, "text/csv"), 1)
    assert verdict is None
    assert recu[1].count(b"un.alias.assez.long@alias.veilix-tests.fr") == 100_000


@pytest.mark.parametrize("graine", range(4))
def test_textes_lus_par_tranches_comme_en_entier(graine, monkeypatch):
    monkeypatch.setattr(privacy, "UNFOLD_WINDOW", 7)
    monkeypatch.setattr(privacy, "SPACING_WINDOW", 5)
    tirage = random.Random(graine)
    for _ in range(2000):
        texte = "".join(tirage.choice(MORCEAUX) for _ in range(tirage.randrange(40)))
        assert privacy._spaced(texte) == "\n".join(" ".join(ligne.split()) for ligne in texte.splitlines()).strip()
        assert privacy._without_folding(texte.encode()) == re.sub(rb"\r?\n[ \t]", b"", texte.encode())


@pytest.mark.parametrize("action", [
    lambda: privacy._without_folding(b"ab\r\n " * 1_000_000),
    lambda: privacy.html_to_text("ab<br>" * 800_000),
    lambda: privacy.html_to_text("ab cd " * 800_000),
    lambda: mime_service.build_mime({"from": "a@exemple.org", "to": "b@exemple.org", "text": "ab\n" * 1_700_000}),
    lambda: mime_service.build_mime({"from": "a@exemple.org", "to": "b@exemple.org", "text": "x", "html": "ab\n" * 1_700_000}),
], ids=["agenda replié", "retours html", "mots html", "texte en lignes", "html en lignes"])
def test_cinq_megaoctets_en_petits_morceaux_sans_memoire_demesuree(action):
    _, pic = _pic(action)
    assert pic < 60_000_000


@pytest.mark.parametrize("fin", ["\n", "\r\n", "\r", ""])
def test_tres_long_corps_transmis_a_l_identique(fin):
    texte = f"Été à la plage{fin or ' '}" * 100_000
    brut = mime_service.build_mime({"from": "a@exemple.org", "to": "b@exemple.org", "text": texte, "html": f"<p>{texte}</p>"})
    recu = message_from_bytes(brut, policy=policy.default)
    attendu = texte.replace("\r\n", "\n").replace("\r", "\n")
    assert recu.get_content_type() == "multipart/alternative"
    assert recu.get_body(("plain",)).get_content().replace("\r\n", "\n").rstrip() == attendu.rstrip()
    assert recu.get_body(("html",)).get_content().replace("\r\n", "\n").rstrip() == f"<p>{attendu}</p>"
    assert max(map(len, brut.split(b"\r\n"))) <= 998


def test_tres_long_agenda_garde_sa_methode():
    agenda = b"BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\n" + b"X-NOTE:abc\r\n" * 120_000 + b"END:VCALENDAR\r\n"
    piece = mime_service.Part("x.ics", agenda, "text/calendar", None, "REQUEST")
    recu = message_from_bytes(mime_service.build_mime({"from": "a@exemple.org", "to": "b@exemple.org", "text": "x"}, [("attachment", piece)]), policy=policy.default)
    [partie] = [partie for partie in recu.walk() if partie.get_content_type() == "text/calendar" and partie.get_param("method")]
    assert (partie.get_param("method"), partie.get_payload(decode=True)) == ("REQUEST", agenda)


def test_tres_long_corps_chiffre_garde_son_affichage_protege():
    corps = pgp_service._body("abc\n" * 300_000, "<p>abc</p>\n" * 150_000, ["Subject: Bonjour"])
    parties = [partie for partie in corps.walk() if not partie.is_multipart()]
    assert [partie.get_content_type() for partie in parties] == ["text/plain", "text/html"]
    assert all(partie.get_param("hp-legacy-display") == "1" and partie.get_content_charset() == "utf-8" for partie in parties)
    assert parties[0].get_content().startswith("Subject: Bonjour")


def _repondre(smtp, faux, alias, corps: bytes, genre: str) -> int:
    transferer(smtp, alias)
    adresse = faux.remises[-1].message["Reply-To"]
    faux.vider()
    brut = (
        f"From: {ADRESSE_REELLE}\r\nTo: {adresse}\r\nSubject: Re\r\nMessage-ID: <corps@example.com>\r\nMIME-Version: 1.0\r\n"
        f"Content-Type: {genre}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
    ).encode() + base64.encodebytes(corps)
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    return livrer(smtp, livraison(adresse, brut, resultats=resultats)).code


@pytest.mark.parametrize("genre, motif", [("text/plain", f"{ADRESSE_REELLE} "), ("text/html", f"{ADRESSE_REELLE}<br>"), ("text/html", "cid:a ")])
def test_reponse_qui_grossit_sans_mesure_abandonnee(client_stalwart, stalwart, alias, smtp, monkeypatch, genre, motif):
    monkeypatch.setattr(privacy, "MAX_REWRITTEN_LETTERS", 50_000)
    assert _repondre(smtp, stalwart, alias, motif.encode() * 6000, genre) == ACCEPTE
    _reponse_refusee_avec_avis(stalwart)


def _reponse_refusee_avec_avis(faux):
    assert faux.envoyes_a("jean.dupont@exemple.org") == []
    [avis] = faux.envoyes_a(ADRESSE_REELLE)
    assert "n'a pas pu être remise" in avis.texte()


@pytest.mark.parametrize("genre, motif", [("text/plain", "bonjour "), ("text/html", "jean&#64;exemple.org ")])
def test_reponse_trop_longue_refusee_plutot_que_coupee(client_stalwart, stalwart, alias, smtp, monkeypatch, genre, motif):
    monkeypatch.setattr(mime_service, "MAX_BODIES_BYTES", 20_000)
    monkeypatch.setattr(mime_service, "MIN_TEXT_BYTES", 1000)
    assert _repondre(smtp, stalwart, alias, motif.encode() * 10_000, genre) == ACCEPTE
    _reponse_refusee_avec_avis(stalwart)


def test_reponse_ordinaire_avec_l_adresse_repetee_transmise(client_stalwart, stalwart, alias, smtp):
    assert _repondre(smtp, stalwart, alias, f"{ADRESSE_REELLE} ".encode() * 5000, "text/plain") == ACCEPTE
    [reponse] = stalwart.envoyes_a("jean.dupont@exemple.org")
    assert ADRESSE_REELLE not in reponse.texte()
    assert reponse.texte().count(alias["alias_email"]) == 5000


def _recu(corps: bytes, genre: str = "text/plain", jeu: str = "utf-8"):
    return mime_service.parse_message((
        f"From: jean@exemple.org\r\nMIME-Version: 1.0\r\nContent-Type: {genre}; charset={jeu}\r\nContent-Transfer-Encoding: base64\r\n\r\n"
    ).encode() + base64.encodebytes(corps))


def test_message_demesure_coupe_entre_deux_mots_et_signale(monkeypatch):
    monkeypatch.setattr(mime_service, "MAX_BODIES_BYTES", 200_000)
    monkeypatch.setattr(mime_service, "MIN_TEXT_BYTES", 1000)
    lu = _recu(f"{ADRESSE_REELLE} ".encode() * 20_000)
    assert lu.cut
    assert 100_000 < len(lu.text) <= 200_000
    assert set(lu.text.split()) == {ADRESSE_REELLE}
    donnees = {}
    inbound_service._content(lu.text, "", [], donnees, cut=lu.cut)
    assert donnees["text"].endswith(inbound_service.CUT_NOTICE)


@pytest.mark.parametrize("jeu, corps", [("utf-8", b"abc\n" * 1_500_000), ("utf-8", "é".encode() * 100_000), ("cp437", b"\xdb " * 200_000)])
def test_message_ordinaire_jamais_coupe(jeu, corps):
    brut = b"From: jean@exemple.org\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=" + jeu.encode() + b"\r\nContent-Transfer-Encoding: 8bit\r\n\r\n" + corps.replace(b"\n", b"\r\n")
    lu = mime_service.parse_message(brut)
    assert not lu.cut
    assert lu.text.replace("\r\n", "\n").rstrip("\n") == corps.decode(jeu).rstrip("\n")


@pytest.mark.parametrize("genre, jeu, corps", [
    ("text/html", "utf-16-le", ("x" + "\u2028" * 3_000_000 + "y").encode("utf-16-le")),
    ("text/html", "utf-8", b"x" + b"\n" * 6_000_000 + b"y"),
    ("text/html", "cp437", (b"\xdb" * 50 + b" ") * 120_000),
    ("text/plain", "cp437", (b"\xdb" * 50 + b" ") * 120_000),
], ids=["sauts invisibles", "lignes vides", "html large", "texte large"])
def test_corps_qui_gonfle_a_la_lecture_sans_memoire_demesuree(genre, jeu, corps):
    lu = _recu(corps, genre, jeu)
    donnees = {"from": "a@exemple.org", "to": "b@exemple.org"}

    def traiter():
        inbound_service._content(lu.text, lu.html, [], donnees, cut=lu.cut)
        assert relay_service.relay_accepts(mime_service.build_mime(donnees))

    _, pic = _pic(traiter)
    assert pic < 200_000_000


@pytest.mark.parametrize("corps", ["日本語" * 60_000, "<img src=data:" + "a" * 180_000], ids=["sans espace", "longue image"])
def test_message_sans_espace_coupe_sans_tout_perdre(monkeypatch, corps):
    monkeypatch.setattr(mime_service, "MAX_BODIES_BYTES", 150_000)
    monkeypatch.setattr(mime_service, "MIN_TEXT_BYTES", 1000)
    monkeypatch.setattr(mime_service, "BODY_WINDOW", 10_000)
    lu = _recu(corps.encode())
    assert lu.cut
    assert len(lu.text) > 40_000
    assert corps.startswith(lu.text)


@pytest.mark.parametrize("jeu", ["gbk", "koi8-r", "latin-1"])
@pytest.mark.parametrize("codage", ["8bit", "base64"])
def test_message_en_ancien_alphabet_jamais_coupe(jeu, codage):
    lettres = {"gbk": "中文邮件", "koi8-r": "Привет", "latin-1": "déjà"}[jeu] * 20
    corps = f"{lettres}\r\n" * (2_000_000 // len(f"{lettres}\r\n".encode(jeu)))
    octets = corps.encode(jeu)
    lu = mime_service.parse_message((
        f"From: jean@exemple.org\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset={jeu}\r\nContent-Transfer-Encoding: {codage}\r\n\r\n"
    ).encode() + (octets if codage == "8bit" else base64.encodebytes(octets)))
    assert not lu.cut
    assert lu.text.split() == corps.split()


@pytest.mark.parametrize("nom", ["punycode", "PunyCode", "idna"])
def test_jeu_de_caracteres_trop_lent_ignore(nom):
    debut = time.process_time()
    lu = _recu(b"b" * 300_000 + b"-" + b"a" * 300_000, jeu=nom)
    assert len(lu.text) == 600_001
    _nettoyeur().screen(("a.html", b'<meta charset="punycode">' + b"b" * 300_000 + b"-" + b"a" * 300_000, "text/html"), 1, privacy.message_budget())
    assert time.process_time() - debut < 3


def test_gros_agendas_transmis_une_seule_fois():
    agendas = [b"BEGIN:VCALENDAR\r\nX:%d" % rang + b"\xff" * 300_000 for rang in range(5)]
    pieces = [("attachment", mime_service.Part(f"{rang}.ics", agenda, "text/calendar", None, "REQUEST")) for rang, agenda in enumerate(agendas)]
    recu = message_from_bytes(mime_service.build_mime({"from": "a@exemple.org", "to": "b@exemple.org", "text": "x"}, pieces), policy=policy.default)
    parties = [partie for partie in recu.walk() if partie.get_content_type() == "text/calendar"]
    assert [partie.get_payload(decode=True) for partie in parties if partie.get_filename()] == agendas
    assert len([partie for partie in parties if not partie.get_filename()]) == 2


def test_types_d_un_gros_message_verifies_sans_le_recopier():
    donnees = {"from": "a@exemple.org", "to": "b@exemple.org", "text": "x"}
    for genre, attendu in (("application/pdf", True), ("application/x-inconnu", False)):
        brut = mime_service.build_mime(donnees, [("attachment", ("a", bytes(range(256)) * 40_000, genre))])
        verdict, pic = _pic(lambda: relay_service.relay_accepts(brut))
        assert verdict is attendu
        assert pic < 2_000_000


@pytest.mark.parametrize("fin", [b"\r\n", b"\n"])
def test_avis_plein_de_fausses_limites_lu_sans_effort(fin):
    entetes = fin.join((b"From: alias@exemple.org", b"Message-ID: <a@exemple.org>", b"", b""))
    brut = fin.join((
        b"Content-Type: multipart/report; boundary=a", b"", b"--a", b"Content-Type: text/plain", b"", b"--aXY" * 1_000_000,
        b"--a  ", b"Content-Type: text/rfc822-headers", b"", entetes + b"--a--", b"",
    ))
    message = message_from_bytes(brut, policy=policy.default)
    lu, pic = _pic(lambda: stalwart_service._returned_headers(message, brut))
    assert (lu["From"], lu["Message-ID"]) == ("alias@exemple.org", "<a@exemple.org>")
    assert pic < 7_000_000


def test_gros_messages_assembles_un_par_un(monkeypatch):
    simultanes, pics, garde = [], [], threading.Lock()
    assembler = mime_service._build_mime

    def suivi(*arguments):
        with garde:
            simultanes.append(1)
            pics.append(len(simultanes))
        time.sleep(0.05)
        try:
            return assembler(*arguments)
        finally:
            with garde:
                simultanes.pop()

    monkeypatch.setattr(mime_service, "_build_mime", suivi)
    donnees = {"from": "a@exemple.org", "to": "b@exemple.org", "text": "a" * (mime_service.LARGE_MESSAGE_BYTES + 1)}
    fils = [threading.Thread(target=mime_service.build_mime, args=(donnees,)) for _ in range(4)]
    for fil in fils:
        fil.start()
    for fil in fils:
        fil.join()
    assert (len(pics), max(pics)) == (4, 1)


def test_version_texte_d_un_tres_long_html_coupee_sans_toucher_au_html():
    html, donnees = "mot " * 400_000, {}
    inbound_service._content("", html, [], donnees)
    assert donnees["html"] == html
    assert len(donnees["text"]) <= inbound_service.MAX_ALTERNATIVE_LETTERS + 5
    assert donnees["text"].endswith("[…]")


def test_message_enorme_sans_copie_de_secours(monkeypatch):
    monkeypatch.setattr(relay_service, "MAX_COPY_BYTES", 100)
    assert relay_service.keep(b"Message-ID: <a@exemple.org>\r\n\r\n" + b"x" * 100, "b@exemple.org") is None


def test_messages_signes_en_serie_lus_en_temps_borne():
    debut = time.process_time()
    texte, retire = privacy.without_signatures("-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA512\n\nab\n" * 100_000)
    assert (texte, retire) == ("ab\n" * 100_000, True)
    assert time.process_time() - debut < 3


def _avec_message_joint(entetes: bytes, corps: bytes, codage: bytes = b"7bit") -> bytes:
    return (
        b"From: jean@exemple.org\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B\r\n\r\n--B\r\nContent-Type: text/plain\r\n\r\nx\r\n"
        b"--B\r\nContent-Type: message/rfc822\r\nContent-Transfer-Encoding: " + codage + b"\r\n\r\n" + entetes + b"\r\n\r\n" + corps + b"\r\n--B--\r\n"
    )


@pytest.mark.parametrize("brut, raison", [
    (_avec_message_joint(b"\r\n".join([b"a:b"] * 100_001), b"x"), "Unparseable"),
    (b"From: a@b.fr\r\nX-Note: " + b"aa\x1f" * 400_000 + b"\r\n\r\nx", "en-têtes démesurés"),
    (b"From: a@b.fr\r\n\r\n" + b"a\n" * 2_200_001, "lignes trop nombreuses"),
], ids=["champs", "en-tête", "lignes"])
def test_message_demesure_refuse_avant_lecture(brut, raison):
    with pytest.raises(mime_service.Unparseable, match=raison):
        mime_service.parse_message(brut)


def test_longue_conversation_jointe_acceptee():
    message = b"Received: par ici\r\n" * 40 + b"Subject: x\r\n\r\nbonjour\r\n"
    brut = b"From: a@b.fr\r\nMIME-Version: 1.0\r\nContent-Type: multipart/digest; boundary=B\r\n\r\n" + b"".join(b"--B\r\n\r\n" + message for _ in range(500)) + b"--B--\r\n"
    assert len(mime_service.parse_message(brut).attachments) == 500


def test_message_joint_code_en_mots_de_deux_lettres_sans_memoire_demesuree():
    brut = _avec_message_joint(b"A: b", b"aa " * 1_500_000, b"base64")
    lu, pic = _pic(lambda: mime_service.parse_message(brut))
    assert len(lu.attachments) == 1
    assert pic < 60_000_000


def test_message_joint_aux_longs_en_tetes_garde_tel_quel_et_vite():
    longs = b"To: " + b"=?utf-8?q?=C3=A9?= " * 20_000 + b"<a@exemple.org>"
    debut = time.process_time()
    lu = mime_service.parse_message(_avec_message_joint(longs, b"bonjour"))
    assert time.process_time() - debut < 2
    assert lu.attachments[0][1].replace(b"\r\n", b"\n") == longs + b"\n\nbonjour"


@pytest.mark.parametrize("fin", [b"\r\n", b"\n", b"\r"])
def test_message_chiffre_garde_ses_lignes(fin):
    lignes = [b"QUJD" * 19] * 5
    entete = b"From: a@b.fr\r\nContent-Type: application/pkcs7-mime; smime-type=enveloped-data\r\nContent-Transfer-Encoding: base64\r\n\r\n"
    lu = mime_service.parse_message(entete + fin.join(lignes) + fin)
    assert lu.encrypted[2].encode() == b"\r\n".join(lignes) + b"\r\n"
    assert mime_service.parse_message(entete + b"aa\x1c" * 10).encrypted is None


@pytest.mark.parametrize("entetes", [[b"X: \xc3\xa9 " + b"mot " * 250_000], [b"X: " + b"\xc3\xa9 " * 5000] * 12], ids=["un long", "plusieurs moyens"])
def test_en_tetes_accentues_de_messages_joints_lus_vite(entetes):
    brut = b"From: a@b.fr\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B\r\n\r\n" + b"".join(
        b"--B\r\nContent-Type: message/rfc822\r\n\r\n" + entete + b"\r\n\r\nx\r\n" for entete in entetes
    ) + b"--B--\r\n"
    debut = time.process_time()
    lu = mime_service.parse_message(brut)
    assert time.process_time() - debut < 2
    assert [contenu.replace(b"\r\n", b"\n") for _, contenu, _ in lu.attachments] == [entete + b"\n\nx" for entete in entetes]


def test_avis_au_message_renvoye_demesure_ignore():
    entete = b"Content-Type: multipart/report; boundary=a\r\n\r\n--a\r\nContent-Type: message/rfc822\r\n\r\nFrom: a@b.fr\r\n"
    long = b"X: " + b"\xc3\xa9" * 600_000
    for brut, lu in ((entete + long + b"\r\n\r\nx\r\n--a--\r\n", False), (entete + b"\r\n" + long + b"\r\n--a--\r\n", True)):
        message = message_from_bytes(brut, policy=policy.default)
        assert (stalwart_service._returned_headers(message, brut) is not None) is lu


def test_deux_millions_de_lignes_courtes_admises():
    lu = mime_service.parse_message(b"From: a@b.fr\r\n\r\n" + b"x\r\n" * (2 * 1024 * 1024))
    assert lu.text.count("x") == 2 * 1024 * 1024
