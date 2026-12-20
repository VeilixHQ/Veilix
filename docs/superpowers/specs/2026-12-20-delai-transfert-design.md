# Délai de transfert des alias — conception

## Intention

Veilix est un service Premium : un message adressé à un alias doit arriver le plus vite possible dans la boîte réelle, sans rien céder sur la qualité (vérifications SPF, DKIM, DMARC, filtre anti-spam, chiffrement PGP, gestion des rebonds, délivrabilité par TEM).

## Constat (mesures du 20 décembre 2026)

- TEM, 125 envois du 13 au 20 décembre : en régime normal 0,5 à 1,7 s entre l'acceptation par TEM et la remise au destinataire. Les retards de 36 s à 7 min (rafale du 15 décembre) et d'environ 1 h (14 décembre) viennent du freinage automatique de TEM sur un domaine récent. Aucun nouvel essai n'a eu lieu.
- Stalwart applique les intervalles de reprise par défaut (2, 5, 10, 15, 30 min, 1 h, 2 h, 24 h) : tout report demandé par l'API (`451`, `452`) ou toute panne passagère coûte au moins 2 minutes.
- L'API ouvre une connexion HTTPS neuve vers le gestionnaire de clés à chaque clé de données hors cache (5 min) : une poignée de main TLS de plus par message pour un titulaire peu actif, et une seconde pour la clé de service de la copie de secours.
- Aucune mesure du temps passé dans la chaîne Veilix.

## Objectifs

- Ramener les cas lents de plusieurs minutes à quelques secondes.
- Raccourcir le chemin normal sur la part maîtrisée par Veilix.
- Mesurer chaque transfert, sans aucune donnée personnelle.

## Hors objectifs et anti-objectifs

- Pas d'envoi direct à la place de TEM, pas de changement d'offre TEM (IP dédiée déconseillée sous 10 000 messages par mois).
- Pas de raccourcissement du cache des clés ni d'affaiblissement d'une vérification.
- Aucune adresse, aucun objet, aucun identifiant de message dans les journaux.

## Approches

- **A, retenue** : régler finement la chaîne actuelle (reprises courtes, connexions réutilisées, mesure).
- B, écartée : l'API enverrait directement à TEM sans repasser par Stalwart. Gain de quelques dixièmes de seconde, au prix d'une réécriture des rebonds, de la copie de secours et de l'envoi direct.
- C, écartée pour l'instant : offre Scale de TEM avec IP dédiée. Engagement de 30 jours, montée en charge de 3 à 6 semaines pendant laquelle les délais seraient pires.

## Conception

1. **Reprises courtes dans Stalwart** (`plan.ndjson`). File `local` (vers l'API) : 5 s, 15 s, 30 s, 1 min, 2 min, 5 min, 10 min, 15 min, 30 min, 1 h, 2 h, 24 h. File `remote` (vers TEM et l'envoi direct) : 30 s, 1 min, 2 min, 5 min, 10 min, 15 min, 30 min, 1 h, 2 h, 24 h. Expiration inchangée à 2 jours ; la dernière tentative reste vers 28 h.
2. **Connexion persistante au gestionnaire de clés** (`kek.py`) : un client HTTPS partagé, avec maintien de la connexion, mêmes délais d'attente et même traitement des erreurs.
3. **Mesure** (`smtp_inbound.py`) : une ligne de journal par remise interne, avec l'attente en amont (horodatage du `Received` ajouté par Stalwart) et la durée de traitement par l'API, en millisecondes.
4. **Connexion SMTP réutilisée entre l'API et Stalwart** : décidée sur mesure dans le test de bout en bout ; mise en œuvre seulement si l'ouverture et l'authentification pèsent réellement.
5. **TEM** : demande au support Scaleway de relever la limite de débit (texte fourni, envoi par le titulaire du compte).

## Laissé au réalisateur

Le nom des messages de journal, la forme des tests, et la valeur exacte des intervalles dans les limites ci-dessus.
