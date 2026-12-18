---
name: veilix-security-audit
description: Utiliser quand on demande un audit de sécurité, une revue de sécurité, une recherche de failles ou de vulnérabilités, un pentest du code ou un durcissement du dépôt Veilix (backend FastAPI, site Next.js, CI GitHub Actions, Docker). Security audit, vulnerability review, threat review of the Veilix repository.
---

# Audit de sécurité Veilix

Un audit d'expert, en lecture seule, de 100 % des fichiers suivis du dépôt. Chaque constat est prouvé par le code et vérifié par un second regard qui tente de le réfuter. Le rapport dit aussi ce qui n'a pas pu être couvert.

Un audit ne prouve pas l'absence de faille. Il prouve une couverture et des constats. Le rapport le dit dans sa synthèse.

## Règles absolues

1. **Lecture seule.** Aucun fichier du dépôt n'est créé, modifié ou supprimé, et aucun commit n'est fait. Les correctifs sont décrits dans le rapport, pas appliqués.
2. **Rien en production.** Aucune requête vers veilix.fr, api.veilix.fr, n8n.veilix.fr, Railway, Vercel, Mailgun ou un autre service réel, même si des identifiants sont disponibles dans la session. Seuls les registres de paquets et les bases de vulnérabilités interrogés par `outils.sh` sont joints.
3. **Hors du dépôt.** Toutes les sorties vont dans `$AUDIT`, un dossier hors du dépôt. Le rapport liste des failles non corrigées d'un dépôt public : il ne doit jamais être commité.
4. **Aucune valeur de secret** dans les sorties d'agents ni dans le rapport : type, fichier, ligne, puis `****`.
5. **Couverture vérifiée par script.** L'audit n'est pas fini tant que `verifier_couverture.py` ne rend pas le code 0, ou que chaque manque n'est pas justifié dans « Limites ».

## Phase 0 : préparation

```bash
SKILL=.claude/skills/veilix-security-audit
AUDIT=${VEILIX_AUDIT_DIR:-$(mktemp -d /tmp/veilix-audit-XXXX)}
bash $SKILL/scripts/inventaire.sh "$AUDIT"
```

Le script attribue chaque fichier suivi à un domaine et découpe chaque domaine en lots de 20 fichiers au plus (`$AUDIT/lots/<domaine>-NN.txt`). Un code 3 signifie que des fichiers n'ont pas de domaine : ce sont de nouveaux fichiers ajoutés depuis l'écriture du skill. Les ajouter à la main dans le lot le plus proche de `$AUDIT/lots/` et dans `inventaire.tsv`, puis les signaler dans « Limites » pour qu'on ajoute la règle dans `classer()` après l'audit.

| Domaine | Checklist |
|---|---|
| auth-recuperation | `references/auth-recuperation.md` |
| chiffrement-cles | `references/chiffrement-cles.md` |
| email-webhooks | `references/email-webhooks.md` |
| api-metier | `references/api-metier.md` |
| frontend | `references/frontend.md` |
| infra-ci | `references/infra-ci.md` |
| dependances-secrets | `references/dependances-secrets.md` |
| tests | `references/tests.md` |
| documentation | `references/documentation.md` |
| binaires | aucun, inventoriés et non lus |

## Phase 1 : outils automatiques

```bash
bash $SKILL/scripts/outils.sh "$AUDIT"
```

Le script lance semgrep, bandit, pip-audit, npm audit, zizmor, gitleaks s'il est présent, et detect-secrets sur l'arbre et l'historique. Il produit `$AUDIT/outils/*.json` et `$AUDIT/limites.txt`, et ne plante jamais. Un outil absent devient une ligne de `limites.txt`. Comptez de 2 à 5 minutes. Les outils Python sont installés dans un environnement jetable `$AUDIT/venv`, aux versions et empreintes de `scripts/outils-requirements.txt`, jamais dans `~/.local`. L'historique exporté est supprimé après l'analyse. N'auditer qu'un clone propre : un `requirements*.txt` sans empreintes ou un `.npmrc` dans le site arrête l'outil concerné.

Les sorties d'outils sont des pistes, jamais des constats. Chaque résultat d'outil est rattaché au lot qui contient son fichier, et l'auditeur de ce lot le confirme ou l'écarte par lecture du code.

## Phase 2 : un auditeur par lot

Lancer un sous-agent par fichier de `$AUDIT/lots/`, en parallèle (8 à la fois au plus). Sans outil de sous-agent, traiter les lots soi-même un par un avec le même contrat. Le prompt de chaque auditeur contient exactement les éléments suivants, dans cet ordre :

1. **Rôle** : « Tu es auditeur de sécurité senior. Tu audites un lot du dépôt Veilix (/chemin/absolu/du/dépôt), un service d'alias email : backend FastAPI, site Next.js, CI GitHub Actions. Lecture seule : tu ne modifies aucun fichier du dépôt et tu ne contactes aucun service réel. »
2. **Checklist** : le chemin absolu de `references/<domaine>.md`, à lire en entier, et celui de `references/rapport.md` pour l'échelle de gravité et le format.
3. **Lot** : le chemin de `$AUDIT/lots/<lot>.txt`. Chaque fichier listé est lu **en entier**, par tranches si besoin, jamais seulement par grep. On peut lire d'autres fichiers du dépôt pour suivre un appel ou une donnée jusqu'à son origine.
4. **Pistes d'outils** : les entrées de `$AUDIT/outils/*.json` qui concernent les fichiers du lot, extraites par l'orchestrateur (ou le chemin du dossier si l'extraction est longue).
5. **Contrat de sortie** : écrire `$AUDIT/constats/<lot>.json` avec ce contenu exact :

```json
{
  "lot": "<lot>",
  "domaine": "<domaine>",
  "fichiers_lus": ["chemin/relatif", "..."],
  "controles": [{"id": "AUTH-01", "resultat": "conforme | constat | non applicable", "note": "une phrase avec fichier:ligne"}],
  "constats": [ "objets au format de references/rapport.md" ],
  "pistes_outils_ecartees": [{"outil": "semgrep", "regle": "...", "fichier": "...:ligne", "raison": "..."}],
  "pistes": ["soupçon sans preuve suffisante, avec l'endroit à creuser"]
}
```

   - `controles` donne un verdict pour **chaque** contrôle de la checklist du domaine. Quand le lot ne contient pas le code d'un contrôle, le verdict est `non applicable` et la note nomme le lot qui le contient, si on le sait.
   - La réponse finale de l'auditeur est seulement le chemin du fichier écrit et le nombre de constats par gravité.

Quand tous les lots sont rendus :

```bash
python3 -I $SKILL/scripts/verifier_couverture.py "$AUDIT" $SKILL/references
```

Un code 4 liste les fichiers non lus, les contrôles sans verdict et les lots invalides. Relancer un auditeur ciblé sur chaque manque, avec le même contrat et un nouveau nom de lot (`<lot>-complement`), puis relancer le script. On s'arrête au code 0, ou après deux relances avec les manques restants copiés dans « Limites ».

## Phase 3 : vérification adverse

Rassembler tous les constats de `$AUDIT/constats/*.json`. Fusionner ceux qui ont la même cause racine. Puis lancer :
- un vérificateur par constat Critique ou Élevé ;
- un vérificateur par domaine pour l'ensemble de ses constats Moyens et Faibles.

Le prompt de chaque vérificateur contient, dans cet ordre :

1. **Rôle** : « Tu es un second auditeur chargé de **réfuter** les constats suivants. Ton but est de trouver la protection, la condition ou l'erreur de lecture qui les rend faux. Lecture seule, aucun service réel. »
2. **Constats** : le JSON complet de chaque constat.
3. **Méthode** : relire chaque emplacement cité. Remonter le chemin depuis l'entrée non fiable (requête HTTP, email entrant, webhook, contenu externe lu par la CI) jusqu'à l'effet. Chercher les protections en amont : middleware, dépendance FastAPI, schéma, contrainte SQL, configuration, test existant. Vérifier que le code est atteignable (route montée, drapeau actif).
4. **Contrat de sortie** : écrire `$AUDIT/verifications/<id>.json` par constat :

```json
{"id": "...", "statut": "CONFIRMÉ | PLAUSIBLE | REJETÉ", "gravite_revue": "...", "justification": "fichier:ligne et raisonnement", "condition": "pour PLAUSIBLE : ce qui doit être vrai en production"}
```

Un constat sans vérification n'entre pas dans le rapport.

## Phase 4 : passe transverse

Un dernier agent (ou soi-même) reçoit les constats CONFIRMÉS et PLAUSIBLES, la liste des promesses de `constats/documentation-*.json` et les pistes non creusées. Il produit `$AUDIT/transverse.json` avec :
- **chaines** : des combinaisons de constats qui, ensemble, gagnent en gravité. Par exemple une XSS sur le site donne le keyId stocké dans IndexedDB, donc le compte. Ou la CI qui pousse sur `main` plus un déploiement automatique donne du code en production.
- **promesses** : chaque promesse publique, avec `vérifiée`, `fausse` ou `non vérifiable`, et la preuve.
- **pistes_creusees** : les pistes de la phase 2 qui deviennent des constats. Ceux-ci repassent par la phase 3.

## Phase 5 : rapport

Écrire `$AUDIT/rapport.md` selon le modèle de `references/rapport.md`. La couverture vient de `couverture-finale.json`, et les limites de `limites.txt` plus les contrôles CI-12. Ensuite :
- donner à l'utilisateur le chemin absolu du rapport, la synthèse et les cinq actions prioritaires ;
- rappeler que le rapport ne doit pas être commité ;
- ne rien corriger sans une demande explicite. Si l'utilisateur demande des correctifs, c'est une nouvelle tâche, et chaque correctif s'accompagne du test de non-régression décrit dans le constat.

## Erreurs fréquentes

| Erreur | Ce qu'il faut faire |
|---|---|
| Lire un gros fichier par grep ou par extraits | Le lire en entier, par tranches. Les pages comme `app/access/page.tsx` portent le parcours de récupération. |
| Ignorer les tests et les pages de contenu | Ils sont dans l'inventaire et le script de couverture les réclame. |
| Reprendre la gravité affichée par npm audit ou zizmor | Recalculer selon l'usage réel dans Veilix (échelle de `rapport.md`). |
| Conclure « faille » sans chercher la protection en amont | C'est le travail de la phase 3. Rien n'entre au rapport sans elle. |
| Tester une hypothèse contre api.veilix.fr | Interdit. Écrire la condition dans PLAUSIBLE. |
| Écrire le rapport dans le dépôt | `$AUDIT` est hors du dépôt, et les scripts refusent un chemin interne. |
