# Domaine : tests

Les tests ne sont pas exposés en production. On les audite pour trois raisons : ils peuvent contenir des secrets, ils montrent ce qui est réellement garanti, et leurs absences révèlent les zones non protégées contre une régression.

## TEST-01 Secrets et données réelles
- Vérifier : aucune clé réelle (Scaleway, Stripe, Vault), aucune adresse email réelle de personne, aucune base de production dans les fixtures et les outils de test.
- Où : `Backend/tests/conftest.py`, `outils_email.py`, `outils_paiement.py`, tous les `test_*.py`.
- Faille si : secret ou donnée personnelle réels.

## TEST-02 Tests qui figent un comportement dangereux
- Vérifier : un test qui affirme un comportement non sûr (signature non vérifiée acceptée, comparaison non constante, en-tête d'IP fait confiance, réponse différente selon l'existence d'un compte).
- Où : `test_stalwart.py`, `test_reception_et_reponses.py`, `test_authentification.py`, `test_recuperation.py`, `test_http.py`.
- Faille si : le test protège une faille au lieu de l'interdire.

## TEST-03 Couverture des contrôles de sécurité
- Vérifier : pour chaque mécanisme critique, un test qui prouve le refus. Réception SMTP sans secret valide. Verdict d'authentification injecté par l'expéditeur. Avis de non-remise forgé sans jeton valide. Accès à l'alias d'un autre compte. Jeton d'API sur une route réservée. Dépassement de quota en parallèle. Injection CRLF dans un en-tête. Destination non confirmée.
- Où : tout `Backend/tests/`.
- Constat : une absence de test de refus sur un mécanisme critique est un constat de gravité faible, sauf si le code lui-même est fautif (alors c'est le constat du domaine concerné).

## TEST-04 Isolation des tests
- Vérifier : les tests ne joignent ni la production ni un service réel (Scaleway, HaveIBeenPwned) sans simulation, et n'écrivent pas hors d'un dossier temporaire.
- Où : `conftest.py`, utilisation de `requests` et `httpx` dans les tests.
- Faille si : appel réel à un service ou à la production depuis la CI.
