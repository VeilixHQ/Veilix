import base64
import datetime
import gzip
import io
import json
import lzma
import os
import random
import struct
import tarfile
import zipfile
import zlib

import pysequoia
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID

from tests.outils_stalwart import ADRESSE_REELLE
from tests.test_stalwart import _reponse_avec_piece, alias, client_stalwart, smtp, stalwart

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

TEXTE = b"Bonjour.\n" * 40 + b"Contact : alice@example.com\n"
TEXTE_NEUTRE = b"Bonjour.\n" * 40 + b"Contact : le service client.\n"


def _alea(taille: int) -> bytes:
    return random.Random(taille).randbytes(taille)


def _zip(entrees: dict[str, bytes]) -> bytes:
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", zipfile.ZIP_DEFLATED) as archive:
        for nom, contenu in entrees.items():
            archive.writestr(nom, contenu)
    return tampon.getvalue()


def _zip_chiffre(contenu: bytes) -> bytes:
    archive = bytearray(_zip({"notes.txt": contenu}))
    local = archive.find(b"PK\x03\x04")
    central = archive.find(b"PK\x01\x02")
    for position in (local + 6, central + 8):
        drapeaux = struct.unpack_from("<H", archive, position)[0]
        struct.pack_into("<H", archive, position, drapeaux | 1)
    return bytes(archive)


def _tar_gz(entrees: dict[str, bytes]) -> bytes:
    tampon = io.BytesIO()
    with tarfile.open(fileobj=tampon, mode="w:gz") as archive:
        for nom, contenu in entrees.items():
            info = tarfile.TarInfo(nom)
            info.size = len(contenu)
            archive.addfile(info, io.BytesIO(contenu))
    return tampon.getvalue()


def _pkcs12() -> bytes:
    cle = ec.generate_private_key(ec.SECP256R1())
    nom = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Alice Martin"), x509.NameAttribute(NameOID.EMAIL_ADDRESS, ADRESSE_REELLE)])
    maintenant = datetime.datetime.now(datetime.timezone.utc)
    certificat = (
        x509.CertificateBuilder().subject_name(nom).issuer_name(nom).public_key(cle.public_key())
        .serial_number(x509.random_serial_number()).not_valid_before(maintenant).not_valid_after(maintenant + datetime.timedelta(days=30))
        .sign(cle, hashes.SHA256())
    )
    return pkcs12.serialize_key_and_certificates(b"alice", cle, certificat, None, serialization.BestAvailableEncryption(b"secret"))


def _paquet(etiquette: int, corps: bytes) -> bytes:
    return bytes([0xC0 | etiquette, len(corps)]) + corps


def _openpgp_compresse() -> bytes:
    litteral = _paquet(11, b"b\x00\x00\x00\x00\x00" + TEXTE[-60:])
    compresseur = zlib.compressobj(wbits=-15)
    return b"\xa3\x01" + compresseur.compress(litteral) + compresseur.flush()


def _certificat_openpgp():
    return pysequoia.Cert.generate("Alice <alice@example.com>")


PIECES_ININSPECTABLES = {
    "notes.txt.xz": lambda: lzma.compress(TEXTE),
    "archive.7z": lambda: b"7z\xbc\xaf\x27\x1c\x00\x04" + _alea(512),
    "archive.rar": lambda: b"Rar!\x1a\x07\x01\x00" + _alea(512),
    "notes.txt.zst": lambda: b"\x28\xb5\x2f\xfd" + _alea(512),
    "notes.zlib": lambda: zlib.compress(TEXTE),
    "notes-max.zlib": lambda: zlib.compress(TEXTE, 9),
    "protege.zip": lambda: _zip_chiffre(TEXTE),
    "alice.p12": _pkcs12,
    "message.gpg": _openpgp_compresse,
    "chiffre.gpg": lambda: pysequoia.encrypt(recipients=[_certificat_openpgp()], bytes=TEXTE, armor=False),
    "mot-de-passe.gpg": lambda: pysequoia.encrypt(passwords=["secret"], bytes=TEXTE, armor=False),
    "message.asc": lambda: pysequoia.encrypt(recipients=[_certificat_openpgp()], bytes=TEXTE),
    "message.json": lambda: json.dumps({"corps": pysequoia.encrypt(passwords=["secret"], bytes=TEXTE).decode()}).encode(),
    "message-cite.txt": lambda: b"".join(b"> " + ligne for ligne in pysequoia.encrypt(passwords=["secret"], bytes=TEXTE).splitlines(keepends=True)),
    "dossier.zip": lambda: _zip({"notes.txt.xz": lzma.compress(TEXTE)}),
    "dossier.tar.gz": lambda: _tar_gz({"lisez-moi.txt": TEXTE_NEUTRE, "notes.txt.xz": lzma.compress(TEXTE)}),
    "cles.zip": lambda: _zip({"alice.p12": _pkcs12()}),
    "export.txt": lambda: b"donnees: " + base64.b64encode(lzma.compress(TEXTE)) + b"\n",
}


@pytest.mark.parametrize("nom", sorted(PIECES_ININSPECTABLES))
def test_reponse_piece_ininspectable_retiree(client_stalwart, stalwart, alias, smtp, nom):
    contenu = PIECES_ININSPECTABLES[nom]()
    assert ADRESSE_REELLE.encode() not in contenu
    reponse = _reponse_avec_piece(smtp, stalwart, alias, "piece-jointe.dat", contenu, "application/octet-stream")
    assert reponse.pieces() == {}
    assert "pièces jointes n'ont pas été transmises" in reponse.texte()
    [avis] = stalwart.envoyes_a(ADRESSE_REELLE)
    assert "piece-jointe.dat" in avis.texte()
    assert "ne peut pas vérifier" in avis.texte() and "cannot check" in avis.texte()
    assert "contenaient votre adresse" not in avis.texte()


def _png() -> bytes:
    return b"\x89PNG\r\n\x1a\n" + _alea(2048)


def _pdf_avec_image() -> bytes:
    flux = zlib.compress(b"\xc3\x0d\x04" + _alea(4096))
    return b"%PDF-1.7\n1 0 obj\n<</Filter/FlateDecode/Subtype/Image>>\nstream\n" + flux + b"\nendstream\nendobj\n%%EOF"


def _docx() -> bytes:
    return _zip({"[Content_Types].xml": b"<Types/>", "word/document.xml": b"<w:document><w:t>Bonjour</w:t></w:document>", "word/media/image1.png": _png()})


PIECES_ORDINAIRES = {
    "photo.png": ("image/png", _png),
    "photo.jpg": ("image/jpeg", lambda: b"\xff\xd8\xff\xe0" + _alea(2048)),
    "facture.pdf": ("application/pdf", _pdf_avec_image),
    "contrat.docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", _docx),
    "etude.txt": ("text/plain", lambda: "Étude de marché\n".encode() * 20),
    "etude-latin1.txt": ("application/octet-stream", lambda: "Étude de marché\n".encode("latin-1") * 20),
    "notes.zip": ("application/zip", lambda: _zip({"notes.txt": TEXTE_NEUTRE})),
    "dossier.tar.gz": ("application/gzip", lambda: _tar_gz({"notes.txt": TEXTE_NEUTRE})),
    "donnees.bin": ("application/octet-stream", lambda: _alea(4096)),
    "guide.txt": ("text/plain", lambda: b"Un message chiffre commence par -----BEGIN PGP MESSAGE----- puis un bloc base64.\n"),
    "signature.asc": ("application/pgp-signature", lambda: pysequoia.sign(_certificat_openpgp().secrets.signer(), TEXTE_NEUTRE, mode=pysequoia.SignatureMode.DETACHED)),
}


@pytest.mark.parametrize("nom", sorted(PIECES_ORDINAIRES))
def test_reponse_piece_ordinaire_conservee(client_stalwart, stalwart, alias, smtp, nom):
    type_mime, fabrique = PIECES_ORDINAIRES[nom]
    contenu = fabrique()
    reponse = _reponse_avec_piece(smtp, stalwart, alias, nom, contenu, type_mime)
    assert reponse.pieces() == {nom: contenu}
    assert stalwart.envoyes_a(ADRESSE_REELLE) == []


def test_avis_distingue_pieces_revelatrices_et_ininspectables(stalwart):
    from app.services import email_service

    email_service.send_reply_attachments_removed(ADRESSE_REELLE, "a1@alias.veilix-tests.fr", "jean@exemple.org", ["cv.pdf"], ["notes.7z"])
    [avis] = stalwart.envoyes_a(ADRESSE_REELLE)
    texte = avis.texte()
    assert texte.index("contenaient votre adresse") < texte.index("cv.pdf") < texte.index("ne peut pas vérifier") < texte.index("notes.7z")
    assert texte.index("contained your personal address") < texte.index("cannot check")
