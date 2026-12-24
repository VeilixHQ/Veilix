import socket
import threading
import time

import pytest

from app.core import config, dedupe, supervision
from app.services import reception_service, stalwart_service

BANNIERE = b"220 essai\r\n"
LENT = b"250 2.0.0 " + b"." * 400 + b"\r\n"


class Lent:
    def __init__(self, etape: str) -> None:
        self.etape = etape
        self.recus = b""
        self.prise = socket.create_server(("127.0.0.1", 0))
        self.port = self.prise.getsockname()[1]
        threading.Thread(target=self._servir, daemon=True).start()

    def _repondre(self, client, etape: str, reponse: bytes) -> None:
        if etape != self.etape:
            client.sendall(reponse)
            return
        for octet in LENT:
            client.sendall(bytes([octet]))
            time.sleep(0.05)

    def _servir(self) -> None:
        client, _ = self.prise.accept()
        try:
            self._repondre(client, "banniere", BANNIERE)
            fichier = client.makefile("rb")
            while ligne := fichier.readline():
                mot = ligne.split()[0].upper().decode()
                if mot == "DATA":
                    self._repondre(client, "data", b"354 oui\r\n")
                    if self.etape == "contenu":
                        time.sleep(5)
                        return
                    while (ligne := fichier.readline()) not in (b".\r\n", b""):
                        self.recus += ligne
                    self._repondre(client, "fin", b"250 accepte\r\n")
                elif mot == "QUIT":
                    self._repondre(client, "quit", b"221 adieu\r\n" if self.etape != "adieu" else b"421 non\r\n")
                    return
                else:
                    self._repondre(client, mot.lower(), b"250 oui\r\n")
        except OSError:
            pass
        finally:
            client.close()


@pytest.fixture
def serveur(monkeypatch):
    ouverts = []

    def ouvrir(etape: str) -> Lent:
        lent = Lent(etape)
        ouverts.append(lent)
        monkeypatch.setattr(config, "STALWART_SMTP_HOST", "127.0.0.1")
        monkeypatch.setattr(config, "STALWART_SMTP_PORT", lent.port)
        monkeypatch.setattr(config, "STALWART_SMTP_USER", "")
        return lent

    monkeypatch.setattr(stalwart_service, "SMTP_SENDING_SECONDS", 0.6)
    monkeypatch.setattr(stalwart_service, "SMTP_REPLY_SECONDS", 0.4)
    monkeypatch.setattr(stalwart_service.bounded_smtp, "GOODBYE_SECONDS", 0.2)
    yield ouvrir
    for lent in ouverts:
        lent.prise.close()


@pytest.mark.parametrize("etape", ["banniere", "ehlo", "mail", "rcpt", "data", "contenu", "fin"])
def test_serveur_au_compte_gouttes_abandonne_dans_le_delai_total(serveur, etape):
    serveur(etape)
    debut = time.monotonic()
    with pytest.raises(stalwart_service.SendError):
        stalwart_service._transmit("a@exemple.org", "b@exemple.org", b"x" * 8_000_000, False)
    assert time.monotonic() - debut < 2


@pytest.mark.parametrize("etape", ["aucune", "quit", "adieu"])
def test_message_accepte_malgre_un_mauvais_adieu(serveur, etape):
    lent = serveur(etape)
    debut = time.monotonic()
    stalwart_service._transmit("a@exemple.org", "b@exemple.org", b"Subject: x\r\n\r\n.corps\r\n", False)
    assert lent.recus == b"Subject: x\r\n\r\n..corps\r\n"
    assert time.monotonic() - debut < 2


def test_plusieurs_adresses_muettes_partagent_le_delai(serveur, monkeypatch):
    serveur("aucune")
    prise = ("127.0.0.1", 9)
    essais = []

    def muette(adresse, delai):
        essais.append(delai)
        time.sleep(delai)
        raise TimeoutError

    monkeypatch.setattr(stalwart_service, "SMTP_TIMEOUT_SECONDS", 0.25)
    monkeypatch.setattr(stalwart_service.bounded_smtp.socket, "getaddrinfo", lambda *_, **__: [(2, 1, 6, "", prise)] * 6)
    monkeypatch.setattr(stalwart_service.bounded_smtp.socket, "create_connection", muette)
    debut = time.monotonic()
    with pytest.raises(stalwart_service.SendError):
        stalwart_service._transmit("a@exemple.org", "b@exemple.org", b"x", False)
    assert time.monotonic() - debut < 1
    assert len(essais) == 3


def test_envoi_non_commence_quand_le_message_a_deja_pris_trop_de_temps(serveur, monkeypatch):
    lent = serveur("aucune")
    monkeypatch.setattr(stalwart_service, "SMTP_LATEST_SECONDS", 0.1)
    with supervision.watched():
        time.sleep(0.15)
        with pytest.raises(stalwart_service.SendError):
            stalwart_service._transmit("a@exemple.org", "b@exemple.org", b"x", False)
    stalwart_service._transmit("a@exemple.org", "b@exemple.org", b"x", False)
    assert lent.recus == b"x\r\n"


def test_un_envoi_finit_avant_l_arret_force_puis_avant_la_reprise():
    fin = stalwart_service.SMTP_LATEST_SECONDS + stalwart_service.SMTP_REPLY_SECONDS + stalwart_service.bounded_smtp.GOODBYE_SECONDS
    assert fin < reception_service.STUCK_SECONDS < dedupe.LEASE_SECONDS
