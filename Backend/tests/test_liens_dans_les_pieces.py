import base64
import io
import quopri
import re
import zipfile
import zlib
from email.message import EmailMessage

import pytest

from app.core import config
from app.services import action_service, privacy
from tests.outils_stalwart import ADRESSE_REELLE
from tests.test_stalwart import _reponse_avec_piece, alias, client_stalwart, smtp, stalwart

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

ALIAS = "a1b2c3d4e5f6@alias.veilix-tests.fr"


def _jeton(genre: str = "off") -> str:
    return action_service.make_token(genre, 12, "b" * 32 if genre == "block" else None, epoch=3)


def _lien(genre: str = "off") -> str:
    return f"{config.FRONTEND_URL}/action#t={_jeton(genre)}"


def _conversation() -> str:
    return f"Bonjour\n\n--\nReçu par Veilix via {ALIAS}.\nBloquer cet expéditeur : {_lien('block')}\nDésactiver cet alias : {_lien()}\n"


def _page() -> str:
    return f'<html><body><p>Bonjour</p><a href="{_lien("block")}">Bloquer</a> <a href="{_lien()}">Désactiver</a></body></html>'


def _zip(entrees: dict[str, str | bytes]) -> bytes:
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", zipfile.ZIP_DEFLATED) as archive:
        for nom, contenu in entrees.items():
            archive.writestr(nom, contenu)
    return tampon.getvalue()


def _docx() -> bytes:
    return _zip({
        "word/document.xml": f"<w:document><w:t>Bonjour {_lien()}</w:t></w:document>",
        "word/_rels/document.xml.rels": f'<Relationships><Relationship Id="r1" Target="{_lien("block")}"/></Relationships>',
    })


def _eml(encodage: str) -> bytes:
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = "jean.dupont@exemple.org", "quelqu.un@exemple.net", "Facture"
    message.set_content(_conversation(), cte=encodage)
    return message.as_bytes()


def _pdf() -> bytes:
    objets = zlib.compress(f"1 0 <</Type/Annot/Subtype/Link/A<</S/URI/URI({_lien()})>>>>".encode())
    return b"%PDF-1.5\n1 0 obj<</Type/ObjStm/N 1/First 4/Filter/FlateDecode/Length " + str(len(objets)).encode() + b">>\nstream\n" + objets + b"\nendstream\nendobj\n%%EOF\n"


NETTOYEES = {
    "conversation.txt": ("text/plain", lambda: _conversation().encode()),
    "conversation.html": ("text/html", lambda: _page().encode()),
    "conversation.docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", _docx),
}
RETIREES = {
    "message-qp.eml": ("application/octet-stream", lambda: _eml("quoted-printable")),
    "message-b64.eml": ("application/octet-stream", lambda: _eml("base64")),
    "impression.pdf": ("application/pdf", _pdf),
    "archive.zip": ("application/zip", lambda: _zip({"conversation.txt": _conversation()})),
    "utf16.txt": ("text/plain", lambda: _conversation().encode("utf-16")),
    "encode.b64": ("application/octet-stream", lambda: base64.b64encode(_conversation().encode())),
    "coupe.html": ("text/html", lambda: f"<html><body><p>{_lien().replace('off.', 'off<wbr>.')}</p></body></html>".encode()),
    "entites.html": ("text/html", lambda: _page().replace("off.", "off&#46;").replace("block.", "block&period;").encode()),
}


def _contenus(pieces: dict[str, bytes]) -> bytes:
    bruts = []
    for contenu in pieces.values():
        bruts += [contenu, quopri.decodestring(contenu)]
        if contenu.startswith(b"PK"):
            with zipfile.ZipFile(io.BytesIO(contenu)) as archive:
                bruts += [archive.read(nom) for nom in archive.namelist()]
    return b"\n".join(bruts)


@pytest.mark.parametrize("nom", sorted(NETTOYEES))
def test_lien_de_gestion_efface_d_une_piece_lisible(client_stalwart, stalwart, alias, smtp, nom):
    type_mime, fabrique = NETTOYEES[nom]
    reponse = _reponse_avec_piece(smtp, stalwart, alias, nom, fabrique(), type_mime)
    pieces = reponse.pieces()
    assert list(pieces) == [nom]
    assert b"Bonjour" in _contenus(pieces)
    assert not action_service.TOKEN_PATTERN.search(_contenus(pieces).decode("utf-8", "replace"))
    assert stalwart.envoyes_a(ADRESSE_REELLE) == []


@pytest.mark.parametrize("nom", sorted(RETIREES))
def test_piece_dont_le_lien_ne_peut_etre_efface_retiree(client_stalwart, stalwart, alias, smtp, nom):
    type_mime, fabrique = RETIREES[nom]
    reponse = _reponse_avec_piece(smtp, stalwart, alias, nom, fabrique(), type_mime)
    assert reponse.pieces() == {}
    [avis] = stalwart.envoyes_a(ADRESSE_REELLE)
    assert nom in avis.texte()
    assert "lien qui permet de gérer votre alias" in avis.texte()


@pytest.mark.parametrize("texte", [
    "Le fichier block.12 est prêt, off.3 aussi.",
    "https://exemple.org/action#t=off.12.demain",
    "one-off. Merci",
])
def test_texte_ordinaire_intact(client_stalwart, stalwart, alias, smtp, texte):
    reponse = _reponse_avec_piece(smtp, stalwart, alias, "notes.txt", texte.encode(), "text/plain")
    assert reponse.pieces()["notes.txt"].decode().strip() == texte


@pytest.mark.parametrize("genre", ["off", "block"])
def test_motif_des_pieces_reconnait_les_jetons_emis(genre):
    assert re.fullmatch(privacy.ACTION_TOKEN, _jeton(genre))
    assert len(action_service.make_token("off", 1, now=0)) >= privacy.ACTION_TOKEN_SHORTEST
