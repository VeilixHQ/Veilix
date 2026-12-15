# Domaine : flux d'email et webhooks

Modèle de Veilix : le serveur mail Stalwart remet les emails entrants et les avis de non-remise à l'API par SMTP (`smtp_inbound`, authentification par secret partagé), et consulte l'API à l'étape RCPT (`/email/inbound/stalwart/rcpt`). L'ancien chemin Mailgun (`POST /email/inbound`, `POST /email/events`, signés par HMAC avec horodatage et jeton anti-rejeu) subsiste tant que Mailgun n'est pas retiré. L'API retrouve l'alias, applique blocages, quotas et détection de fuite, chiffre en PGP si demandé, puis réexpédie. Les réponses passent par une route de réponse (`reply_route`) qui masque l'adresse réelle.

## MAIL-01 Signature Mailgun
- Vérifier : la signature est vérifiée avant toute lecture de données ou écriture en base, la clé vide fait échouer la vérification, la fenêtre d'horodatage est bornée dans les deux sens, la comparaison est à temps constant, et le jeton est consommé une seule fois de façon atomique (`claim_token`).
- Où : `Backend/app/core/mailgun.py`, `Backend/app/routes/email.py` (`_authenticate`, `inbound`, `events`).
- Faille si : un traitement a lieu avant la vérification, horodatage futur accepté, jeton rejouable après un échec (`release_token`).

## MAIL-02 Réception Stalwart et bascule d'envoi
- Vérifier : la réception SMTP exige le secret partagé (comparaison à temps constant) avant toute lecture du message, les avis de non-remise ne sont acceptés qu'avec un jeton d'enveloppe valide (`tag_valid`), un refus du relais n'entraîne un renvoi direct que pour un statut de format (`5.6.x`) signalé par notre propre serveur, l'envoi direct est plafonné par heure, et la copie de secours est chiffrée avec la clé de service, liée à son identifiant, et effacée après dix minutes.
- Où : `Backend/app/services/smtp_inbound.py`, `Backend/app/services/stalwart_service.py`, `Backend/app/services/relay_service.py`.
- Faille si : un avis forgé déclenche un renvoi, un refus pour spam ou politique est contourné par l'envoi direct, ou une copie reste lisible au-delà de son délai.

## MAIL-03 Taille et forme des charges
- Vérifier : la limite de taille (`_capped`) s'applique avant de lire le corps, le nombre et la taille des pièces jointes sont bornés, et les champs multipart sont validés.
- Où : `routes/email.py` (`_capped`, `_read_payload`, `_read_attachments`).
- Faille si : lecture complète en mémoire avant la limite, ou pièces jointes illimitées.

## MAIL-04 Résolution de l'alias et du destinataire
- Vérifier : le destinataire est normalisé (casse, `+tag`, domaine, Unicode) de façon cohérente avec la création d'alias, un alias désactivé ou supprimé ne réexpédie rien, et un domaine non géré est refusé.
- Où : `Backend/app/services/inbound_service.py`, `alias_service.py`.
- Faille si : contournement d'un alias désactivé par variation de casse ou de domaine.

## MAIL-05 Relais ouvert et usurpation
- Vérifier : impossible d'utiliser Veilix pour envoyer à une adresse arbitraire. Une route de réponse n'accepte que l'expéditeur propriétaire (adresse de destination vérifiée, plus SPF, DKIM et DMARC), et le jeton de réponse est imprévisible et lié à un alias et un correspondant.
- Où : `Backend/app/services/reply_service.py`, `Backend/app/models/reply_route.py`, `Backend/app/services/sender_auth.py`, `Backend/app/core/dmarc.py`.
- Faille si : un tiers peut écrire à l'adresse de réponse et faire partir un email depuis l'alias, ou forger l'expéditeur.

## MAIL-06 Injection d'en-têtes et réécriture
- Vérifier : les en-têtes réécrits (From, Reply-To, Subject, Message-ID) refusent les retours à la ligne et sont encodés selon la RFC 2047, l'adresse réelle n'apparaît dans aucun en-tête sortant (`Received`, `Return-Path`, `X-Original-To`, `Delivered-To`), et les en-têtes entrants dangereux sont retirés.
- Où : `Backend/app/services/delivery_service.py`, `email_service.py`, `reply_service.py`.
- Faille si : injection CRLF, ou fuite de l'adresse personnelle vers le correspondant.

## MAIL-07 Fuite de l'adresse réelle dans le corps et les rebonds
- Vérifier : un rebond ou une plainte renvoyés au correspondant ne contiennent pas l'adresse de destination, et les notifications envoyées à l'utilisateur ne contiennent pas de lien de suivi.
- Où : `routes/email.py` (`events`), `delivery_service.py`, `digest_service.py`.
- Faille si : l'expéditeur peut découvrir l'adresse réelle par un rebond.

## MAIL-08 Idempotence et concurrence
- Vérifier : `claim_message`, `complete_message` et `release_message` empêchent un double envoi en cas de reprise, et l'état est cohérent si le processus meurt entre les étapes.
- Où : `core/mailgun.py`, `routes/email.py` (`_process_once`, `_run_once`).
- Faille si : double livraison, ou blocage définitif d'un message légitime.

## MAIL-09 Anti-abus et limitation
- Vérifier : `_refuse_flooders`, les quotas par alias et par compte, et les limites par IP. L'IP vient de `CLIENT_IP_HEADER` : vérifier que cet en-tête est fixé par le proxy de confiance en production et ne peut pas être forgé par le client.
- Où : `routes/email.py`, `Backend/app/core/limiter.py`, `Backend/app/core/rate_limit.py`, `config.py`.
- Faille si : en-tête d'IP contrôlé par le client, donc limitation contournable.

## MAIL-10 Détection de fuite et blocage d'expéditeurs
- Vérifier : la période d'apprentissage et le blocage par domaine (sous-domaines inclus) ne se contournent pas par des variations (IDN, casse, point final), et l'expéditeur contrôlé par l'attaquant ne peut pas empoisonner l'apprentissage.
- Où : `leak_service.py`, `sender_block_service.py`, `models/alias_sender.py`, `models/blocked_sender.py`.
- Faille si : blocage contournable, faux négatif de détection.

## MAIL-11 Contenu des emails non stocké
- Vérifier : la promesse « contenu non stocké, aucun journal d'activité » est vraie : aucun corps, objet ou adresse en clair dans la base, les journaux ou les fichiers temporaires.
- Où : modèles `delivery.py`, `reply_route.py`, `alias_sender.py`, tous les `logging` et `print` du domaine.
- Faille si : objet, corps ou adresse conservés ou journalisés.

## MAIL-12 Paramètres Mailgun et scripts
- Vérifier : `mailgun_settings.py` n'expose pas la clé d'API, et `scripts/confirm_destination.py` ne permet pas de confirmer une destination sans preuve de possession.
- Où : `Backend/app/services/mailgun_settings.py`, `Backend/scripts/confirm_destination.py`.
- Faille si : clé journalisée, ou destination confirmée sans vérification.
