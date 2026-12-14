# Honoraires versés (DAS2)

Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Une entreprise déclare les honoraires, commissions, courtages, ristournes,
jetons de présence, droits d'auteur et d'inventeur versés à un même
bénéficiaire au-delà du seuil annuel (CGI, art. 240 et 241). Kledg lit les
paiements de l'année dans les comptes, par fournisseur, et prépare une
feuille de travail PDF et un CSV des champs du formulaire en ligne. **Kledg
ne dépose rien** : la DAS2 se dépose sur impots.gouv.fr.

Page : États, Honoraires versés (`/<société>/honoraires-das2`), liée depuis
la liasse fiscale (tableau `DAS2`). Code : `lib/fees-return`. Échéance
`das2` du calendrier ([échéances](echeances.md)) : affichée quand le
réglage DAS2 est activé ou quand un fournisseur a été facturé au-delà du
seuil sur les comptes d'honoraires.

## Données

| Table | Contenu |
| --- | --- |
| `fees_return_beneficiaries` | Par fournisseur (tiers) : profession ou qualité, exclusion de la déclaration et sa note |

Les montants ne sont jamais stockés : ils sont relus dans les écritures.
L'identité vient de la fiche tiers (SIRET, adresse). RLS par société.

## Règles

| Règle | Kledg | Source |
| --- | --- | --- |
| Seuil | 2 400 € par bénéficiaire et par an depuis les versements de 2024, 1 200 € avant (`feesReturnThreshold`) | BOI-BIC-DECLA-30-70-20, § 140 |
| Montants | Payés dans l'année civile, TTC : chaque facture d'un fournisseur est soldée par ses paiements (lettrage d'abord, puis du plus ancien au plus récent) ; les avoirs soldent sans paiement ; le report à nouveau compte au premier jour | BOI-BIC-DECLA-30-70-20, § 160, § 170 |
| Catégories | 6226 honoraires, 6221 et 6222 commissions et courtages, 6228 autres, 6516 droits d'auteur, 6511 droits d'inventeur, 653 jetons de présence ; frais remboursés (625) sur une facture d'honoraires | CGI, art. 240, 1 et 1 bis, art. 241 |
| Sans bénéficiaire | Honoraires payés sans compte fournisseur listés à part, à rattacher | |
| Identité | SIRET ou adresse et profession ; ce qui manque est signalé | CGI, ann. III art. 47 ; BOI § 380 |
| Date | Avec la déclaration de résultat pour une société à l'IS (`feesReturnDue`) | CGI, art. 240 ; art. 223 |
| Amendes | 15 € par bénéficiaire sur papier (`thirdPartyReturnPaperFine`), 50 % des sommes non déclarées (`undeclaredSumsFine`) | CGI, art. 1736, I, 1 ; art. 1738, 2 |

## LAW-MISSING

Valeurs provisoires de `lib/fees-return/law-missing.ts` :

- colonnes du formulaire que le texte ne nomme pas (jetons de présence,
  droits d'auteur, droits d'inventeur) et regroupement des honoraires et
  vacations en une colonne (BOI-BIC-DECLA-30-70-20 § 380) ; les autres
  libellés sont ceux de CGI art. 240, 1 et 1 bis, donnés par
  `feesReturnAmounts` de `@kledg/law` ;
- comptes du PCG déclarés et la colonne de chacun (CGI art. 240, 241 ;
  PCG art. 932-1) ;
- comptes des frais remboursés, 625 (BOI-BIC-DECLA-30-70-20 § 310) ;
- montants payés dans l'année et TTC (BOI-BIC-DECLA-30-70-20 § 160,
  § 170) ;
- 50 bénéficiaires au plus dans le formulaire en ligne
  (BOI-BIC-DECLA-30-70-20 § 365).

## API

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/fees-return?year=` | `reports:read` | Bénéficiaires, montants par catégorie, seuil, échéance, paiements sans bénéficiaire |
| `PUT /api/companies/[id]/fees-return/beneficiaries/[tiersId]` | `entries:create` | Profession, exclusion et note d'un fournisseur |
| `GET /api/companies/[id]/fees-return/export?year=&format=pdf\|csv` | `reports:export` | Feuille de travail PDF ou CSV des champs du formulaire en ligne |

Outils MCP : `get_fees_return`, `save_fees_return_beneficiary`,
`export_report` (rapport `fees_return`), voir [MCP](mcp.md).

## Limites

- Fichier TD-bilatéral (dépôt EDI au-delà de 50 bénéficiaires) non
  produit : son cahier des charges n'a pas été repris ; la feuille de
  travail et le CSV servent à la saisie en ligne.
- L'échéance du calendrier repère les années à partir des montants
  facturés, pas payés (approximation) ; la page calcule les montants payés.
- Avantages en nature non lus dans les comptes (colonne vide) ; les
  indemnités et remboursements de frais sont lus sur les comptes 625
  d'une facture d'honoraires.

## Tests

- `lib/fees-return/__tests__/fees-return.test.ts` : paiements par
  facture, lettrage, avoirs, acomptes, report à nouveau, catégories.
- `lib/fees-return/__tests__/fees-return.db.test.ts` (PostgreSQL) : routes
  par rôle, seuil, identité, saisie de la profession, exclusion, PDF, CSV,
  échéance.
