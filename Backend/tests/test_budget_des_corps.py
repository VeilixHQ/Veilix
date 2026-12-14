import asyncio

import httpx
from fastapi import FastAPI, Request


def _application(limite: int, verrou: asyncio.Event) -> FastAPI:
    from app.core.body_budget import BodyBudget

    application = FastAPI()

    @application.post("/lent")
    async def lent(request: Request):
        corps = await request.body()
        await verrou.wait()
        return {"taille": len(corps)}

    @application.get("/sante")
    async def sante():
        return {"ok": True}

    application.add_middleware(BodyBudget, limit=limite)
    return application


def test_corps_refuses_au_dela_du_budget_puis_acceptes_une_fois_liberes():
    async def scenario():
        verrou = asyncio.Event()
        application = _application(1000, verrou)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=application), base_url="http://essai") as client:
            premiere = asyncio.create_task(client.post("/lent", content=b"x" * 800))
            await asyncio.sleep(0.05)
            refusee = await client.post("/lent", content=b"x" * 800)
            lecture = await client.get("/sante")
            verrou.set()
            acceptee = await premiere
            apres = await client.post("/lent", content=b"x" * 800)
        return refusee, lecture, acceptee, apres

    refusee, lecture, acceptee, apres = asyncio.run(scenario())
    assert refusee.status_code == 503
    assert refusee.headers["retry-after"]
    assert lecture.status_code == 200
    assert acceptee.status_code == 200 and acceptee.json() == {"taille": 800}
    assert apres.status_code == 200


def test_budget_libere_apres_une_erreur():
    async def scenario():
        verrou = asyncio.Event()
        verrou.set()
        application = _application(1000, verrou)

        @application.post("/erreur")
        async def erreur(request: Request):
            await request.body()
            raise RuntimeError("panne")

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=application, raise_app_exceptions=False), base_url="http://essai") as client:
            for _ in range(3):
                await client.post("/erreur", content=b"x" * 800)
            return await client.post("/lent", content=b"x" * 800)

    assert asyncio.run(scenario()).status_code == 200


def test_budget_actif_sur_l_api():
    from app.core import config
    from app.core.body_budget import BodyBudget
    from app.main import app

    [reglage] = [middleware for middleware in app.user_middleware if middleware.cls is BodyBudget]
    assert reglage.kwargs["limit"] == config.REQUEST_BODY_BUDGET_BYTES
    assert 32 * 1024 * 1024 <= config.REQUEST_BODY_BUDGET_BYTES <= 128 * 1024 * 1024


def test_connexions_simultanees_bornees_dans_l_image():
    from pathlib import Path

    commande = next(ligne for ligne in (Path(__file__).resolve().parent.parent / "docker" / "Dockerfile").read_text().splitlines() if ligne.startswith("CMD"))
    assert "--limit-concurrency" in commande
    valeur = commande.split("--limit-concurrency", 1)[1].split()[0].strip('"]')
    assert valeur == "${API_LIMIT_CONCURRENCY:-400}"
