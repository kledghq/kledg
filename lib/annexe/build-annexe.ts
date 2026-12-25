/**
 * The annexe des comptes annuels of a fiscal year (pure module, amounts in
 * cents), from the books, the fixed asset report, the register of methods,
 * the participations and what the user answered (schemas.ts).
 *
 * Which notes depend on the size category (règlement ANC 2014-03, PCG
 * version of 1 January 2026, title VIII):
 * - micro-entreprise (C. com. L123-16-1, PCG art. 811-7): no annexe
 *   required; the information to give after the balance sheet (accounting
 *   regulation applied, commitments, pensions, related entities, advances
 *   to officers, own shares) is generated instead;
 *   L123-16-1 excludes the micro-entreprises whose activity is managing
 *   participations and securities: they owe the annexe of their regime
 *   (art. 811-8 or 811-9);
 * - legal person under the régime réel simplifié d'imposition, whatever its
 *   size (C. com. L123-25, al. 2, PCG art. 811-8): the abridged annexe of
 *   that article, an option (a fuller annexe stays allowed);
 * - petite entreprise (C. com. L123-16, PCG art. 811-9): the list of that
 *   article;
 * - moyenne and grande entreprise: every article of chapter III (art. 831-1
 *   to 838-x), director remuneration (835-2) and the consolidating entity
 *   (831-4) included.
 * Information without significance is not given (PCG art. 811-6): a note
 * with nothing in the books (no revaluation, no own shares...) is left out.
 *
 * Nothing is invented: what only the user knows and a note needs is listed
 * in `missing`, and the document is not generated until it is answered.
 */

import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { annexeMicroEntreprise } from '@kledg/law/Pcg_811_7'
import { annexeRegimeSimplifie, type ArticleAnnexe } from '@kledg/law/Pcg_811_8'
import { annexePetiteEntreprise } from '@kledg/law/Pcg_811_9'
import { transactionsPartiesLiees } from '@kledg/law/Pcg_834_2'
import { DEPRECIATION_COLUMN, placements as modelPlacements } from '@/lib/reports/statements/law-placement'
import * as F2057_2025 from '@kledg/law/F2050_2025_2057'
import * as F2057_2026 from '@kledg/law/F2050_2026_2057'
import * as Ccom_l233_1 from '@kledg/law/Ccom_l233_1'
import * as Ccom_l233_2 from '@kledg/law/Ccom_l233_2'
import { date as lawDate, textInForce } from '@kledg/law/valeurs'
import { bpRate } from '@/lib/law/numbers'
import { accountStarts } from '@/lib/liasse/cells'
import { liasseLineOf, type LiasseLine } from '@/lib/liasse/table-lines'
import { participationsDisclosureOf } from '@/lib/approval/participations-disclosure'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import { eur, type Block } from '@/lib/approval/documents/model'
import { SIZE_LABELS, type SizeCategory } from '@/lib/approval/size'
import type { FixedAssetReport } from './fixed-asset-report'
import type { Rubrique } from './fixed-asset-forms'
import { CHANGE_KIND_LABELS, CHANGE_SOURCES, METHOD_TOPIC_LABELS, TREATMENT_LABELS, type MethodTopic } from './methods/rules'
import type { AccountingChangeView, AccountingMethodView } from './methods/manage-accounting-methods.service'
import { COMMITMENT_LABELS, COMMITMENT_KINDS, type AnnexeDetails } from './schemas'
import { debtMaturities, receivableMaturities, type RecordedLoan } from './maturities'

/** One account over the year: balance from the opening entry (debit positive), then the movements of the year. */
export interface AccountYear {
  code: string
  label: string
  openingCents: number
  debitCents: number
  creditCents: number
}

export interface ParticipationLine {
  name: string
  siren: string | null
  /** Share of the capital, in basis points. */
  ownershipBp: number
  capitalCents: number | null
  equityCents: number | null
  bookValueGrossCents: number | null
  bookValueNetCents: number | null
  loansCents: number | null
  revenueCents: number | null
  resultCents: number | null
  dividendsCents: number | null
}

export interface RegisterSummary {
  rubrique: Rubrique
  methods: string[]
  minYears: number | null
  maxYears: number | null
  assets: number
}

export type AnnexeList = 'micro' | 'simplified' | 'small' | 'full'

export interface AnnexeData {
  company: {
    name: string
    siren: string
    totalShares: number | null
    nominalCents: number | null
    shareCapitalCents: number | null
    corporateTaxRegime: string | null
    /** Code APE of the company; a holding code asks whether the micro exemption applies. */
    activityCode?: string | null
    /** Legal form (SA, SAS, SARL...); the related-party note is the SA's (PCG art. 834-2). Null or absent when unknown. */
    legalType?: string | null
  }
  fiscalYear: { id: string; year: number; startDate: string; endDate: string; isClosed: boolean }
  size: { category: SizeCategory; confirmed: boolean }
  /** Belongs to a group that consolidates its accounts (approval details); null when not answered. */
  groupMember: boolean | null
  /** Headcount entered on the approval page. */
  approvalEmployees: number | null
  accounts: AccountYear[]
  /** Result of the year (classes 7 minus 6, closing entry excluded). */
  resultCents: number
  fixedAssets: FixedAssetReport
  register: RegisterSummary[]
  methods: AccountingMethodView[]
  changes: AccountingChangeView[]
  /** Companies held and followed in Kledg, with the titres not attributed (261); null when not read. */
  participations: { rows: ParticipationLine[]; unattributedCents: number } | null
  /** What Kledg's own records tell beyond the books; absent: nothing read (every such note is asked). */
  records?: AnnexeRecords
}

/**
 * Facts the other modules of Kledg hold for the year, read before asking the
 * user: the loan register (maturities of the borrowings, PCG art. 832-15),
 * the IS return prepared in Kledg (tax credits, 833-2) and the employment
 * contracts of the payroll (average headcount, 837-1).
 */
export interface AnnexeRecords {
  loans: RecordedLoan[]
  /** Credits typed on the IS return of the year; null when no return is recorded. */
  taxCredits: Array<{ label: string; amountCents: number }> | null
  /** Average headcount of the year (C. com. D123-200, CSS R130-1); null when Kledg cannot tell. */
  headcount: number | null
}

export interface MissingItem {
  id: string
  label: string
  /** PCG article or text asking for it. */
  source: string
}

export interface AnnexeNote {
  id: string
  title: string
  /** PCG articles of the note ("PCG art. 832-1"). */
  source: string
  blocks: Block[]
}

export interface Annexe {
  list: AnnexeList
  listLabel: string
  listSource: string
  required: boolean
  category: SizeCategory
  categoryLabel: string
  categoryConfirmed: boolean
  notes: AnnexeNote[]
  missing: MissingItem[]
  warnings: string[]
}

/**
 * Which list of PCG title VIII applies (`annexeOf`):
 * art. 811-7 for a micro-entreprise, unless its activity is managing
 * participations and securities (C. com. art. L123-16-1,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000028556285);
 * art. 811-8 for a legal person under the régime réel simplifié
 * d'imposition, whatever its size (C. com. art. L123-25, al. 2,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000028556295);
 * art. 811-9 for a petite entreprise; all of chapter III otherwise.
 */
export function annexeListOf(category: SizeCategory, corporateTaxRegime: string | null, securitiesHolding = false): AnnexeList {
  return annexeOf(category, corporateTaxRegime, securitiesHolding).list
}

/** The annex the accounts carry: its list, whether it is optional (a micro company, L123-16-1), and the articles of chapter III it gives ("832-1", "838-1 et suivants"); none for 'micro' and 'full'. */
interface Annex {
  list: AnnexeList
  optional: boolean
  articles: string[]
}

const articleOf = (a: ArticleAnnexe) => `${a.chapitre}-${a.numero}${a.etSuivants ? ' et suivants' : ''}`

/** The annex the accounts carry, with the articles of its list (`Pcg_811_7.annexeMicroEntreprise`, `Pcg_811_8.annexeRegimeSimplifie`, `Pcg_811_9.annexePetiteEntreprise`). */
function annexeOf(category: SizeCategory, corporateTaxRegime: string | null, securitiesHolding: boolean): Annex {
  // LAW-IN-KLEDG: which list of PCG title VIII applies, in this order: art. 811-7 (micro company not managing securities, C. com. L123-16-1), art. 811-8 (régime réel simplifié, L123-25), art. 811-9 (small company, L123-16), else all of chapter III (art. 811-6)
  if (annexeMicroEntreprise({ dispenseeDAnnexeIn: category === 'micro' && !securitiesHolding, sansAnnexeIn: true }).annexeFacultative) return { list: 'micro', optional: true, articles: [] }
  const simplified = annexeRegimeSimplifie({ regimeReelSimplifieIn: corporateTaxRegime === 'simplified' })
  if (simplified.applicable) return { list: 'simplified', optional: false, articles: simplified.informations.map(articleOf) }
  const small = annexePetiteEntreprise({ petiteEntrepriseIn: category === 'micro' || category === 'small' })
  if (small.applicable) return { list: 'small', optional: false, articles: small.informations.map(articleOf) }
  return { list: 'full', optional: false, articles: [] }
}

/** Code APE of the holdings and of the funds (NAF rév. 2: 64.20Z, 64.30Z), written with or without the dot. */
export function isHoldingActivityCode(code: string | null | undefined): boolean {
  return /^64\.?[23]0Z$/i.test((code ?? '').trim())
}

/** Label and source of the list, by the category it is applied to. */
function listLabelOf(list: AnnexeList, category: SizeCategory): { label: string; source: string } {
  if (category === 'micro' && list !== 'micro') {
    return {
      label: `Micro-entreprise gérant des titres de participations et des valeurs mobilières\u00a0: annexe ${list === 'simplified' ? 'abrégée du régime réel simplifié' : 'des petites entreprises'}`,
      source: list === 'simplified' ? 'C. com. art. L123-16-1 et L123-25, PCG art. 811-8' : 'C. com. art. L123-16-1 et L123-16, PCG art. 811-9',
    }
  }
  if (list === 'simplified' && category !== 'small') {
    return { label: "Société au régime réel simplifié d'imposition\u00a0: annexe abrégée, sur option", source: 'C. com. art. L123-25, PCG art. 811-8' }
  }
  return LIST_LABELS[list]
}

const LIST_LABELS: Record<AnnexeList, { label: string; source: string }> = {
  micro: { label: 'Micro-entreprise : informations à la suite du bilan, annexe facultative', source: 'C. com. art. L123-16-1, PCG art. 811-7' },
  simplified: { label: 'Petite entreprise au régime réel simplifié : annexe simplifiée', source: 'C. com. art. L123-25, PCG art. 811-8' },
  small: { label: 'Petite entreprise : annexe simplifiée', source: 'C. com. art. L123-16, PCG art. 811-9' },
  full: { label: 'Moyenne ou grande entreprise : annexe complète', source: 'PCG art. 831-1 à 838-x' },
}

/** Whether an article of PCG title VIII, chapter III is in the annex: all of them for the full annex, those of its list otherwise ("838-1 et suivants" covers 838-x). */
function applies(annex: Annex, article: string): boolean {
  if (annex.list === 'full') return true
  return annex.articles.some((a) => {
    const following = a.match(/^(\d+)-\d+ et suivants$/)
    return following ? article.startsWith(`${following[1]}-`) : a === article
  })
}

const balanceOf = (a: AccountYear) => a.openingCents + a.debitCents - a.creditCents
const matches = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p))
const sum = <T>(items: readonly T[], f: (item: T) => number) => items.reduce((s, i) => s + f(i), 0)
const frDay = (iso: string) => iso.split('-').reverse().join('/')
/** Subsidiary (L233-1) or participation (L233-2) by the share of the capital held at the closing (Ccom_l233_1.filiale, Ccom_l233_2.participation of @kledg/law). */
function holdingKindLabel(ownershipBp: number, closing: string): string {
  const day = closing.slice(0, 10)
  if (!textInForce(Ccom_l233_1, day) || !textInForce(Ccom_l233_2, day)) return 'Règle non disponible à cette date'
  const fraction = bpRate(ownershipBp, 'capitalBasisPoints')
  if (Ccom_l233_1.filiale({ dateAppreciationIn: lawDate(day), fractionDuCapitalIn: fraction }).filiale) return 'Filiale'
  return Ccom_l233_2.participation({ dateAppreciationIn: lawDate(day), fractionDuCapitalIn: fraction }).participation ? 'Participation' : 'Ni filiale ni participation'
}

const pct = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`
const maybe = (cents: number | null) => (cents === null ? 'non renseigné' : eur(cents))

/** Debit balances (assets) or credit balances (liabilities) of the accounts matching `prefixes`, at the closing. */
function balances(accounts: readonly AccountYear[], prefixes: readonly string[], side: 'debit' | 'credit', exclude: readonly string[] = []): number {
  return sum(
    accounts.filter((a) => matches(a.code, prefixes) && !matches(a.code, exclude)),
    (a) => {
      const b = balanceOf(a)
      return side === 'debit' ? Math.max(0, b) : Math.max(0, -b)
    },
  )
}

/**
 * A group of the balance sheet model (PCG art. 821-1): the accounts whose
 * credit balance the model places on one of its postes, in its column
 * (`Pcg_821_1.posteDuCompte`, `placements` of
 * lib/reports/statements/law-placement.ts).
 */
interface PlacedGroup {
  label: string
  /** The postes of the model, as `Pcg_821_1.Poste` names them. */
  lines: string[]
  /** The column of the model (`Pcg_821_1.Colonne`): 'Passif', or the amortissements et dépréciations. */
  column: string
}

/** Whether the credit balance of `code` goes to a poste of `group` on `asOf`; null when @kledg/law holds no model for that day. */
function inGroup(code: string, group: PlacedGroup, asOf: string): boolean | null {
  if (!/^[1-9]\d*$/.test(code)) return false
  const placements = modelPlacements('balance-sheet', 'complete', code, asOf, 'credit')
  if (!placements) return null
  return placements.some((p) => p.column === group.column && group.lines.includes(p.line))
}

/** Opening, increases (credits), decreases (debits) and closing of credit-balance accounts (equity, provisions). */
function creditMovements(accounts: readonly AccountYear[], group: PlacedGroup, asOf: string) {
  const list = accounts.filter((a) => inGroup(a.code, group, asOf) === true)
  const opening = -sum(list, (a) => a.openingCents)
  const increase = sum(list, (a) => a.creditCents)
  const decrease = sum(list, (a) => a.debitCents)
  return { label: group.label, opening, increase, decrease, closing: opening + increase - decrease }
}

// The provisions pour risques (151) and pour charges (152): rubrique III of the liabilities (Pcg_821_1.posteDuCompte, PCG art. 821-1)
const RISK_AND_CHARGE_PROVISIONS: PlacedGroup = { label: 'Provisions pour risques et charges', lines: ['ProvisionsPourRisques', 'ProvisionsPourCharges'], column: 'Passif' }

// Impairments: the "Amortissements et dépréciations" column of the postes of each heading (Pcg_821_1.posteDuCompte, PCG art. 821-1)
const IMPAIRMENT_GROUPS: PlacedGroup[] = [
  { label: 'Dépréciations des immobilisations incorporelles', lines: ['FraisDEtablissement', 'FraisDeDeveloppement', 'ConcessionsBrevetsLicences', 'FondsCommercial', 'AutresImmobilisationsIncorporelles', 'ImmobilisationsIncorporellesEnCours'], column: DEPRECIATION_COLUMN },
  { label: 'Dépréciations des immobilisations corporelles', lines: ['Terrains', 'Constructions', 'InstallationsTechniques', 'AutresImmobilisationsCorporelles', 'ImmobilisationsCorporellesEnCours'], column: DEPRECIATION_COLUMN },
  { label: 'Dépréciations des immobilisations financières', lines: ['Participations', 'CreancesRattacheesADesParticipations', 'TitresImmobilisesDeLActiviteDePortefeuille', 'AutresTitresImmobilises', 'Prets', 'AutresImmobilisationsFinancieres'], column: DEPRECIATION_COLUMN },
  { label: 'Dépréciations des stocks et en-cours', lines: ['MatieresPremieres', 'EnCoursDeProduction', 'ProduitsFinis', 'Marchandises'], column: DEPRECIATION_COLUMN },
  { label: 'Dépréciations des créances', lines: ['CreancesClients', 'AutresCreances'], column: DEPRECIATION_COLUMN },
  { label: 'Dépréciations des valeurs mobilières de placement', lines: ['ActionsPropres', 'AutresTitres'], column: DEPRECIATION_COLUMN },
]

// The postes of the capitaux propres (rubrique I of the liabilities, Pcg_821_1.posteDuCompte, PCG art. 821-1)
const EQUITY_GROUPS: PlacedGroup[] = [
  { label: 'Capital', lines: ['Capital'], column: 'Passif' },
  { label: "Primes d'émission, de fusion, d'apport", lines: ['PrimesDEmissionDeFusionDApport'], column: 'Passif' },
  { label: 'Écarts de réévaluation', lines: ['EcartsDeReevaluation'], column: 'Passif' },
  { label: "Écart d'équivalence", lines: ['EcartDEquivalence'], column: 'Passif' },
  { label: 'Réserves', lines: ['ReserveLegale', 'ReservesStatutairesOuContractuelles', 'ReservesReglementees', 'AutresReserves'], column: 'Passif' },
  { label: 'Report à nouveau', lines: ['ReportANouveau'], column: 'Passif' },
  { label: "Résultat de l'exercice", lines: ['ResultatDeLExercice'], column: 'Passif' },
  { label: "Subventions d'investissement", lines: ['SubventionsDInvestissement'], column: 'Passif' },
  { label: 'Provisions réglementées', lines: ['ProvisionsReglementees'], column: 'Passif' },
]

// LAW-IN-KLEDG: the millésimes of the 2057-SD held (2025 and 2026), each to its module
const F2057 = { 2025: { lignesDuCompte: F2057_2025.lignesDuCompte, lignesDuTableau: F2057_2025.lignesDuTableau }, 2026: { lignesDuCompte: F2057_2026.lignesDuCompte, lignesDuTableau: F2057_2026.lignesDuTableau } }

/**
 * The lines of the état des créances (PCG art. 832-9) and of the état des
 * dettes (832-15): those of the état des échéances of the liasse (2057-SD,
 * cadres A and B), whose accounts `lignesDuTableau` and `lignesDuCompte` of
 * the 2057 module give by the sense of the balance, for the millésime of the
 * liasse of the exercice or the nearest one held. A debt the law puts on
 * two lines by a fact the books do not hold (164, by the term at origin)
 * goes under the label the two lines share.
 */
function maturityLines(accounts: readonly AccountYear[], side: 'debit' | 'credit', closing: string): { lines: Array<{ label: string; cents: number }>; held: boolean; unplaced: string[] } {
  const wanted = liasseMillesimeOf(closing)
  const choice = nearestHeldMillesime(wanted, (m) => m in F2057)
  if (!choice) return { lines: [], held: false, unplaced: [] }
  const m2057 = F2057[choice.millesime as keyof typeof F2057]
  const byLabel = new Map<string, number>()
  const unplaced: string[] = []
  for (const a of accounts) {
    const cents = side === 'debit' ? balanceOf(a) : -balanceOf(a)
    if (cents <= 0 || !/^[1-9]\d*$/.test(a.code)) continue
    const candidates: LiasseLine[] = m2057.lignesDuCompte({ debutsDuNumeroIn: accountStarts(a.code), soldeDebiteurIn: side === 'debit' }).lignes.map((l) => liasseLineOf('2057', l))
    if (candidates.length === 0) {
      unplaced.push(a.code)
      continue
    }
    const label = candidates.length > 1 && candidates.every((l) => l.conditional) ? sharedLabel(candidates.map((l) => l.label)) : candidates[0]!.label
    byLabel.set(label, (byLabel.get(label) ?? 0) + cents)
  }
  // In the order of the form
  const order = m2057.lignesDuTableau({}).lignes.map((l) => liasseLineOf('2057', l).label)
  const rank = (label: string) => {
    const i = order.findIndex((l) => l.startsWith(label))
    return i < 0 ? order.length : i
  }
  return { lines: [...byLabel.entries()].sort((x, y) => rank(x[0]) - rank(y[0])).map(([label, cents]) => ({ label, cents })), held: true, unplaced }
}

/** The words several labels begin with, cut at the last whole word ("Emprunts et dettes auprès des établissements de crédit"). */
function sharedLabel(labels: readonly string[]): string {
  let prefix = labels[0] ?? ''
  for (const l of labels) while (!l.startsWith(prefix)) prefix = prefix.slice(0, -1)
  return prefix.replace(/\s+\S*$/, '').trim()
}

/**
 * Accruals (PCG art. 832-19): charges à payer and produits à recevoir
 * accounts of the chart in force (PCG art. 1121-1, version of 1 January
 * 2026, after règlement ANC 2022-06): 1688 and 5181 intérêts courus, 408
 * factures non parvenues, 4198 avoirs à établir, 428 personnel (4282, 4284,
 * 4286), 438 organismes sociaux (4382, 4386), 4481 État (44811, 44812), 468
 * divers charges à payer; 2768 and 5188 intérêts courus, 418 produits non
 * encore facturés, 4098 avoirs non encore reçus, 4482 État, 467 divers
 * produits à recevoir. The former 4287, 4387, 4486, 4487, 4686 and 4687 no
 * longer exist, and 4482 is now a produit à recevoir.
 */
// LAW-MISSING: which accounts of the list hold charges à payer and produits à recevoir, PCG art. 832-19 (the accounts themselves are in the list of PCG art. 1121-1 of @kledg/law)
export const ACCRUED_CHARGES = ['1688', '408', '4198', '428', '438', '4481', '468', '5181']
export const ACCRUED_INCOME = ['2768', '418', '4098', '4482', '467', '5188']

const table = (columns: string[], rows: string[][]): Block => ({ kind: 'table', columns, rows, numeric: columns.map((_, i) => i).filter((i) => i > 0) })
const p = (text: string): Block => ({ kind: 'paragraph', text })
const answerText = (a: { none: boolean; text: string | null } | null) => (a === null ? null : a.none ? 'Néant.' : (a.text as string))

const RUBRIQUE_LABELS: Record<Rubrique, string> = { intangible: 'Immobilisations incorporelles', tangible: 'Immobilisations corporelles', financial: 'Immobilisations financières' }

/**
 * The valuation methods Kledg applies itself (PCG art. 831-1, 3°), stated
 * only for the items the balance sheet holds: fixed assets at their
 * acquisition cost as the register records it (C. com. art. R123-178, 1°),
 * receivables at their nominal value, impaired through the year-end
 * inventory when their inventory value is lower (R123-179), debts at their
 * nominal value.
 */
function valuationMethods(data: AnnexeData, hasAssets: boolean): string[] {
  const out: string[] = []
  if (hasAssets) out.push("Immobilisations : coût d'acquisition, prix d'achat et frais accessoires nécessaires à leur mise en état d'utilisation (C. com. art. R123-178, 1°), amorties selon le plan de chaque immobilisation.")
  if (data.accounts.some((a) => a.code.startsWith('41') && balanceOf(a) > 0)) out.push("Créances : valeur nominale ; une dépréciation est constatée lorsque la valeur d'inventaire est inférieure à la valeur comptable (C. com. art. R123-179).")
  if (data.accounts.some((a) => /^(16|17|40|455)/.test(a.code) && balanceOf(a) < 0)) out.push('Dettes : valeur nominale.')
  return out
}

export function buildAnnexe(data: AnnexeData, details: AnnexeDetails): Annexe {
  const annex = annexeOf(data.size.category, data.company.corporateTaxRegime, details.securitiesHolding === true)
  const list = annex.list
  const notes: AnnexeNote[] = []
  const missing: MissingItem[] = []
  const warnings: string[] = []
  const ask = (id: string, label: string, source: string) => missing.push({ id, label, source })
  const accounts = data.accounts
  const fy = data.fiscalYear
  const period = `l'exercice du ${frDay(fy.startDate)} au ${frDay(fy.endDate)}`

  if (!data.size.confirmed) {
    warnings.push(`Catégorie proposée d'après les comptes (${SIZE_LABELS[data.size.category]}) : confirmez-la sur la page Approbation des comptes, elle décide du contenu de l'annexe.`)
  }
  if (!fy.isClosed) warnings.push("L'exercice n'est pas clôturé : les montants peuvent encore changer.")
  if (data.size.category === 'micro' && details.securitiesHolding === null && isHoldingActivityCode(data.company.activityCode)) {
    warnings.push(
      "Le code APE de la société est celui d'une holding\u00a0: une micro-entreprise dont l'activité consiste à gérer des titres de participations et des valeurs mobilières doit établir une annexe (C. com. art. L123-16-1). Indiquez-le dans les informations à compléter.",
    )
  }
  if (list === 'simplified' && data.size.category !== 'small' && data.size.category !== 'micro') {
    warnings.push("L'annexe abrégée du régime réel simplifié d'imposition est une option (C. com. art. L123-25)\u00a0: une annexe plus complète reste permise.")
  }

  // Commitments are asked whatever the category (PCG art. 811-7 and 836-1)
  const commitments = details.commitments
  if (commitments === null) ask('commitments', 'Engagements hors bilan (cautions, garanties, sûretés, crédit-bail, retraite, entités liées), ou « Néant »', list === 'micro' ? 'PCG art. 811-7' : 'PCG art. 836-1 à 836-5')
  const commitmentBlocks = (): Block[] => {
    if (!commitments) return []
    if (commitments.none) return [p('Néant : aucun engagement financier, garantie ou passif éventuel ne figure hors du bilan.')]
    return COMMITMENT_KINDS.flatMap((kind) => {
      const items = commitments.items.filter((c) => c.kind === kind)
      if (items.length === 0) return []
      const rows = items.map((c) => [c.description, maybe(c.amountCents), ...(kind === 'leasing' ? [maybe(c.residualCents)] : [])])
      return [
        { kind: 'heading' as const, text: COMMITMENT_LABELS[kind] },
        table(['Engagement', kind === 'leasing' ? 'Redevances restant à payer' : 'Montant', ...(kind === 'leasing' ? ['Prix d’achat résiduel'] : [])], rows),
      ]
    })
  }
  const advances = details.directorAdvances
  const advancesBlocks = (): Block[] =>
    advances === null
      ? []
      : [p(advances.none ? 'Aucune avance ni aucun crédit n’a été alloué aux dirigeants.' : `Avances et crédits alloués aux dirigeants : ${maybe(advances.amountCents)}${advances.conditions ? `, ${advances.conditions}` : ''}.`)]
  const ownShares = balances(accounts, ['502', '2771', '2772'], 'debit')

  if (list === 'micro') {
    if (advances === null) ask('directorAdvances', 'Avances et crédits alloués aux dirigeants, ou « Néant »', 'PCG art. 811-7')
    notes.push({
      id: 'micro',
      title: 'Informations mentionnées à la suite du bilan',
      source: 'C. com. art. L123-16-1, PCG art. 811-7',
      blocks: [
        p(`Les comptes annuels de ${period} sont établis selon le règlement ANC n° 2014-03 relatif au plan comptable général, dans sa version applicable à l'exercice. La société, micro-entreprise, n'établit pas d'annexe.`),
        { kind: 'heading', text: 'Engagements financiers, garanties et passifs éventuels hors bilan' },
        ...commitmentBlocks(),
        { kind: 'heading', text: 'Avances et crédits alloués aux dirigeants' },
        ...advancesBlocks(),
        ...(ownShares > 0 ? [{ kind: 'heading' as const, text: 'Actions propres' }, p(`Valeur des actions propres détenues à la clôture : ${eur(ownShares)}.`)] : []),
        { kind: 'heading', text: "Dispense d'annexe" },
        p("La société ne dépasse pas deux des trois seuils des micro-entreprises (C. com. art. L123-16-1 et D123-200) et son activité n'est pas la gestion de titres de participations ou de valeurs mobilières : elle est dispensée d'établir une annexe."),
      ],
    })
    return finish()
  }

  // 1. Rules and methods (PCG art. 831-1)
  if (details.derogations === null) ask('derogations', 'Dérogations aux règles générales ou à la durée de l’exercice, ou « Néant »', 'PCG art. 831-1, 2°')
  const hasStocks = accounts.some((a) => a.code.startsWith('3') && balanceOf(a) !== 0)
  const hasAssets = data.fixedAssets.rubriques.some((r) => r.closingCents !== 0 || r.openingCents !== 0)
  // The register of fixed assets gives the depreciation methods (832-1, 1° and 2°): asked only for what it does not cover
  const registerCovers = data.register.some((r) => r.assets > 0)
  if (data.methods.length === 0 && (hasStocks || (hasAssets && !registerCovers))) {
    ask('methods', 'Méthodes comptables retenues (registre des méthodes : amortissements, stocks...)', 'PCG art. 831-1, 3°')
  }
  const rulesBlocks: Block[] = [
    p(`Les comptes annuels de ${period} sont établis conformément au règlement ANC n° 2014-03 relatif au plan comptable général, dans sa version applicable à l'exercice. Les conventions générales comptables ont été appliquées dans le respect du principe de prudence, de continuité d'exploitation, de permanence des méthodes et d'indépendance des exercices.`),
  ]
  const derogations = answerText(details.derogations)
  if (derogations) rulesBlocks.push({ kind: 'heading', text: 'Dérogations' }, p(derogations))
  const valuation = valuationMethods(data, hasAssets)
  if (valuation.length > 0) rulesBlocks.push({ kind: 'heading', text: "Méthodes d'évaluation" }, { kind: 'list', items: valuation })
  if (data.methods.length > 0) {
    rulesBlocks.push(
      { kind: 'heading', text: 'Principales méthodes retenues' },
      table(
        ['Sujet', 'Méthode retenue', 'Application'],
        data.methods.map((m) => [METHOD_TOPIC_LABELS[m.topic as MethodTopic] ?? m.topic, `${m.label}${m.referenceMethod ? ' (méthode de référence)' : ''}`, m.description]),
      ),
    )
  }
  const depreciated = data.register.filter((r) => r.assets > 0 && r.methods.length > 0)
  if (applies(annex, '832-1') && depreciated.length > 0) {
    rulesBlocks.push(
      { kind: 'heading', text: "Modes et durées d'amortissement" },
      table(
        ['Rubrique', 'Mode', "Durée d'utilisation"],
        depreciated.map((r) => [
          RUBRIQUE_LABELS[r.rubrique],
          r.methods.join(', '),
          r.minYears === null ? '-' : r.minYears === r.maxYears ? `${r.minYears} ans` : `${r.minYears} à ${r.maxYears} ans`,
        ]),
      ),
    )
  }
  notes.push({ id: 'rules', title: 'Règles et méthodes comptables', source: 'PCG art. 831-1', blocks: rulesBlocks })

  // 2. Changes of method or estimate, corrections of errors (PCG art. 831-2, 831-3)
  if (applies(annex, '831-2')) {
    const blocks: Block[] =
      data.changes.length === 0
        ? [p("Aucun changement de réglementation ou de méthode comptable, aucun changement d'estimation et aucune correction d'erreur n'a été enregistré pour l'exercice.")]
        : data.changes.flatMap((c) => [
            { kind: 'heading' as const, text: `${CHANGE_KIND_LABELS[c.kind]} : ${c.label}` },
            p(c.description),
            {
              kind: 'list' as const,
              items: [
                `Traitement : ${TREATMENT_LABELS[c.treatment]} (${CHANGE_SOURCES[c.kind]}).`,
                ...(c.treatment === 'PROSPECTIVE'
                  ? []
                  : [
                      `Impact avant impôt : ${eur(c.impactCents)}${c.taxEffectCents ? `, effet d'impôt ${eur(c.taxEffectCents)}, impact après impôt ${eur(c.netImpactCents)}` : ''}.`,
                      ...(c.accountCode ? [`Poste concerné : compte ${c.accountCode}.`] : []),
                    ]),
                ...(c.method ? [`Méthode concernée : ${c.method.label}.`] : []),
              ],
            },
          ])
    for (const c of data.changes) {
      if (c.entryExpected && !c.entry) warnings.push(`« ${c.label} » : l'écriture de rattrapage n'est pas préparée (page Méthodes comptables).`)
      else if (c.entry?.status === 'draft') warnings.push(`« ${c.label} » : l'écriture n° ${c.entry.entryNumber} est encore en brouillon.`)
    }
    notes.push({ id: 'changes', title: "Changements de méthode, changements d'estimation et corrections d'erreurs", source: 'PCG art. 122-1 à 122-6, 831-2', blocks })
  }

  // 3. Fixed assets and depreciation (PCG art. 832-1, 832-2)
  const fa = data.fixedAssets
  if (hasAssets) {
    const gross = fa.rubriques.filter((r) => r.openingCents !== 0 || r.closingCents !== 0 || r.increaseCents !== 0 || r.decreaseCents !== 0)
    const t = fa.rubriquesTotal
    const total = { opening: t.openingCents, increase: t.increasesCents, decrease: t.decreasesCents, closing: t.closingCents }
    const blocks: Block[] = [
      table(
        ['Rubrique', 'Valeur brute au début', 'Augmentations', 'Diminutions', 'Valeur brute à la fin'],
        [
          ...gross.map((r) => [r.label, eur(r.openingCents), eur(r.increaseCents), eur(r.decreaseCents), eur(r.closingCents)]),
          ['Total', eur(total.opening), eur(total.increase), eur(total.decrease), eur(total.closing)],
        ],
      ),
    ]
    if (applies(annex, '832-2')) {
      const detail = fa.form2054.filter((r) => !r.isTotal && Object.values(r.amounts).some((v) => v !== null && v !== 0))
      blocks.push(
        { kind: 'heading', text: 'Détail des mouvements' },
        table(
          ['Poste', 'Réévaluations', 'Entrées et virements', 'Virements de poste à poste', 'Cessions et mises hors service'],
          detail.map((r) => [r.label, eur(r.amounts.revaluation ?? 0), eur(r.amounts.increase ?? 0), eur(r.amounts.transferOut ?? 0), eur(r.amounts.disposal ?? 0)]),
        ),
      )
    }
    notes.push({ id: 'fixed-assets', title: 'Immobilisations', source: 'PCG art. 832-1 et 832-2', blocks })

    const dep = fa.form2055.filter((r) => !r.isTotal && Object.values(r.amounts).some((v) => v !== null && v !== 0))
    if (dep.length > 0) {
      const t = fa.depreciationTotal
      notes.push({
        id: 'depreciation',
        title: 'Amortissements',
        source: 'PCG art. 832-1',
        blocks: [
          table(
            ['Poste', 'Au début', 'Dotations', 'Diminutions', 'À la fin'],
            [
              ...dep.map((r) => [r.label, eur(r.amounts.opening ?? 0), eur(r.amounts.allowance ?? 0), eur(r.amounts.decrease ?? 0), eur(r.amounts.closing ?? 0)]),
              ['Total', eur(t.openingCents), eur(t.increasesCents), eur(t.decreasesCents), eur(t.closingCents)],
            ],
          ),
          p("Les dotations aux amortissements sont comprises dans les dotations d'exploitation du compte de résultat (comptes 6811 et 6812)."),
        ],
      })
    }
    for (const c of fa.checks.filter((c) => !c.ok && c.id.startsWith('balance-sheet'))) warnings.push(c.message as string)
  }

  // 4. Provisions and impairments (PCG art. 832-1, 832-8, 832-13)
  // The model of the balance sheet of the year (Pcg_821_1.posteDuCompte, PCG art. 821-1), read on its closing like the equity of the approval
  const modelDay = fy.endDate
  const modelHeld = modelPlacements('balance-sheet', 'complete', '101', modelDay, 'credit') !== null
  if (!modelHeld) warnings.push(`Kledg ne connaît pas le modèle de bilan du PCG (art. 821-1) au ${frDay(modelDay)} : les tableaux des provisions, des dépréciations et des capitaux propres ne sont pas établis.`)
  const provisions = (modelHeld ? [RISK_AND_CHARGE_PROVISIONS, ...IMPAIRMENT_GROUPS] : []).map((g) => creditMovements(accounts, g, modelDay)).filter((m) => m.opening || m.increase || m.decrease)
  if (provisions.length > 0) {
    notes.push({
      id: 'provisions',
      title: 'Provisions et dépréciations',
      source: 'PCG art. 832-1, 832-8 et 832-13',
      blocks: [
        table(
          ['Nature', 'Au début', 'Dotations', 'Reprises', 'À la fin'],
          provisions.map((m) => [m.label, eur(m.opening), eur(m.increase), eur(m.decrease), eur(m.closing)]),
        ),
        p("Les provisions et dépréciations sont détaillées, avec leur objet et leur mode d'estimation, sur la page Provisions et dépréciations."),
      ],
    })
  }

  // 5. Revaluation (PCG art. 832-3)
  const revaluation = creditMovements(accounts, { label: 'Écarts de réévaluation', lines: ['EcartsDeReevaluation'], column: 'Passif' }, modelDay)
  if (modelHeld && applies(annex, '832-3') && (revaluation.opening || revaluation.increase || revaluation.decrease)) {
    notes.push({
      id: 'revaluation',
      title: 'Réévaluation',
      source: 'PCG art. 832-3',
      blocks: [p(`Écart de réévaluation : ${eur(revaluation.opening)} au début de l'exercice, ${eur(revaluation.increase)} d'augmentation, ${eur(revaluation.decrease)} de diminution, ${eur(revaluation.closing)} à la clôture.`)],
    })
  }

  // 6. Subsidiaries and participations (PCG art. 832-5, C. com. L233-15): the table is required when a holding exceeds the
  // fraction of L233-15 at the closing (Ccom_l233_15.tableau, Ccom_l233_13.detenteur, Ccom_l233_6.priseDeParticipation of @kledg/law, the holdings of the group and the ones entered)
  const heldAtClosing = [...(data.participations?.rows ?? []), ...(details.externalParticipations ?? []).map((e) => ({ name: e.name, ownershipBp: Math.round(e.sharePercent * 100) }))]
  const disclosure = participationsDisclosureOf({
    asOf: fy.endDate.slice(0, 10),
    stakes: heldAtClosing.map((r) => ({ name: r.name, openingBasisPoints: r.ownershipBp, closingBasisPoints: r.ownershipBp, seatInFrance: true })),
    holders: [],
  })
  const tableRequired = disclosure?.annexTableRequired === true
  if (tableRequired && !applies(annex, '832-5')) {
    warnings.push("La société détient une participation au-delà de la fraction de l'article L233-15 du Code de commerce\u00a0: l'annexe comprend le tableau des filiales et participations.")
  }
  if (applies(annex, '832-5') || tableRequired) {
    const held = data.participations
    const titres = balances(accounts, ['261', '266'], 'debit')
    const rows: ParticipationLine[] = [...(held?.rows ?? [])]
    // Titres no company of Kledg explains: the user gives that company's figures (never guessed)
    if (held === null && titres > 0) warnings.push("Les filiales et participations n'ont pas été lues pour cette réponse : ouvrez la page Annexe pour les voir.")
    if (held !== null && held.unattributedCents > 0) {
      if (details.externalParticipations === null) ask('externalParticipations', 'Sociétés détenues hors Kledg (titres 261) : capital, capitaux propres, quote-part, résultat', 'PCG art. 832-5')
    }
    for (const e of details.externalParticipations ?? []) {
      rows.push({
        name: e.name,
        siren: e.siren,
        ownershipBp: Math.round(e.sharePercent * 100),
        capitalCents: e.capitalCents,
        equityCents: e.equityCents,
        bookValueGrossCents: null,
        bookValueNetCents: null,
        loansCents: null,
        revenueCents: e.revenueCents,
        resultCents: e.resultCents,
        dividendsCents: e.dividendsCents,
      })
    }
    if (rows.length > 0) {
      notes.push({
        id: 'participations',
        title: 'Filiales et participations',
        source: 'PCG art. 832-5, C. com. art. L233-15',
        blocks: [
          table(
            ['Société', 'Quote-part du capital', 'Qualification', 'Capital', 'Capitaux propres', 'Valeur comptable brute', 'Valeur comptable nette', 'Prêts et avances', "Chiffre d'affaires", 'Résultat', 'Dividendes encaissés'],
            rows.map((r) => [
              `${r.name}${r.siren ? ` (${r.siren})` : ''}`,
              pct(r.ownershipBp),
              holdingKindLabel(r.ownershipBp, fy.endDate),
              maybe(r.capitalCents),
              maybe(r.equityCents),
              maybe(r.bookValueGrossCents),
              maybe(r.bookValueNetCents),
              maybe(r.loansCents),
              maybe(r.revenueCents),
              maybe(r.resultCents),
              maybe(r.dividendsCents),
            ]),
          ),
          p('Qualification à la clôture selon la part du capital détenue : filiale (C. com. art. L233-1) ou participation (art. L233-2).'),
          ...(tableRequired ? [p("Tableau établi en application de l'article L233-15 du Code de commerce\u00a0: la société détient une participation au-delà de la fraction que fixe cet article.")] : []),
        ],
      })
    }
  }

  // 7. Receivables by maturity (PCG art. 832-9)
  const receivableLines = maturityLines(accounts, 'debit', fy.endDate)
  if (!receivableLines.held) warnings.push(`Kledg ne connaît pas les lignes de l'état des échéances (2057-SD) pour l'exercice clos le ${frDay(fy.endDate)} : les états des créances et des dettes ne sont pas établis.`)
  const receivables = receivableLines.lines
  if (applies(annex, '832-9') && receivableLines.unplaced.length > 0) warnings.push(`État des créances : aucune ligne de l'état des échéances (2057-SD) ne reprend le solde débiteur ${receivableLines.unplaced.length > 1 ? 'des comptes' : 'du compte'} ${receivableLines.unplaced.join(', ')}, laissé de côté.`)
  const receivablesTotal = sum(receivables, (r) => r.cents)
  if (applies(annex, '832-9') && receivablesTotal > 0) {
    // The answer of the user prevails; else the books, when every receivable has a known maturity
    const computed = receivableMaturities(accounts)
    const m = details.receivableMaturities ?? (computed.uncovered.length === 0 ? { overOneYearCents: computed.overOneYearCents } : null)
    if (m === null) ask('receivableMaturities', `Part des créances à plus d’un an à la clôture (comptes ${computed.uncovered.join(', ')} sans échéancier dans Kledg)`, 'PCG art. 832-9')
    else if (m.overOneYearCents > receivablesTotal) warnings.push('La part des créances à plus d’un an dépasse le total des créances.')
    notes.push({
      id: 'receivables',
      title: 'État des créances',
      source: 'PCG art. 832-9',
      blocks: [
        table(['Créances', 'Montant brut'], [...receivables.map((r) => [r.label, eur(r.cents)]), ['Total', eur(receivablesTotal)]]),
        ...(m ? [p(`Échéance à un an au plus : ${eur(receivablesTotal - m.overOneYearCents)} ; à plus d'un an : ${eur(m.overOneYearCents)}.`)] : []),
        ...(m && details.receivableMaturities === null ? computed.basis.map(p) : []),
      ],
    })
  }

  // 8. Equity (PCG art. 832-11)
  if (modelHeld && applies(annex, '832-11')) {
    const rows = EQUITY_GROUPS.map((g) => creditMovements(accounts, g, modelDay)).map((m) => (m.label === "Résultat de l'exercice" ? { ...m, increase: m.increase + Math.max(0, data.resultCents), decrease: m.decrease + Math.max(0, -data.resultCents), closing: m.closing + data.resultCents } : m))
    const shown = rows.filter((m) => m.opening || m.increase || m.decrease || m.closing)
    const c = data.company
    const blocks: Block[] = []
    if (c.totalShares !== null) {
      blocks.push(p(`Le capital est composé de ${c.totalShares.toLocaleString('fr-FR')} titres${c.nominalCents !== null ? ` d'une valeur nominale de ${eur(c.nominalCents)}` : ''}${c.shareCapitalCents !== null ? `, soit ${eur(c.shareCapitalCents)}` : ''}.`))
    }
    const capitalIncrease = creditMovements(accounts, EQUITY_GROUPS[0], modelDay)
    if (capitalIncrease.increase > 0) blocks.push(p(`Le capital a augmenté de ${eur(capitalIncrease.increase)} au cours de l'exercice.`))
    blocks.push(
      table(
        ['Capitaux propres', 'Au début', 'Augmentations', 'Diminutions', 'À la fin'],
        [...shown.map((m) => [m.label, eur(m.opening), eur(m.increase), eur(m.decrease), eur(m.closing)]), ['Total', eur(sum(shown, (m) => m.opening)), eur(sum(shown, (m) => m.increase)), eur(sum(shown, (m) => m.decrease)), eur(sum(shown, (m) => m.closing))]],
      ),
    )
    notes.push({ id: 'equity', title: 'Capital et variation des capitaux propres', source: 'PCG art. 832-11', blocks })
  }

  // 9. Own shares (PCG art. 832-12)
  if (applies(annex, '832-12') && ownShares > 0) {
    notes.push({ id: 'own-shares', title: 'Actions propres', source: 'PCG art. 832-12', blocks: [p(`Valeur des actions propres détenues à la clôture (comptes 502, 2771 et 2772) : ${eur(ownShares)}.`)] })
  }

  // 10. Debts by maturity (PCG art. 832-15)
  const debtLines = maturityLines(accounts, 'credit', fy.endDate)
  const debts = debtLines.lines
  if (applies(annex, '832-15') && debtLines.unplaced.length > 0) warnings.push(`État des dettes : aucune ligne de l'état des échéances (2057-SD) ne reprend le solde créditeur ${debtLines.unplaced.length > 1 ? 'des comptes' : 'du compte'} ${debtLines.unplaced.join(', ')}, laissé de côté.`)
  const debtsTotal = sum(debts, (r) => r.cents)
  if (applies(annex, '832-15') && debtsTotal > 0) {
    // The answer of the user prevails; else the books and the loan register, when every borrowing is in the register
    const computed = debtMaturities(accounts, data.records?.loans ?? [])
    const known = data.records !== undefined && computed.uncovered.length === 0
    const m = details.debtMaturities ?? (known ? { overOneYearCents: computed.overOneYearCents, overFiveYearsCents: computed.overFiveYearsCents } : null)
    if (m === null) {
      const which = data.records ? ` (emprunts des comptes ${computed.uncovered.join(', ')} absents du registre des emprunts)` : ''
      ask('debtMaturities', `Part des dettes à plus d’un an et à plus de cinq ans à la clôture${which}`, 'PCG art. 832-15')
    }
    else if (m.overOneYearCents > debtsTotal) warnings.push('La part des dettes à plus d’un an dépasse le total des dettes.')
    notes.push({
      id: 'debts',
      title: 'État des dettes',
      source: 'PCG art. 832-15',
      blocks: [
        table(['Dettes', 'Montant'], [...debts.map((r) => [r.label, eur(r.cents)]), ['Total', eur(debtsTotal)]]),
        ...(m
          ? [p(`Échéance à un an au plus : ${eur(debtsTotal - m.overOneYearCents)} ; à plus d'un an et cinq ans au plus : ${eur(m.overOneYearCents - m.overFiveYearsCents)} ; à plus de cinq ans : ${eur(m.overFiveYearsCents)}.`)]
          : []),
        ...(m && details.debtMaturities === null ? computed.basis.map(p) : []),
      ],
    })
  }

  // 11. Accruals and prepayments (PCG art. 832-10, 832-17, 832-19)
  if (applies(annex, '832-19')) {
    const charges = balances(accounts, ACCRUED_CHARGES, 'credit')
    const income = balances(accounts, ACCRUED_INCOME, 'debit')
    const prepaid = balances(accounts, ['486'], 'debit')
    const deferred = balances(accounts, ['487'], 'credit')
    const rows = [
      ['Charges à payer', charges],
      ['Produits à recevoir', income],
      ["Charges constatées d'avance", prepaid],
      ["Produits constatés d'avance", deferred],
    ].filter(([, v]) => (v as number) > 0) as Array<[string, number]>
    if (rows.length > 0) {
      notes.push({ id: 'accruals', title: 'Charges à payer, produits à recevoir et comptes de régularisation', source: 'PCG art. 832-10, 832-17 et 832-19', blocks: [table(['Nature', 'Montant'], rows.map(([l, v]) => [l, eur(v)]))] })
    }
  }

  // 12. Exceptional result (PCG art. 832-21)
  if (applies(annex, '832-21')) {
    const charges = accounts.filter((a) => a.code.startsWith('67') || a.code.startsWith('687')).map((a) => [a.code, a.label, a.debitCents - a.creditCents] as const)
    const income = accounts.filter((a) => a.code.startsWith('77') || a.code.startsWith('787')).map((a) => [a.code, a.label, a.creditCents - a.debitCents] as const)
    const rows = [...charges, ...income].filter(([, , v]) => v !== 0)
    if (rows.length > 0) {
      notes.push({
        id: 'exceptional',
        title: 'Résultat exceptionnel',
        source: 'PCG art. 832-21',
        blocks: [{ kind: 'table', columns: ['Compte', 'Nature', 'Montant'], rows: rows.map(([code, label, v]) => [code, label, eur(v)]), numeric: [2] }],
      })
    }
  }

  // 13. Tax credits (PCG art. 833-2)
  if (applies(annex, '833-2')) {
    // The answer of the user prevails; else the credits of the IS return prepared in Kledg for the year
    const recorded = data.records?.taxCredits ?? null
    const credits = details.taxCredits ?? (recorded === null ? null : { none: recorded.length === 0, items: recorded })
    if (credits === null) ask('taxCredits', "Crédits d'impôt de l'exercice (recherche, autres), ou « Néant »", 'PCG art. 833-2')
    else
      notes.push({
        id: 'tax-credits',
        title: "Crédits d'impôt",
        source: 'PCG art. 833-2',
        blocks: [
          ...(credits.none ? [p("Aucun crédit d'impôt.")] : [table(["Crédit d'impôt", 'Montant'], credits.items.map((c) => [c.label, eur(c.amountCents)]))]),
          ...(details.taxCredits === null ? [p("D'après la déclaration d'impôt sur les sociétés de l'exercice préparée dans Kledg.")] : []),
        ],
      })
  }

  // 14. Related parties (PCG art. 834-2)
  // Only a société anonyme that is small or under the régime simplifié (Pcg_834_2.transactionsPartiesLiees, GAPS 169); asked when the form is unknown
  const relatedPartyNote =
    !data.company.legalType ||
    transactionsPartiesLiees({
      societeAnonymeIn: data.company.legalType === 'SA',
      petiteEntrepriseIn: data.size.category === 'micro' || data.size.category === 'small',
      regimeSimplifieIn: data.company.corporateTaxRegime === 'simplified',
      transactionSignificativeIn: true,
      conditionsNormalesDeMarcheIn: false,
    }).applicable
  if (applies(annex, '834-2') && relatedPartyNote) {
    const related = answerText(details.relatedParties)
    if (related === null) ask('relatedParties', 'Transactions significatives avec des parties liées hors conditions normales de marché, ou « Néant »', 'PCG art. 834-2')
    else notes.push({ id: 'related-parties', title: 'Transactions avec les parties liées', source: 'PCG art. 834-2', blocks: [p(related)] })
  }

  // 15. Officers (PCG art. 835-1, 835-2)
  if (applies(annex, '835-1')) {
    if (advances === null) ask('directorAdvances', 'Avances et crédits alloués aux dirigeants, ou « Néant »', 'PCG art. 835-1')
    const blocks = advancesBlocks()
    if (applies(annex, '835-2')) {
      const r = details.directorRemuneration
      if (r === null) ask('directorRemuneration', 'Montant global des rémunérations allouées aux dirigeants', 'PCG art. 835-2')
      else blocks.push(p(r.omitted ? "Les rémunérations des dirigeants ne sont pas mentionnées : leur montant permettrait d'identifier la situation d'un dirigeant (PCG art. 835-2)." : `Rémunérations allouées aux dirigeants au titre de leurs fonctions : ${maybe(r.amountCents)}.`))
    }
    if (blocks.length > 0) notes.push({ id: 'officers', title: 'Dirigeants', source: applies(annex, '835-2') ? 'PCG art. 835-1 et 835-2' : 'PCG art. 835-1', blocks })
  }

  // 16. Commitments (PCG art. 836-1 to 836-5)
  if (commitments !== null) notes.push({ id: 'commitments', title: 'Engagements hors bilan', source: 'PCG art. 836-1 à 836-5', blocks: commitmentBlocks() })

  // 17. Headcount (PCG art. 837-1)
  if (applies(annex, '837-1')) {
    // The answer of the annexe, then the one of the approval, then the contracts of the payroll
    const employees = details.employees ?? data.approvalEmployees ?? data.records?.headcount ?? null
    if (employees === null) ask('employees', 'Effectif moyen employé pendant l’exercice', 'PCG art. 837-1, C. com. art. D123-200')
    else notes.push({ id: 'headcount', title: 'Effectif', source: 'PCG art. 837-1', blocks: [p(`Effectif moyen employé pendant l'exercice : ${employees}.`)] })
  }

  // 18. Consolidating entity (PCG art. 831-4)
  if (applies(annex, '831-4') && data.groupMember === true) {
    const e = details.consolidatingEntity
    if (e === null) ask('consolidatingEntity', 'Société qui établit les comptes consolidés du groupe (nom, siège, SIREN)', 'PCG art. 831-4')
    else
      notes.push({
        id: 'consolidating-entity',
        title: 'Entité consolidante',
        source: 'PCG art. 831-4',
        blocks: [p(`Les comptes de la société sont inclus dans les comptes consolidés établis par ${e.name}, ${e.seat}${e.siren ? `, SIREN ${e.siren}` : ''}.${e.copiesAt ? ` Copie des comptes consolidés : ${e.copiesAt}.` : ''}`)],
      })
  }

  // 19. Events after the closing and other information (PCG art. 831-1, 4° and 5°)
  const events = answerText(details.postClosingEvents)
  if (events === null) ask('postClosingEvents', 'Événements postérieurs à la clôture, ou « Néant »', 'PCG art. 831-1, 4°')
  const other: Block[] = []
  if (events !== null) other.push({ kind: 'heading', text: 'Événements postérieurs à la clôture' }, p(events))
  if (details.otherInformation) other.push({ kind: 'heading', text: 'Autres informations' }, p(details.otherInformation))
  if (other.length > 0) notes.push({ id: 'other', title: 'Autres informations', source: 'PCG art. 831-1, 4° et 5°', blocks: other })

  return finish()

  function finish(): Annexe {
    const seen = new Set<string>()
    return {
      list,
      listLabel: listLabelOf(list, data.size.category).label,
      listSource: listLabelOf(list, data.size.category).source,
      // A micro company may skip the annex (C. com. L123-16-1, annexRequirements optional)
      required: !annex.optional,
      category: data.size.category,
      categoryLabel: SIZE_LABELS[data.size.category],
      categoryConfirmed: data.size.confirmed,
      notes,
      missing: missing.filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true))),
      warnings,
    }
  }
}
