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


@pytest.mark.parametrize("environnement, reglages, message", [
    ("production", {"STRIPE_SECRET_KEY": "sk_test_" + "x" * 8}, "STRIPE_SECRET_KEY"),
    ("production", {"STRIPE_SECRET_KEY": "rk_test_" + "x" * 8}, "STRIPE_SECRET_KEY"),
    ("production", {"STRIPE_PUBLISHABLE_KEY": "pk_test_" + "x" * 8}, "STRIPE_PUBLISHABLE_KEY"),
    ("production", {"STRIPE_SECRET_KEY": "pk_live_" + "x" * 8}, "STRIPE_SECRET_KEY"),
    ("staging", {"STRIPE_SECRET_KEY": "rk_live_" + "x" * 8}, "STRIPE_SECRET_KEY"),
    ("staging", {"STRIPE_PUBLISHABLE_KEY": "pk_live_" + "x" * 8}, "STRIPE_PUBLISHABLE_KEY"),
])
def test_chaque_environnement_garde_ses_propres_cles_de_paiement(environnement, reglages, message):
    resultat = demarrer(APP_ENV=environnement, **reglages)
    assert resultat.returncode != 0
    assert message in resultat.stderr
    assert "x" * 8 not in resultat.stderr


@pytest.mark.parametrize("environnement, secrete, publique", [
    ("production", "", ""),
    ("staging", "", ""),
    ("production", "sk_live_", "pk_live_"),
    ("production", "rk_live_", "pk_live_"),
    ("staging", "sk_test_", "pk_test_"),
    ("staging", "rk_test_", "pk_test_"),
    ("development", "sk_test_", "pk_test_"),
])
def test_les_cles_de_paiement_attendues_sont_acceptees(environnement, secrete, publique):
    resultat = demarrer(APP_ENV=environnement, STRIPE_SECRET_KEY=secrete and secrete + "x" * 8, STRIPE_PUBLISHABLE_KEY=publique and publique + "x" * 8)
    assert resultat.returncode == 0, resultat.stderr
