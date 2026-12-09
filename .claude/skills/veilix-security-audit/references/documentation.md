# Domaine : documentation et promesses publiques

Les README sont la promesse de sécurité faite aux utilisateurs. Une promesse fausse les expose sans qu'ils le sachent.

## DOC-01 Inventaire des promesses
- Vérifier : extraire chaque affirmation de sécurité ou de confidentialité du README français et anglais (pas de journaux, contenu non stocké, chiffrement par compte, pas de traceur, pas de récupération par email, blob de récupération illisible par le serveur, délai de correction des failles).
- Où : `README.md`, `README.en.md`, `LICENSE`.
- Constat : la liste sert de base au tableau « Promesses publiques vérifiées » du rapport. Chaque promesse est confrontée au code lors de la phase transverse.

## DOC-02 Cohérence entre versions
- Vérifier : les versions française et anglaise disent la même chose sur la sécurité, et concordent avec `veilix-frontend/app/securite`, `app/transparence` et `public/.well-known/security.txt`.
- Faille si : une version promet plus que l'autre ou que le code.

## DOC-03 Informations sensibles
- Vérifier : la documentation ne donne ni nom d'hôte interne, ni identifiant de compte de prestataire, ni procédure qui affaiblit la sécurité d'un auto-hébergeur (par exemple des valeurs par défaut présentées comme suffisantes en production).
- Faille si : information exploitable ou conseil dangereux pour l'auto-hébergement.
