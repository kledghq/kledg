/**
 * What the user types for the liasse fiscale of a fiscal year, where neither
 * the books nor the fixed asset register hold the figure (GAPS 104, 105):
 * the original value of revalued assets and the components (2054-SD), the
 * legal revaluation (2054 bis-SD), the derogatory depreciation by line and
 * by cause (2055-SD cadre B), the revalued value, the other depreciation and
 * the adjustments of the gains (2059-A-SD), the deferred gains (2059-B-SD)
 * and the special reserves (2059-D-SD); and the facts the accounts do not
 * tell where the form modules put an account on a line under a condition: the
 * asset each movement of the derogatory depreciation relates to (2033-D-SD
 * cadre I B), the debt 4088 relates to (2057-SD) and the part of 6281 paid
 * to trade unions and professional bodies (2058-C-SD, ES).
 *
 * Every input is a grid: rows and columns printed on the official form
 * (liasse n° 2050 2026, cerfa n° 15949*08), a cell holding an amount in
 * cents or, for a text column, a short text. An empty cell is absent and
 * counts for zero. Stored as JSON (annexe_notes.liasseAnswers), validated by
 * LiasseAnswersSchema on every write. Pure (zod only): the form in the
 * browser reads the same definitions.
 *
 * The amounts are typed with their cents and rounded to the euro box by box
 * when the tables are built (notice n° 2032-NOT-SD, "Les arrondis fiscaux").
 */

import * as F2033D2025 from '@kledg/law/F2033_2025_2033_d'
import * as F2033D2026 from '@kledg/law/F2033_2026_2033_d'
import * as F2057_2025 from '@kledg/law/F2050_2025_2057'
import * as F2057_2026 from '@kledg/law/F2050_2026_2057'
import * as F2058C2025 from '@kledg/law/F2050_2025_2058_c'
import * as F2058C2026 from '@kledg/law/F2050_2026_2058_c'
import * as F2059D2025 from '@kledg/law/F2050_2025_2059_d'
import * as F2059D2026 from '@kledg/law/F2050_2026_2059_d'
import { percentOf } from '@kledg/law/valeurs'
import { z } from 'zod'
import { FORM_2054 } from '@/lib/annexe/fixed-asset-forms'
import { CONDITIONAL_2053_RENVOIS } from './renvois-2053'
import { liasseLineOf, type LiasseLine, type LinesTable, type ModuleLine } from './table-lines'

// LAW-IN-KLEDG: the millésimes of the 2033-D-SD, 2057-SD, 2058-C-SD and 2059-D-SD held (2025 and 2026), each to its module
const LINES_MODULES: Partial<Record<LinesTable, Readonly<Record<number, { lignesDuTableau: (input: Record<string, never>) => { lignes: readonly ModuleLine[] } }>>>> = {
  '2033-D': { 2025: { lignesDuTableau: F2033D2025.lignesDuTableau }, 2026: { lignesDuTableau: F2033D2026.lignesDuTableau } },
  '2057': { 2025: { lignesDuTableau: F2057_2025.lignesDuTableau }, 2026: { lignesDuTableau: F2057_2026.lignesDuTableau } },
  '2058-C': { 2025: { lignesDuTableau: F2058C2025.lignesDuTableau }, 2026: { lignesDuTableau: F2058C2026.lignesDuTableau } },
}
const F2059D = { 2025: { sousComptesDeLaReserve: F2059D2025.sousComptesDeLaReserve }, 2026: { sousComptesDeLaReserve: F2059D2026.sousComptesDeLaReserve } }

export const LIASSE_GRID_IDS = [
  'origin2054',
  'components2054',
  'revaluation2054bis',
  'imputedDeficits2054bis',
  'derogatory2055',
  'disposals2059A',
  'otherItems2059A',
  'yearGains2059B',
  'earlierGains2059B',
  'contributionGains2059B',
  'specialReserve2059D',
  'priceFluctuation2059D',
  'derogatory2033D',
  'relatedTo2057',
  'conditional2058C',
  'conditional2053',
  'components2058B',
] as const
export type LiasseGridId = (typeof LIASSE_GRID_IDS)[number]

export interface GridColumn {
  id: string
  label: string
  /** amount: zero or more; signed: a loss is negative; text: a short label. */
  kind: 'amount' | 'signed' | 'text'
}

export interface GridRow {
  id: string
  label: string
}

export interface LiasseGridDef {
  id: LiasseGridId
  /** Official number of the table, "2055-SD". */
  form: string
  title: string
  /** What to type and where it comes from (French). */
  help: string
  /** Null: one row per record of the company (the assets that left in the year). */
  rows: readonly GridRow[] | null
  columns: readonly GridColumn[]
  /** Cells the form does not print: row id to column ids. */
  disabled?: Readonly<Record<string, readonly string[]>>
}

const amount = (id: string, label: string): GridColumn => ({ id, label, kind: 'amount' })
const signed = (id: string, label: string): GridColumn => ({ id, label, kind: 'signed' })
const row = (id: string, label: string): GridRow => ({ id, label })

/** Lines 1 to 9 of cadre A of the 2054 bis-SD. */
export const REVALUATION_ROWS: readonly GridRow[] = [
  row('1', 'Concessions, brevets et droits similaires'),
  row('2', 'Fonds commercial'),
  row('3', 'Terrains'),
  row('4', 'Constructions'),
  row('5', 'Installations techniques, matériel et outillage industriels'),
  row('6', 'Autres immobilisations corporelles'),
  row('7', 'Immobilisations en cours'),
  row('8', 'Participations'),
  row('9', 'Autres titres immobilisés'),
]

/**
 * Lines of cadre B of the 2055-SD with the box codes of their seven columns
 * (dotations 1 to 3, reprises 4 to 6, net movement), as printed on the form.
 */
export const DEROGATORY_LINES: ReadonlyArray<GridRow & { group: 'intangible' | 'tangible'; boxes: readonly [string, string, string, string, string, string, string] }> = [
  { id: 'establishment', label: "Frais d'établissement", group: 'intangible', boxes: ['M9', 'N1', 'N2', 'N3', 'N4', 'N5', 'N6'] },
  { id: 'goodwill', label: 'Fonds commercial', group: 'intangible', boxes: ['RP', 'RQ', 'RR', 'RS', 'RT', 'RU', 'RV'] },
  { id: 'otherIntangible', label: 'Autres immobilisations incorporelles', group: 'intangible', boxes: ['N7', 'N8', 'P6', 'P7', 'P8', 'P9', 'Q1'] },
  { id: 'land', label: 'Terrains', group: 'tangible', boxes: ['Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8'] },
  { id: 'buildingsOwn', label: 'Constructions sur sol propre', group: 'tangible', boxes: ['Q9', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] },
  { id: 'buildingsOther', label: "Constructions sur sol d'autrui", group: 'tangible', boxes: ['R7', 'R8', 'R9', 'S1', 'S2', 'S3', 'S4'] },
  { id: 'buildingFixtures', label: 'Installations générales, agencements, aménagements des constructions', group: 'tangible', boxes: ['S5', 'S6', 'S7', 'S8', 'S9', 'T1', 'T2'] },
  { id: 'equipment', label: 'Installations techniques, matériel et outillage', group: 'tangible', boxes: ['T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9'] },
  { id: 'generalFixtures', label: 'Installations générales, agencements et aménagements divers', group: 'tangible', boxes: ['U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7'] },
  { id: 'transport', label: 'Matériel de transport', group: 'tangible', boxes: ['U8', 'U9', 'V1', 'V2', 'V3', 'V4', 'V5'] },
  { id: 'office', label: 'Matériel de bureau et informatique, mobilier', group: 'tangible', boxes: ['V6', 'V7', 'V8', 'V9', 'W1', 'W2', 'W3'] },
  { id: 'otherTangible', label: 'Emballages récupérables et divers', group: 'tangible', boxes: ['W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'X1'] },
]

/** Total III of cadre B: the row of the frais d'acquisition de titres de participations (NL, NM, NO). */
export const ACQUISITION_COSTS_ROW = 'acquisitionCosts'

export const DEROGATORY_COLUMNS: readonly GridColumn[] = [
  amount('c1', 'Dotations : différentiel de durée et autres (col. 1)'),
  amount('c2', 'Dotations : mode dégressif (col. 2)'),
  amount('c3', 'Dotations : amortissement fiscal exceptionnel (col. 3)'),
  amount('c4', 'Reprises : différentiel de durée et autres (col. 4)'),
  amount('c5', 'Reprises : mode dégressif (col. 5)'),
  amount('c6', 'Reprises : amortissement fiscal exceptionnel (col. 6)'),
]

/** Lines 13 to 20 of the 2059-A-SD, "II - Autres éléments" (the form prints no line 17). */
export const OTHER_GAIN_ROWS: readonly GridRow[] = [
  row('13', 'Fraction résiduelle de la provision spéciale de réévaluation afférente aux éléments cédés'),
  row('14', 'Amortissements irrégulièrement différés se rapportant aux éléments cédés'),
  row('15', 'Amortissements afférents aux éléments cédés mais exclus des charges déductibles par une disposition légale'),
  row('16', "Amortissements non pratiqués en comptabilité et correspondant à la déduction fiscale pour investissement (lois de 1966, 1968 et 1975) effectivement utilisée"),
  row('18', "Provisions pour dépréciation des titres relevant du régime des plus ou moins-values à long terme devenues sans objet au cours de l'exercice"),
  row('19', "Dotations de l'exercice aux comptes de provisions pour dépréciation des titres relevant du régime des plus ou moins-values à long terme"),
  row('20', 'Divers (détail à donner sur une note annexe)'),
]

export const GAIN_COLUMNS: readonly GridColumn[] = [
  signed('shortTerm', 'Court terme (col. 9)'),
  signed('longTerm19', 'Long terme à 19 % (col. 10)'),
  signed('longTerm15', 'Long terme à 15 % ou 12,80 % (col. 10)'),
  signed('longTerm0', 'Long terme à 0 % (col. 10)'),
  signed('taxableAt19', 'Plus-value taxable à 19 % (col. 11)'),
]

const DEFERRED_COLUMNS: readonly GridColumn[] = [
  amount('netGain', "Montant net des plus-values réalisées à l'origine"),
  amount('previously', 'Montant antérieurement réintégré'),
  amount('reintegrated', "Montant rapporté au résultat de l'exercice"),
]

export const YEAR_GAIN_ROWS: readonly GridRow[] = [
  row('threeYears', "Imposition répartie sur 3 ans (entreprises à l'IR)"),
  row('tenYears', 'Imposition répartie sur 10 ans'),
  row('other', 'Imposition répartie sur une durée différente (art. 39 quaterdecies, 1 ter du CGI)'),
]

export const EARLIER_GAIN_ROWS: readonly GridRow[] = [
  row('3-N1', 'Sur 3 ans, au titre de N-1'),
  row('3-N2', 'Sur 3 ans, au titre de N-2'),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => row(`10-N${n}`, `Sur 10 ans ou sur une durée différente, N-${n}`)),
]

export const CONTRIBUTION_GAIN_ROWS: readonly GridRow[] = [1, 2, 3, 4, 5, 6].map((n) => row(`b${n}`, `Ligne ${n}`))

/**
 * Sub-accounts of the réserve spéciale des plus-values à long terme, by the
 * rate their gains were taxed at: the columns of the 2059-D-SD
 * (`sousComptesDeLaReserve` of the 2059-D modules), over every millésime held, so
 * that the answers of any year fit (the form of a year shows its own,
 * lib/liasse/form-2059d.ts).
 */
export const RESERVE_RATES: readonly string[] = heldReserveRates()

function heldReserveRates(): string[] {
  const rates = new Set<number>()
  for (const m of Object.values(F2059D)) m.sousComptesDeLaReserve({}).taux.forEach((t) => rates.add(percentOf(t)))
  return [...rates].sort((a, b) => a - b).map(String)
}

/**
 * The lines of a table of the liasse that `pick` keeps, over every millésime
 * of the modules held (`lignesDuTableau`), in the order of the latest one: the
 * rows of a grid, so the answers of any year fit (a builder shows the lines of
 * its own millésime).
 */
function heldLines(table: '2033-D' | '2057' | '2058-C', pick: (l: LiasseLine) => boolean): LiasseLine[] {
  const byLine = new Map<string, LiasseLine>()
  const modules = LINES_MODULES[table]!
  for (const millesime of Object.keys(modules).map(Number).sort((a, b) => b - a)) {
    for (const l of modules[millesime]!.lignesDuTableau({}).lignes.map((x) => liasseLineOf(table, x))) if (pick(l) && !byLine.has(l.line)) byLine.set(l.line, l)
  }
  return [...byLine.values()]
}

/**
 * Cadre I B of the 2033-D-SD: the lines of assets the derogatory depreciation
 * (145) relates to, a fact the account does not tell (`conditional` lines of
 * section B, `lignesDuTableau` of the 2033-D modules).
 */
export const DEROGATORY_2033D_LINES: readonly LiasseLine[] = heldLines('2033-D', (l) => l.section === 'B' && l.role === 'of' && l.conditional)

/**
 * The 2057-SD lines that share an account by what each subdivision relates
 * to (PCG art. 821-1, renvoi (c): 4088 on "Fournisseurs" and "Dettes sur
 * immobilisations"; `byWhatItRelatesTo` of the lines of the 2057 modules).
 */
export const RELATED_TO_2057_LINES: readonly LiasseLine[] = heldLines('2057', (l) => l.byWhatItRelatesTo.length > 0)

/**
 * The 2058-C-SD lines that take a part of an account the books do not tell
 * (`conditional` lines of the 2058-C modules: ES, the part of 6281 paid
 * to trade unions and professional bodies).
 */
export const CONDITIONAL_2058C_LINES: readonly LiasseLine[] = heldLines('2058-C', (l) => l.conditional)

/** The accounts of the conditional renvois of the 2053-SD, each a column. */
const CONDITIONAL_2053_COLUMNS: readonly GridColumn[] = [...new Set(CONDITIONAL_2053_RENVOIS.flatMap((r) => r.accounts))].map((account) => amount(account, `Part du compte ${account}`))

/** The accounts the lines of a grid share, each a column. */
const accountColumns = (lines: readonly LiasseLine[], of: (l: LiasseLine) => readonly string[], label: (account: string) => string): GridColumn[] =>
  [...new Set(lines.flatMap(of))].map((account) => amount(account, label(account)))

export const RESERVE_ROWS: readonly GridRow[] = [
  row('1', "Montant de la réserve spéciale à la clôture de l'exercice précédent (ligne 1)"),
  row('2', "Réserves figurant au bilan des sociétés absorbées au cours de l'exercice (ligne 2)"),
  row('4', "Prélèvements donnant lieu à complément d'IS (ligne 4)"),
  row('5', "Prélèvements ne donnant pas lieu à complément d'IS (ligne 5)"),
]

export const LIASSE_GRIDS: Record<LiasseGridId, LiasseGridDef> = {
  origin2054: {
    id: 'origin2054',
    form: '2054-SD',
    title: "Cadre B, colonne 4 : valeur d'origine des immobilisations en fin d'exercice",
    help: "Après une réévaluation légale ou une mise en équivalence : la valeur qui sert au calcul des amortissements ou, pour les biens réévalués selon l'article 238 bis J du CGI, celle d'avant la réévaluation. Laissez vide sans réévaluation.",
    rows: FORM_2054.filter((e) => e.kind === 'line').map((e) => row(e.id, e.label)),
    columns: [amount('origin', "Valeur d'origine")],
  },
  components2054: {
    id: 'components2054',
    form: '2054-SD',
    title: 'Cadre A : dont composants',
    help: "La part de la valeur brute au début de l'exercice qui correspond à des composants (cases L9, M1, M2 et M3).",
    rows: [
      row('L9', 'Constructions sur sol propre'),
      row('M1', "Constructions sur sol d'autrui"),
      row('M2', 'Installations générales, agencements, aménagements des constructions'),
      row('M3', 'Installations techniques, matériel et outillage industriels'),
    ],
    columns: [amount('components', 'Dont composants')],
  },
  revaluation2054bis: {
    id: 'revaluation2054bis',
    form: '2054 bis-SD',
    title: 'Cadre A : écarts de réévaluation sur immobilisations amortissables',
    help: "Seulement après la réévaluation légale de l'article 238 bis J du CGI, jusqu'à l'exercice où la provision spéciale devient nulle. Le cumul précédent ne compte que pour les éléments encore à l'actif au début de l'exercice.",
    rows: REVALUATION_ROWS,
    columns: [
      amount('grossIncrease', 'Augmentation du montant brut des immobilisations (col. 1)'),
      amount('depreciationIncrease', 'Augmentation du montant des amortissements (col. 2)'),
      amount('extraDepreciation', "Suppléments d'amortissement de l'exercice (col. 3)"),
      amount('residualFraction', 'Fraction résiduelle correspondant aux éléments cédés (col. 4)'),
      amount('previousCumulative', "Montant cumulé à la fin de l'exercice précédent"),
    ],
  },
  imputedDeficits2054bis: {
    id: 'imputedDeficits2054bis',
    form: '2054 bis-SD',
    title: 'Cadre B : déficits reportables au 31 décembre 1976 imputés sur la provision spéciale',
    help: "Pour les seules entreprises qui ont imputé ces déficits sur la provision spéciale. La fraction est fixée au moment de l'imputation : le déficit imputé sur la provision.",
    rows: [row('cadreB', 'Déficits imputés sur la provision spéciale')],
    columns: [
      amount('openingFraction', "Fraction incluse dans la provision spéciale au début de l'exercice (ligne 1)"),
      amount('imputedDeficit', 'Déficit imputé (numérateur de la fraction)'),
      amount('provisionAtImputation', "Provision spéciale au moment de l'imputation (dénominateur)"),
    ],
  },
  derogatory2055: {
    id: 'derogatory2055',
    form: '2055-SD',
    title: 'Cadre B : ventilation des mouvements de la provision pour amortissements dérogatoires',
    help: "Le compte 145 ne dit ni l'immobilisation ni la cause du mouvement : répartissez ses dotations et ses reprises de l'exercice par ligne et par cause. Les totaux doivent retrouver ceux du compte 145 (cases NW et NY).",
    rows: [...DEROGATORY_LINES.map((l) => row(l.id, l.label)), row(ACQUISITION_COSTS_ROW, "Frais d'acquisition de titres de participations (total III)")],
    columns: DEROGATORY_COLUMNS,
    // "le montant des dotations et reprises est mentionné dans les colonnes 1 et 4": boxes NL and NM only
    disabled: { [ACQUISITION_COSTS_ROW]: ['c2', 'c3', 'c5', 'c6'] },
  },
  disposals2059A: {
    id: 'disposals2059A',
    form: '2059-A-SD',
    title: 'Cadre A, colonnes 3 et 5, par immobilisation cédée',
    help: "La valeur nette réévaluée (à la date de la réévaluation libre ou légale) remplace la valeur d'origine dans le calcul de la valeur résiduelle. Les autres amortissements sont ceux des plus-values réinvesties, de la déduction fiscale pour investissement et les amortissements réévalués. Laissez vide pour un bien non réévalué.",
    rows: null,
    columns: [amount('revaluedNetValue', 'Valeur nette réévaluée (col. 3)'), amount('otherDepreciation', 'Autres amortissements (col. 5)')],
  },
  otherItems2059A: {
    id: 'otherItems2059A',
    form: '2059-A-SD',
    title: 'II. Autres éléments, lignes 13 à 20',
    help: 'Régularisations qui s’ajoutent aux plus et moins-values des lignes 1 à 12, dans la colonne du régime dont elles relèvent. Une moins-value ou une diminution se saisit en négatif.',
    rows: OTHER_GAIN_ROWS,
    columns: GAIN_COLUMNS,
  },
  yearGains2059B: {
    id: 'yearGains2059B',
    form: '2059-B-SD',
    title: "Cadre A : plus-values à court terme réalisées au cours de l'exercice",
    help: "L'étalement des plus-values à court terme ne concerne pas les entreprises à l'impôt sur les sociétés, sauf la répartition des plus-values nées d'indemnités d'assurance ou d'expropriation (ligne « durée différente »).",
    rows: YEAR_GAIN_ROWS,
    columns: DEFERRED_COLUMNS,
  },
  earlierGains2059B: {
    id: 'earlierGains2059B',
    form: '2059-B-SD',
    title: 'Cadre A : plus-values à court terme réalisées au cours des exercices antérieurs',
    help: "Le montant net est la plus-value réalisée à l'origine, non le solde restant à réintégrer à la clôture de l'exercice précédent.",
    rows: EARLIER_GAIN_ROWS,
    columns: DEFERRED_COLUMNS,
  },
  contributionGains2059B: {
    id: 'contributionGains2059B',
    form: '2059-B-SD',
    title: 'Cadre B : plus-values réintégrées dans les résultats des sociétés bénéficiaires des apports',
    help: "Plus-values de fusion, d'apport partiel ou de scission sur les biens amortissables, par opération.",
    rows: CONTRIBUTION_GAIN_ROWS,
    columns: [{ id: 'origin', label: 'Origine des plus-values et date des fusions ou des apports', kind: 'text' }, ...DEFERRED_COLUMNS],
  },
  specialReserve2059D: {
    id: 'specialReserve2059D',
    form: '2059-D-SD',
    title: 'Cadre I : réserve spéciale des plus-values à long terme, par sous-compte',
    help: "Le suivi ne concerne en principe que les sociétés dont la réserve spéciale dépassait 200 millions d'euros et qui n'ont pas opté pour son virement en réserve ordinaire avant le 31 décembre 2006, et les sociétés qui reprennent la réserve d'une société absorbée.",
    rows: RESERVE_ROWS,
    columns: RESERVE_RATES.map((rate) => amount(rate, `Taxées à ${rate} %`)),
  },
  priceFluctuation2059D: {
    id: 'priceFluctuation2059D',
    form: '2059-D-SD',
    title: 'Cadre II : réserve spéciale des provisions pour fluctuation des cours',
    help: "Article 39, 1, 5° du CGI, cinquième à septième alinéas.",
    rows: [row('reserve', 'Réserve spéciale')],
    columns: [
      amount('opening', "Montant de la réserve à l'ouverture de l'exercice"),
      amount('absorbed', "Réserve figurant au bilan des sociétés absorbées au cours de l'année"),
      amount('withdrawnWithTax', "Montants prélevés donnant lieu à complément d'impôt"),
      amount('withdrawnWithoutTax', "Montants prélevés ne donnant pas lieu à complément d'impôt"),
    ],
  },
  derogatory2033D: {
    id: 'derogatory2033D',
    form: '2033-D-SD',
    title: 'Cadre I B : mouvements de la provision pour amortissements dérogatoires, par immobilisation',
    help: "Le compte 145 ne dit pas à quelle immobilisation se rapporte l'amortissement dérogatoire : répartissez ses dotations et ses reprises de l'exercice entre les lignes. Les totaux doivent retrouver ceux du compte 145 (cases 770 et 775).",
    rows: DEROGATORY_2033D_LINES.map((l) => row(l.line, l.label)),
    columns: [amount('increase', 'Dotations'), amount('decrease', 'Reprises')],
  },
  relatedTo2057: {
    id: 'relatedTo2057',
    form: '2057-SD',
    title: 'Cadre B : comptes répartis selon ce à quoi ils se rapportent',
    help: "Le solde créditeur de ces comptes à la clôture se range sur la ligne de la dette à laquelle il se rapporte (PCG, art. 821-1) : fournisseurs de biens et services, ou fournisseurs d'immobilisations. Indiquez la part de chaque ligne ; leur somme doit retrouver le solde du compte.",
    rows: RELATED_TO_2057_LINES.map((l) => row(l.line, `${l.label} (case ${l.boxes[0]})`)),
    columns: accountColumns(RELATED_TO_2057_LINES, (l) => l.byWhatItRelatesTo, (account) => `Part du compte ${account}`),
  },
  conditional2058C: {
    id: 'conditional2058C',
    form: '2058-C-SD',
    title: 'Renseignements divers : part des comptes qui relève de la ligne',
    help: "Le compte peut comprendre d'autres sommes que celles de la ligne (cotisations à d'autres organismes que les organisations syndicales et professionnelles) : indiquez la part de l'exercice qui en relève. Une ligne laissée vide reste à remplir à la main.",
    rows: CONDITIONAL_2058C_LINES.map((l) => row(l.line, `${l.label} (case ${l.boxes[0]})`)),
    columns: accountColumns(CONDITIONAL_2058C_LINES, (l) => l.accounts, (account) => `Part du compte ${account}`),
  },
  components2058B: {
    id: 'components2058B',
    form: '2058-B-SD',
    title: 'Conséquences de la méthode par composants (art. 237 septies du CGI)',
    help: "Seulement pour les entreprises qui ont étalé la réintégration ou la déduction de la première application de la méthode par composants : le montant restant au début de l'exercice (positif pour une réintégration, négatif pour une déduction) et celui imputé sur l'exercice. Kledg en déduit le montant net à la fin de l'exercice et la case L1.",
    rows: [row('components', 'Réintégration ou déduction étalée')],
    columns: [signed('opening', "Montant au début de l'exercice"), signed('imputations', "Imputations de l'exercice")],
  },
  conditional2053: {
    id: 'conditional2053',
    form: '2053-SD',
    title: 'Compte de résultat : part des comptes qui relève du renvoi',
    help: "Seule une partie du solde du compte va dans le renvoi (les dons aux organismes d'intérêt général parmi les dons, l'amortissement du fonds de commerce parmi les dotations...) : indiquez la part de l'exercice qui en relève. Une ligne laissée vide reste à remplir à la main.",
    rows: CONDITIONAL_2053_RENVOIS.map((r) => row(r.box, `${r.label} (case ${r.box})`)),
    columns: CONDITIONAL_2053_COLUMNS,
    disabled: Object.fromEntries(CONDITIONAL_2053_RENVOIS.map((r) => [r.box, CONDITIONAL_2053_COLUMNS.map((c) => c.id).filter((id) => !r.accounts.includes(id))])),
  },
}

export type GridCell = number | string
export type GridValues = Record<string, Record<string, GridCell>>
export type LiasseAnswers = Partial<Record<LiasseGridId, GridValues>>

const MAX_CENTS = 1e15
const MAX_TEXT = 200
/** Rows of a grid keyed by a record of the company: the assets that left in one year. */
const MAX_DYNAMIC_ROWS = 500

function gridSchema(def: LiasseGridDef) {
  const columns = new Map(def.columns.map((c) => [c.id, c]))
  const rows = def.rows ? new Set(def.rows.map((r) => r.id)) : null
  return z.record(z.string().min(1).max(64), z.record(z.string().min(1).max(32), z.union([z.number(), z.string()]))).superRefine((grid, ctx) => {
    const ids = Object.keys(grid)
    if (!rows && ids.length > MAX_DYNAMIC_ROWS) ctx.addIssue({ code: 'custom', message: `${MAX_DYNAMIC_ROWS} lignes au maximum` })
    for (const rowId of ids) {
      if (rows && !rows.has(rowId)) {
        ctx.addIssue({ code: 'custom', path: [rowId], message: `Ligne inconnue du tableau n° ${def.form}` })
        continue
      }
      for (const [columnId, value] of Object.entries(grid[rowId])) {
        const column = columns.get(columnId)
        const path = [rowId, columnId]
        if (!column || def.disabled?.[rowId]?.includes(columnId)) {
          ctx.addIssue({ code: 'custom', path, message: `Colonne inconnue du tableau n° ${def.form}` })
        } else if (column.kind === 'text') {
          if (typeof value !== 'string' || value.length > MAX_TEXT) ctx.addIssue({ code: 'custom', path, message: `Texte de ${MAX_TEXT} caractères au maximum` })
        } else if (typeof value !== 'number' || !Number.isInteger(value)) {
          ctx.addIssue({ code: 'custom', path, message: 'Montant en centimes entier' })
        } else if (Math.abs(value) > MAX_CENTS) {
          ctx.addIssue({ code: 'custom', path, message: 'Montant trop élevé' })
        } else if (column.kind === 'amount' && value < 0) {
          ctx.addIssue({ code: 'custom', path, message: 'Montant positif attendu' })
        }
      }
    }
  })
}

/** The grids given; a grid left out is not answered. */
export const LiasseAnswersSchema = z.object(Object.fromEntries(LIASSE_GRID_IDS.map((id) => [id, gridSchema(LIASSE_GRIDS[id]).optional()])) as Record<LiasseGridId, z.ZodOptional<ReturnType<typeof gridSchema>>>)

/** ?fiscalYearId= of GET /api/reports/liasse/answers. */
export const LiasseAnswersQuerySchema = z.object({ fiscalYearId: z.string({ error: "L'exercice est requis" }).min(1, "L'exercice est requis").max(64) })

/** Body of PUT /api/reports/liasse/answers: the grids given replace the saved ones, the others stay. */
export const LiasseAnswersBodySchema = z.object({
  companyId: z.string(),
  fiscalYearId: z.string({ error: "L'exercice est requis" }).min(1, "L'exercice est requis").max(64),
  answers: LiasseAnswersSchema,
})

/** What is stored, read back: anything that no longer fits the definitions counts as not answered. */
export function parseStoredLiasseAnswers(json: unknown): LiasseAnswers {
  const parsed = LiasseAnswersSchema.safeParse(json ?? {})
  return parsed.success ? dropEmpty(parsed.data) : {}
}

/** Without the empty texts, the empty rows and the empty grids, so "nothing typed" has one shape. */
export function dropEmpty(answers: LiasseAnswers): LiasseAnswers {
  const out: LiasseAnswers = {}
  for (const id of LIASSE_GRID_IDS) {
    const grid: GridValues = {}
    for (const [rowId, cells] of Object.entries(answers[id] ?? {})) {
      const kept = Object.fromEntries(Object.entries(cells).filter(([, v]) => (typeof v === 'string' ? v.trim() !== '' : true)).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]))
      if (Object.keys(kept).length > 0) grid[rowId] = kept
    }
    if (Object.keys(grid).length > 0) out[id] = grid
  }
  return out
}

/** The amount typed in a cell, in cents; 0 for an empty cell. */
export function centsAt(answers: LiasseAnswers, grid: LiasseGridId, rowId: string, columnId: string): number {
  const value = answers[grid]?.[rowId]?.[columnId]
  return typeof value === 'number' ? value : 0
}

/** The text typed in a cell; empty when none. */
export function textAt(answers: LiasseAnswers, grid: LiasseGridId, rowId: string, columnId: string): string {
  const value = answers[grid]?.[rowId]?.[columnId]
  return typeof value === 'string' ? value : ''
}

/** Whether the user typed anything in one of the grids. */
export function answered(answers: LiasseAnswers, ...grids: LiasseGridId[]): boolean {
  return grids.some((id) => Object.keys(answers[id] ?? {}).length > 0)
}

/** Whether a row of a grid holds anything. */
export function rowAnswered(answers: LiasseAnswers, grid: LiasseGridId, rowId: string): boolean {
  return Object.keys(answers[grid]?.[rowId] ?? {}).length > 0
}
