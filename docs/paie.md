# Paie (brouillon)

Cette page décrit le fonctionnement technique du module de paie : modèle de
données, calcul d'un bulletin, règles de `@kledg/law` utilisées, écriture
comptable, droits et limites. C'est une première tranche verticale, pas un
logiciel de paie complet : elle calcule le bulletin d'un mois complet et
prépare l'écriture de paie en brouillon. Il n'y a pas encore de guide
d'utilisation sur le site.

Page : `/<société>/paie` (menu États, « Paie »). Code : `lib/payroll`,
`components/features/payroll`, `app/api/companies/[id]/payroll`.

## Principe : toute valeur légale vient de `@kledg/law`

Le calcul (`lib/payroll/compute-payslip.ts`) ne contient ni taux, ni
plafond, ni seuil : chaque ligne appelle une fonction de `@kledg/law`
([law-as-code.md](law-as-code.md)), avec la date du premier jour du mois,
et garde la version de la règle et ses sources (Légifrance, accords,
paramètres OpenFisca quand le texte n'est pas tenu). Une règle que
`@kledg/law` ne tient pas pour le mois arrête le calcul avec un message en
français : Kledg ne devine pas une règle.

Ce que `@kledg/law` prend en entrée, Kledg le demande à l'employeur pour
chaque mois (`payroll_periods`) :

| Valeur | Pourquoi c'est une saisie |
|---|---|
| SMIC horaire | Fixé par décret ; `@kledg/law` 0.5.0 ne le tient pas (voir [Règles manquantes](#règles-manquantes-dans-kledglaw)) |
| Taux AT/MP | Notifié à chaque établissement par la CARSAT ; la loi donne seulement le mode de tarification (CSS, art. D242-6-2) |
| Taux de versement mobilité et population de l'autorité | Votés localement ; la loi donne le taux maximal (CGCT, art. L2333-67), vérifié |
| Effectif, seuil de 11 salariés | Faits de l'employeur ; le franchissement sur cinq ans (CSS, art. L130-1, II) n'est pas encore calculé depuis les bulletins |
| Taux de prélèvement à la source | Transmis par l'administration (sur le contrat) ; sans lui, le taux neutre de `defaultWithholding` |

## Modèle de données

Migration `20270209090000_payroll`, quatre tables de société avec leurs
politiques `kledg_rls_*` ([rls.md](rls.md)) et des contraintes `CHECK`.

| Table | Contenu |
|---|---|
| `employees` | Salarié : prénom, nom, emploi. Pas de NIR dans le brouillon |
| `employment_contracts` | Contrat : CDI ou CDD (`kind`), cadre (`executive`), dates, salaire brut mensuel, part du temps plein, taux de prélèvement à la source personnalisé |
| `payroll_periods` | Mois de paie (`month`, premier jour) d'une société, unique par société et mois, avec les saisies du tableau ci-dessus |
| `payslips` | Bulletin d'un contrat pour un mois (unique par période et contrat) : totaux en `Decimal(15,2)` et `detail`, l'instantané des lignes avec version et sources de chaque règle, et les notes |

Contraintes de la base : un bulletin vérifie `coût employeur = brut +
cotisations patronales` et `net à payer = brut - cotisations salariales -
prélèvement à la source` ; un mois commence le 1er ; les taux sont en points
de base bornés.

## Calcul d'un bulletin

`computePayslip({ month, contract, employer })`, pur, montants en centimes.
Dans l'ordre :

| Ligne | Fonction `@kledg/law` | Texte | Organisme, compte de charge |
|---|---|---|---|
| Plafond du mois | `socialSecurityCeiling`, `periodCeiling`, `cappedBase` | Arrêté PASS ; CSS, art. D242-17, R242-2 | |
| Maladie | `healthContribution` | CSS, art. D242-3 | URSSAF, 6451 |
| Vieillesse plafonnée et déplafonnée | `oldAgeContributions` | CSS, art. D242-4 | URSSAF, 6451 |
| Allocations familiales | `familyContribution` | CSS, art. D241-3-1 | URSSAF, 6451 |
| Contribution solidarité autonomie | `solidarityAutonomyContribution` | CSS, art. L137-40 | URSSAF, 6451 |
| FNAL | `fnalContribution` | CCH, art. L813-5 | URSSAF, 6451 |
| AT/MP | `workAccidentPricingMode` (taux saisi) | CSS, art. D242-6-2 | URSSAF, 6451 |
| Assurance chômage et AGS | `unemploymentInsurance` | C. trav., art. L5422-9 ; convention Unédic | URSSAF, 6454 |
| AGIRC-ARRCO T1, T2, CEG, CET, APEC | `complementaryPension` | ANI du 17 novembre 2017 | Retraite, 6453 |
| Prévoyance décès des cadres | `executiveDeathCover` | ANI prévoyance des cadres, art. 1 | Prévoyance, 6452 |
| Forfait social sur la prévoyance | `forfaitSocialLiability`, `forfaitSocial` | CSS, art. L137-15, L137-16 | URSSAF, 6451 |
| Formation professionnelle | `trainingContribution` | C. trav., art. L6331-1, L6331-3 | URSSAF, 6333 |
| Taxe d'apprentissage | `apprenticeshipTax` | C. trav., art. L6241-1-1 | URSSAF, 6333 |
| CPF des CDD | `fixedTermTrainingContribution` | C. trav., art. L6331-6 | URSSAF, 6333 |
| Versement mobilité | `mobilityPaymentLiability`, `mobilityPayment` | CGCT, art. L2333-64, L2333-67 | URSSAF, 6331 |
| CSG déductible et non déductible, CRDS | `csgBase`, `csgContribution`, `csgDeductibleSplit`, `crdsContribution` | CSS, art. L136-2, L136-8 ; CGI, art. 154 quinquies ; ord. 96-50 | URSSAF |
| Réduction générale | `generalReductionMinimumWage`, `generalReductionMonthly`, `generalReductionMaximum`, `generalReductionAllocation` | CSS, art. L241-13, D241-7, D241-8 | URSSAF 6451 et retraite 6453, en moins |
| Prélèvement à la source | `defaultWithholding` (taux neutre) ou taux transmis | CGI, art. 204 H | État |

Puis : net avant impôt = brut - cotisations salariales (CSG et CRDS
comprises) ; net imposable = net avant impôt + CSG non déductible + CRDS ;
net à payer = net avant impôt - prélèvement à la source ; coût employeur =
brut + cotisations patronales (réduction déduite).

La réduction générale est calculée par anticipation sur le mois (D241-8) et
répartie entre l'URSSAF et l'AGIRC-ARRCO au prorata des taux
(`generalReductionAllocation`). Le taux AGIRC-ARRCO dans le champ de la
réduction (retraite et CEG de la tranche 1, part patronale) est relu des
montants que `complementaryPension` donne, arrondi à quatre décimales : la
fonction n'expose pas ses taux.

Les tests (`lib/payroll/__tests__/compute-payslip.test.ts`) vérifient à la
main deux bulletins de mars 2026 : un non-cadre à 2 500 € (cotisations
salariales 521,01 €, patronales 607,75 € après une réduction générale de
429,75 €, coefficient 0,1719) et un cadre à 6 000 € (tranches 1 et 2, CET,
APEC, prévoyance, pas de réduction au-delà de 3 SMIC).

## Calcul d'un mois

`computePayPeriod` (`lib/payroll/pay-period.service.ts`) enregistre les
saisies du mois, calcule le bulletin de chaque contrat qui couvre le mois
entier et remplace les bulletins du mois dans une transaction, sous un
verrou consultatif par société et mois. Un contrat qui commence ou finit en
cours de mois est listé comme écarté : le brouillon ne proratise pas.

## Écriture de paie

`preparePayrollEntry` prépare l'écriture du mois en brouillon, jamais
validée, par l'écrivain de brouillons de l'impôt sur les sociétés
(`writeDraft` : idempotent, un brouillon identique est gardé, un brouillon
périmé remplacé, une écriture validée jamais touchée). Journal OD, date du
dernier jour du mois, référence `PAIE-2026-03`, dans l'exercice qui contient
ce jour.

| Compte (PCG) | Sens | Montant |
|---|---|---|
| 6411 Salaires, appointements | Débit | Brut |
| 6451 Cotisations à l'Urssaf | Débit | Part patronale URSSAF, moins la réduction générale imputée |
| 6452 Cotisations aux mutuelles | Débit | Prévoyance des cadres |
| 6453 Cotisations aux caisses de retraites | Débit | AGIRC-ARRCO patronal, moins la réduction imputée |
| 6454 Cotisations à Pôle emploi | Débit | Chômage et AGS |
| 6331 Versement de transport | Débit | Versement mobilité |
| 6333 Contribution unique à la formation | Débit | Formation, taxe d'apprentissage, CPF-CDD |
| 421 Personnel, rémunérations dues | Crédit | Net à payer |
| 431 Sécurité sociale | Crédit | Tout ce que l'URSSAF recouvre, parts salariale et patronale |
| 437 Autres organismes sociaux | Crédit | AGIRC-ARRCO et prévoyance, parts salariale et patronale |
| 4421 Prélèvements à la source | Crédit | Prélèvement à la source |

Les lignes viennent de `payrollEntryLines` (`lib/payroll/payroll-entry.ts`),
pur, équilibré par construction (brut = net + parts salariales +
prélèvement), ce que le test vérifie en centimes. Le paiement des salaires
et des organismes solde ensuite 421, 431, 437 et 4421 par le rapprochement
bancaire.

## API et droits

| Route | Droit |
|---|---|
| `GET /api/companies/[id]/payroll/employees` | `entries: create` |
| `POST /api/companies/[id]/payroll/employees` (salarié et contrat) | `entries: create` |
| `GET /api/companies/[id]/payroll/periods?month=2026-03` | `entries: create` |
| `PUT /api/companies/[id]/payroll/periods` (saisies du mois, calcul) | `entries: create` |
| `POST /api/companies/[id]/payroll/entries` (écriture en brouillon) | `entries: create` |

Les salaires sont des données personnelles : même la lecture demande
`entries: create` (administrateurs de la société et comptables), jamais le
rôle lecture seule. Le journal d'audit ne garde que des identifiants.

## Hors du brouillon

Ce qui manque pour une vraie paie :

- DSN (déclaration sociale nominative) : ni production, ni dépôt, ni
  paiement des cotisations ;
- mois incomplets : entrées et sorties en cours de mois, absences (maladie,
  congés sans solde), avec le plafond réduit de `periodCeiling` et la
  proratisation du salaire ;
- régularisation progressive du plafond (CSS, art. R242-2, II, cumul depuis
  janvier) et de la réduction générale (D241-9), plafond de la réduction
  (D241-11, `generalReductionLimit`) ;
- heures supplémentaires et complémentaires : majorations, réduction
  salariale, déduction patronale, exonération d'impôt (les fonctions
  existent dans `@kledg/law`, il faut les saisies d'heures) ;
- congés payés (acquisition, indemnité), primes, avantages en nature, frais
  professionnels, titres-restaurant, mutuelle obligatoire et sa part
  patronale (dans l'assiette de la CSG et du forfait social) ;
- temps partiel : proratisation du plafond, cotisations sur le salaire
  temps plein ;
- contrats particuliers : apprentis, contrats de professionnalisation,
  stagiaires, dirigeants assimilés salariés, salariés multi-employeurs ;
- conventions collectives : minima, prévoyance conventionnelle, taux de
  retraite complémentaire différents de la répartition 60/40 ;
- contribution au dialogue social, taux réduits de CSG, modulation du taux
  chômage (bonus-malus), cotisations des régimes spéciaux et de
  l'Alsace-Moselle ;
- bulletin en PDF conforme (mentions de l'article R3243-1 du code du
  travail, présentation simplifiée), net social, archivage ;
- clôture d'un mois (verrou des bulletins), historique des contrats et
  avenants, sorties (solde de tout compte, attestation France Travail) ;
- liaison avec la taxe sur les salaires (`lib/payroll-tax`) et le
  calendrier des échéances.

## Règles manquantes dans `@kledg/law`

Relevées en écrivant ce brouillon avec `@kledg/law` 0.5.0 :

- **SMIC** (horaire et mensuel, par date) : toutes les fonctions le
  prennent en entrée ; Kledg le demande donc chaque mois. Une fonction
  `minimumWage({ asOf })` (décrets annuels, comme `socialSecurityCeiling`
  pour le PASS) supprimerait cette saisie et ouvrirait les mois avant 2026
  (bandeaux maladie et famille, qui demandent aussi les SMIC du
  31 décembre 2023 et du 1er janvier 2025).
- **Taux AGIRC-ARRCO** : `complementaryPension` donne des montants, pas ses
  taux ; la répartition de la réduction générale a besoin du taux patronal
  dans son champ (`generalReductionAllocation`, argument `urssafRatesSum`).
  Le mieux serait que `@kledg/law` fasse cette répartition lui-même.
- **Seuils d'effectif** : `trainingContribution` et `apprenticeshipTax`
  prennent `elevenOrMore` / `underEleven` ; le seuil de 11 n'est jamais
  donné par `@kledg/law` (seulement `headcountThreshold` avec le seuil en
  argument). Une fonction qui donne les seuils (11, 20, 50, 250) par
  dispositif éviterait de les écrire chez l'appelant.
- **Contribution au dialogue social** (0,016 %, code du travail, art.
  L2135-10) : absente.
- **Taux de chômage et d'AGS en points de base** : `unemploymentInsurance`
  ne rend que les montants, le bulletin affiche donc ces lignes sans taux.
- **Taux réduits de la CSG** sur les revenus de remplacement par revenu
  fiscal : non écrits (indiqué par `csgContribution`), utiles pour les
  indemnités journalières.
- **Mentions et plafonds de la mutuelle obligatoire** (part patronale
  minimale de 50 %, exclusion d'assiette, CSS, art. L242-1, II, 4°) :
  absents.
