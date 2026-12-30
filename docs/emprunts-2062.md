# Emprunts (2062)

Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

La société qui emprunte sans intermédiaire déclare les contrats de prêts
conclus dans l'année civile sur la déclaration 2062, avec sa déclaration de
résultat (CGI, art. 242 ter, 3 ; ann. III art. 49 B). Kledg tient un registre
des prêts reçus, calcule l'échéancier de chacun, dit quels contrats de
l'année se déclarent et repère dans les écritures les prêts que le registre
ne dit pas. **Kledg ne dépose rien.**

Page : États, Emprunts (`/<société>/emprunts`), liée depuis la liasse fiscale
(tableau `2062`). Code : `lib/loans`. Échéance `2062` du calendrier
([échéances](echeances.md)).

## Données

| Table | Contenu |
| --- | --- |
| `loans` | Prêt reçu : nature (banque, compte courant d'associé, prêt d'associé, autre), prêteur et adresse, intermédiaire, compte, date, principal, taux (points de base), durée en mois, remboursement, première échéance, conditions |

RLS par société. Les mouvements des comptes 164, 168 et 455 sont relus dans
les écritures validées (hors à-nouveaux et clôture).

## Règles

| Règle | Kledg | Source |
| --- | --- | --- |
| Contrats déclarés | Ceux conclus dans l'année civile, par la société débitrice quand aucun intermédiaire n'intervient | CGI, art. 242 ter, 3 ; ann. III art. 49 B |
| Dispense | Principal de 5 000 € au plus (760 € pour un contrat conclu avant le 27 septembre 2020) ; prêts d'un établissement de crédit (`Cgian4_23_l.dispense`) | CGI, ann. IV art. 23 L, 1° et 4° |
| Plusieurs contrats | Les contrats de l'année d'un même débiteur s'additionnent pour le seuil, ceux conclus par un intermédiaire compris ; au-delà, la société les déclare tous (`Cgian3_49_b.declarationDuContrat`) | CGI, ann. III art. 49 B, 2, b et 3 |
| Compte courant | Déclaré une fois, l'année de son ouverture | BOI-RPPM-PVBMI-40-30-65, § 230 |
| Prêt verbal | Déclaré comme un écrit | BOI-RPPM-PVBMI-40-30-65, § 1 |
| Échéancier | Mensualités constantes, amortissement linéaire, in fine ou remboursable à vue ; capital et intérêts par année civile, au centime | |
| Date | Avec la déclaration de résultat déposée l'année suivante (`Cgian3_49_b.declarationDuContrat`), celle de l'exercice qui couvre l'année ; pas de délai de 15 jours en ligne | CGI, ann. III art. 49 B, 3 ; BOI-BIC-DECLA-30-20-10, § 230 |

## LAW-MISSING

Valeurs provisoires de `lib/loans/law-missing.ts` (le seuil, les dispenses,
le déclarant et l'année de dépôt viennent de `@kledg/law` 0.62.0,
`lib/loans/rules.ts`) :

- compte courant déclaré à l'ouverture (BOI-RPPM-PVBMI-40-30-65, § 230) ;
- comptes lus : 164 banque, 168 autres emprunts, 455 comptes courants ;
- champs de la 2062 (BOI-RPPM-PVBMI-40-30-65, § 210).

## API

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/loans?year=` | `reports:read` | Registre, contrats de l'année, mouvements des comptes de prêts, statut, échéance |
| `POST /api/companies/[id]/loans` | `entries:create` | Enregistrer un prêt |
| `PUT /api/companies/[id]/loans/[loanId]` | `entries:create` | Remplacer un prêt |
| `DELETE /api/companies/[id]/loans/[loanId]` | `entries:create` | Supprimer un prêt |
| `GET /api/companies/[id]/loans/export?year=` | `reports:export` | Feuille de travail PDF |

Outils MCP : `get_loans`, `save_loan`, `delete_loan`, `export_report`
(rapport `loans_return`), voir [MCP](mcp.md).

## Limites

- Feuille de travail seulement : le formulaire 2062 n'est pas rempli.
- Prêts consentis par la société, prêts en devises, contrats modifiés en
  cours d'année : non traités.
- Le statut « à vérifier » vient des sommes reçues sur 455 et 168 sans prêt
  du registre ; un apport en compte courant d'une année déjà ouverte peut
  le déclencher.

## Tests

- `lib/loans/__tests__/rules.test.ts` : échéanciers, seuil, contrats
  additionnés, dispenses, rapprochement avec les écritures.
- `lib/loans/__tests__/loans.db.test.ts` (PostgreSQL) : routes par rôle,
  registre, PDF, échéance.
