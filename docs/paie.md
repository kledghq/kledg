# Paie

Cette page décrit le fonctionnement technique du module de paie : modèle de
données, calcul d'un bulletin et d'un mois, règles de `@kledg/law`
utilisées, écriture comptable, bulletin PDF, DSN, droits et limites. Il n'y
a pas encore de guide d'utilisation sur le site.

Pages (groupe « Paie » du menu, `components/layout/nav-config.ts`) :

| Page | Contenu |
|---|---|
| `/<société>/paie` | Paie du mois : le mois à traiter et ses six étapes (éléments du mois, calcul, vérification des bulletins, écriture, DSN, clôture) |
| `/<société>/paie/bulletins` | Bulletins d'un mois, chacun vers sa page et son PDF |
| `/<société>/paie/bulletins/<bulletin>` | Un bulletin sur sa propre page, au modèle de l'arrêté, chaque ligne ouverte sur ses lignes calculées et leurs sources |
| `/<société>/paie/salaries` | Salariés, président rémunéré et contrats |
| `/<société>/paie/dsn` | Export de la DSN d'un mois, signalements d'arrêt de travail, de reprise et de fin de contrat, import des DSN passées |
| `/<société>/paie/reglages` | Établissement déclaré, contact DSN, organismes, effectifs |

Le mois d'une page se lit dans l'adresse (`?mois=2026-03`) ; sans lui,
c'est le mois à traiter : le premier mois calculé dans Kledg et non
clôturé, sinon le mois qui suit le dernier (`listPayMonths`). Code :
`lib/payroll`, `components/features/payroll`,
`app/api/companies/[id]/payroll`, `lib/pdf/templates/payslip-pdf.tsx`.

La paie est hors du champ de [conformite.md](conformite.md).

## Principe : toute valeur légale vient de `@kledg/law`

Le calcul (`lib/payroll/compute-payslip.ts`) ne contient ni taux, ni
plafond, ni seuil : chaque ligne appelle une fonction de `@kledg/law`
([law-as-code.md](law-as-code.md)) à la date du premier jour du mois, et
garde la version de la règle et ses sources. Une règle que `@kledg/law` ne
tient pas pour le mois arrête le calcul avec un message en français : Kledg
ne devine pas une règle.

Les codes de la norme DSN (`lib/payroll/dsn/codes.ts`) sont des
identifiants d'un format de fichier, pas des valeurs légales : ils restent
dans Kledg, avec la citation du cahier technique.

Ce que `@kledg/law` prend en entrée et que seul l'employeur connaît, Kledg
le demande :

| Valeur | Où | Pourquoi c'est une saisie |
|---|---|---|
| Taux AT/MP | Chaque mois (`payroll_periods`) | Notifié à l'établissement par la CARSAT (CSS, art. D242-6-2) |
| Taux de versement mobilité, population de l'autorité | Chaque mois | Votés localement ; le taux maximal (CGCT, art. L2333-67) est vérifié |
| Effectif annuel | Chaque mois | Fait de l'employeur (CSS, art. L130-1, I) |
| Effectifs des cinq années précédentes | Réglages (`payroll_settings`) | Franchissement des seuils sur cinq ans (L130-1, II), par `employerThresholds` |
| Taux de prélèvement à la source | Contrat | Transmis par la DGFiP ; sans lui, le taux neutre de `defaultWithholding` |

## Modèle de données

Migration `20270217090000_payroll`, sept tables de société avec leurs
politiques `kledg_rls_*` ([rls.md](rls.md)) et des contraintes `CHECK` ;
`20270224090000_payroll_payslip_model` ajoute la date de paiement du mois
et le choix de la prévoyance des cadres d'un mandataire ;
`20270306090000_payroll_dsn_exported` ajoute la date d'export de la DSN du
mois ; `20270308090000_payroll_dsn_events` ajoute les arrêts de travail, la
fin de contrat telle que la signale la DSN et l'identité de chaque DSN
exportée.

| Table | Contenu |
|---|---|
| `employees` | Identité déclarée en DSN : nom, nom d'usage, prénoms, emploi, matricule, NIR (13 caractères, unique par société), naissance (date, lieu, département, pays), adresse |
| `employment_contracts` | CDI, CDD ou mandat social (`corporate_officer`), cadre, prévoyance des cadres choisie pour un mandataire (`officerDeathCover`), dates, salaire brut mensuel, part du temps plein, taux de prélèvement et identifiant de ce taux dans le compte rendu de la DGFiP (`withholdingRateId`), numéro de contrat, statut conventionnel, PCS-ESE, IDCC, motif de recours d'un CDD, motif de fin, et pour le signalement de fin de contrat le préavis (S21.G00.63 : type, début, fin), la date de notification de la rupture et le dernier jour travaillé et payé (S21.G00.62.003 et 006), avantages en nature fournis (`benefits` : logement et ses pièces, véhicule, outils numériques) |
| `payroll_settings` | Établissement déclaré et code INSEE de sa commune (`establishmentInseeCode`, versement mobilité), contact DSN, SIRET de l'URSSAF et du groupe AGIRC-ARRCO, IBAN prélevé, code risque AT, contrat de prévoyance des cadres (référence, code de l'organisme, délégataire), effectifs des cinq années précédentes, taux de revalorisation des avantages en nature par année depuis 2026 (`benefitRevaluationRatesBp`) |
| `payroll_periods` | Mois de paie : source (`kledg` calculé ou `dsn` importé), statut (`open`, `closed`), saisies du mois, date de paiement (`paymentDate`, vide : dernier jour du mois), dernier export de la DSN hors fichier de test (`dsnExportedAt`, effacé quand le mois est recalculé) |
| `pay_elements` | Éléments variables d'un contrat pour un mois : absences (heures et jours), heures supplémentaires par semaine, prime, repas fournis (`meals` : nombre, participation par repas, cantine), autre avantage en nature à sa valeur, acompte, congés pris, indemnité de fin de CDD due |
| `payslips` | Bulletin d'un contrat pour un mois : totaux en `Decimal(15,2)` et `detail` (rubriques, lignes avec version et sources, cumuls de l'année, notes) |
| `work_stoppages` | Arrêt de travail d'un contrat : motif (S21.G00.60.001), dernier jour travaillé, fin prévisionnelle, date à laquelle l'employeur l'a connu, date de l'accident, subrogation et ses dates, reprise anticipée et son motif |
| `dsn_files` | DSN importées et exportées, gardées telles quelles, jamais supprimées : nature (`kind` : `monthly`, `work_stoppage`, `work_return`, `end_of_contract`), type (S20.G00.05.002), numéro d'ordre et date du fichier (S20.G00.05.004 et 007), fichier de test, DSN remplacée (`replacesId`), contrat ou arrêt signalé |

## Calcul d'un bulletin

`computePayslip({ month, contract, employer, elements, yearToDate })`, pur,
montants en centimes.

| Rubrique ou ligne | Fonction `@kledg/law` | Texte |
|---|---|---|
| SMIC, durée légale, taux horaire | `minimumWage`, `legalWorkingTime` | Décrets SMIC ; C. trav., art. L3121-27 |
| Salaire de base proratisé (jours calendaires), absence au taux horaire | | Méthode de Kledg, signalée en note |
| Heures supplémentaires, complémentaires | `overtimePremium`, `complementaryHoursPremium` | C. trav., art. L3121-36, L3123-29 |
| Indemnité de fin de CDD | `fixedTermEndIndemnity` | C. trav., art. L1243-8 |
| Indemnité légale de licenciement, plancher de la rupture conventionnelle, d'après le motif de fin (S21.G00.62.002) et les bulletins précédents | `dismissalIndemnityEntitlement`, `dismissalReferenceSalary`, `dismissalIndemnity`, `conventionalTerminationFloor` | C. trav., art. L1234-9, R1234-1 à R1234-4, L1237-13 |
| Indemnité compensatrice de congés payés (jours dus saisis à la fin du contrat) | `paidLeaveAccrual`, `paidLeaveIndemnity` ; maintien de salaire sur 26 jours ouvrables, méthode de Kledg | C. trav., art. L3141-24, L3141-28 |
| Complément au SMIC selon l'âge | `minimumWageTopUp` | C. trav., art. D3231-3, D3231-5 |
| Plafond de la période, base plafonnée régularisée | `socialSecurityCeiling`, `periodCeiling`, `cappedBase` | CSS, art. R242-2 |
| Maladie, vieillesse, allocations familiales, CSA, FNAL, AT/MP | `healthContribution`, `oldAgeContributions`, `familyContribution`, `solidarityAutonomyContribution`, `fnalContribution`, `workAccidentPricingMode` | CSS, art. D242-3, D242-4, D241-3-1, L137-40 ; CCH, art. L813-5 ; CSS, art. D242-6-2 |
| Chômage et AGS, montants et taux | `unemploymentInsurance` | C. trav., art. L5422-9, L3253-18 |
| Contribution au dialogue social (0,016 %) | `dialogueSocialContribution` | C. trav., art. L2135-15-1, D2135-34 |
| AGIRC-ARRCO, CEG, CET, APEC avec leurs taux, prévoyance des cadres | `complementaryPension`, `complementaryPensionRates`, `executiveDeathCover` | ANI du 17 novembre 2017 |
| Forfait social, formation, taxe d'apprentissage, CPF-CDD, versement mobilité | `forfaitSocial`, `trainingContribution`, `employerThresholds`, `apprenticeshipTax`, `fixedTermTrainingContribution`, `mobilityPayment` | CSS, art. L137-15 ; C. trav., art. L6331-1, L6241-1-1, L6331-6 ; CGCT, art. L2333-64 |
| CSG, CRDS | `csgBase`, `csgContribution`, `csgDeductibleSplit`, `crdsContribution` | CSS, art. L136-2, L136-8 ; CGI, art. 154 quinquies |
| Réduction générale, régularisée sur l'année | `generalReductionMinimumWage`, `generalReduction`, `generalReductionRegularisation`, `generalReductionSplit` | CSS, art. L241-13, D241-7, D241-9 |
| Réduction salariale et déduction patronale des heures supplémentaires | `overtimeEmployeeReduction`, `overtimeEmployerDeduction` | CSS, art. L241-17, L241-18 |
| Exonération d'impôt des heures supplémentaires | `overtimeTaxExemption` | CGI, art. 81 quater |
| Prélèvement à la source | `defaultWithholding` ou taux transmis | CGI, art. 204 H |
| Salaire horaire comparé au SMIC (note) | `minimumWageHourlyPay` | C. trav., art. D3231-6 |
| Avantages en nature repas, logement, véhicule, outils numériques | `mealBenefit`, `housingBenefit`, `vehicleBenefit`, `nticBenefit` | Arrêté du 25 février 2025, art. 1, 2, 3 et 5 |

Les avantages en nature sont évalués par `valueBenefits`
(`lib/payroll/benefits-in-kind.ts`) et ajoutés au brut, une rubrique par
avantage ; un autre avantage saisi à sa valeur reste une rubrique à part.
Les forfaits de 2025 sont revalorisés chaque 1er janvier par la
prévision d'inflation hors tabac (art. 8) : sans le taux d'une année dans
les réglages, un bulletin de cette année avec des repas ou un logement est
refusé. La DSN déclare le total sous le code 06 (S21.G00.54.001).

Net avant impôt = brut - cotisations salariales ; net imposable = net
avant impôt + CSG non déductible + CRDS - heures supplémentaires
exonérées ; net à payer = net avant impôt - prélèvement - avantages en
nature - acompte ; coût employeur = brut + cotisations patronales. Le
montant net social (`socialNetAmount`, arrêté du 25 février 2016, art. 1,
II) est le brut, avantages en nature compris, moins les cotisations et
contributions salariales : Kledg n'a ni indemnités journalières subrogées
ni mutuelle à en retirer. Il figure sur le bulletin et dans la DSN.

Maladie à 13 % et allocations familiales à 5,25 % sans taux réduit en
2026 : les réductions de taux des articles L241-2-1 et L241-6-1 du CSS sont
abrogées à partir de 2026 (`healthRateReduction` et `familyRateReduction`
de `@kledg/law` ne donnent plus de règle), la réduction générale couvrant
désormais ces bas salaires.

La taxe d'apprentissage du mois est sa part principale (0,59 %, C. trav.,
art. L6241-2 ; code individuel DSN 130, « Part principale de la taxe
d'apprentissage ») : `mainPartCents` de `apprenticeshipTax`. Le solde
(0,09 %, art. L6241-2, II) se paie une fois par an avec la DSN d'avril de
l'année suivante : `apprenticeshipBalanceOf` appelle `apprenticeshipTax` sur
le brut des bulletins de l'année précédente, calculés dans Kledg ou repris
d'une DSN, avec l'effectif de son dernier mois, et la DSN d'avril déclare
`declaredBaseCents` sous le CTP 995 et `declaredBalanceCents` en
cotisation d'établissement (S21.G00.82, code 076, rattachée à l'année
précédente). Sans bulletin de cette année-là dans Kledg, un avertissement
le rappelle. Le solde n'entre pas dans l'écriture de paie du mois :
l'avertissement de l'export demande de le comptabiliser (6333 et 431). Le taux affiché de la part principale est
`mainPartRatePercent` de `apprenticeshipTax`.

Les cumuls de l'année (`yearToDate` : brut, plafonds, base plafonnée, SMIC
de référence, réduction appliquée, heures supplémentaires, net imposable,
prélèvement, net payé) passent d'un mois au suivant : la base plafonnée et
la réduction générale sont régularisées sur l'année. Les tests
(`lib/payroll/__tests__/compute-payslip.test.ts`) vérifient à la main les
bulletins de mars 2026, un mois d'avril avec absence et heures
supplémentaires, une entrée en cours de mois et la régularisation.

### Convention collective

La convention de l'activité principale (C. trav., art. L2261-2) est
l'IDCC des réglages (`payroll_settings.idcc`, 9999 sans convention) ; un
contrat qui n'en nomme pas prend celle-là à sa création, et le calcul du mois
prend celle de la société quand le contrat n'en a pas. Le contrat porte la
classification que lit la grille (`agreementCategory` et
`agreementCoefficient` pour l'IDCC 1486, avec `workingTimeArrangement` :
standard, missions ou forfait-jours ; `agreementLevel` et `agreementEchelon`
pour l'IDCC 1979 ; `agreementLevel` et `agreementWelcomePeriod` pour l'IDCC
2216). `lib/payroll/collective-agreement.ts` appelle `@kledg/law` :
`collectiveAgreements` (conventions tenues et texte sur KALI),
`agreementMinimumWage` (le salaire mensuel du contrat ramené au temps plein,
ou le taux horaire pour l'IDCC 1979, comparé au minimum de la
classification), `agreementWorkingTimePayFloor` (douze fois ce salaire
comparé au plancher de la réalisation de missions ou du forfait jours),
`agreementNoticePeriod` (préavis d'un licenciement ou d'une démission, sur la
vue de fin de contrat et l'attestation France Travail) et
`agreementDismissalIndemnity` (indemnité conventionnelle d'un licenciement
comparée à la légale, la plus élevée portée sur le dernier bulletin). Le
bulletin garde `agreement` dans son détail (nom, lien KALI, classification,
minimum et écart) et le PDF nomme la convention (R3243-1, 4°). Une convention
que `@kledg/law` ne tient pas est nommée, avec une note qui dit que ses
minima ne sont pas vérifiés.

## Mandataire social assimilé salarié

Le président d'une SAS, SASU ou SELAS et les dirigeants d'une SA sont
affiliés au régime général comme des salariés (CSS, art. L311-3, 23° et
12°). Leur contrat est un mandat social (`kind: corporate_officer`), créé
seulement quand la forme juridique de la société en a (`lib/payroll/officer.ts`) ;
l'affiliation elle-même est vérifiée par `managerTreatedAsEmployee` de
`@kledg/law`, dont la version et les sources figurent sur la rubrique
`remuneration-mandat` du bulletin. Le gérant de SARL n'est pas couvert.

Le bulletin d'un mandataire suit les choix du simulateur de rémunération
du dirigeant :

- rémunération du mandat fixée par décision des associés, proratisée en
  jours calendaires à l'entrée ou à la sortie, sans heures ;
- ni assurance chômage ni AGS (C. trav., art. L5422-13 : le mandataire
  sans contrat de travail n'est pas un salarié au sens de l'assurance
  chômage) ;
- ni réduction générale (CSS, art. L241-13, I : rémunérations des
  salariés titulaires d'un contrat de travail) ;
- cadre pour la retraite complémentaire et l'APEC (ANI du 17 novembre
  2017, affiliation des assimilés salariés) ;
- prévoyance décès des cadres (1,50 % de la tranche 1) seulement si la
  société la choisit (`officerDeathCover`, case du contrat) : l'obligation
  de l'article 7 de l'ANI du 17 novembre 2017 vise les salariés cadres,
  pas le mandataire sans contrat de travail ;
- contribution au dialogue social due comme pour un salarié : son
  assiette est celle de l'article L242-1 du CSS (C. trav., art. D2135-34),
  sur laquelle les cotisations du mandataire assimilé salarié sont
  calculées (CSS, art. L311-3, 23°) ;
- ni durée du travail, ni heures supplémentaires, ni congés payés, ni
  comparaison au SMIC : les éléments d'absence, d'heures et de congés sont
  refusés ;
- prélèvement à la source comme pour un salarié : la rémunération est imposée en traitements et salaires (CGI, art. 80 ter, b et 204 A).
- indemnité de cessation des fonctions à la fin du mandat (date de fin du
  mandat dans le mois, élément « Indemnité de cessation des fonctions » et
  fin du mandat : départ contraint ou autre départ) : part non imposable de
  `severanceIncomeTaxExemption` (CGI, art. 80 duodecies, 2 ; seul un départ
  contraint en ouvre une), part exclue des cotisations de `severancePayBase`
  et assiette de la CSG de `severanceCsgBase` par leurs champs propres au
  mandataire (CSS, art. L242-1, II, 7°, et L136-1-1, III, 5° : rien n'est
  exclu au-delà de cinq plafonds annuels) ; pas de contribution patronale de
  l'article L137-12.

En DSN (cahier technique 2026.1.2) : nature de contrat `80` (mandat
social), statut catégoriel `01` et conventionnel `03` (contrôle CCH-11 de
S21.G00.40.003), unité de mesure et modalité du temps de travail `99`,
quotités `0.00`, rémunération de type 002 (salaire rétabli de l'assurance
chômage) à `0.00`, aucune cotisation chômage ou AGS. La relecture d'une DSN
importée rend la nature `80` en mandat social.

## Calcul et clôture d'un mois

`lib/payroll/pay-period.service.ts` :

- `computePayPeriod` calcule le bulletin de chaque contrat qui couvre un
  jour du mois et remplace les bulletins du mois dans une transaction, sous
  un verrou consultatif par société et mois. Les mois se suivent : un mois
  demande le mois précédent de la même année quand un contrat le couvrait,
  et un mois suivi d'un autre ne se recalcule plus. La paie de Kledg
  commence en janvier 2026 ; les mois d'avant s'importent par la DSN. La
  date de paiement se saisit avec le mois, dans ce mois ou le suivant ;
  elle figure sur le bulletin (C. trav., art. R3243-1, 9°) et en
  S21.G00.50.001.
- `closePayPeriod` clôture un mois, après les mois précédents, et un mois
  calculé dans Kledg seulement une fois sa DSN exportée (`dsnExportedAt`,
  posé par un export qui n'est pas un fichier de test) : la DSN est due
  avec la paie du mois (CSS, art. L133-5-3). Un mois clos ne change plus,
  une correction passe par un mois suivant. L'export n'est pas le dépôt :
  l'échéance `dsn:<mois>` du calendrier reste ouverte jusqu'au dépôt
  marqué dans le suivi des déclarations (`declaration_statuses.filedOn`,
  page Échéances ou outil MCP `mark_declaration`) ; la page Paie du mois
  le rappelle (`dsnFiledOn`), et une DSN exportée mais non déposée après
  son échéance figure dans les obligations en retard.
- `reopenPayPeriod` rouvre le dernier mois clos calculé dans Kledg tant que
  sa DSN peut être remplacée (jusqu'à la veille de son échéance, voir
  plus bas) : recalculé, le mois efface `dsnExportedAt` ; la DSN exportée
  ensuite remplace celle déposée ; une écriture de paie validée se
  contre-passe avant d'en préparer une nouvelle. Les fichiers déjà
  exportés restent dans `dsn_files`. Après l'échéance, la correction passe
  par la paie d'un mois suivant.
- `deletePayPeriod` supprime les bulletins du dernier mois ouvert.

## Écriture de paie

`preparePayrollEntry` prépare l'écriture du mois en brouillon, jamais
validée (`writeDraft` : idempotent, un brouillon périmé est remplacé, une
écriture validée jamais touchée). Journal OD, dernier jour du mois,
référence `PAIE-2026-03`. Un mois importé d'une DSN n'a pas d'écriture : sa
comptabilité est déjà tenue.

| Compte (PCG) | Sens | Montant |
|---|---|---|
| 6411 Salaires, appointements | Débit | Brut moins les avantages en nature |
| 6451, 6452, 6453, 6454 | Débit | Cotisations patronales par organisme, réduction générale déduite |
| 6331, 6333 | Débit | Versement mobilité ; formation, taxe d'apprentissage, CPF-CDD |
| 421 Personnel, rémunérations dues | Crédit | Net à payer |
| 425 Personnel, avances et acomptes | Crédit | Acompte déjà versé |
| 431, 437 | Crédit | Parts salariale et patronale, URSSAF et autres organismes |
| 4421 Prélèvements à la source | Crédit | Prélèvement à la source |

Les avantages en nature sont dans le brut mais pas payés : ils ne passent
pas par 6411, ce qui garde l'écriture équilibrée (`payrollEntryLines`,
`lib/payroll/payroll-entry.ts`, testé en centimes).

## Bulletin PDF

`exportPayslip` (`lib/payroll/export-payslip.service.tsx`) produit le
bulletin d'un salarié avec les mentions de l'article R3243-1 du code du
travail : employeur (SIRET, APE, convention collective), salarié (emploi,
classification), période, heures et date de paiement, rubriques, net à
payer avant impôt, prélèvement à la source avec son assiette, son taux et
son montant, net payé, montant net social, total versé par l'employeur,
allègement de cotisations, cumuls de l'année, notes, et la mention de
conservation sans limitation de durée (R3243-5). Un bulletin importé d'une
DSN n'a pas de PDF.

Les cotisations suivent le modèle simplifié de l'article R3243-2 (arrêté
du 25 février 2016 fixant les libellés, l'ordre et le regroupement des
informations du bulletin) : `payslipLayout`
(`lib/payroll/payslip-layout.ts`), partagé avec la page, regroupe les
lignes calculées par risque dans l'ordre du modèle : Santé (Sécurité
sociale maladie, Complémentaire incapacité invalidité décès), Accidents du
travail, Retraite (Sécurité sociale plafonnée et déplafonnée,
Complémentaire tranche 1 et tranche 2 avec CEG et CET), Famille, Assurance
chômage, Apec (une ligne à part après l'assurance chômage), Autres
charges dues par l'employeur (libellé du modèle, l'article 3 dit
« contributions » ; une seule ligne : FNAL, CSA, dialogue
social, formation, apprentissage, CPF-CDD, versement mobilité, forfait
social), CSG non imposable, CSG/CRDS imposable, Exonérations, écrêtements
et allègements, puis le total. Une ligne du modèle montre l'assiette et la
somme des taux quand ses lignes calculées ont la même assiette ; la CET,
due sur les tranches 1 et 2 ensemble, est répartie entre les deux. Sur la
page, chaque ligne s'ouvre sur ses lignes calculées et les sources de leur
règle. Ordre et libellés suivent l'article 1 de l'arrêté dans sa version
en vigueur depuis le 30 juin 2024.

## DSN

`lib/payroll/dsn/`, selon le cahier technique DSN 2026.1.2 (norme P26V01,
GIP-MDS), la table des codes types de personnel de l'URSSAF et le cahier
d'aide à la codification AGIRC-ARRCO, cités dans `codes.ts`.

**Export** (`writeDsn`, pur ; `exportDsn`) : la DSN mensuelle d'un mois
calculé dans Kledg, en ISO-8859-1, une rubrique par ligne. Envoi et
déclaration (S10, S20), entreprise et établissement (S21.G00.06, 11),
paiements à l'URSSAF, au groupe AGIRC-ARRCO et à la DGFiP quand un IBAN est
réglé (S21.G00.20), bordereau URSSAF par CTP avec son qualifiant
d'assiette (S21.G00.22, 23 : CTP 100 plafonné 921 et déplafonné 920 avec le
taux AT, 027 dialogue social, 260 CSG et CRDS, 332 ou 236 FNAL, 635 et 430, 772 et 937, 668
réduction générale, 959 ou 971 formation, 900 versement mobilité avec son
taux et le code INSEE de la commune, contrôle CCH-11 de S21.G00.23.006, 995
solde de la taxe d'apprentissage en avril), adhésion au contrat de
prévoyance des cadres (15, personnel couvert `01`) et cotisation
d'établissement du solde de la taxe d'apprentissage (82), dans l'ordre de
la norme (11, 15, 82, 20, 22), puis chaque salarié : individu
(30), contrat (40), fin de contrat (62), affiliation à la prévoyance
d'un cadre couvert (70, liée à l'adhésion), retraite complémentaire (71),
versement (50) avec rémunérations (51 : types 001, 002, 003, 010 toujours,
sans heures sauf le type 017 des heures supplémentaires, contrôle SIG-13 de
S21.G00.51.012) et, pour un contrat en heures, l'activité rattachée au
type 002 (53 : `01` heures rémunérées, `02` absence non rémunérée,
obligatoire selon le contrôle CCH-15 de S21.G00.40.011), primes (52), avantages en nature (54), heures
supplémentaires exonérées et montant net social (58 types 01 et 03, ce
dernier obligatoire selon le contrôle CCH-14 de S21.G00.58.003), bases
(78) et cotisations individuelles (81, taux à deux ou trois décimales ;
versement mobilité en base 57 et code 081 avec la commune ; prévoyance en
base 31 à 0.00 liée à l'affiliation et code 059 avec son seul montant). Le
taux de prélèvement transmis par la DGFiP porte son identifiant (50.008,
obligatoire avec le type 01 selon le contrôle CCH-11), saisi sur le
contrat ou repris d'une DSN importée. Le
fichier compte ses lignes en S90.

**Annule et remplace** (cahier technique §1.4.3.3) : une DSN mensuelle
exportée de nouveau après une DSN réelle du même mois est de type `03`
(annule et remplace intégral) et désigne la DSN remplacée en
S20.G00.05.006 : date de son fichier (JJMMAAAA) suivie de son numéro
d'ordre. Elle se dépose jusqu'à minuit, heure de Paris, la veille de
l'échéance de la DSN (`monthlyReplaceableUntil`, `deadline.ts` :
l'échéance vient de `dsnDeadline` de `@kledg/law`, la veille est une règle
du cahier technique, `MONTHLY_REPLACEMENT_DAYS_BEFORE_DUE` dans
`codes.ts`) ; après, l'export réel est refusé. La DSN remplacée doit avoir
reçu son certificat de conformité : Kledg le rappelle en avertissement. Le
numéro d'ordre (S20.G00.05.004) compte toutes les DSN exportées par la
société, donc unique quel que soit le mois.

**Signalements d'événement** (`write-signal.ts`, pur ;
`dsn-events.service.ts`), chacun dans son propre fichier, selon les
modèles du cahier technique et la colonne de chaque nature dans la table
d'usage des rubriques :

- arrêt de travail (nature `04`) : entreprise, établissement, individu,
  contrat, adhésion au contrat de prévoyance d'un cadre couvert, arrêt
  (S21.G00.60 : motif, dernier jour travaillé, fin prévisionnelle,
  subrogation et ses dates, date de l'accident pour un accident du
  travail, de trajet ou une maladie professionnelle, contrôle CCH-11 de
  S21.G00.60.012) ;
- reprise anticipée (nature `05`) : le même arrêt avec la date et le motif
  de la reprise, seulement avant la fin prévisionnelle, sans subrogation ;
- fin du contrat de travail unique (nature `07`, données de l'attestation
  employeur) : les blocs du salarié dans la DSN mensuelle du mois de la
  fin, calculée dans Kledg, sans paiement, bordereau, cotisation
  d'établissement ni montant net social, et sans les rubriques que la
  table d'usage interdit pour cette nature (`END_OF_CONTRACT` dans
  `codes.ts`), avec la fin du contrat (62 : notification, dernier jour
  travaillé et payé, pas de transaction, mois de la DSN mensuelle qui
  porte la paie), le préavis (63) et S21.G00.50.020 `01`. La prévoyance
  d'un cadre (base 31 et code 059) reste dans la DSN mensuelle, son
  affiliation (S21.G00.78.005) étant interdite dans ce signalement.

Exporté de nouveau, un signalement est de type `03` et remplace le dernier
déposé pour le même arrêt ou contrat, sans limite de temps (§1.4.3.4). Un
signalement d'arrêt ou de reprise ne s'annule pas (contrôle CCH-13 de
S20.G00.05.002) ; celui d'une fin de contrat peut être annulé (type `04`).
Un arrêt déjà signalé ne se supprime pas. Comme pour la DSN mensuelle,
l'export n'est pas le dépôt : l'échéance `dsn-signalement:<évènement>` du
calendrier reste ouverte, avec le jour de l'export, jusqu'au dépôt marqué
dans le suivi des déclarations (page Échéances ou outil MCP
`mark_declaration`) ; un signalement exporté mais non déposé après son
échéance passe en retard.

L'échéance de la DSN du mois (`dsnDeadline`, CSS, art. R133-14 et R243-6)
s'affiche avec le mois dès qu'un effectif est saisi : le 5 du mois suivant
à partir de 50 salariés, le 15 sinon, reportée après un samedi, un
dimanche ou un jour férié. Sans date de paiement, ou payée dans le mois,
la paie est réputée versée dans le mois ; payée le mois suivant, l'échéance
de 50 salariés et plus passe au 15. Le calendrier des échéances (catégorie
Paie, `lib/payroll/dsn/deadline-facts.service.ts`) reprend la même date pour
chaque mois calculé dont la DSN n'est pas encore exportée, et, en date
estimée, pour chaque mois non calculé pendant lequel un contrat court
(effectif du dernier mois calculé, sinon nombre de contrats du mois). Un
mois repris d'une DSN est déjà déclaré.

Ce qui manque à la DSN est refusé avec la liste en français (SIRET,
contact, code risque AT, code INSEE de la commune quand un versement
mobilité est dû, contrat et organisme de prévoyance quand un cadre est
couvert, NIR, naissance, PCS-ESE, motif de recours, identifiant d'un taux
de prélèvement transmis). Ce que Kledg n'écrit pas encore revient en
avertissements, dans l'en-tête `X-Dsn-Warnings` de la réponse et sous le
bouton : répartition des cotisations maladie et allocations familiales
entre les codes 075 et 907, 074 et 102, versement à l'organisme de
prévoyance, solde de la taxe d'apprentissage à comptabiliser, paiements
sans IBAN. Kledg ne
dépose pas la DSN : elle se contrôle avec DSN-val puis se dépose sur
net-entreprises.fr.

**Import** (`readDsn`, pur ; `importDsn`) : la DSN mensuelle d'un mois
passé, déposée avec l'ancien logiciel. Le SIREN doit être celui de la
société. Les salariés sont retrouvés par NIR (sinon nom et date de
naissance), les contrats par numéro (sinon date de début), créés s'ils
manquent. Les bulletins du mois sont repris tels que déclarés dans une
période de source `dsn`, close : brut, net imposable, net payé,
prélèvement, cotisations par code individuel (sans séparer parts salariale
et patronale), et les cumuls de l'année. Le plafond du mois et le SMIC de
référence de la réduction générale ne sont pas dans la DSN : ils viennent
de `@kledg/law` (`yearToDateAfterDeclaredMonth`), comme pour un mois
calculé. Les mois s'importent dans l'ordre ; un mois déjà présent ou suivi
d'un autre est refusé. Le test en base vérifie qu'après l'import de
janvier et février, mars calculé dans Kledg a les mêmes cumuls et
cotisations que s'il avait suivi deux mois calculés.

## API et droits

| Route | Rôle |
|---|---|
| `GET`, `POST`, `PATCH /api/companies/[id]/payroll/employees` | Salariés et contrats |
| `GET`, `PUT /api/companies/[id]/payroll/settings` | Réglages |
| `PUT /api/companies/[id]/payroll/elements` | Éléments variables d'un contrat |
| `GET /api/companies/[id]/payroll/months` | Mois de la paie avec leur statut, et le mois à traiter |
| `GET`, `PUT`, `DELETE /api/companies/[id]/payroll/periods?month=2026-03` | Mois : lecture, calcul, suppression |
| `POST /api/companies/[id]/payroll/periods/close` | Clôture d'un mois |
| `POST /api/companies/[id]/payroll/periods/reopen` | Réouverture du dernier mois clos, jusqu'à la veille de l'échéance de sa DSN |
| `GET`, `POST`, `PATCH`, `DELETE /api/companies/[id]/payroll/stoppages` | Arrêts de travail, et fins de contrat à signaler, avec le dernier signalement de chacun |
| `GET /api/companies/[id]/payroll/dsn/signals?kind=work_stoppage&id=...` | Signalement d'arrêt, de reprise (`work_return`) ou de fin de contrat (`end_of_contract`, `id` du contrat ; `&cancel=true` l'annule), limité comme un export |
| `GET /api/companies/[id]/payroll/payslips?payslipId=...` | Bulletin PDF (limité comme un export) ; `&format=json` : le bulletin pour sa page |
| `GET /api/companies/[id]/payroll/dsn?month=2026-03&test=true` | DSN du mois (limitée comme un export) |
| `POST /api/companies/[id]/payroll/dsn` | Import d'une DSN (limité comme un import) |
| `POST /api/companies/[id]/payroll/entries` | Écriture de paie en brouillon |

Toutes demandent `entries: create` : les salaires sont des données
personnelles, même la lecture est fermée au rôle lecture seule. Le journal
d'audit ne garde que des identifiants et des nombres.

Par le serveur MCP ([mcp.md](mcp.md)) : `get_payroll` et
`export_payroll_file` en lecture ; `create_employee`, `update_employee`,
`save_payroll_settings`, `save_pay_elements`, `compute_pay_period`,
`delete_pay_period`, `prepare_payroll_entry`, `save_work_stoppage`,
`update_work_stoppage` et `delete_work_stoppage` en brouillons ;
`close_pay_period`, `reopen_pay_period` et `import_dsn` en contrôle total, approuvés dans Kledg
en mode validation.

## Obligations liées à l'effectif

Le module `lib/payroll/annual` calcule, pour une année civile, les
obligations annuelles et celles qui dépendent d'un seuil d'effectif, chacune
par `@kledg/law` :

| Obligation | Fonctions de `@kledg/law` | Échéance (règle du calendrier) |
|---|---|---|
| Emploi des travailleurs handicapés (OETH) | `headcountThreshold`, `disabledEmploymentObligation`, `disabledEmploymentContribution`, `minimumWage`, `dsnDeadline` | DSN d'avril de l'année suivante (`paie-oeth`) |
| Participation | `participationRequired`, `participationReserve` | aucune |
| Partage de la valeur (11 salariés) | `valueSharingRequired` | aucune |
| Effort de construction (PEEC) | `headcountThreshold`, `constructionEffort`, `constructionEffortContribution` | investissement (`paie-peec-investissement`), 2485-SD (`paie-peec-2485`) |
| Contribution supplémentaire à l'apprentissage | `employerThresholds`, `headcountThreshold`, `apprenticeshipSurcharge`, `dsnDeadline` | DSN d'avril de l'année suivante (`paie-csa`) |
| Taxe sur les travailleurs étrangers | `minimumWage`, `foreignWorkerTax`, `foreignWorkerTaxFiling` | 25 février hors TVA (`paie-taxe-etrangers`) ; sinon avec la déclaration de TVA |
| Compte professionnel de prévention | `riskExposure`, `dsnDeadline` | DSN de décembre (`paie-c2p`) |
| Caisse de congés payés du BTP | `paidLeaveFundMembership` | aucune |
| Contrats d'apprentissage | `apprenticeContractFilingDeadline` | cinq jours ouvrables (`paie-contrat-apprentissage`) |

L'effectif moyen de chaque année civile vient des contrats de la paie
(`averageHeadcount` de `lib/annexe/headcount.ts`, par `annualHeadcount` et
`monthlyHeadcountShare`), sinon des effectifs des cinq années précédentes
des réglages, sinon il est inconnu et l'obligation reste « à vérifier ».
L'effectif d'une année au sens de CSS, art. L130-1 est la moyenne de
l'année précédente ; l'OETH (C. trav., art. D5212-1) et la CSA (L6242-1)
retiennent celle de l'année de la déclaration. Les faits que la paie ne
tient pas (bénéficiaires de l'OETH, alternants, PEEC investie, dispositif de
partage de la valeur, activité BTP, expositions, travailleurs étrangers,
contrats d'apprentissage) se saisissent par année (table
`payroll_annual_facts`). La participation et le partage de la valeur lisent
les comptes (valeur ajoutée, capitaux propres, chiffre d'affaires) et le
résultat fiscal de l'IS, seulement quand le seuil d'effectif est atteint.

Routes : `GET /api/companies/[id]/payroll/annual?year=2026`, `PUT` avec
`{ year, facts }` ; MCP : `get_payroll` section `annual`,
`save_payroll_annual_facts`. Seuils non fournis par `@kledg/law` 0.36.0
(marqués `LAW-MISSING`) : 20 (OETH), 50 (participation, PEEC), 2 000 (CSA),
et le mois de la DSN de l'OETH, de la CSA et du C2P.

## Limites

- Congés payés : jours pris notés, sans acquisition ni règle du dixième en
  cours de contrat (seule l'indemnité compensatrice de fin de contrat les
  applique) ;
- maladie et indemnités journalières, subrogation, maintien de salaire ;
- mutuelle obligatoire, prévoyance conventionnelle, frais professionnels,
  titres-restaurant ;
- apprentis, contrats aidés, stagiaires, gérant de SARL minoritaire,
  multi-employeurs ;
- mandataire social : cumul avec un contrat de travail, fin de mandat en
  DSN (aucun motif de fin propre au mandat relevé dans le cahier technique) ;
- minima et méthodes des conventions collectives ;
- sorties : les projets de certificat de travail (C. trav., art. D1234-6,
  avec la portabilité de CSS, art. L911-8), de reçu pour solde de tout
  compte (L1234-20, d'après le dernier bulletin) et les données de
  l'attestation France Travail (R1234-9) sont produits en PDF
  (`lib/payroll/end-of-contract-documents.service.ts`), jamais envoyés ;
  indemnité doublée de l'inaptitude professionnelle (L1226-14), indemnité
  de rupture conventionnelle sous huit mois d'ancienneté, signalement de
  fin de contrat d'un
  intérimaire, d'un salarié pris en charge par l'AGS, ou d'un contrat qui
  finit après d'autres contrats du même mois ;
- délais des signalements d'événement : en attente de `@kledg/law`
  (signalement d'arrêt, de reprise anticipée, de fin de contrat), hors du
  calendrier des échéances ;
- DSN : versement mobilité additionnel ou de plusieurs communes, paiement
  à l'organisme de prévoyance (blocs 20 et 55), fractions, DSN « annule »
  sans remplacement d'une DSN mensuelle (le cahier technique ne le permet
  pas), IBAN de l'employeur subrogé dans le signalement d'arrêt.

## Règles manquantes dans `@kledg/law`

Relevées avec `@kledg/law` 0.15.0 :

- **Répartition des cotisations maladie et allocations familiales** entre
  CTP 100 au taux réduit et compléments 635 et 430 (codes 907 et 102) à
  partir de 2026 : `healthContributionSplit` et `familyContributionSplit`
  s'arrêtent en 2025, les articles L241-2-1 et L241-6-1 étant abrogés,
  alors que la DSN de 2026 garde cette répartition comme codification ;
  chaque salarié porte la cotisation entière sous les codes 075 et 074.
  Sans effet sur les bulletins de Kledg, qui commencent en janvier 2026,
  après l'abrogation des deux taux réduits : la DSN ne porte plus
  d'avertissement à ce sujet ;
- **Exclusion d'assiette de la mutuelle obligatoire** (CSS, art. L242-1,
  II, 4° ; D242-1) : `healthCoverEmployerShare` dit la part minimale de
  l'employeur (L911-7), mais Kledg ne tient pas encore de mutuelle, donc ni
  son financement sur le bulletin ni ce contrôle ;
- **Heures supplémentaires exonérées** : `exemptOvertimeNet` (CSG non
  déductible, CGI, art. 154 quinquies) existe, pas encore branché dans
  `computePayslip`, qui le signale en note ;
- **Période de référence des congés payés** et indemnité de congés par
  date ;
- **Régime local d'Alsace-Moselle** ;
- **Cotisations dues sur la rémunération d'un mandataire assimilé
  salarié** : `managerTreatedAsEmployee` dit l'affiliation, mais aucune
  fonction ne dit, cotisation par cotisation, ce qui s'applique (chômage et
  AGS, réduction générale, statut cadre) : Kledg l'écrit dans
  `computePayslip` avec les articles cités plus haut.
