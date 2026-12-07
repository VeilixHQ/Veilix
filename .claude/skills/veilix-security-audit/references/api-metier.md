# Domaine : API métier, données et base

Couvre `Backend/app/main.py`, la configuration, la base, les modèles, les schémas, les migrations et les routes et services qui ne relèvent pas des autres domaines (alias, destinations, domaines, facturation, bêta, lancement, pack, outils, statistiques, préférences).

## API-01 Configuration et démarrage
- Vérifier : en production, l'appli refuse de démarrer si un secret manque ou garde une valeur d'exemple. `IS_PRODUCTION` est dérivé de façon fiable, la documentation OpenAPI est coupée, et `CORS_ORIGINS` n'accepte ni `*` ni une liste vide mal interprétée.
- Où : `Backend/app/core/config.py`, `Backend/app/main.py`.
- Faille si : démarrage en production avec un secret vide, CORS trop large, docs exposées.

## API-02 En-têtes et CORS
- Vérifier : les en-têtes de sécurité sont appliqués aux réponses d'erreur (500, 422) comme aux autres, CORS n'autorise que les en-têtes nécessaires, et `allow_credentials` reste à `False`.
- Où : `Backend/app/main.py`.
- Faille si : en-têtes absents sur certaines réponses, origine reflétée.

## API-03 Injection SQL
- Vérifier : chaque `text(...)`, `execute(...)`, f-string ou `%` dans une requête, y compris dans les migrations, ne contient que des constantes ou des paramètres liés.
- Où : grep de `text(`, `execute(`, `f"SELECT`, `f"UPDATE`, `f"DELETE`, `format(` dans `Backend/`.
- Faille si : une donnée venant du client ou de la base atteint une requête par concaténation.

## API-04 Validation des entrées
- Vérifier : chaque corps de requête passe par un schéma Pydantic avec des bornes (longueur, motif, nombre d'éléments), et les paramètres de chemin et de requête sont typés et bornés (pagination, filtres, tri).
- Où : `Backend/app/schemas/*.py`, signatures des routes.
- Faille si : champ libre sans limite, `dict` ou `Any` non validé, pagination illimitée.

## API-05 Assignation de masse
- Vérifier : aucun service ne fait `setattr` ou `**payload` d'un objet du client sur un modèle, pour empêcher de modifier `plan`, `status`, `credits`, `key_id` ou les champs admin.
- Où : services `alias_service.py`, `destination_service.py`, `domain_service.py`, `billing_service.py`, routes `preferences.py`.
- Faille si : un client change son plan, son quota ou l'objet d'un autre.

## API-06 Logique métier : quotas, crédits, plans
- Vérifier : quotas d'alias, de destinations et crédits vérifiés côté serveur, de façon atomique (pas de condition de course entre lecture et écriture), et plans payants non activables sans paiement vérifié.
- Où : `Backend/app/plans.py`, `billing_service.py`, `pack_service.py`, `launch_service.py`, `routes/billing.py`, `routes/pack.py`.
- Faille si : dépassement de quota par requêtes parallèles, activation gratuite d'un plan.

## API-07 Paiement et webhooks de facturation
- Vérifier : tout retour de paiement est vérifié par signature ou par appel serveur au prestataire, l'identifiant de transaction est à usage unique, et le montant et la devise sont contrôlés.
- Où : `routes/billing.py`, `billing_service.py`, `routes/pack.py`.
- Faille si : activation par simple redirection, rejeu d'un paiement.

## API-08 Destinations : preuve de possession
- Vérifier : une adresse de destination n'est utilisée qu'après confirmation par un lien ou un code imprévisible, à usage unique et expirant, et la confirmation n'est pas devinable ni réutilisable sur un autre compte.
- Où : `destination_service.py`, `routes/destination.py`, `models/destination.py`.
- Faille si : Veilix sert à envoyer du spam vers une adresse non confirmée.

## API-09 Domaines personnalisés
- Vérifier : la propriété d'un domaine est prouvée par DNS (TXT aléatoire), un domaine déjà revendiqué ne peut pas être volé, et la fonction désactivée (`CUSTOM_DOMAINS_ENABLED`) est vraiment inaccessible.
- Où : `domain_service.py`, `routes/domain.py`, `models/custom_domain.py`.
- Faille si : prise de contrôle d'un domaine, route active malgré le drapeau.

## API-10 Outils publics et requêtes sortantes
- Vérifier : les outils publics (mot de passe compromis, etc.) n'envoient que le préfixe de hash (k-anonymat), ne journalisent rien, et toute requête sortante a une URL fixe, un délai d'expiration et une taille de réponse bornée (pas de SSRF).
- Où : `routes/tools.py`, `Backend/app/services/pwned_service.py`.
- Faille si : mot de passe ou hash complet envoyé, URL contrôlable.

## API-11 Bêta, lancement et acquisition
- Vérifier : les inscriptions publiques sont limitées en débit, ne divulguent pas si une adresse est déjà inscrite, stockent l'email chiffré comme promis, et le paramètre de canal (`X-Client-Source`, utm) n'est pas injecté ailleurs.
- Où : `routes/beta.py`, `routes/launch.py`, `beta_service.py`, `launch_service.py`, `acquisition_service.py`, `models/beta.py`, `models/launch.py`, `models/acquisition.py`.
- Faille si : énumération d'emails, email en clair, spam d'inscriptions.

## API-12 Statistiques et export RGPD
- Vérifier : les statistiques et l'export ne renvoient que les données du demandeur, et l'export ne contient pas de secrets serveur (empreintes, chiffrés bruts inutiles).
- Où : `routes/stats.py`, routes d'export.
- Faille si : données d'autres comptes, ou secrets dans l'export.

## API-13 Erreurs et journaux
- Vérifier : aucune trace d'exception ni de détail SQL n'est renvoyée au client, et aucun journal ne contient d'adresse, de keyId ou de contenu. Le journal d'accès d'uvicorn est désactivé, vérifier que rien ne le remplace.
- Où : `main.py`, tous les `logging.`, `print(`, `detail=`.
- Faille si : fuite d'informations internes, journal d'activité contraire aux promesses.

## API-14 Base et migrations
- Vérifier : contraintes d'unicité et clés étrangères sur ce qui doit être unique (alias, keyId, jetons), suppression en cascade cohérente avec la suppression de compte, et migrations sans donnée sensible écrite en dur.
- Où : `Backend/app/models/*.py`, `Backend/migrations/versions/*.py`, `Backend/app/db/*.py`, `Backend/app/core/database.py`.
- Faille si : doublon possible menant à une confusion de compte, données orphelines après suppression.

## API-15 Planificateur
- Vérifier : les tâches planifiées (envoi bêta, digest) ne s'exécutent pas en double sur plusieurs instances, et ne traitent que des données valides.
- Où : `Backend/app/core/scheduler.py`.
- Faille si : envoi multiple d'emails, verrou absent.
