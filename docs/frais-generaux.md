# Relevé des frais généraux (2067-SD)

Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Une société à l'impôt sur les sociétés (une SASU par exemple) joint à sa
déclaration de résultat le relevé détaillé des frais généraux quand une
catégorie de dépenses dépasse son seuil (CGI, art. 54 quater ; ann. IV
art. 4 J). Kledg dit, pour chaque exercice, si le relevé est dû et
pourquoi, le prépare depuis la paie et les comptes et produit une feuille
de travail PDF. **Kledg ne dépose rien** : le relevé part avec la 2065 sur
impots.gouv.fr ou par le cabinet comptable.

Page : États, Frais généraux (`/<société>/frais-generaux`), liée depuis la
liasse fiscale (tableau `2067-SD`). Code : `lib/general-expenses`. Échéance
`2067` du calendrier ([échéances](echeances.md)), catégorie Liasse, au jour
de la 2065.

## Données

| Table | Contenu |
| --- | --- |
| `general_expenses_statements` | Par exercice : ce que les comptes ne disent pas (JSON validé par `lib/general-expenses/schemas.ts`) : véhicules et biens hors des locaux, montants qui remplacent ceux des comptes pour les voyages, cadeaux et réceptions, note |

Le reste est relu à chaque fois : bulletins de paie (`payslips`) dont le
mois tombe dans l'exercice, effectif maximal, soldes des comptes. RLS par
société comme les autres tables.

## Règles

| Règle | Kledg | Source |
| --- | --- | --- |
| Personnes les mieux rémunérées | Dix si l’effectif dépasse 200 salariés, cinq sinon (`highestPaidHeadcount`) ; classées par rémunération directe et avantages en nature des bulletins de l'exercice | CGI, art. 39, 5 ; ann. IV art. 4 J, 1° |
| Rémunérations | Total des personnes les mieux rémunérées au-delà de 270 000 € (5 personnes) ou 540 000 € (10 personnes) depuis le 2 février 2025, 150 000 € ou 300 000 € avant, ou une personne au-delà de 50 000 € | Ann. IV art. 4 J, 1° |
| Voyages et déplacements | 15 000 € (6251, 6256) | Ann. IV art. 4 J, 2° |
| Véhicules et biens hors des locaux | 30 000 €, saisi | Ann. IV art. 4 J, 3° |
| Cadeaux | 3 000 € (6234), objets publicitaires de 73 € au plus exclus (69 € avant le 12 juin 2021) | Ann. IV art. 4 J, 4° |
| Réceptions | 6 100 € (6257) | Ann. IV art. 4 J, 5° |
| Statut | `required` (un seuil dépassé), `not-required`, `to-check` (paie absente ou véhicules non saisis alors que l'entreprise en a), `not-held` (pas à l'IS) | CGI, art. 54 quater |
| Exercice précédent | Présenté sur le même relevé | CGI, ann. II art. 36 |
| Date | Avec la déclaration de résultat (`liasseLegalDate`) | CGI, art. 54 quater, 223 |

## LAW-MISSING

Le déclenchement du relevé, les seuils de l'article 4 J par version et le
nombre de personnes viennent de `generalExpensesStatement` de
`@kledg/law`. Restent provisoires dans `lib/general-expenses/law-missing.ts` :

- comptes du PCG de chaque catégorie (ann. IV art. 4 J et 4 K, PCG
  art. 932-1) ;
- cadres du formulaire 2067-SD et leurs titres.

Le relevé suit la date de la déclaration de résultat, sans les 15 jours de
la télédéclaration (BOI-BIC-DECLA-30-20-10, § 230 : seules la 1330-CVAE et
la DECLOYER en bénéficient).

## API

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/general-expenses?fiscalYearId=` | `entries:create` (noms et salaires) | Relevé de l'exercice et du précédent, statut, raisons, échéance |
| `PUT /api/companies/[id]/general-expenses` | `entries:create` | Enregistre les saisies de l'exercice (idempotent) |
| `GET /api/companies/[id]/general-expenses/export?fiscalYearId=` | `entries:create`, `reports:export` | Feuille de travail PDF |

Outils MCP : `get_general_expenses_statement`,
`save_general_expenses_inputs`, `export_report` (rapport
`general_expenses`), voir [MCP](mcp.md).

## Limites

Non couverts : frais de voyage et remboursements de frais par personne (la
paie ne les isole pas, seul le total des comptes est lu), coût des
véhicules calculé depuis les immobilisations (saisi), bâtiments non
affectés à l'exploitation (saisis avec les véhicules), télédéclaration
EDI-TDFC.

## Tests

- `lib/general-expenses/__tests__/general-expenses.test.ts` : seuils par
  période, classement des personnes, statuts et raisons, saisies.
- `lib/general-expenses/__tests__/general-expenses.db.test.ts`
  (PostgreSQL) : routes par rôle, relevé dû, saisies, PDF, échéance avec
  la 2065.
