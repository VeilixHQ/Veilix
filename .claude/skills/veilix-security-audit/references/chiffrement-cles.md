# Domaine : chiffrement et gestion des clés

Modèle de Veilix : chaque compte a une clé de données (DEK) qui chiffre en AES-256-GCM les adresses de destination, l'adresse de contact, les expéditeurs bloqués et les correspondants. La DEK est enveloppée par une clé maîtresse (KEK) gardée hors de la base : variable d'environnement, OpenBao/Vault Transit ou Scaleway Key Manager. Les emails peuvent être chiffrés en PGP/MIME avec la clé publique de l'utilisateur. Un HMAC (`HMAC_SECRET`) sert aux recherches déterministes et aux compartiments de limitation.

## CRYPTO-01 AES-GCM : nonces
- Vérifier : nonce de 96 bits tiré de `os.urandom` ou `secrets` à chaque chiffrement, jamais un compteur réinitialisable, jamais dérivé du message.
- Où : `Backend/app/core/encryption.py`, `Backend/app/core/envelope.py`.
- Faille si : nonce fixe, prévisible ou réutilisé avec la même clé.

## CRYPTO-02 AES-GCM : données associées (AAD)
- Vérifier : le chiffré est lié à son contexte (compte, colonne, type de donnée) par l'AAD, pour empêcher de copier le chiffré d'un compte dans un autre ou d'une colonne dans une autre.
- Où : `encryption.py`, `envelope.py`, `Backend/app/services/privacy.py`.
- Faille si : pas d'AAD, donc un attaquant qui écrit en base peut déplacer un chiffré.

## CRYPTO-03 Format et versionnage
- Vérifier : le format du chiffré porte une version et un identifiant de clé, le déchiffrement refuse les versions inconnues, et aucune voie de repli ne déchiffre en clair ou avec une clé héritée sans le signaler.
- Où : `encryption.py`, `envelope.py`, `reencryption_service.py`.
- Faille si : repli silencieux vers un ancien schéma plus faible, ou valeur en clair acceptée comme si elle était chiffrée.

## CRYPTO-04 KEK et providers
- Vérifier : la KEK locale est validée (longueur, base64) au démarrage, l'appli refuse de démarrer en production sans KEK, et les providers Transit et Scaleway utilisent TLS vérifié, des délais d'expiration et des erreurs qui ne divulguent ni jeton ni clé.
- Où : `Backend/app/core/kek.py`, `Backend/app/core/config.py`.
- Faille si : KEK par défaut, `verify=False`, jeton de provider journalisé, démarrage possible sans clé.

## CRYPTO-05 Séparation des clés
- Vérifier : `ENCRYPTION_KEY`, `HMAC_SECRET` et la KEK servent chacun un seul usage, et aucun n'a de valeur par défaut utilisable (voir `HMAC_SECRET or ""` dans `rate_limit.py`).
- Où : `config.py`, `rate_limit.py`, `mailgun.py`, `privacy.py`.
- Faille si : HMAC avec une clé vide en production, ou même clé pour chiffrer et pour signer.

## CRYPTO-06 Recherches déterministes
- Vérifier : les empreintes HMAC utilisées pour rechercher des données chiffrées (adresses, expéditeurs) normalisent l'entrée (casse, espaces, Unicode) de façon cohérente, et ne permettent pas de comparer des données entre comptes si ce n'est pas voulu.
- Où : `privacy.py`, `sender_block_service.py`, `destination_service.py`.
- Faille si : contournement d'un blocage par variation de casse, ou corrélation entre comptes.

## CRYPTO-07 Rechiffrement et rotation
- Vérifier : le rechiffrement est transactionnel, idempotent, reprend après interruption sans perte, ne laisse aucune copie en clair, et la requête SQL brute signalée par les outils (`text(...)`) n'est pas injectable.
- Où : `Backend/app/services/reencryption_service.py`, `Backend/scripts/chiffrement_par_compte.py`.
- Faille si : perte ou double chiffrement en cas d'échec, SQL construit avec une entrée.

## CRYPTO-08 PGP
- Vérifier : la clé publique importée est validée (pas de clé privée acceptée, algorithme et taille minimaux, expiration, révocation), elle est bien liée au compte, l'email chiffré ne laisse pas l'objet ni des en-têtes sensibles en clair sans le dire, et l'analyse d'une clé malveillante (très grande, très imbriquée) ne bloque pas le serveur.
- Où : `Backend/app/services/pgp_service.py`, `Backend/app/routes/pgp.py`, `components/settings/PgpPanel.tsx`.
- Faille si : clé privée stockée, clé faible acceptée, déni de service par une clé géante.

## CRYPTO-09 Aléa
- Vérifier : tout identifiant ou secret (alias, jeton, code, nonce, sel) vient de `secrets` ou `os.urandom`, jamais de `random`, `uuid1` ou `time`.
- Où : grep de `import random`, `random.`, `uuid1`, `time.time()` utilisés comme secret.
- Faille si : alias ou jeton prévisible.

## CRYPTO-10 Fuites par les erreurs et le temps
- Vérifier : un échec de déchiffrement renvoie une erreur générique, les comparaisons de secrets utilisent `hmac.compare_digest`, et aucune exception ne remonte le clair ou la clé.
- Où : tous les `except` autour de `decrypt`, toutes les comparaisons `==` sur des secrets.
- Faille si : oracle de déchiffrement, comparaison `==` sur un secret.

## CRYPTO-11 Promesse « chiffré au repos »
- Vérifier : chaque donnée que le README et la page Transparence disent chiffrée l'est vraiment dans les modèles et les migrations, et rien n'est conservé en clair dans une autre table ou un cache.
- Où : `Backend/app/models/*.py`, `Backend/migrations/versions/*.py`, `README.md`, `veilix-frontend/app/transparence/page.tsx`.
- Faille si : une colonne promise chiffrée est en clair, ou une copie en clair existe ailleurs.
