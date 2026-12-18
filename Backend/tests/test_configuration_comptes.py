import pytest

from tests.test_stalwart import demarrer


def test_production_complete_demarre_sans_ancienne_cle_maitresse_avec_un_gestionnaire_de_cles():
    resultat = demarrer(ENCRYPTION_KEY="")
    assert resultat.returncode == 0, resultat.stderr


def test_une_ancienne_cle_maitresse_fournie_reste_controlee():
    resultat = demarrer(ENCRYPTION_KEY="abc")
    assert resultat.returncode != 0
    assert "ENCRYPTION_KEY" in resultat.stderr


@pytest.mark.parametrize("reglages, message", [
    ({"HMAC_SECRET": "h" * 31}, "HMAC_SECRET"),
    ({"HMAC_SECRET": ""}, "HMAC_SECRET"),
    ({"PASSKEY_LEGACY_ACCEPTED_UNTIL": ""}, "PASSKEY_LEGACY_ACCEPTED_UNTIL"),
    ({"KEK_PROVIDER": "local", "APP_ENV": "staging", "ENCRYPTION_KEY": ""}, "ENCRYPTION_KEY"),
])
def test_production_refuse_une_configuration_des_comptes_incomplete(reglages, message):
    resultat = demarrer(**reglages)
    assert resultat.returncode != 0
    assert message in resultat.stderr
