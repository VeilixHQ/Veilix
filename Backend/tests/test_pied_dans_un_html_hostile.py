import time
from html.parser import HTMLParser
from types import SimpleNamespace

import pytest

from app.core import config
from app.services import action_service

PIED = "/action#t="
HOSTILES = {
    "corps dans un lien": "<html><body><p>Bonjour</p><a href='https://attaquant.test/x#</body'>Voir ma facture</a></html>",
    "lien double jamais ferme": '<body><p>Bonjour</p><a href="https://attaquant.test/x#',
    "lien simple jamais ferme": "<body><p>Bonjour</p><a href='https://attaquant.test/x#",
    "lien sans guillemet": "<body><p>Bonjour</p><a href=https://attaquant.test/x#",
    "balise jamais fermee": "<body><p>Bonjour</p><a ",
    "attribut title": "<body><img src=\"https://attaquant.test/i\" title='</body></html>",
    "commentaire jamais ferme": "<body><p>Bonjour</p><!-- </body>",
    "style jamais ferme": "<body><style>p{background:url(https://attaquant.test/?</body>",
    "script jamais ferme": "<body><script>var x = '</body>",
    "zone de texte": "<body><form action='https://attaquant.test/'><textarea name=x></body></html>",
    "titre": "<title></body></html>",
    "TITRE EN CAPITALES": "<TITLE></BODY></HTML>",
}


class Lecture(HTMLParser):
    CDATA_CONTENT_ELEMENTS = ("script", "style")

    def __init__(self):
        super().__init__()
        self.balises, self.commentaires, self.texte = [], [], []

    def handle_starttag(self, tag, attrs):
        self.balises.append((tag, dict(attrs)))

    def handle_comment(self, data):
        self.commentaires.append(data)

    def handle_data(self, data):
        self.texte.append(data)


def _avec_pied(html):
    data = {"text": "x", "html": html}
    action_service.add_footer(data, SimpleNamespace(id=7, alias_email="r@alias.test", action_epoch=0), "reply+" + "a" * 32 + "@alias.veilix-tests.fr")
    return data["html"]


def _lire(html):
    lecture = Lecture()
    lecture.feed(html)
    lecture.close()
    return lecture


@pytest.mark.parametrize("nom", HOSTILES)
def test_les_jetons_ne_quittent_jamais_les_liens_du_pied(nom):
    lecture = _lire(_avec_pied(HOSTILES[nom]))
    porteurs = [(tag, nom_attribut, valeur) for tag, attrs in lecture.balises for nom_attribut, valeur in attrs.items() if PIED in (valeur or "")]
    assert [(tag, attribut) for tag, attribut, _ in porteurs] == [("a", "href")] * 2
    assert all(valeur.startswith(f"{config.FRONTEND_URL}{PIED}") for _, _, valeur in porteurs)
    assert not any(PIED in morceau for morceau in lecture.commentaires + lecture.texte)


def test_le_pied_reste_avant_la_fin_d_un_message_ordinaire():
    rendu = _avec_pied("<html><body><p>Bonjour</p></body></html>\r\n")
    assert rendu.startswith("<html><body><p>Bonjour</p>") and rendu.endswith("</p></body></html>\r\n")
    assert "</style>" not in rendu and "</script>" not in rendu
    assert "".join(_lire(rendu).texte).strip().startswith("BonjourReçu par Veilix via r@alias.test")


def test_une_lettre_qui_s_allonge_en_minuscule_ne_decale_pas_le_pied():
    assert _avec_pied("İ" * 5 + "</body>").startswith("İ" * 5 + "<!--")


@pytest.mark.parametrize("morceau", ["</body", "<title", "</body>\n", " ", "<!--"])
def test_un_message_enorme_reste_rapide(morceau):
    debut = time.monotonic()
    _avec_pied(morceau * (8_000_000 // len(morceau)))
    assert time.monotonic() - debut < 10
