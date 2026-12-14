# Domaine : authentification, autorisation, récupération

Modèle de Veilix : le navigateur dérive d'une graine un `keyId` de 64 caractères hexadécimaux. Ce `keyId` est l'unique secret d'authentification, envoyé dans l'en-tête `X-Veilix-Key-Id`. Le serveur stocke `h:` suivi du SHA-256 du `keyId`. Les jetons d'API `vlx_…` passent par `Authorization: Bearer`. La récupération passe par une passkey (PRF), un fichier ou une phrase BIP39.

Pour chaque contrôle : lire le code cité, suivre les appels jusqu'au bout, et ne conclure qu'avec une preuve dans le code.

## AUTH-01 Entropie et dérivation du keyId
- Vérifier : la graine vient de `crypto.getRandomValues` avec au moins 128 bits (12 mots BIP39), la dérivation (HKDF ou PBKDF2) sépare les usages (keyId, clé de signature) par des `info` distincts, et la troncature `slice(0, 32)` ne réduit pas l'entropie.
- Où : `veilix-frontend/lib/crypto.ts`, `veilix-frontend/lib/recovery.ts`.
- Faille si : graine courte, `Math.random`, même matériau réutilisé pour deux usages, phrase BIP39 sans checksum vérifié.

## AUTH-02 Le keyId comme secret porteur
- Vérifier : le keyId n'apparaît jamais dans une URL, un journal, une réponse d'erreur, un en-tête `Referer`, un événement d'analytics ou un message d'exception.
- Où : grep de `key_id`, `keyId`, `X-Veilix-Key-Id` dans tout le dépôt, `logging`, `print`, `detail=`.
- Faille si : le keyId en clair sort du navigateur ailleurs que dans l'en-tête, ou est journalisé côté serveur.

## AUTH-03 Stockage serveur et comparaison
- Vérifier : seul `stored_key_id` est persisté, la recherche se fait sur l'empreinte, et la migration « legacy » (`get_key_by_id`) ne permet ni de s'authentifier avec la forme stockée `h:…`, ni de confondre deux comptes.
- Où : `Backend/app/core/keys.py`, `Backend/app/services/key_service.py`, `Backend/app/core/security.py`.
- Faille si : on peut envoyer `h:<sha>` lu dans une fuite de base pour s'authentifier, ou un keyId legacy reste en clair.

## AUTH-04 Couverture de l'authentification sur chaque route
- Vérifier : lister chaque route de `Backend/app/routes/*.py` et noter sa dépendance (`get_current_key`, `require_key_header`, admin, aucune). Toute route sans authentification doit être publique par conception.
- Où : tous les décorateurs `@router.*`.
- Faille si : une route qui lit ou modifie des données de compte n'exige pas de clé.

## AUTH-05 Autorisation objet par objet (IDOR)
- Vérifier : chaque accès à un alias, une destination, un domaine, un jeton, une méthode de récupération ou une clé PGP filtre par `key_id` du demandeur dans la requête SQL elle-même, pas après coup.
- Où : services appelés par les routes, toutes les requêtes `db.query(...).filter(...)` avec un identifiant venant du client.
- Faille si : un identifiant fourni par le client suffit à lire ou modifier l'objet d'un autre compte.

## AUTH-06 Jetons d'API `vlx_`
- Vérifier : le jeton est généré avec `secrets`, stocké haché, comparé à temps constant, révocable, limité en portée (une route admin, de récupération ou de création de jeton doit refuser un jeton d'API si c'est l'intention, voir `require_key_header`), et `rate_identity` ne divulgue rien.
- Où : `Backend/app/services/api_token_service.py`, `Backend/app/routes/key.py`, `components/settings/ApiTokensPanel.tsx`.
- Faille si : un jeton d'API peut créer d'autres jetons, gérer la récupération, supprimer le compte, ou s'il est stocké en clair.

## AUTH-07 Administration
- Vérifier : comment `ADMIN_KEY_IDS` est lu et comparé, si une valeur vide accorde des droits, et si chaque route admin vérifie le droit.
- Où : `Backend/app/routes/admin.py`, `Backend/app/core/config.py`, `veilix-frontend/app/admin`.
- Faille si : liste vide ou mal découpée qui accorde l'accès, ou une route admin oubliée.

## AUTH-08 Récupération : énumération et force brute
- Vérifier : les routes de récupération ne révèlent pas l'existence d'un compte ou d'une méthode (mêmes codes, mêmes délais), sont limitées en débit par IP et par identifiant, et les blobs chiffrés ne sont utilisables qu'avec un secret détenu par l'utilisateur.
- Où : `Backend/app/routes/recovery.py`, `Backend/app/services/recovery_service.py`, `Backend/app/models/recovery.py`, `veilix-frontend/lib/recovery.ts`.
- Faille si : réponse différente selon l'existence, pas de limitation de débit, blob déchiffrable sans secret.

## AUTH-09 Passkey WebAuthn PRF
- Vérifier : challenge aléatoire à usage unique côté serveur s'il y en a un, `rpId` et origine fixés, sel PRF distinct par usage, et le blob chiffré par la sortie PRF utilise un AEAD avec un nonce aléatoire.
- Où : `veilix-frontend/lib/recovery.ts`, `hooks/usePasskeyAvailable.ts`, `components/settings/RecoveryPanel.tsx`, `Backend/app/services/recovery_service.py`.
- Faille si : challenge rejouable, sel constant partagé, chiffrement sans authentification.

## AUTH-10 Cycle de vie des clés
- Vérifier : les états `pending_payment`, `active` et suspendu sont respectés partout, la suppression de compte efface toutes les données liées (alias, destinations, jetons, récupération), et le délai d'inactivité côté front vide bien l'IndexedDB.
- Où : `key_service.py`, `routes/key.py`, `hooks/useInactivityTimeout.ts`, `lib/crypto.ts`.
- Faille si : une clé suspendue garde un accès par un autre chemin (jeton d'API), ou des données orphelines restent.

## AUTH-11 Codes d'accès bêta et scripts
- Vérifier : génération aléatoire forte, usage unique, comparaison à temps constant, limitation des essais, et les scripts n'acceptent pas d'entrée non validée.
- Où : `Backend/app/services/access_service.py`, `Backend/app/models/access_code.py`, `Backend/scripts/beta_codes.py`, `Backend/scripts/set_plan.py`.
- Faille si : code devinable ou réutilisable, essai illimité.

## AUTH-12 Client API du front
- Vérifier : `lib/api.ts` n'envoie l'en-tête de clé qu'à l'origine de l'API configurée, ne suit pas une URL fournie par l'utilisateur, et ne met pas le keyId en cache HTTP.
- Où : `veilix-frontend/lib/api.ts`, `hooks/useAuth.ts`.
- Faille si : l'URL de base est contrôlable, ou l'en-tête part vers un tiers.
