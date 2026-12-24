import asyncio
import hashlib
import os
import signal
import smtplib
import socket
import sys
import threading
import time

import pytest

from app.core import config, delivery_timing, envelope, rate_limit, supervision
from app.services import reception_service, smtp_inbound

BONJOUR = "print('pret', flush=True);"


@pytest.fixture
def port(monkeypatch):
    with socket.socket() as prise:
        prise.bind(("127.0.0.1", 0))
        libre = prise.getsockname()[1]
    monkeypatch.setattr(config, "STALWART_INBOUND_HOST", "127.0.0.1")
    monkeypatch.setattr(config, "STALWART_INBOUND_PORT", libre)
    monkeypatch.setattr(reception_service, "FIRST_DELAY_SECONDS", 0.05)
    monkeypatch.setattr(reception_service, "CHECK_SECONDS", 0.05)
    return libre


def _faux(monkeypatch, programme: str) -> None:
    monkeypatch.setattr(reception_service, "COMMAND", (sys.executable, "-c", programme))


def _repond(port: int) -> bool:
    try:
        with smtplib.SMTP("127.0.0.1", port, timeout=5) as client:
            return client.ehlo("stalwart")[0] == 250
    except OSError:
        return False


async def _attendre(condition, secondes: float = 30) -> None:
    fin = time.monotonic() + secondes
    while not await asyncio.to_thread(condition):
        assert time.monotonic() < fin
        await asyncio.sleep(0.05)


def test_reception_tuee_redemarre_seule(port):
    async def scenario():
        reception = reception_service.Reception()
        await reception.start()
        premier = reception._process.pid
        try:
            assert premier != os.getpid()
            assert await asyncio.to_thread(_repond, port)
            os.kill(premier, signal.SIGKILL)
            await _attendre(lambda: reception._process is not None and reception._process.pid != premier and _repond(port))
        finally:
            await reception.stop()
        assert not await asyncio.to_thread(_repond, port)

    asyncio.run(scenario())


def test_reception_sacrifiee_avant_l_api(port):
    async def scenario():
        reception = reception_service.Reception()
        await reception.start()
        try:
            with open(f"/proc/{reception._process.pid}/oom_score_adj") as note:
                return int(note.read())
        finally:
            await reception.stop()

    with open("/proc/self/oom_score_adj") as note:
        api = int(note.read())
    assert asyncio.run(scenario()) == 1000 > api


@pytest.mark.parametrize("programme", ["", "print('autre', flush=True); input()", "raise SystemExit(3)"])
def test_demarrage_rate_signale_a_l_api(port, monkeypatch, programme):
    _faux(monkeypatch, programme)
    with pytest.raises(reception_service.StartFailed):
        asyncio.run(reception_service.Reception().start())


@pytest.mark.parametrize("suite, arrete", [
    ("print('debut 1', flush=True); input()", True),
    ("print('debut 1', flush=True); print('fin 1', flush=True)\nwhile True: print('vivant', flush=True); time.sleep(0.05)", False),
    ("print('debut 1', flush=True)\nwhile True: print('mesure traitement_api_ms 1', flush=True); time.sleep(0.01)", True),
    ("print('debut 1', flush=True)\nwhile True: pass", True),
    ("import os; os.close(1); time.sleep(60)", True),
    ("time.sleep(60)", True),
    ("\nwhile True: print('vivant', flush=True); time.sleep(0.05)", False),
], ids=["muet", "termine", "bavard", "occupe", "sortie fermée", "figé", "vivant"])
def test_message_qui_bloque_arrete(port, monkeypatch, suite, arrete):
    monkeypatch.setattr(reception_service, "STUCK_SECONDS", 0.3)
    monkeypatch.setattr(reception_service, "EXIT_SECONDS", 0.1)
    _faux(monkeypatch, f"import time; {BONJOUR} {suite}")

    async def scenario():
        reception = reception_service.Reception()
        await reception.start()
        premier = reception._process
        try:
            await asyncio.sleep(1.5)
            return premier.returncode
        finally:
            await reception.stop()

    assert asyncio.run(scenario()) == (-signal.SIGKILL if arrete else None)
    delivery_timing.reset()


def test_api_figee_ne_tue_pas_une_reception_saine(port, monkeypatch):
    monkeypatch.setattr(reception_service, "STUCK_SECONDS", 0.6)
    _faux(monkeypatch, f"import time; {BONJOUR} print('debut 1', flush=True)\nwhile True: print('vivant', flush=True); time.sleep(0.05)")

    async def scenario():
        reception = reception_service.Reception()
        await reception.start()
        premier = reception._process
        try:
            await asyncio.sleep(0.2)
            time.sleep(1.5)
            await asyncio.sleep(0.2)
            apres_le_gel = premier.returncode
            await asyncio.sleep(1.5)
            return apres_le_gel, premier.returncode
        finally:
            await reception.stop()

    assert asyncio.run(scenario()) == (None, -signal.SIGKILL)


def test_lignes_illisibles_ne_coupent_pas_la_surveillance(port, monkeypatch):
    _faux(monkeypatch, f"{BONJOUR} print('mesure x y', flush=True); input()")
    lances = []
    lancer = reception_service.Reception._launch

    async def compter(reception):
        await lancer(reception)
        lances.append(reception._process.pid)

    monkeypatch.setattr(reception_service.Reception, "_launch", compter)

    async def scenario():
        reception = reception_service.Reception()
        await reception.start()
        try:
            await _attendre(lambda: len(lances) >= 3)
            assert not reception._task.done()
        finally:
            await reception.stop()

    asyncio.run(scenario())
    assert len(set(lances)) == len(lances)


def test_mesures_transmises_a_l_api(port, monkeypatch):
    delivery_timing.reset()
    _faux(monkeypatch, f"{BONJOUR} print('mesure traitement_api_ms 12.5', flush=True); input()")

    async def scenario():
        reception = reception_service.Reception()
        await reception.start()
        try:
            await _attendre(lambda: delivery_timing.summary()[delivery_timing.PROCESSING]["mesures"] == 1)
        finally:
            await reception.stop()

    asyncio.run(scenario())
    assert delivery_timing.summary()[delivery_timing.PROCESSING]["mediane"] == 12.5
    delivery_timing.reset()


def test_suivi_ecrit_debut_fin_et_mesures():
    lecture, ecriture = os.pipe()
    supervision.connect(os.fdopen(ecriture, "wb"))
    try:
        with pytest.raises(ValueError), supervision.watched():
            delivery_timing.record(delivery_timing.PROCESSING, 3)
            raise ValueError
    finally:
        supervision._link.close()
        supervision.connect(None)
    with os.fdopen(lecture) as lignes:
        debut, mesure, fin = [ligne.split() for ligne in lignes]
    assert (debut[0], fin[0], debut[1]) == ("debut", "fin", fin[1])
    assert mesure == ["mesure", delivery_timing.PROCESSING, "3.0"]


def _empreinte(brut: bytes) -> str:
    return hashlib.sha256(b"a@b.fr\x00c@d.fr\x00" + brut).hexdigest()


def test_messages_interrompus_repris_un_par_un(db, monkeypatch):
    simultanes, pics = [], []

    def traiter(*_):
        simultanes.append(1)
        pics.append(len(simultanes))
        time.sleep(0.2)
        simultanes.pop()
        return False

    monkeypatch.setattr(smtp_inbound, "_deliver_once", traiter)
    for brut in (b"1", b"2", b"3"):
        rate_limit.reserve(smtp_inbound.ATTEMPT_SCOPE, _empreinte(brut), 3, 3600)
    fils = [threading.Thread(target=smtp_inbound.deliver, args=("a@b.fr", ["c@d.fr"], brut)) for brut in (b"1", b"2", b"3")]
    for fil in fils:
        fil.start()
    for fil in fils:
        fil.join()
    assert (len(pics), max(pics)) == (3, 1)


def test_attente_de_reprise_ne_compte_pas_comme_un_essai(db, monkeypatch):
    monkeypatch.setattr(smtp_inbound, "RESUMED_WAIT_SECONDS", 0.05)
    monkeypatch.setattr(smtp_inbound, "_deliver_once", lambda *_: pytest.fail("traité pendant une autre reprise"))
    rate_limit.reserve(smtp_inbound.ATTEMPT_SCOPE, _empreinte(b"1"), 3, 3600)
    with smtp_inbound.RESUMED:
        assert smtp_inbound.deliver("a@b.fr", ["c@d.fr"], b"1") is True
    assert rate_limit.count(smtp_inbound.ATTEMPT_SCOPE, _empreinte(b"1"), 3600) == 1


def test_lien_rompu_apres_une_remise_sans_effet():
    lecture, ecriture = os.pipe()
    supervision.connect(os.fdopen(ecriture, "wb", buffering=0))
    os.close(lecture)
    try:
        with supervision.watched():
            delivery_timing.record(delivery_timing.SUBMISSION, 3)
    finally:
        supervision._link.close()
        supervision.connect(None)


@pytest.mark.parametrize("deja, differe, attendu", [(0, True, 0), (1, True, 1), (2, True, 2), (1, False, 0)])
def test_message_differe_garde_ses_essais_interrompus(db, monkeypatch, deja, differe, attendu):
    monkeypatch.setattr(smtp_inbound, "_deliver_once", lambda *_: differe)
    for _ in range(deja):
        rate_limit.reserve(smtp_inbound.ATTEMPT_SCOPE, _empreinte(b"1"), 3, 3600)
    assert smtp_inbound.deliver("a@b.fr", ["c@d.fr"], b"1") is differe
    assert rate_limit.count(smtp_inbound.ATTEMPT_SCOPE, _empreinte(b"1"), 3600) == attendu


def test_cles_expirees_retirees_de_la_memoire(monkeypatch):
    envelope.forget()
    envelope._remember(1, "a", b"x")
    monkeypatch.setattr(config, "DEK_CACHE_SECONDS", 0.001)
    envelope._remember(2, "b", b"y")
    time.sleep(0.01)
    envelope.forget_expired()
    try:
        assert list(envelope._cache) == [(1, "a")]
    finally:
        envelope.forget()
