# Publication et mises à jour

## Avant la première publication

L'API et le site qui gèrent l'extension doivent être en ligne avant l'envoi : les examinateurs s'en servent.

Il faut un compte développeur du Chrome Web Store (payant une fois), un compte Mozilla pour addons.mozilla.org et, pour Edge, un compte Partner Center. Ces comptes appartiennent à Veilix. Sur le Chrome Web Store :

- l'adresse e-mail du compte ne peut plus être changée ensuite, et l'adresse de contact doit être confirmée ;
- le nom d'éditeur est public ;
- Veilix vend un abonnement : se déclarer commerçant et renseigner l'adresse postale demandée ;
- l'examen dure de quelques jours à quelques semaines, l'accès à tous les sites pouvant l'allonger ;
- après acceptation, une publication différée doit être lancée sous 30 jours.

1. `npm ci && npm run verifier`, puis les [tests manuels](tests-manuels.md).
2. Envoyer `dist/veilix-chrome-<version>.zip` au Chrome Web Store, `dist/veilix-firefox-<version>.zip` et l'archive des sources à Mozilla (ordinateur seulement, pas Android).
3. Donner aux examinateurs un accès de test, voir plus bas.
4. Reprendre la fiche ci-dessous et les images de `docs/captures/` : `magasin-1` à `magasin-5` (1280 × 800) pour les captures, `magasin-tuile` (440 × 280) pour la petite vignette, `icones/128.png` pour l'icône.
5. Une fois l'extension acceptée, renseigner `EXTENSION_CHROME_URL` et `EXTENSION_FIREFOX_URL` dans la configuration du serveur, puis reconstruire le site : la page `/extension` remplace « Bientôt disponible » par le bouton du magasin. Le premier lien renseigné fait aussi apparaître l'extension dans les offres Pro et Pack de lancement : « Extension Firefox » tant que seul Firefox est prêt, « Extension navigateur » dès que Chrome l'est.

## Versions

La version est celle de `package.json`. L'augmenter à chaque envoi, puis lancer `npm run build`. Les archives sont reproductibles : le même code donne le même fichier.

Les navigateurs mettent à jour seuls les extensions installées depuis un magasin.

Demander une permission de plus désactive l'extension jusqu'à l'accord de l'utilisateur : à éviter, sinon à annoncer.

## Sources pour Mozilla

Le paquet est assemblé par esbuild : Mozilla demande donc les sources et doit retrouver le même résultat. `npm run sources` prépare `dist/veilix-sources-<version>.zip` (licence, dossier de l'extension, `package-lock.json`). À indiquer avec l'envoi :

> Ubuntu 24.04, Node.js 22.18 or newer, npm 10 or newer, and the `zip` command. From the archive root: `cd veilix-extension && npm ci && npm run build`. The result is in `dist/firefox`.

## Fiche

**Nom** : Veilix, alias e-mail

**Résumé** : Créez, retrouvez et insérez vos alias Veilix dans les champs e-mail, sans donner votre adresse.

**Description**

> Donnez une adresse différente à chaque site, sans quitter le formulaire.
>
> Cliquez dans un champ e-mail : l'extension propose l'alias déjà utilisé sur ce site, ou d'en créer un nouveau. Un clic l'insère. Rien n'est envoyé à votre place.
>
> Depuis la barre d'outils, cinq onglets : l'accueil pour le site ouvert, tous vos alias, un générateur (site, note, longueur, domaine), une page Protection qui montre les fuites possibles et les e-mails bloqués, et les réglages. L'extension s'ouvre aussi en grand dans un onglet, en clair ou en sombre.
>
> L'extension n'enregistre pas votre navigation et ne contient ni publicité ni mesure d'audience. Son code est public.
>
> Un abonnement Veilix est nécessaire.

**Résumé (anglais)** : Create, find and insert your Veilix aliases in email fields, without giving out your address.

**Description (anglais)**

> Give each site a different address without leaving the form.
>
> Click an email field: the extension suggests the alias already used on that site, or offers to create a new one. One click inserts it. Nothing is submitted for you.
>
> From the toolbar, five tabs: home for the current site, all your aliases, a generator (site, note, length, domain), a Protection page showing possible leaks and blocked email, and settings. The extension also opens in a full tab, in light or dark.
>
> The extension does not record your browsing and contains no ads or audience measurement. Its code is public.
>
> A Veilix subscription is required.

## Accès des examinateurs

Créer un compte réservé à cet usage, avec une offre active et une boîte confirmée, et ne jamais écrire sa phrase dans ce dépôt. Le mettre dans l'onglet « Test instructions » de Chrome et dans « Notes for Reviewers » de Mozilla :

> 1. Open https://veilix.fr/access and restore the account with this 12-word recovery phrase: (phrase).
> 2. Install the extension. The page https://veilix.fr/extension/connexion opens: click “Connecter l’extension”.
> 3. Open any page with an email field, for example a sign-up form. Click the email field, then “Create an alias”: the address is inserted, nothing is submitted.
> 4. Toolbar button: five tabs (home, aliases, generate, protection, settings) to search, copy, create, disable or delete aliases.

Supprimer ce compte après l'examen.

## Champs à remplir

**Catégorie** : confidentialité et sécurité si le magasin la propose, sinon outils ou productivité.

**Liens** : site `https://veilix.fr`, assistance `https://veilix.fr/contact`, adresse d'assistance `support@veilix.fr`.

**Paiement** (Mozilla) : cocher la case qui signale un achat nécessaire, l'extension demande un abonnement.

**Licence** (Mozilla) : GNU AGPL 3.0.

**But unique** (Chrome) :

> Create, find and insert the user's Veilix email aliases in email fields, and manage those aliases.

**Justification des permissions** (Chrome, une par champ) :

| Permission | Texte |
|---|---|
| `storage` | Keeps the device token and the user's settings on this device. |
| `activeTab` | Reads the current site name and inserts the chosen alias when the user opens the extension. |
| `alarms` | Checks the session and new alerts once an hour, only when the user has turned notifications on. Retries every 15 minutes to revoke a refused device, only if Veilix did not answer. |
| `notifications` (optional) | Warns about an ended session or a leaked alias, only if the user turns it on. |
| `https://api.veilix.fr/*` | The Veilix API, the only server contacted, to list and manage the user's aliases. |
| All sites | Shows the Veilix icon inside email fields on any site where the user may sign up. The script reads field attributes and labels, the form address and the page path to tell a sign-in from a sign-up, checks whether email fields are empty and whether copied text contains the alias it inserted, and only changes the field the user acts on. None of this is sent. |

**Code distant** : aucun, tout le code est dans le paquet.

**Données déclarées** : informations d'authentification et activité de navigation limitée au nom du site où vous agissez. Non vendues, non utilisées à d'autres fins.

**Règles de confidentialité** : `https://veilix.fr/confidentialite`
