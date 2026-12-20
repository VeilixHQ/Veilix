from datetime import datetime, timedelta, timezone
from email.utils import format_datetime

import pytest

from app.core import config, delivery_timing
from tests.outils_stalwart import ADRESSE_REELLE
from tests.test_stalwart import alias, client_stalwart, smtp, stalwart, transferer

JETON = "jeton-statistiques-de-test-0123456789"
MAINTENANT = datetime(2026, 12, 20, 18, 0, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def mesures_vides():
    delivery_timing.reset()
    yield
    delivery_timing.reset()


def _recu(il_y_a: timedelta) -> tuple[str, str]:
    return ("Received", f"from mail.exemple.org by mx.veilix-tests.fr (Stalwart) with ESMTPS id 1a2b; {format_datetime(MAINTENANT - il_y_a)}")


def test_attente_lue_sur_le_received_le_plus_recent():
    entetes = [_recu(timedelta(seconds=3)), _recu(timedelta(hours=2))]
    assert delivery_timing.upstream_seconds(entetes, MAINTENANT) == 3


@pytest.mark.parametrize("entetes", [
    [],
    [("Received", "from mail.exemple.org by mx.veilix-tests.fr")],
    [("Received", "from mail.exemple.org; pas une date")],
    [_recu(timedelta(seconds=-60))],
    [_recu(timedelta(days=30))],
])
def test_attente_ignoree_si_l_horodatage_est_absent_ou_aberrant(entetes):
    assert delivery_timing.upstream_seconds(entetes, MAINTENANT) is None


def test_fuseau_inconnu_lu_comme_utc():
    entetes = [("Received", "from mail.exemple.org by mx.veilix-tests.fr; Sun, 20 Dec 2026 17:59:30 -0000")]
    assert delivery_timing.upstream_seconds(entetes, MAINTENANT) == 30


def test_resume_sans_mesure():
    resume = delivery_timing.summary()
    assert resume["fenetre"] == delivery_timing.WINDOW
    assert all(resume[nom] == {"mesures": 0} for nom in delivery_timing.NAMES)


def test_resume_en_quantiles_sur_une_fenetre_glissante():
    for valeur in range(delivery_timing.WINDOW + 100):
        delivery_timing.record(delivery_timing.PROCESSING, valeur)
    resume = delivery_timing.summary()[delivery_timing.PROCESSING]
    assert resume["mesures"] == delivery_timing.WINDOW
    assert resume["mediane"] == 600
    assert resume["p90"] == 1000
    assert resume["max"] == delivery_timing.WINDOW + 99


def test_un_transfert_alimente_les_trois_mesures(smtp, alias, stalwart):
    delivery_timing.reset()
    reponse = transferer(smtp, alias)
    assert reponse.code == 250
    assert stalwart.envoyes_a(ADRESSE_REELLE)
    resume = delivery_timing.summary()
    for nom in delivery_timing.NAMES:
        assert resume[nom]["mesures"] == 1
    assert resume[delivery_timing.UPSTREAM]["max"] < 60
    assert 0 <= resume[delivery_timing.SUBMISSION]["max"] <= resume[delivery_timing.PROCESSING]["max"]


def test_les_mesures_ne_contiennent_aucune_donnee_du_message(smtp, alias, client_stalwart, monkeypatch):
    monkeypatch.setattr(config, "STATS_API_TOKEN", JETON)
    transferer(smtp, alias)
    reponse = client_stalwart.get("/stats/delivery", headers={"Authorization": f"Bearer {JETON}"})
    assert reponse.status_code == 200
    texte = reponse.text
    assert "@" not in texte and "exemple" not in texte and "Facture" not in texte
    assert set(reponse.json()) == {"fenetre", *delivery_timing.NAMES}


def test_les_mesures_exigent_le_jeton_de_statistiques(client_stalwart, monkeypatch):
    monkeypatch.setattr(config, "STATS_API_TOKEN", JETON)
    assert client_stalwart.get("/stats/delivery").status_code == 404
    assert client_stalwart.get("/stats/delivery", headers={"Authorization": "Bearer faux"}).status_code == 404
