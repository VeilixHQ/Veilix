import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import sitemap_dates as dates

CHEMINS = ("app", "lib", "content", "components/landing")


class DatesDuSitemap(unittest.TestCase):
    def setUp(self):
        self.dossier = tempfile.TemporaryDirectory()
        self.addCleanup(self.dossier.cleanup)
        racine = Path(self.dossier.name)
        self.site = racine / "veilix-frontend"
        for chemin in CHEMINS:
            shutil.copytree(dates.FRONT / chemin, self.site / chemin)
        remplacements = {
            "ROOT": racine,
            "FRONT": self.site,
            "PAGES_TEXT": self.site / "lib" / "translations-pages.ts",
            "PAGES_META": self.site / "lib" / "content" / "site-pages.ts",
            "ROUTES": self.site / "lib" / "i18n-routes.ts",
            "POSTS": [self.site / "content" / "blog", self.site / "content" / "blog-en"],
            "HOME_SOURCES": [self.site / source.relative_to(dates.FRONT) for source in dates.HOME_SOURCES],
        }
        for nom, valeur in remplacements.items():
            patch = mock.patch.object(dates, nom, valeur)
            patch.start()
            self.addCleanup(patch.stop)

    def pages_changees(self, chemin, avant, apres):
        pages = ("", "/pricing", "/securite", "/faq", "/beta", "/blog", "/temp-mail", "/transparence", "/comparatif/meilleurs-alias-email")
        empreintes = {page: dates.page_hash(page) for page in pages}
        fichier = self.site / chemin
        texte = fichier.read_text()
        self.assertIn(avant, texte)
        fichier.write_text(texte.replace(avant, apres, 1))
        return {page for page in pages if dates.page_hash(page) != empreintes[page]}

    def test_le_contenu_dune_page_change_sa_date_et_elle_seule(self):
        self.assertEqual(self.pages_changees("lib/content/comparatif.tsx", "SimpleLogin", "Autre"), {"/comparatif/meilleurs-alias-email"})
        self.assertEqual(self.pages_changees("lib/content/temp-mail.tsx", "YOPmail", "Autre"), {"/temp-mail"})
        self.assertEqual(self.pages_changees("lib/pricing-faq.ts", "Veilix", "Autre"), {"/pricing"})

    def test_la_version_anglaise_compte(self):
        self.assertEqual(self.pages_changees("app/en/transparency/page.tsx", "import", "import  "), {"/transparence"})
        self.assertEqual(self.pages_changees("app/en/security/page.tsx", "import", "import  "), {"/securite"})

    def test_titre_et_description_dune_seule_page(self):
        self.assertEqual(self.pages_changees("lib/content/site-pages.ts", "Questions fréquentes", "Vos questions"), {"/faq"})

    def test_accueil_suit_ses_textes(self):
        self.assertEqual(self.pages_changees("lib/translations-home.ts", "Comparer les offres", "Voir les offres"), {""})

    def test_un_nouvel_article_change_la_liste_du_blog(self):
        avant = dates.page_hash("/blog")
        (self.site / "content" / "blog" / "nouvel-article.json").write_text("{}")
        self.assertNotEqual(dates.page_hash("/blog"), avant)

    def test_les_outils_partages_ne_changent_aucune_date(self):
        self.assertEqual(self.pages_changees("lib/content/i18n.ts", "import", "import  "), set())


if __name__ == "__main__":
    unittest.main()
