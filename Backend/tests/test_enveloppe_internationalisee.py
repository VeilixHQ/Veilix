import pytest

from app.services import email_service, stalwart_service
from tests.test_stalwart import stalwart

MIME = "From: alias@alias.veilix-tests.fr\r\nTo: {}\r\nSubject: Essai\r\nMIME-Version: 1.0\r\nContent-Type: text/plain\r\n\r\nBonjour\r\n"


def _mime(destinataire):
    return MIME.format(destinataire).encode()


@pytest.mark.parametrize("destinataire, attendu", [
    ("jean@exämple.com", "jean@xn--exmple-cua.com"),
    ("Jean <Jean@EXÄMPLE.com.>", "jean@xn--exmple-cua.com"),
    ("jean@xn--exmple-cua.com", "jean@xn--exmple-cua.com"),
])
def test_domaine_internationalise_converti_dans_l_enveloppe(stalwart, destinataire, attendu):
    email_service.send_mime(destinataire, _mime("jean@xn--exmple-cua.com"))
    [remise] = stalwart.remises
    assert remise.destinataires == [attendu]
    assert remise.expediteur.isascii()
    assert "SMTPUTF8" not in remise.options_mail


def test_partie_locale_non_ascii_envoyee_en_smtputf8(stalwart):
    stalwart.extensions.add("smtputf8")
    email_service.send_mime("éric@exemple.org", _mime("eric@exemple.org"))
    [remise] = stalwart.remises
    assert remise.destinataires == ["éric@exemple.org"]
    assert "SMTPUTF8" in remise.options_mail


def test_partie_locale_non_ascii_refusee_sans_smtputf8(stalwart):
    with pytest.raises(stalwart_service.SendRejected):
        email_service.send_mime("éric@exemple.org", _mime("eric@exemple.org"))
    assert stalwart.remises == []


def test_adresse_impossible_a_encoder_refusee_sans_boucler(stalwart):
    stalwart.pannes.append(UnicodeEncodeError("ascii", "é", 0, 1, "ordinal not in range"))
    with pytest.raises(stalwart_service.SendRejected):
        email_service.send_mime("jean@exemple.org", _mime("jean@exemple.org"))


def test_domaine_illisible_laisse_tel_quel():
    assert stalwart_service._normalize("jean@exa\u0301mple..com") == "jean@exa\u0301mple..com"
