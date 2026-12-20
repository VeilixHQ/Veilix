from email import message_from_bytes, policy

import pytest

from app.services import mime_service


def construire(destinataire):
    return mime_service.build_mime({
        "from": "Expéditeur via Veilix <x@alias.veilix-tests.fr>",
        "to": destinataire,
        "subject": "Réponse",
        "text": "Bonjour",
    })


@pytest.mark.parametrize("destinataire, attendu", [
    ("a@exämple.com", "a@xn--exmple-cua.com"),
    ("a@exämple.com.", "a@xn--exmple-cua.com"),
    ("a@xn--exmple-cua.com", "a@xn--exmple-cua.com"),
    ("jean@exemple.org", "jean@exemple.org"),
])
def test_destinataire_a_domaine_internationalise_converti_en_ascii(destinataire, attendu):
    brut = construire(destinataire)
    assert brut.isascii()
    assert message_from_bytes(brut, policy=policy.default)["To"].addresses[0].addr_spec == attendu


def test_destinataire_a_partie_locale_non_ascii_envoye_en_utf8():
    brut = construire("éric@exemple.org")
    assert "To: éric@exemple.org\r\n".encode() in brut
    assert "Subject: Réponse\r\n".encode() in brut
