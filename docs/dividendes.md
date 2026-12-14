# Dividendes versés (2777, IFU)

Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Kledg suit les dividendes qu'une société à l'impôt sur les sociétés (une
SASU par exemple) verse à ses associés : la distribution votée à
l'approbation des comptes, chaque paiement avec les prélèvements retenus à
la source, la déclaration 2777-SD de chaque mois de paiement, l'IFU (2561)
de l'année et le délai de paiement de neuf mois. **Kledg prépare, ne verse,
ne déclare et ne paie rien** : l'utilisateur verse les dividendes depuis sa
banque, dépose et paie la 2777 et dépose l'IFU sur impots.gouv.fr.

Page : États, Dividendes versés (`/<société>/dividendes`). Code :
`lib/dividends`. Les échéances sont celles du calendrier
([échéances](echeances.md)), catégorie « Dividendes ».

## Données

| Table | Contenu |
| --- | --- |
| `dividend_distributions` | Une distribution : exercice dont le résultat est distribué, date de la décision, bénéficiaires (JSON : identifiant, associé de la fiche société, nom, personne physique ou morale, domicilié en France, dispense ou exonération, et pour une dispense le revenu fiscal de référence, l'imposition commune et la date de la demande, taux conventionnel en points de base, dividende brut), total, note |
| `dividend_payments` | Un paiement à un bénéficiaire : date, régime de retenue, taux, montants brut, prélèvement forfaitaire ou retenue à la source, CSG, CRDS, prélèvement de solidarité, net, référence de l'écriture |

Les montants d'un paiement sont figés à son enregistrement (contrainte :
brut = retenues + net). RLS par société comme les autres tables.

## Règles

Toutes les valeurs légales viennent de `@kledg/law` par import nommé, ou de
`lib/dividends/law-missing.ts` (valeurs provisoires marquées
`LAW-MISSING`, voir plus bas).

| Règle | Kledg | Source |
| --- | --- | --- |
| Décision | Après la clôture de l'exercice ; l'écriture de la décision est celle de l'affectation du résultat (120 ou 11 au débit, 457 au crédit, référence `AFF-<année>`), jamais doublée ; la page compare le 457 crédité au total voté, et une distribution supérieure au 457 crédité par l'affectation est refusée (seul montant vérifié contre le bénéfice distribuable) | C. com. L232-11, L232-12 ; PCG art. 1214-45 (`dividendsPayableAccounts`) |
| Délai de paiement | Neuf mois après la clôture (`dividendPaymentDeadline`) ; échéance `dividendes-paiement`, payée au dernier paiement quand tout est versé | C. com. L232-13 |
| Personne physique domiciliée en France | Prélèvement forfaitaire non libératoire (`dividendWithholding`, 12,8 %) sauf dispense ; prélèvements sociaux retenus par la société (`investmentIncomeSocialLevies`) : CSG, CRDS et prélèvement de solidarité, 17,2 % jusqu'en 2025, 18,6 % pour les paiements depuis 2026 | CGI, art. 117 quater, 235 ter ; CSS L136-7, L136-8 ; ordonnance n° 96-50 |
| Dispense | Demandée par l'associé : `dividendWithholding` l'accorde quand le revenu fiscal de référence saisi est sous le seuil et la demande remise à temps (`withholdingExemptionDeadline`) ; sinon le prélèvement est retenu et le message du paiement dit pourquoi. La page affiche le seuil et la date pour les prochains paiements | CGI, art. 117 quater, I, 1 ; art. 242 quater |
| Personne morale domiciliée en France | Aucune retenue | CGI, art. 117 quater (personnes physiques seulement) |
| Non-résident | Retenue à la source au taux de l'article 187 (12,8 % pour une personne physique, taux normal de l'IS pour une personne morale) ou au taux conventionnel saisi ; exonération possible ; pas de prélèvements sociaux | CGI, art. 119 bis, 2 ; art. 187 |
| Écriture du paiement | Brouillon, journal BQ, au jour du paiement : 457 au débit (brut), 4422 (prélèvement forfaitaire), 4423 (prélèvements sociaux, retenue à la source), 512 ou le compte bancaire par défaut au crédit (net) | PCG art. 1214-45, 1215-51 |
| 2777-SD | Une par mois de paiement avec une retenue : lignes EA, QG ou QI, QH, AAC et total QR de `form2777Lines` (bases et montants arrondis à l'euro, millésime de l'année de dépôt, sinon le plus proche tenu avec un avertissement), plus la retenue à la source des non-résidents ; date limite `form2777DueDate` ; écriture de paiement en brouillon (4422, 4423 au débit pour les montants retenus au centime, banque au crédit pour le total du formulaire, l'arrondi en 658 ou 758), référence `2777-AAAA-MM`, idempotente | CGI, art. 1671 C, 1672 ; CSS L136-7 |
| IFU (2561) | Un par année de paiement (`ifuObligation` : obligation, dépôt en ligne, copie à chaque bénéficiaire, date limite), un bénéficiaire par associé (regroupé par associé de la fiche, sinon par nom) ; pour une personne physique domiciliée en France, zones AY ou AZ (éligibilité à l'abattement de 40 %, `dividendAbatementEligibility`), AD, DQ ou BX de `ifuBoxes`, arrondies à l'euro, avec la case de la 2042 qu'elles préremplissent | CGI, art. 242 ter ; ann. III art. 49 D, 49 I ; CGI art. 158, 3, 2° |

Exemple chiffré (tests) : 10 000 € versés le 15 juin 2026 à une personne
physique domiciliée en France : prélèvement forfaitaire 1 280 €, CSG
1 060 €, CRDS 50 €, solidarité 750 €, net 6 860 € ; 2777 de juin due le
15 juillet 2026, lignes EA 1 280 €, QI 1 060 €, QH 750 €, AAC 50 €, QR
3 140 €.

## LAW-MISSING

Valeurs provisoires de `lib/dividends/law-missing.ts`, que `@kledg/law`
0.16.0 ne donne pas :

- libellés des lignes de la 2777 (la fonction donne les codes et les
  montants) et ligne de la retenue à la source des non-résidents (cadre 7,
  hors `form2777Lines`) ;
- taux de la retenue à la source de l'article 187 (lu de `dividendFlatTax`
  et `corporateTaxRates`) ;
- libellés des zones de l'IFU et cases de la 2042 qu'elles préremplissent ;
- sous-comptes du 442 (4422, 4423) et comptes de l'arrondi de la 2777
  (658, 758).

## API

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/dividends` | `reports:read` | Distributions, paiements, 2777, IFU, échéances et leur statut |
| `POST /api/companies/[id]/dividends` | `entries:create` | Enregistre une distribution (201) |
| `PUT /api/companies/[id]/dividends/[distributionId]` | `entries:create` | La remplace ; un bénéficiaire payé garde au moins ce qu'il a reçu |
| `DELETE /api/companies/[id]/dividends/[distributionId]` | `entries:create` | La supprime si elle n'a aucun paiement (409 sinon) |
| `POST /api/companies/[id]/dividends/payments` | `entries:create` | Enregistre un paiement et son écriture en brouillon (201) ; jamais plus que le reste à payer |
| `DELETE /api/companies/[id]/dividends/payments/[paymentId]` | `entries:create` | Supprime un paiement et son brouillon (409 si l'écriture est validée) |
| `POST /api/companies/[id]/dividends/2777-entry { month }` | `entries:create` | Brouillon du paiement de la 2777 (201 créé ou remplacé, 200 inchangé, validé ou rien) |
| `GET /api/companies/[id]/dividends/export?document=2777&month=` ou `document=ifu&year=[&beneficiaryId=]` | `reports:export` | Document de travail PDF de la 2777 ou de l'IFU (copie d'un bénéficiaire) |

Outils MCP : `get_dividends`, `record_dividend_distribution`,
`record_dividend_payment`, `prepare_2777_entry`, `delete_dividend_items`,
`export_report` (rapport `dividends`), voir [MCP](mcp.md).

## Limites

Non couverts : acomptes sur dividendes (compte 4571 ou 1209 selon les
cas), distributions en nature, revenus réputés distribués, crédits
d'impôt conventionnels et formulaire 5000 des non-résidents, report de la
date de dépôt de la 2777 un jour non ouvré, IFU des personnes morales et des
non-résidents au-delà des montants (pas de cases).

## Tests

- `lib/dividends/__tests__/dividends.test.ts` : retenues par cas, écritures,
  lignes et échéance de la 2777, IFU et ses cases, délai de neuf mois,
  échéances du calendrier.
- `lib/dividends/__tests__/dividends.db.test.ts` (PostgreSQL) : routes par
  rôle, paiements et brouillons, 2777 et IFU, exports PDF, suppressions,
  contraintes.
