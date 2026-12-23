import threading
import time

import pytest

from app.services import privacy, smtp_inbound
from tests.outils_stalwart import RESULTATS_OK, livraison, livrer, message_brut
from tests.test_stalwart import ACCEPTE, DIFFERE, alias, client_stalwart, smtp, stalwart

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

MIO = 1024 * 1024


@pytest.fixture
def budget(monkeypatch):
    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 480 * MIO)
    return smtp_inbound._Budget()


def test_une_grosse_inspection_attend_que_la_reception_se_vide(budget):
    assert budget.reserve(200 * MIO) and budget.reserve(200 * MIO)
    preteur = smtp_inbound._Lender(budget, 200 * MIO)
    assert not preteur.borrow(170 * MIO, 0.05)
    assert budget.used == 400 * MIO
    threading.Timer(0.2, budget.release, (200 * MIO,)).start()
    debut = time.monotonic()
    assert preteur.borrow(170 * MIO, 5)
    assert 0.1 < time.monotonic() - debut < 3
    assert not budget.reserve(200 * MIO)
    preteur.give_back(170 * MIO)
    assert budget.used == 200 * MIO


def test_un_tres_gros_message_seul_est_inspecte_sans_attendre(budget):
    assert budget.reserve(410 * MIO)
    preteur = smtp_inbound._Lender(budget, 410 * MIO)
    assert preteur.borrow(170 * MIO, 0.05)
    assert not budget.reserve(MIO)
    preteur.give_back(170 * MIO)
    assert budget.reserve(MIO)


@pytest.mark.parametrize("taille, attendu", [(100, privacy.LIGHT_MEMORY_BYTES), (3 * MIO, privacy.HEAVY_MEMORY_BYTES)])
def test_chaque_inspection_emprunte_puis_rend_sa_part(taille, attendu):
    mouvements = []

    class Preteur:
        def borrow(self, size, seconds):
            mouvements.append(size)
            return True

        def give_back(self, size):
            mouvements.append(-size)

    jeton = privacy.MEMORY.set(Preteur())
    try:
        assert privacy.Scrubber({"jean.dupont@exemple.org": "a@b.fr"}).assess(b"x" * taille) is None
    finally:
        privacy.MEMORY.reset(jeton)
    assert mouvements == [attendu, -attendu]


def test_une_inspection_sans_place_est_differee():
    class Plein:
        def borrow(self, size, seconds):
            return False

    jeton = privacy.MEMORY.set(Plein())
    try:
        with pytest.raises(privacy.Busy):
            privacy.Scrubber({"jean.dupont@exemple.org": "a@b.fr"}).assess(b"x" * 100)
    finally:
        privacy.MEMORY.reset(jeton)


def test_la_reponse_recue_partage_le_budget_de_la_reception(client_stalwart, stalwart, alias, smtp, monkeypatch):
    assert livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"]))).code == ACCEPTE
    retour = str(stalwart.remises[-1].message["Reply-To"].addresses[0].addr_spec)
    vus = []
    reel = smtp_inbound._Budget.borrow
    monkeypatch.setattr(smtp_inbound._Budget, "borrow", lambda self, held, size, seconds: vus.append((0 < held <= self.used, size)) or reel(self, held, size, seconds))
    titulaire = alias["destination_email"]
    resultats = RESULTATS_OK.replace("jean.dupont@exemple.org", titulaire).replace("exemple.org", titulaire.partition("@")[2])
    brut = message_brut(retour, expediteur=titulaire, pieces=[("note.txt", b"bonjour", "text/plain")])
    assert livrer(smtp, livraison(retour, brut, enveloppe=titulaire, resultats=resultats)).code == ACCEPTE
    assert vus and all(vu == (True, privacy.LIGHT_MEMORY_BYTES) for vu in vus)
    monkeypatch.setattr(smtp_inbound._Budget, "borrow", lambda self, held, size, seconds: False)
    autre = message_brut(retour, expediteur=titulaire, message_id="<autre@exemple.org>", pieces=[("note.txt", b"bonjour", "text/plain")])
    assert livrer(smtp, livraison(retour, autre, enveloppe=titulaire, resultats=resultats)).code == DIFFERE


def test_deux_reponses_qui_s_attendent_ne_se_bloquent_pas(budget):
    recus = []

    def reponse():
        assert budget.reserve(200 * MIO)
        depart.wait()
        preteur = smtp_inbound._Lender(budget, 200 * MIO)
        obtenu = preteur.borrow(170 * MIO, 10)
        recus.append(obtenu)
        if obtenu:
            preteur.give_back(170 * MIO)
        budget.release(200 * MIO)

    depart = threading.Barrier(2)
    debut = time.monotonic()
    fils = [threading.Thread(target=reponse) for _ in range(2)]
    [fil.start() for fil in fils]
    [fil.join() for fil in fils]
    assert sorted(recus) == [False, True] and time.monotonic() - debut < 2
    assert (budget.used, budget.waiting) == (0, 0)


def test_une_reponse_differee_faute_de_place_ne_consomme_pas_le_quota(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "REPLY_LIMIT_PER_KEY_HOUR", 1)
    assert livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"]))).code == ACCEPTE
    retour = str(stalwart.remises[-1].message["Reply-To"].addresses[0].addr_spec)
    titulaire = alias["destination_email"]
    resultats = RESULTATS_OK.replace("jean.dupont@exemple.org", titulaire).replace("exemple.org", titulaire.partition("@")[2])
    brut = message_brut(retour, expediteur=titulaire, pieces=[("note.txt", b"bonjour", "text/plain")])
    with monkeypatch.context() as plein:
        plein.setattr(smtp_inbound._Budget, "borrow", lambda self, held, size, seconds: False)
        for _ in range(3):
            assert livrer(smtp, livraison(retour, brut, enveloppe=titulaire, resultats=resultats)).code == DIFFERE
    assert livrer(smtp, livraison(retour, brut, enveloppe=titulaire, resultats=resultats)).code == ACCEPTE


def test_deux_reponses_du_meme_compte_ne_se_bloquent_pas(budget, monkeypatch):
    monkeypatch.setattr(privacy, "INSPECTION_WAIT_SECONDS", 10)
    resultats = []

    def reponse():
        assert budget.reserve(200 * MIO)
        depart.wait()
        jeton = privacy.MEMORY.set(smtp_inbound._Lender(budget, 200 * MIO))
        try:
            resultats.append(privacy.Scrubber({"jean.dupont@exemple.org": "a@b.fr"}, owner="un").assess(b"x" * 3 * MIO))
        except privacy.Busy:
            resultats.append("occupe")
        finally:
            budget.release(200 * MIO)
            privacy.MEMORY.reset(jeton)

    depart = threading.Barrier(2)
    debut = time.monotonic()
    fils = [threading.Thread(target=reponse) for _ in range(2)]
    [fil.start() for fil in fils]
    [fil.join() for fil in fils]
    assert sorted(resultats, key=str) == [None, "occupe"] and time.monotonic() - debut < 5
    assert (budget.used, budget.waiting) == (0, 0)
