# Budget

Le guide d'utilisation (créer le budget, lignes, éléments récurrents, comparaison avec le réel) est sur le site : [Le budget](https://www.kledg.com/fr/docs/pilotage/le-budget). Cette page décrit le fonctionnement technique : code, API, règles de calcul, droits et limites d'implémentation.

Les charges et les produits prévus pour un exercice, mois par mois, comparés aux écritures validées de cet exercice, pour toute l'entreprise ou pour une étiquette analytique (un projet). Code : `lib/budgets`, page `/budget` (États, Budget), outils MCP `list_budgets`, `get_budget`, `get_budget_report` et, avec l'accès brouillons, `create_budget`, `create_budget_line`, `update_budget_line`.

## Un budget par exercice

API `GET|POST /api/budgets`, `GET|DELETE /api/budgets/[id]`.

- Chaque exercice a au plus un budget de l'entreprise, et un par étiquette analytique (voir plus bas). Il se crée vide ou avec une ligne par grand poste : 60 Achats, 61 Services extérieurs, 62 Autres services extérieurs, 63 Impôts et taxes, 64 Charges de personnel, 65 Autres charges de gestion courante et 70 Ventes.
- Le budget d'un exercice clôturé ne se modifie plus et ne se supprime plus : il reste ce à quoi l'exercice a été comparé.
- Un administrateur ou le comptable de la société établit le budget (droit `budgets:manage`) ; un membre en lecture seule le consulte avec sa comparaison (droit `reports:read`).
- La base garde le budget dans la société de son exercice (clé étrangère sur l'exercice et la société) et le protège par la sécurité au niveau des lignes ([rls.md](rls.md)).

## Lignes

API `POST /api/budgets/[id]/lines`, `PATCH|DELETE /api/budget-lines/[id]`.

- **Une ligne** porte sur un compte ou un début de compte de la classe 6 (charges) ou 7 (produits), les deux classes du compte de résultat (PCG art. 821-1). Le premier chiffre est la classe, chaque chiffre suivant la subdivise (PCG art. 1121-1) : `62` couvre tous les comptes 62, `6226` les seuls honoraires, `622600` un seul compte.
- Un début de compte plutôt qu'un compte : les comptes de Kledg appartiennent à un exercice, un début de compte reste valable d'un exercice à l'autre.
- **Lignes qui se recouvrent** : un compte va à la ligne dont le début est le plus long. Avec `62` et `6226`, les honoraires vont à `6226` et le reste des comptes 62 à `62`. Aucun montant n'est compté deux fois.
- Le libellé est facultatif : vide, c'est celui du compte dans le plan de la société, sinon celui du compte PCG le plus proche.
- **Montants par mois**, en centimes, pour chaque mois civil que l'exercice touche : 12 mois pour un exercice civil, jusqu'à 24 pour un premier exercice long, le premier et le dernier mois partiels compris. Un montant annuel peut être réparti également, l'arrondi sur le dernier mois, si bien que les mois font exactement le total.
- **Éléments récurrents** : un abonnement, un loyer, une prime d'assurance. Un montant, une fréquence (mensuel, trimestriel, annuel), un premier mois et un dernier mois facultatif. Le premier mois fixe le rythme, même s'il précède l'exercice : une prime trimestrielle commencée en novembre 2025 tombe en février, mai, août et novembre 2026. Ses montants s'ajoutent à ceux saisis par mois. Un élément qui ne tombe dans aucun mois de l'exercice est refusé.
- Les montants peuvent être négatifs (un rabais attendu au 609, par exemple).

## Budget et réalisé

API `GET /api/budgets/[id]/report?throughMonth=AAAA-MM`.

- **Réalisé** : les soldes des comptes de classe 6 et 7 sur les écritures validées de l'exercice, sans l'écriture de clôture, exactement comme le compte de résultat. Charges au débit moins le crédit, produits au crédit moins le débit. Les brouillons ne comptent pas. Chaque écriture compte dans le mois de sa date.
- Les totaux viennent de l'agrégat du grand livre commun à tous les états (`lib/reports/ledger/aggregate.ts`, découpé par mois), jamais d'une requête à part.
- **Hors budget** : les comptes de classe 6 ou 7 mouvementés qu'aucune ligne ne couvre, chacun avec un budget nul. Les totaux des charges et des produits sont donc ceux du compte de résultat, et le résultat est les produits moins les charges.
- **Écart** : réel moins budget, en euros et en pourcentage du budget (pas de pourcentage sans budget). Il est favorable quand une charge reste sous son budget ou qu'un produit, comme le résultat, le dépasse.
- **Jusqu'à un mois** : en cours d'année, la comparaison porte sur les mois jusqu'à la fin du mois choisi, avec le budget des mêmes mois ; le budget de l'exercice entier reste affiché.
- La page montre aussi chaque mois, pour le résultat, les totaux ou une ligne.

## Budget d'une étiquette (projet)

`tagId` dans `POST /api/budgets` (#197, [analytique](analytique.md)) : le budget d'une étiquette analytique, un projet, une activité ou un établissement.

- Mêmes lignes, montants et éléments récurrents qu'un budget de l'entreprise. Un exercice a au plus un budget de l'entreprise et un budget par étiquette : index unique `(fiscalYearId, companyId, tagId)` en `NULLS NOT DISTINCT` (migration `20270110090000_tag_budgets`), si bien que deux budgets de l'entreprise restent refusés par la base.
- **Réalisé** : la part des lignes que l'étiquette a reçue (`entry_line_allocations`), sur les mêmes écritures que le budget de l'entreprise (validées, sans la clôture, mois de la date). Les comptes de classe 6 et 7 hors des lignes du budget sont « hors budget », si bien que les totaux sont le résultat de l'étiquette, celui du [résultat analytique](analytique.md#résultat-par-étiquette) sur la même période.
- Une étiquette d'une autre société répond 404 ; une étiquette archivée ne reçoit pas de nouveau budget (409), mais garde le sien. Une étiquette ou un axe qui a un budget ne se supprime pas (409) : on supprime d'abord le budget, ou on archive. L'étiquette est liée à son axe et à la société du budget par une clé étrangère composite.
- La page Budget choisit entre « Toute l'entreprise » et les étiquettes (`?tagId=` ouvre le budget d'une étiquette). Le widget « Projets suivis » du [tableau de bord](tableau-de-bord.md) les résume.
- La prévision de trésorerie ne lit que le budget de l'entreprise : les budgets des étiquettes en sont des parts.

## Hors du budget

- Pas d'alerte planifiée : la comparaison et ses écarts se consultent sur la page ou par l'outil MCP.
- Pas de prévision de trésorerie : la trésorerie passée est au tableau de bord, une prévision demanderait les échéances des factures.

## MCP

`get_budget_report` (droit `reports:read`) : le budget d'un exercice (l'exercice en cours par défaut), ou d'une étiquette avec `tagId`, et sa comparaison par ligne, avec les comptes hors budget et les totaux, en euros ; `throughMonth` pour l'année jusqu'à un mois, `monthly` pour le détail de chaque mois. `list_budgets` et `get_budget` (droit `reports:read`) : les budgets et, pour un exercice, ses lignes avec leur identifiant, leurs montants par mois et leurs éléments récurrents.

Avec l'accès Lecture et brouillons (`kledg:write`) et le droit `budgets:manage`, comme les routes : `create_budget` (budget vide ou par grands postes d'un exercice ouvert, d'une étiquette avec `tagId`), `create_budget_line` (`tagId` pour la ligne d'un budget d'étiquette) et `update_budget_line` (montants par mois et éléments récurrents en euros ; donnés, ils remplacent ceux de la ligne). Un budget ne touche jamais les écritures ; celui d'un exercice clôturé ne change plus. Voir [mcp.md](mcp.md).
