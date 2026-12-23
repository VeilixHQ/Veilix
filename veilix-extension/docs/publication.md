# Publication et mises à jour

## Avant la première publication

Il faut un compte développeur du Chrome Web Store (payant une fois), un compte sur addons.mozilla.org (gratuit) et, pour Edge, un compte Partner Center. Ces comptes appartiennent à Veilix.

1. `npm ci && npm run verifier`, puis les [tests manuels](tests-manuels.md).
2. Envoyer `dist/veilix-chrome-<version>.zip` au Chrome Web Store et `dist/veilix-firefox-<version>.zip` à Mozilla.
3. Reprendre la fiche ci-dessous et les images de `docs/captures/`.
4. Une fois l'extension acceptée, renseigner `EXTENSION_CHROME_URL` et `EXTENSION_FIREFOX_URL` dans la configuration du serveur, puis reconstruire le site : la page `/extension` remplace le téléchargement manuel par le bouton du magasin.

## Versions

La version est celle de `package.json`. L'augmenter à chaque envoi, puis lancer `npm run build` et `npm run publier`. Les archives sont reproductibles : le même code donne le même fichier.

Les navigateurs mettent à jour seuls les extensions installées depuis un magasin. L'installation manuelle ne se met pas à jour : il faut remplacer le dossier et recharger l'extension.

Demander une permission de plus désactive l'extension jusqu'à l'accord de l'utilisateur : à éviter, sinon à annoncer.

Mozilla peut demander les sources : fournir ce dossier, la version de Node.js et la commande `npm ci && npm run build`.

## Fiche

**Nom** : Veilix, alias e-mail

**Résumé** : Créez, retrouvez et insérez vos alias Veilix dans les champs e-mail, sans donner votre adresse.

**Description**

> Donnez une adresse différente à chaque site, sans quitter le formulaire.
>
> Une icône apparaît dans les champs e-mail. Un clic propose l'alias déjà utilisé sur ce site, ou en crée un nouveau et l'insère. Rien n'est envoyé à votre place.
>
> Depuis la barre d'outils : recherchez vos alias, copiez-les, désactivez-les ou associez-les à un site.
>
> L'extension n'enregistre pas votre navigation et ne contient ni publicité ni mesure d'audience. Son code est public.
>
> Un abonnement Veilix est nécessaire.

**Résumé (anglais)** : Create, find and insert your Veilix aliases in email fields, without giving out your address.

**Description (anglais)**

> Give each site a different address without leaving the form.
>
> An icon appears in email fields. One click offers the alias already used on that site, or creates a new one and inserts it. Nothing is submitted for you.
>
> From the toolbar: search your aliases, copy them, disable them or link them to a site.
>
> The extension does not record your browsing and contains no ads or audience measurement. Its code is public.
>
> A Veilix subscription is required.

**Catégorie** : confidentialité et sécurité, ou productivité selon le magasin.

**But unique** (Chrome) : créer et insérer des alias e-mail Veilix dans les formulaires.

**Justification des permissions** : reprendre le tableau de [securite.md](securite.md).

**Données déclarées** : informations d'authentification et activité de navigation limitée au nom du site où vous agissez. Non vendues, non utilisées à d'autres fins.

**Règles de confidentialité** : `https://veilix.fr/confidentialite`
