import asyncio
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
import uvicorn
from fastapi import HTTPException

from app.core import config, rate_limit
from app.db import slots
from app.db.slots import Slots
from tests.conftest import entetes, inscrire


@pytest.fixture
def serveur(client):
    from app.main import app

    prise = socket.socket()
    prise.bind(("127.0.0.1", 0))
    configuration = uvicorn.Config(app, log_config=None, access_log=False, lifespan="off", limit_concurrency=400)
    instance = uvicorn.Server(configuration)
    fil = threading.Thread(target=instance.run, kwargs={"sockets": [prise]}, daemon=True)
    fil.start()
    while not instance.started:
        time.sleep(0.01)
    yield f"http://127.0.0.1:{prise.getsockname()[1]}"
    instance.should_exit = True
    fil.join(10)
    prise.close()


def test_un_compte_ne_bloque_pas_l_api_par_des_requetes_simultanees(client, serveur, monkeypatch):
    monkeypatch.setattr(rate_limit, "DAILY_LIMIT", 1000)
    presse, voisin = inscrire(client), inscrire(client)
    durees = []

    def requete(_):
        return httpx.patch(f"{serveur}/alias/999999/disable", headers=entetes(presse), timeout=40).status_code

    def voisinage(_):
        time.sleep(0.2)
        debut = time.monotonic()
        code = httpx.get(f"{serveur}/key/me", headers=entetes(voisin), timeout=40).status_code
        durees.append(time.monotonic() - debut)
        return code

    with ThreadPoolExecutor(310) as executeur:
        charge = executeur.map(requete, range(300))
        autres = executeur.map(voisinage, range(5))
        codes = list(charge)
        assert set(autres) == {200}
    assert set(codes) == {404, 503}
    assert codes.count(404) >= config.DB_REQUEST_SLOTS_PER_CALLER + slots.MAX_WAITING_PER_CALLER
    assert max(durees) < 5


def test_quarante_requetes_simultanees_d_un_compte_sont_toutes_servies(client, serveur, monkeypatch):
    monkeypatch.setattr(rate_limit, "DAILY_LIMIT", 1000)
    cle = inscrire(client)
    with ThreadPoolExecutor(40) as executeur:
        codes = executeur.map(lambda _: httpx.patch(f"{serveur}/alias/999999/disable", headers=entetes(cle), timeout=40).status_code, range(40))
        assert set(codes) == {404}


def test_places_limitees_par_appelant_puis_au_total():
    async def essai():
        places = Slots(total=3, per_caller=2, wait_seconds=0.1)
        tenues = [places.held(["a"]), places.held(["a"])]
        for place in tenues:
            await place.__aenter__()
        with pytest.raises(HTTPException) as refus:
            await places.held(["a"]).__aenter__()
        assert refus.value.status_code == 503 and refus.value.headers["Retry-After"]
        async with places.held(["b"]):
            with pytest.raises(HTTPException):
                await places.held(["c"]).__aenter__()
        for place in tenues:
            await place.__aexit__(None, None, None)
        async with places.held(["a"]), places.held(["a"]), places.held(["c"]):
            pass
        assert places._lane().callers == {}
        assert places._lane().total.value == 3

    asyncio.run(essai())


def test_un_appelant_ne_remplit_pas_la_file_d_attente():
    async def essai():
        places = Slots(total=2, per_caller=1, wait_seconds=5)
        async with places.held(["a"]):
            attentes = [asyncio.create_task(places.held(["a"]).__aenter__()) for _ in range(slots.MAX_WAITING_PER_CALLER)]
            await asyncio.sleep(0.05)
            with pytest.raises(HTTPException) as refus:
                await places.held(["a"]).__aenter__()
            assert refus.value.status_code == 503
            async with places.held(["b"]):
                pass
            for attente in attentes:
                attente.cancel()
            await asyncio.gather(*attentes, return_exceptions=True)
        assert places._lane().callers == {}

    asyncio.run(essai())


def test_place_rendue_quand_l_attente_est_abandonnee():
    async def essai():
        places = Slots(total=1, per_caller=1, wait_seconds=5)
        async with places.held(["a"]):
            attente = asyncio.create_task(places.held(["b"]).__aenter__())
            await asyncio.sleep(0.01)
            attente.cancel()
            with pytest.raises(asyncio.CancelledError):
                await attente
        async with places.held(["b"]):
            pass
        assert places._lane().callers == {}

    asyncio.run(essai())
