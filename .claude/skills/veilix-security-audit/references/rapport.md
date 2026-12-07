# Format des constats, vérification et rapport

## Échelle de gravité

| Gravité | Définition pour Veilix |
|---|---|
| Critique | Exploitable à distance sans compte ni interaction : prise de contrôle d'un compte, lecture des adresses réelles d'autres utilisateurs, exécution de code, envoi d'email arbitraire depuis l'infrastructure, secret de production exposé. |
| Élevée | Exploitable avec un compte gratuit ou une interaction simple : IDOR, XSS sur l'origine du site, contournement de signature de webhook, fuite de l'adresse réelle à un correspondant, poussée de code arbitraire sur `main` par la CI. |
| Moyenne | Exploitable sous conditions réalistes : contournement de limitation, énumération, dépendance vulnérable atteignable, promesse publique fausse, durcissement manquant qui rend une autre faille exploitable. |
| Faible | Défense en profondeur absente sans scénario d'exploitation direct : action non épinglée, en-tête manquant, absence de test de refus. |
| Info | Remarque utile sans risque démontré. |

La gravité suit l'impact réel dans Veilix, jamais la gravité affichée par un outil.

## Format d'un constat (rendu par chaque auditeur)

Un bloc JSON par constat, dans une liste :

```json
{
  "id": "AUTH-05-1",
  "controle": "AUTH-05",
  "titre": "Lecture de la destination d'un autre compte",
  "gravite": "Élevée",
  "fichiers": ["Backend/app/services/destination_service.py:88"],
  "preuve": "Extrait de code exact (3 à 10 lignes) qui montre la faille",
  "scenario": "Étapes concrètes d'un attaquant, avec les requêtes",
  "prerequis": "Ce dont l'attaquant a besoin (aucun, compte gratuit, accès réseau...)",
  "mitigations_vues": "Protections existantes examinées et pourquoi elles ne suffisent pas",
  "correctif": "Changement précis à faire, fichier et fonction",
  "test_de_non_regression": "Test à ajouter qui échoue aujourd'hui et passera après correctif",
  "source": "lecture | semgrep | bandit | pip-audit | npm-audit | zizmor | detect-secrets"
}
```

Un constat sans `preuve` ni `scenario` n'est pas un constat : il va dans « Points à approfondir ».

## Statuts de vérification

| Statut | Condition |
|---|---|
| CONFIRMÉ | Le vérificateur a relu le code, suivi le chemin d'appel depuis l'entrée non fiable jusqu'à l'effet, et n'a trouvé aucune protection qui bloque le scénario. |
| PLAUSIBLE | Le chemin existe, mais une condition dépend de ce que le dépôt ne montre pas (configuration de production, comportement d'un service tiers). La condition manquante est écrite. |
| REJETÉ | Une protection bloque le scénario (citer le fichier et la ligne), ou le code n'est pas atteignable. |

Les constats REJETÉS n'apparaissent pas dans le rapport, sauf leur nombre dans la synthèse.

## Modèle du rapport final

```markdown
# Audit de sécurité Veilix

Commit audité : <sha>
Date : <date>
Périmètre : <n> fichiers suivis, <n> lus intégralement, <n> binaires inventoriés

## Synthèse
<3 à 6 phrases : niveau global, faille la plus grave, tendance>

| Gravité | Confirmés | Plausibles |
|---|---|---|
| Critique | | |
| Élevée | | |
| Moyenne | | |
| Faible | | |
| Info | | |

Constats rejetés par la vérification : <n>

## À corriger en premier
<Liste ordonnée des 5 actions qui réduisent le plus le risque>

## Constats
### [Gravité] ID : Titre
- Statut : CONFIRMÉ | PLAUSIBLE (condition : ...)
- Emplacement : fichier:ligne
- Preuve : extrait
- Scénario : ...
- Correctif : ...
- Test de non-régression : ...

## Chaînes d'attaque
<Combinaisons de constats qui, ensemble, deviennent plus graves>

## Promesses publiques vérifiées
| Promesse (README, Transparence) | Vérifiée | Preuve ou constat |

## Couverture
| Domaine | Fichiers | Lus | Contrôles appliqués |
Fichiers non lus et raison : ...

## Limites
<Sorties de limites.txt, ce que le dépôt ne montre pas, questions précises au propriétaire>

## Points à approfondir
<Pistes sans preuve suffisante>
```

## Règles de rédaction
- Aucune valeur de secret dans le rapport : type, fichier, ligne, commit, puis `****`.
- Un constat par cause racine. Dix routes touchées par la même erreur forment un constat qui liste les dix emplacements.
- Chaque correctif est précis et applicable. « Valider l'entrée » ne suffit pas, il faut dire quelle validation, dans quelle fonction.
