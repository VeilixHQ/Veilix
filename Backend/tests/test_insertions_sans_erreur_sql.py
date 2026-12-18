import pytest
from sqlalchemy import event

from tests.conftest import entetes, inscrire
from tests.test_domaines_personnalises import catch_all_actif, dns, mailgun_domaines  # noqa: F401
from tests.test_recuperation import moyen


@pytest.fixture
def erreurs_sql():
    from app.db.session import engine

    vues = []

    def noter(contexte):
        vues.append(type(contexte.original_exception).__name__)

    event.listen(engine, "handle_error", noter)
    yield vues
    event.remove(engine, "handle_error", noter)


def _alias(db, client):
    from app.models.alias import Alias

    cle = inscrire(client)
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    assert reponse.status_code == 200, reponse.text
    return db.get(Alias, reponse.json()["id"])


def test_route_de_reponse_deja_connue_sans_erreur_sql(client, db, erreurs_sql):
    from app.models.reply_route import ReplyRoute
    from app.services import reply_service

    alias = _alias(db, client)
    jeton = reply_service.route_hash(alias.id, "jean@exemple.org")
    assert reply_service._store_route(db, alias, jeton, "jean@exemple.org") is True
    assert reply_service._store_route(db, alias, jeton, "jean@exemple.org") is False
    assert db.query(ReplyRoute).count() == 1
    assert erreurs_sql == []


def test_expediteur_deja_connu_sans_erreur_sql(client, db, erreurs_sql):
    from app.models.alias_sender import AliasSender
    from app.services import leak_service

    alias = _alias(db, client)
    assert leak_service._remember(db, alias, "d" * 64) is True
    assert leak_service._remember(db, alias, "d" * 64) is False
    assert db.query(AliasSender).count() == 1
    assert erreurs_sql == []


def test_moyen_de_recuperation_en_double_sans_erreur_sql(client, erreurs_sql):
    cle = inscrire(client)
    corps = moyen()
    assert client.post("/recovery", headers=entetes(cle), json=corps).status_code == 201
    reponse = client.post("/recovery", headers=entetes(cle), json=corps)
    assert reponse.status_code == 409 and reponse.json()["detail"] == "RECOVERY_EXISTS"
    assert erreurs_sql == []


def test_alias_catch_all_deja_cree_sans_erreur_sql(client, emails, dns, mailgun_domaines, db, erreurs_sql):
    from app.models.custom_domain import CustomDomain
    from app.services import alias_service

    cle = inscrire(client, plan="pack")
    catch_all_actif(client, cle, emails, dns)
    domaine = db.query(CustomDomain).one()
    premier = alias_service.create_catch_all_alias(db, domaine, f"contact@{domaine.domain}", "exemple.org")
    second = alias_service.create_catch_all_alias(db, domaine, f"contact@{domaine.domain}", "exemple.org")
    assert premier is not None and second is not None and second.id == premier.id
    assert erreurs_sql == []
