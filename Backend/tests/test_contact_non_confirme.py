from datetime import timedelta

import pytest

from app.core import config
from app.models.key import Key
from app.services import beta_service, key_service
from tests.conftest import entetes, nouvelle_cle
from tests.outils_paiement import inscrire_sans_code

VICTIME = "victime@example.com"


@pytest.fixture
def ouvert(monkeypatch, stripe):
    maintenant = beta_service.now_utc()
    monkeypatch.setattr(config, "PUBLIC_BETA_AT", maintenant - timedelta(days=2))
    monkeypatch.setattr(config, "LAUNCH_AT", maintenant - timedelta(days=1))


def _renouveler(client, cle):
    neuve = nouvelle_cle()
    reponse = client.post("/key/rotate", headers=entetes(cle), json={"key_id": neuve})
    assert reponse.status_code == 200
    return neuve


def test_renouvellement_sans_paiement_n_ecrit_pas_au_contact(client, emails, db, ouvert):
    cle = inscrire_sans_code(client, VICTIME)
    avant = len(emails)
    for _ in range(key_service.ROTATIONS_PER_DAY):
        cle = _renouveler(client, cle)
    assert [envoi for envoi in emails[avant:] if envoi["to"] == VICTIME] == []


@pytest.mark.parametrize("champs", [
    {"status": "active"},
    {"subscription_status": "canceled"},
    {"subscription_status": "trialing"},
])
def test_renouvellement_d_un_compte_deja_paye_previent_le_contact(client, emails, db, ouvert, champs):
    cle = inscrire_sans_code(client, VICTIME)
    db.query(Key).update(champs)
    db.commit()
    avant = len(emails)
    _renouveler(client, cle)
    assert len([envoi for envoi in emails[avant:] if envoi["to"] == VICTIME]) == 1
