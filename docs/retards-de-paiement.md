# Retards de paiement (pénalités, indemnité, relance)

Cette page décrit le fonctionnement technique : code, API, règles,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Kledg relève les factures payées après leur échéance, dans les deux sens :

- **factures clients** d'un professionnel (tiers avec SIREN ou numéro de
  TVA) : pénalités de retard dues dès le lendemain de l'échéance sans
  rappel, indemnité forfaitaire pour frais de recouvrement, relance à
  envoyer par la société ;
- **factures fournisseurs** : réglées après l'échéance (pénalités dues au
  fournisseur au taux légal) ou avec une échéance au-delà du plafond
  légal des délais de paiement, et les données du rapport sur les délais
  de paiement quand il est dû.

**Kledg calcule et rédige, n'envoie rien** : la relance est un PDF ou un
texte Markdown que la société envoie elle-même. Les pénalités ne sont pas
comptabilisées d'avance : encaissées, elles se saisissent comme un produit.

Code : `lib/late-payments`. Page : Factures, Retards de paiement
(`components/features/late-payments`), avec le taux de pénalité convenu
dans les conditions de vente (`Company.latePenaltyRateBp`, enregistré par
`PUT /api/companies/[id]/payment-terms`). La page vérifie dans le
navigateur, avec `latePaymentPenaltyRate` de `@kledg/law`, qu'un taux
saisi atteint le minimum du semestre.

## Règles

| Règle | Kledg | Source |
| --- | --- | --- |
| Taux des pénalités | `latePaymentPenaltyRate` de `@kledg/law` : taux de refinancement de la BCE en vigueur au 1er janvier ou au 1er juillet du semestre, majoré de 10 points ; un taux convenu s'applique s'il est au moins égal à trois fois le taux de l'intérêt légal du semestre (`legalInterestRate`, créancier professionnel) ; en dessous il n'est pas valable et c'est le taux par défaut qui s'applique | C. com. L441-10, II ; CMF L313-2 |
| Calcul | Par jour de retard, sur le reste dû chaque jour (un règlement compte à partir du lendemain), par période de même reste dû et de même semestre ; arrondi au centime par période ; base 365 jours | C. com. L441-10, II |
| Indemnité forfaitaire | 40 € par facture payée en retard (`latePaymentMentions` de `@kledg/law`), due au créancier professionnel | C. com. L441-10, II, D441-5 |
| Clients | Factures de vente validées d'un professionnel, ni avoir ni passée en perte, payées après l'échéance ou restant dues après elle | C. com. L441-10 |
| Fournisseurs | Factures d'achat réglées ou restant dues après l'échéance ; échéance au-delà du plafond (`maxPaymentDueDate`, 60 jours ou 45 jours fin de mois) signalée | C. com. L441-10, L441-11 |
| Rapport sur les délais | Obligation et contenu (`paymentDelaysReport` de `@kledg/law`), selon que les comptes sont certifiés | C. com. L441-14, D441-6 |
| Amende | Plafond de l'amende administrative pour des délais non respectés | C. com. L441-16 |

## LAW-MISSING

Valeurs provisoires de `lib/late-payments/law-missing.ts` :

- `ECB_REFINANCING_BP` (`ecbRefinancingRate`) : taux de refinancement de
  la BCE par semestre, 2023 à 2026 (2,15 % depuis le 11 juin 2025, 2,40 %
  depuis le 17 juin 2026 : décision du 11 juin 2026), `null` au-delà. La
  BCE le publie (JOUE), aucun texte français : `latePaymentPenaltyRate`
  le prend en entrée. Sans lui, le taux par défaut du semestre n'est pas
  connu et le total des pénalités est un minimum.

Le taux de l'intérêt légal, le taux des pénalités, la majoration de 10 points
(`Ccom_l441_10.majorationDuTauxSuppletif`) et le plafond de l'amende de
L441-16 (`Ccom_l441_16.amende` : 75 000 € pour une personne physique,
2 000 000 € pour une personne morale, doublés en cas de réitération) viennent
de `@kledg/law`.

## API

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/late-payments` | `reports:read` | Factures clients et fournisseurs en retard avec pénalités par période, indemnité, totaux, taux du jour, rapport sur les délais, amende |
| `GET /api/companies/[id]/late-payments/[invoiceId]/reminder?format=pdf\|md` | `reports:export` | Relance d'une facture client professionnelle en retard (404 pour un consommateur ou une facture à l'heure) |

Outils MCP : `get_late_payments`, `export_report` (rapport
`late_payment_reminder`), voir [MCP](mcp.md). Le taux convenu se règle
avec les conditions de paiement de la société.

## Limites

Non couverts : clients consommateurs (intérêts au taux légal après mise en
demeure, C. civ. 1231-6), procédures collectives (pénalités non
réclamées), frais de recouvrement au-delà des 40 €, secteurs à délais
dérogatoires autres que ceux de `@kledg/law`, comptabilisation des
pénalités, envoi de la relance.

## Tests

- `lib/late-payments/__tests__/rules.test.ts` : périodes, règlements
  partiels, changement de semestre, taux convenu valable ou non (taux par
  défaut en dessous de trois fois l'intérêt légal), indemnité, relance.
- `components/features/late-payments/__tests__/late-payments-page.test.tsx` :
  page, taux du jour, contrôle du taux saisi, liens de relance.
- `lib/late-payments/__tests__/late-payments.db.test.ts` (PostgreSQL) :
  routes par rôle, pénalités et indemnité, fournisseur en retard et au-delà
  du plafond, rapport, relance PDF et Markdown.
