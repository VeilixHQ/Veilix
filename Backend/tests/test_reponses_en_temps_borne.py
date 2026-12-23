import gzip
import threading
import time
import tracemalloc

import pytest

from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.outils_stalwart import ADRESSE_REELLE, RESULTATS_OK, livraison, livrer, message_brut
from tests.test_reception_et_reponses import adresse_de_reponse, recevoir
from tests.test_stalwart import ACCEPTE, _reponse_avec_piece, alias, client_stalwart, smtp, stalwart, transferer

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

UN_MEGA = 1024 * 1024
PLAFOND_REGEX = 0.25
PROPRIETAIRE = "alice@example.com"


def _nettoyeur():
    from app.services import privacy

    return privacy.Scrubber({ADRESSE_REELLE: "a1@alias.veilix-tests.fr"})


def _chrono(fonction, *arguments):
    debut = time.perf_counter()
    fonction(*arguments)
    return time.perf_counter() - debut


def _meilleur(fonction, *arguments, essais=3):
    return min(_chrono(fonction, *arguments) for _ in range(essais))


def _sauts(motif: bytes) -> bytes:
    return b"A" * 16 + motif * (UN_MEGA // len(motif)) + b"!"


ENTREES_ENCODEES_HOSTILES = {
    "crlf": _sauts(b"\r\n"),
    "cr": _sauts(b"\r"),
    "crlf litteral": _sauts(b"\\r\\n"),
    "br puis lf": _sauts(b"<br>\n"),
    "br majuscule": _sauts(b"<BR/>\r\n"),
    "espaces puis lf": _sauts(b" \t\n"),
    "suites courtes": b"A" * 15 + b"!" + (b"A" * 15 + b"\n") * (UN_MEGA // 16),
    "suites rompues": (b"A" * 16 + b"\n!") * (UN_MEGA // 18),
}


@pytest.mark.parametrize("nom", sorted(ENTREES_ENCODEES_HOSTILES))
def test_recherche_des_suites_encodees_lineaire_sur_un_mega(nom):
    from app.services import privacy

    entree = ENTREES_ENCODEES_HOSTILES[nom]

    def parcourir():
        for correspondance in privacy._ENCODED_RUN.finditer(entree):
            list(privacy._run_chunks(privacy._joined_run(correspondance.group(0)), 20))

    assert _meilleur(parcourir) < PLAFOND_REGEX


@pytest.mark.parametrize("nom", sorted(ENTREES_ENCODEES_HOSTILES))
def test_inspection_d_une_piece_hostile_d_un_mega_en_temps_borne(nom):
    nettoyeur = _nettoyeur()
    assert _meilleur(nettoyeur.assess, ENTREES_ENCODEES_HOSTILES[nom]) < 0.5


BALISAGES_HOSTILES = {
    "chevrons ouverts": "<" * UN_MEGA,
    "balises sans fin": "<a " * (UN_MEGA // 3),
    "attributs sans fin": "<a b=" * (UN_MEGA // 5),
    "guillemets ouverts": '<a b="' * (UN_MEGA // 6),
    "guillemets fermes": '<a b="x" ' * (UN_MEGA // 9),
    "commentaires ouverts": "<!--" * (UN_MEGA // 4),
    "sauts de ligne html": "<br" + " " * UN_MEGA,
    "entites": "&#" * (UN_MEGA // 2),
    "entites longues": "&#" + "1" * UN_MEGA + ";",
    "entites hexadecimales longues": "&#x" + "0" * UN_MEGA + "41;",
}


@pytest.mark.parametrize("nom", sorted(BALISAGES_HOSTILES))
def test_texte_sans_balises_lineaire_sur_un_mega(nom):
    from app.services import privacy

    assert _meilleur(privacy.html_to_text, BALISAGES_HOSTILES[nom]) < PLAFOND_REGEX * 4


@pytest.mark.parametrize("nom", sorted(BALISAGES_HOSTILES))
def test_corps_html_hostile_d_un_mega_nettoye_en_temps_borne(nom):
    assert _meilleur(_nettoyeur().html, BALISAGES_HOSTILES[nom]) < 0.5


PDF_HOSTILES = {
    "flux sans fin": b"%PDF-1.4\n" + b"stream\n" * (UN_MEGA // 7),
    "flux vides": b"%PDF-1.4\n" + b"stream\nendstream\n" * (UN_MEGA // 17),
    "chaines hexadecimales ouvertes": b"%PDF-1.4\n" + b"<" + b"0" * UN_MEGA,
    "tableaux ouverts": b"%PDF-1.4\n" + b"[" * UN_MEGA,
    "parentheses ouvertes": b"%PDF-1.4\n[" + b"(" * UN_MEGA,
    "echappements": b"%PDF-1.4\n[(" + b"\\" * UN_MEGA,
    "echappements de lettres": b"%PDF-1.4\n[(" + b"\\n" * (UN_MEGA // 2),
    "echappements octaux": b"%PDF-1.4\n[(" + b"\\1" * (UN_MEGA // 2),
}


@pytest.mark.parametrize("nom", sorted(PDF_HOSTILES))
def test_pdf_hostile_d_un_mega_inspecte_en_temps_borne(nom):
    assert _meilleur(_nettoyeur().assess, PDF_HOSTILES[nom]) < 0.5


@pytest.mark.parametrize("nom", sorted(PDF_HOSTILES))
def test_recherche_dans_un_pdf_hostile_lineaire(nom):
    from app.services import privacy

    entree = PDF_HOSTILES[nom]
    assert _meilleur(privacy._pdf_strings, entree) < PLAFOND_REGEX


def test_inspection_d_une_piece_de_60_octets_reste_instantanee():
    charge = b"A" * 16 + b"\r\n" * 22 + b"!"
    assert _meilleur(_nettoyeur().assess, charge) < 0.25


def test_reponse_avec_piece_de_61_octets_par_le_chemin_reel(client_stalwart, stalwart, alias, smtp):
    debut = time.perf_counter()
    _reponse_avec_piece(smtp, stalwart, alias, "notes.bin", b"A" * 16 + b"\r\n" * 22 + b"!", "application/octet-stream")
    assert time.perf_counter() - debut < 1


@pytest.mark.parametrize("motif", [b"\r\n", b"\\r\\n", b"<br>\n"])
def test_piece_a_sauts_de_ligne_repetes_traitee_en_temps_borne(client_stalwart, stalwart, alias, smtp, motif):
    debut = time.monotonic()
    _reponse_avec_piece(smtp, stalwart, alias, "notes.txt", b"A" * 16 + motif * 40 + b"!", "text/plain")
    assert time.monotonic() - debut < 1


class _Battement:
    def __init__(self):
        self.pire = 0.0
        self._arret = False
        self._fil = threading.Thread(target=self._tourner, daemon=True)

    def _tourner(self):
        dernier = time.perf_counter()
        while not self._arret:
            time.sleep(0.005)
            maintenant = time.perf_counter()
            self.pire = max(self.pire, maintenant - dernier)
            dernier = maintenant

    def __enter__(self):
        self._fil.start()
        return self

    def __exit__(self, *args):
        self._arret = True
        self._fil.join(5)


@pytest.mark.parametrize("charge", [b"A" * 16 + b"\r\n" * 23 + b"!", "<" * 120_000])
def test_nettoyage_ne_gele_pas_les_autres_fils(charge):
    nettoyeur = _nettoyeur()
    with _Battement() as battement:
        if isinstance(charge, str):
            nettoyeur.html(charge)
        else:
            nettoyeur.reveals(charge)
    assert battement.pire < 0.3


def test_html_a_chevrons_ouverts_en_temps_borne():
    assert _chrono(_nettoyeur().html, "<p>alice@example.com</p>" + "<" * 80_000) < 0.5


def test_pdf_a_flux_non_fermes_en_temps_borne():
    assert _chrono(_nettoyeur().reveals, b"%PDF-1.4\n" + b"stream\n" * 16_000) < 0.5


def _repondre(smtp, stalwart, alias, **options):
    transferer(smtp, alias)
    retour = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    brut = message_brut(retour, expediteur=ADRESSE_REELLE, sujet="Re: Facture", **options)
    with _Battement() as battement:
        debut = time.perf_counter()
        code = livrer(smtp, livraison(retour, brut, resultats=resultats)).code
        duree = time.perf_counter() - debut
    return code, duree, battement.pire


def test_reponse_html_hostile_ne_gele_pas_l_api(client_stalwart, stalwart, alias, smtp):
    code, duree, gel = _repondre(smtp, stalwart, alias, html="<" * 120_000)
    assert code == ACCEPTE and duree < 1.0 and gel < 0.5


def test_reponse_avec_pdf_hostile_ne_gele_pas_l_api(client_stalwart, stalwart, alias, smtp):
    piece = ("note.pdf", b"%PDF-1.4\n" + b"stream\n" * 30_000, "application/pdf")
    code, duree, gel = _repondre(smtp, stalwart, alias, pieces=[piece])
    assert code == ACCEPTE and duree < 1.0 and gel < 0.5


@pytest.fixture
def alias_actif(client, emails):
    cle = inscrire(client)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": PROPRIETAIRE}).json()
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})
    emails.clear()
    return {"cle": cle, **alias}


def test_corps_html_de_120_kio_nettoye_en_moins_de_2_s(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    retour = adresse_de_reponse(emails[0])
    debut = time.perf_counter()
    reponse = recevoir(client, retour, expediteur=f"Alice <{PROPRIETAIRE}>", subject="Re: Facture", **{"body-html": "<" * 120000})
    assert reponse.json() == {"status": "replied"}
    assert time.perf_counter() - debut < 2


def test_piece_pdf_de_140_kio_inspectee_en_moins_de_2_s(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    retour = adresse_de_reponse(emails[0])
    fichiers = [("attachment-1", ("note.pdf", b"%PDF-1.4\n" + b"stream\n" * 20000, "application/pdf"))]
    debut = time.perf_counter()
    reponse = recevoir(client, retour, expediteur=f"Alice <{PROPRIETAIRE}>", fichiers=fichiers, subject="Re: Facture")
    assert reponse.json() == {"status": "replied"}
    assert time.perf_counter() - debut < 2


def test_inspection_d_une_bombe_de_100_kio_reste_sous_128_mo():
    from app.services import privacy

    bombe = gzip.compress(b"A" * (99 * UN_MEGA), compresslevel=9)
    nettoyeur = privacy.Scrubber({PROPRIETAIRE: "a@alias.veilix-tests.fr"}, protected=(PROPRIETAIRE,))
    tracemalloc.start()
    try:
        _, verdict = nettoyeur.screen(("x.gz", bombe, "application/gzip"), 1)
        _, pic = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert verdict == privacy.UNVERIFIABLE
    assert pic < 128 * UN_MEGA


def test_reponse_avec_bombes_gzip_traitee_sous_128_mo_et_5_s(client, emails, alias_actif):
    recevoir(client, alias_actif["alias_email"])
    retour = adresse_de_reponse(emails[0])
    bombe = gzip.compress(b"A" * (99 * UN_MEGA), compresslevel=9)
    fichiers = [(f"attachment-{rang}", (f"piece-{rang}.gz", bombe, "application/gzip")) for rang in (1, 2)]
    tracemalloc.start()
    debut = time.perf_counter()
    try:
        reponse = recevoir(client, retour, expediteur=f"Alice <{PROPRIETAIRE}>", fichiers=fichiers, subject="Re: Facture")
        _, pic = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert reponse.json() == {"status": "replied"}
    assert pic < 128 * UN_MEGA and time.perf_counter() - debut < 5


def test_variante_unicode_de_l_adresse_ne_fait_pas_echouer_le_nettoyage():
    from app.services import privacy

    nettoyeur = privacy.Scrubber({"sophie.kim@gmail.com": "a@alias.veilix-tests.fr"}, protected=("sophie.kim@gmail.com",))
    assert "gmail.com" not in nettoyeur.text("Écrire à \u017fophie.kim@gmail.com")
    assert nettoyeur.content("Écrire à \u017fophie.kim@gmail.com".encode()) is not None


CORPS_SANS_FIN_DE_BALISE = {
    "balises body repetees": "<body " * 170_000,
    "balises body collees": "<BODY\t" * 170_000 + "fin",
}


@pytest.mark.parametrize("nom", sorted(CORPS_SANS_FIN_DE_BALISE))
def test_avis_insere_dans_un_corps_html_hostile_d_un_mega_en_temps_borne(nom):
    from app.services import inbound_service, pgp_service

    corps = CORPS_SANS_FIN_DE_BALISE[nom]
    debut = time.perf_counter()
    assert inbound_service._html_notice(corps, "<p>avis</p>") == f"<p>avis</p>{corps}"
    assert pgp_service._with_legacy_html(corps, ["Subject: x"]).endswith(corps)
    assert time.perf_counter() - debut < 0.5


@pytest.mark.parametrize("ouverture", ["<body>", "<BODY class='a'>", "<html><head></head><body\nstyle=\"x\">", "<bodyguard><body>"])
def test_avis_insere_juste_apres_l_ouverture_du_corps(ouverture):
    from app.services import inbound_service, pgp_service

    assert inbound_service._html_notice(f"{ouverture}<p>texte</p>", "<p>avis</p>") == f"{ouverture}<p>avis</p><p>texte</p>"
    assert pgp_service._with_legacy_html(f"{ouverture}<p>texte</p>", ["x"]).startswith(f"{ouverture}<div ")


@pytest.mark.parametrize("prefixe", ["İ" * 40, "ǰŉΐ" * 20, "ß" * 5])
def test_avis_insere_au_bon_endroit_quand_la_casse_change_la_longueur(prefixe):
    from app.services import inbound_service, mime_service

    html = f"<html><!-- {prefixe} --><BODY class='a'><p>texte</p>"
    assert mime_service.body_open_end(html) == html.index("<p>texte")
    assert inbound_service._html_notice(html, "<p>avis</p>") == html.replace("<p>texte", "<p>avis</p><p>texte")
