# Domaine : dépendances et secrets

## DEP-01 Dépendances JavaScript
- Vérifier : chaque avis de `npm-audit.json` de gravité moyenne ou plus. Pour chacun : paquet direct ou transitif, dépendance d'exécution ou de développement, fonction vulnérable réellement atteinte par le code ou la build, et version corrigée disponible.
- Où : `outils/npm-audit.json`, `veilix-frontend/package.json`, `veilix-frontend/package-lock.json`.
- Pour `next` en particulier : croiser chaque avis avec l'usage réel (`proxy.ts` qui porte la CSP, `next/image` et l'optimiseur d'images, routes serveur, cache). Le contournement du proxy annule la CSP de tout le site.
- Constat : un avis sur un paquet présent en production (`next`, `zod`, `sharp`) est un constat à part entière. Un avis uniquement en développement est noté avec une gravité réduite, sauf s'il s'exécute en CI avec des secrets.

## DEP-02 Dépendances Python
- Vérifier : les sorties `pip-audit-*.json`, les versions épinglées exactement (`==`), et l'absence d'index ou de source de paquets non officiels (`--extra-index-url`, URL git).
- Où : `Backend/requirements.txt`, `Backend/requirements-dev.txt`.
- Faille si : version vulnérable, plage non épinglée, source non fiable.

## DEP-03 Paquets suspects
- Vérifier : les noms de dépendances directes contre les fautes de frappe connues (typosquatting), et les scripts `postinstall` ou `prepare` inattendus dans `package.json`.
- Où : `package.json`, `requirements*.txt`.
- Faille si : paquet inconnu ou script d'installation inattendu.

## DEP-04 Secrets dans l'arbre
- Vérifier : chaque détection de `detect-secrets-arbre.json` (et de gitleaks s'il a tourné). Ouvrir la ligne et classer : vrai secret, valeur de test, valeur d'exemple ou faux positif. Le rapport cite le fichier, la ligne et le type, jamais la valeur.
- Où : `outils/detect-secrets-arbre.json`.
- Faille si : vrai secret (clé d'API, mot de passe, clé privée, jeton) commité.

## DEP-05 Secrets dans l'historique
- Vérifier : `secrets-historique-disparus.json`. Pour chaque entrée, retrouver le commit et dire si le secret a pu être actif. Un secret retiré de l'arbre reste exposé dans un dépôt public tant qu'il n'est pas révoqué.
- Où : `outils/secrets-historique-disparus.json`, `git show <commit>`.
- Faille si : secret réel présent dans un commit, même ancien. La correction est la révocation, pas la réécriture d'historique seule.

## DEP-06 Fichiers d'exemple et d'exclusion
- Vérifier : `.env.example` (racine, `Backend/`, `veilix-frontend/`) ne contient que des valeurs vides ou factices, et `.gitignore` exclut `.env`, `.env.*` (sauf les exemples), les clés, les sauvegardes de base, `.next`, `node_modules` et les dossiers de sortie d'outils (`.agent-seo/`).
- Où : `**/.env.example`, `**/.gitignore`, `.gitattributes`.
- Faille si : vraie valeur, ou fichier sensible non ignoré.

## DEP-07 Licence et promesses publiques
- Vérifier : les promesses de sécurité du README (pas de journaux, contenu non stocké, chiffrement par compte, pas de traceur) sont vérifiées par les autres domaines. Noter ici toute promesse qu'aucun domaine n'a pu confirmer.
- Où : `README.md`, `README.en.md`.
- Constat : une promesse fausse est un constat de gravité au moins moyenne, car elle trompe les utilisateurs sur leur exposition.
