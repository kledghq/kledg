/**
 * Disposal of a fixed asset (pure module, amounts in cents, days as
 * yyyy-mm-dd): the gain or loss, its tax character, and the exit entry.
 *
 * Gain or loss (PCG art. 1221-65 and 1222-75, accounts 657 and 757, chart
 * as amended by règlement ANC n° 2022-06): sale price excluding VAT less the net book
 * value, gross value less the depreciation accumulated up to the day of
 * exit (the "dotation complémentaire" of the year runs to that day,
 * lib/fixed-assets/depreciation-plan.ts). A retirement (scrap, destruction)
 * has no price: the loss is the net book value.
 *
 * Exit entry (OD journal, dated the day of exit):
 *   debit 28x  accumulated depreciation of the asset
 *   debit 657  "Valeurs comptables des immobilisations incorporelles et
 *              corporelles cédées", the net book value
 *   credit 2x  gross value
 * and, for a sale whose price is not booked yet (no sale invoice):
 *   debit 462  "Créances sur cessions d'immobilisations"
 *   credit 757 "Produits des cessions d'immobilisations incorporelles et
 *              corporelles", the price excluding VAT;
 * for a destruction or a theft, the insurance indemnity goes to 757 like a
 * price (PCG art. 1222-75).
 * The accounts come from `Pcg_1214_46.cession`, `Pcg_1221_65.valeurComptableCedee`
 * and `Pcg_1222_75.produitDeGestion` of @kledg/law (PCG art. 1214-46,
 * 1221-65, 1222-75).
 * Titres de participation (261, 266) leave through 6671 "Valeurs comptables
 * des immobilisations financières cédées" and 7671 "Produits des cessions
 * d'immobilisations financières", with no depreciation. The other financial
 * assets (27) are outside this module.
 *
 * Tax character (form 2033-C-SD cadre III and 2059-A-SD, notices
 * 2033-NOT-SD and 2032-NOT-SD 2026):
 * - impôt sur les sociétés: the long-term regime no longer applies to the
 *   disposal of "éléments d'actif, à l'exception des parts ou actions
 *   visées aux premier et troisième alinéas du a ter" (CGI art. 219, I,
 *   a quater; a ter is the same exclusion for portfolio securities). A gain
 *   or loss on an intangible or tangible asset is short term, already in
 *   the accounting result and taxed at the normal rate: nothing to add or
 *   deduct on 2033-B / 2058-A. What stays in the regime: titres de
 *   participation held two years (a quinquies: 0 %, with a share of costs
 *   of 12 % of the gross gains added to the result), units of venture
 *   capital funds held five years (a, a ter: 15 %), shares of listed
 *   real-estate companies (a, third paragraph: 19 %) and, on option, the
 *   net income of patents of art. 238 (a, second paragraph: 10 %). Kledg
 *   computes the first; the others are not followed.
 *   CGI art. 219: https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542939
 * - impôt sur le revenu (CGI art. 39 duodecies): an asset held less than
 *   two years gives a short-term gain (2, a) or loss (4, a and b); held two
 *   years or more, a depreciable asset gives a short-term gain up to the
 *   depreciation deducted (2, b) and a long-term gain beyond it (3), and a
 *   short-term loss (4, b); a non-depreciable asset gives a long-term gain
 *   (3) or loss (5). Long-term net gains are taxed at 12.8 % (CGI art. 39
 *   quindecies, I-1).
 *   CGI art. 39 duodecies: https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051203546
 * - two years: counted day to day; an asset acquired on 29 February has
 *   been held two years on 28 February two years later (no 29th that year:
 *   the last day of the month).
 * The split and the rates come from Cgi_39_duodecies.regimePlusOuMoinsValue
 * and Cgi_219.tauxPlusValueLongTerme and impositionPlusValueLongTerme.
 * Exemptions (CGI art. 151 septies, 238 quindecies...) depend on facts
 * Kledg does not hold: they are flagged, never applied.
 */

import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_39_duodecies from '@kledg/law/Cgi_39_duodecies'
import * as Pcg_1214_46 from '@kledg/law/Pcg_1214_46'
import * as Pcg_1221_65 from '@kledg/law/Pcg_1221_65'
import * as Pcg_1222_75 from '@kledg/law/Pcg_1222_75'
import { UNIT, cents, date, money, percentOf, textInForce } from '@kledg/law/valeurs'
import { chartAccount, listed } from '@/lib/accounting/pcg-labels'
import { formatIsoDateFr } from '@/lib/utils/date'

export const DISPOSAL_KINDS = ['sale', 'scrap', 'destruction', 'theft'] as const
export type DisposalKind = (typeof DISPOSAL_KINDS)[number]

export const DISPOSAL_KIND_LABELS: Record<DisposalKind, string> = {
  sale: 'Cession (vente)',
  scrap: 'Mise au rebut',
  destruction: 'Destruction',
  theft: 'Vol',
}

export function isDisposalKind(value: unknown): value is DisposalKind {
  return typeof value === 'string' && (DISPOSAL_KINDS as readonly string[]).includes(value)
}

const intangibleOrTangible = Pcg_1214_46.cession({ actifIn: Pcg_1214_46.ActifCede.ImmobilisationIncorporelleOuCorporelle(UNIT), profitIn: false })
const financial = Pcg_1214_46.cession({ actifIn: Pcg_1214_46.ActifCede.ImmobilisationFinanciere(UNIT), profitIn: false })

/** Accounts of the exit entry of an intangible or tangible asset (PCG art. 1214-46, 1221-65, 1222-75: `Pcg_1214_46.cession` of @kledg/law). */
export const DISPOSAL_ACCOUNTS = {
  bookValue: chartAccount(listed(intangibleOrTangible.compteDeLaSortie)),
  proceeds: chartAccount(listed(intangibleOrTangible.compteDuPrix)),
  receivable: chartAccount(listed(intangibleOrTangible.compteDeCreance)),
} as const

/**
 * Income of an insurance indemnity for the total destruction or theft of a
 * fixed asset: 757, like a disposal price (PCG art. 1222-75,
 * `Pcg_1222_75.produitDeGestion` of @kledg/law; GAPS 123 of kledg-law).
 */
export const INSURANCE_TOTAL_LOSS_ACCOUNT = chartAccount(listed(Pcg_1222_75.produitDeGestion({ produitIn: Pcg_1222_75.Produit.IndemniteDestructionTotaleOuVol(UNIT) }).compte))

// LAW-MISSING: the account of the receivable on the insurer for an indemnity of total destruction or theft (art. 1222-75 names no counterpart; Kledg uses 462 as for a disposal price), PCG art. 1222-75
const INSURANCE_RECEIVABLE = DISPOSAL_ACCOUNTS.receivable

/** Accounts of the exit entry of titres de participation (PCG art. 1214-46: `Pcg_1214_46.cession` of @kledg/law, financial assets). */
export const SECURITIES_DISPOSAL_ACCOUNTS = {
  bookValue: chartAccount(listed(financial.compteDeLaSortie)),
  proceeds: chartAccount(listed(financial.compteDuPrix)),
  receivable: chartAccount(listed(financial.compteDeCreance)),
} as const

/** Titres de participation (261) and other forms of participation (266): "revêtant ce caractère sur le plan comptable" (CGI art. 219, I, a quinquies). */
export function isParticipationAccount(code: string): boolean {
  return /^26[16]/.test(code)
}

/** Intangible and tangible assets (20 to 23) and titres de participation: the ones this module handles. */
export function isDisposableAssetAccount(code: string): boolean {
  return /^2[0-3]/.test(code) || isParticipationAccount(code)
}

export type ProfitTaxationKind = 'IS' | 'IR' | 'unknown'

export interface DisposalInput {
  grossCents: number
  /** Depreciation accumulated up to the day of exit. */
  depreciationCents: number
  priceCents: number
  acquisitionDate: string
  disposalDate: string
  /** The asset has a depreciation plan. */
  depreciable: boolean
  taxation: ProfitTaxationKind
  /** Titres de participation (account 261 or 266); an intangible or tangible asset when absent. */
  participation?: boolean
}

/** What the tax return takes from a disposal of titres de participation held two years, at the impôt sur les sociétés. */
export interface ParticipationLongTerm {
  /** Rate of the separate taxation of the net long-term gain, in basis points (0). */
  rateBp: number
  /** Gain taken out of the result taxed at the normal rate (2058-A, deduction), 0 for a loss. */
  deductedGainCents: number
  /** Long-term loss, positive: not deductible from the result (2058-A, add-back); it only sets off against long-term gains of the same rate. */
  addedBackLossCents: number
  /** Share of costs of the gross gain (12 %, `costShareBp`), added to the result taxed at the normal rate; 0 for a loss. */
  costShareCents: number
  /** Rate of the share of costs, in basis points (1 200). */
  costShareBp: number
}

export interface DisposalResult {
  netBookValueCents: number
  /** Price less net book value: positive for a gain, negative for a loss. */
  gainCents: number
  /** Held two years or more on the day of exit (CGI art. 39 duodecies); null when @kledg/law holds no version of the article for that day. */
  heldTwoYears: boolean | null
  /** Short-term and long-term parts (signed); null when the taxation is unknown. */
  shortTermCents: number | null
  longTermCents: number | null
  /** Why the split is what it is (French, for the page and the tool). */
  explanation: string
  /** Set for titres de participation in the long-term regime of the impôt sur les sociétés. */
  participationLongTerm?: ParticipationLongTerm
}

const euroWord = (amountCents: number) => (amountCents >= 0 ? 'plus-value' : 'moins-value')

/** A rate of the Catala in basis points (12 % is 1 200). */
const bpOf = (rate: Parameters<typeof percentOf>[0]) => Math.round(percentOf(rate) * 100)

/**
 * The separate taxation of a net long-term gain of `nature` on `asOf`
 * (Cgi_219.impositionPlusValueLongTerme, the gross gains being the net gain
 * when positive), or null when @kledg/law holds no version of art. 219.
 */
function longTermGainTaxOf(asOf: string, nature: Cgi_219.NatureGain, netGainCents: number) {
  if (!textInForce(Cgi_219, asOf)) return null
  const d = date(asOf)
  const rate = Cgi_219.tauxPlusValueLongTerme({ dateAppreciationIn: d, natureIn: nature })
  const r = Cgi_219.impositionPlusValueLongTerme({ dateAppreciationIn: d, natureIn: nature, montantNetIn: money(netGainCents), plusValuesBrutesIn: money(Math.max(netGainCents, 0)) })
  return { longTermRegime: r.regimeLongTerme, rateBp: bpOf(r.taux), costShareBp: bpOf(rate.tauxQuotePart), costShareCents: cents(r.quotePartFraisEtCharges) }
}

export function computeDisposal(input: DisposalInput): DisposalResult {
  const netBookValueCents = input.grossCents - input.depreciationCents
  const gainCents = input.priceCents - netBookValueCents
  const day = formatIsoDateFr(input.disposalDate)
  // Two years counted day to day, short and long term (CGI art. 39 duodecies; art. 219, I, a quinquies refers to it)
  const regime = textInForce(Cgi_39_duodecies, input.disposalDate)
    ? Cgi_39_duodecies.regimePlusOuMoinsValue({
        dateAppreciationIn: date(input.disposalDate),
        dateAcquisitionIn: date(input.acquisitionDate),
        bienAmortissableIn: input.depreciable,
        resultatDeCessionIn: money(gainCents),
        amortissementsDeduitsIn: money(Math.max(0, input.depreciationCents)),
      })
    : null
  const heldTwoYears = regime ? regime.detenuDeuxAns : null
  const base = { netBookValueCents, gainCents, heldTwoYears }
  const unknown = (text: string): DisposalResult => ({
    ...base,
    shortTermCents: null,
    longTermCents: null,
    explanation: `Kledg ne connaît pas la version ${text} applicable au ${day} : il ne dit pas si la ${euroWord(gainCents)} est à court ou à long terme.`,
  })

  if (input.taxation === 'IS' && input.participation) {
    if (!regime) return unknown('du CGI, art. 39 duodecies')
    if (!regime.detenuDeuxAns) {
      return {
        ...base,
        shortTermCents: gainCents,
        longTermCents: 0,
        explanation: `Titres de participation détenus moins de deux ans : la ${euroWord(gainCents)} est à court terme (CGI art. 39 duodecies, ${gainCents >= 0 ? '2, a' : '4, a'}), dans le résultat imposé au taux normal.`,
      }
    }
    const tax = longTermGainTaxOf(input.disposalDate, Cgi_219.NatureGain.TitresDeParticipation(UNIT), gainCents)
    if (!tax || !tax.longTermRegime) return unknown('du CGI, art. 219, I, a quinquies')
    const rate = `${(tax.rateBp / 100).toLocaleString('fr-FR')} %`
    const share = `${(tax.costShareBp / 100).toLocaleString('fr-FR')} %`
    return {
      ...base,
      shortTermCents: 0,
      longTermCents: gainCents,
      participationLongTerm: {
        rateBp: tax.rateBp,
        deductedGainCents: Math.max(0, gainCents),
        addedBackLossCents: Math.max(0, -gainCents),
        costShareCents: tax.costShareCents,
        costShareBp: tax.costShareBp,
      },
      explanation:
        gainCents >= 0
          ? `Titres de participation détenus au moins deux ans : la plus-value est à long terme, imposée séparément au taux de ${rate} ; une quote-part de frais et charges de ${share} de la plus-value brute reste dans le résultat imposé au taux normal (CGI art. 219, I, a quinquies).`
          : `Titres de participation détenus au moins deux ans : la moins-value est à long terme au taux de ${rate} (CGI art. 219, I, a quinquies ; art. 39 duodecies, 5) ; elle ne se déduit pas du résultat imposé au taux normal.`,
    }
  }
  if (input.taxation === 'IS') {
    const tax = longTermGainTaxOf(input.disposalDate, Cgi_219.NatureGain.AutreElementActif(UNIT), gainCents)
    if (!tax || tax.longTermRegime) return unknown('du CGI, art. 219, I')
    return {
      ...base,
      shortTermCents: gainCents,
      longTermCents: 0,
      explanation: `À l'impôt sur les sociétés, la ${euroWord(gainCents)} sur une immobilisation incorporelle ou corporelle est à court terme (le régime du long terme ne s'applique plus aux cessions d'éléments d'actif autres que certains titres, CGI art. 219, I, a quater) : elle est déjà dans le résultat comptable et imposée au taux normal.`,
    }
  }
  if (input.taxation === 'IR') {
    if (!regime) return unknown('du CGI, art. 39 duodecies')
    const split = { ...base, shortTermCents: cents(regime.courtTerme), longTermCents: cents(regime.longTerme) }
    if (!regime.detenuDeuxAns) return { ...split, explanation: `Bien détenu moins de deux ans : la ${euroWord(gainCents)} est à court terme (CGI art. 39 duodecies, ${gainCents >= 0 ? '2, a' : input.depreciable ? '4, b' : '4, a'}).` }
    if (!input.depreciable) return { ...split, explanation: `Bien non amortissable détenu au moins deux ans : la ${euroWord(gainCents)} est à long terme (CGI art. 39 duodecies, ${gainCents >= 0 ? '3' : '5'}).` }
    if (gainCents <= 0) return { ...split, explanation: 'Bien amortissable détenu au moins deux ans : la moins-value est à court terme (CGI art. 39 duodecies, 4, b).' }
    return { ...split, explanation: 'Bien amortissable détenu au moins deux ans : la plus-value est à court terme à hauteur des amortissements déduits, à long terme au-delà (CGI art. 39 duodecies, 2, b et 3).' }
  }
  return {
    ...base,
    shortTermCents: null,
    longTermCents: null,
    explanation: "Le régime d'imposition des bénéfices (IS ou IR) n'est pas renseigné : Kledg ne peut pas dire si la plus ou moins-value est à court ou à long terme.",
  }
}

export interface DisposalLine {
  code: string
  label: string
  debitCents: number
  creditCents: number
}

/**
 * Lines of the exit entry. `withPrice`: the price is not booked yet (no
 * sale invoice crediting 757), the entry records the receivable.
 */
export function disposalEntryLines(input: {
  asset: { code: string; label: string }
  depreciation: { code: string; label: string } | null
  grossCents: number
  depreciationCents: number
  priceCents: number
  withPrice: boolean
  /** Titres de participation: 6671 and 7671 instead of 657 and 757. */
  participation?: boolean
  /** Destruction or theft: the price is the insurance indemnity (757, PCG art. 1222-75). */
  kind?: DisposalKind
}): DisposalLine[] {
  const insurance = !input.participation && (input.kind === 'destruction' || input.kind === 'theft')
  const accounts = input.participation
    ? SECURITIES_DISPOSAL_ACCOUNTS
    : insurance
      ? { ...DISPOSAL_ACCOUNTS, proceeds: INSURANCE_TOTAL_LOSS_ACCOUNT, receivable: INSURANCE_RECEIVABLE }
      : DISPOSAL_ACCOUNTS
  const lines: DisposalLine[] = []
  // Gross value less depreciation (PCG art. 1221-65, `Pcg_1221_65.valeurComptableCedee`); titres de participation have none
  const bookValue = input.participation
    ? input.grossCents - input.depreciationCents
    : cents(Pcg_1221_65.valeurComptableCedee({ valeurBruteIn: money(input.grossCents, 'grossCents'), amortissementsIn: money(input.depreciationCents, 'depreciationCents') }).montant)
  if (input.depreciationCents > 0 && input.depreciation) {
    lines.push({ ...input.depreciation, debitCents: input.depreciationCents, creditCents: 0 })
  }
  if (bookValue > 0) lines.push({ ...accounts.bookValue, debitCents: bookValue, creditCents: 0 })
  lines.push({ ...input.asset, debitCents: 0, creditCents: input.grossCents })
  if (input.withPrice && input.priceCents > 0) {
    lines.push({ ...accounts.receivable, debitCents: input.priceCents, creditCents: 0 })
    lines.push({ ...accounts.proceeds, debitCents: 0, creditCents: input.priceCents })
  }
  return lines
}

/** What recording an exit computes and writes (record-disposal.service.ts), as the page and the tool read it. */
export interface DisposalPreview {
  fixedAsset: { id: string; label: string; assetAccount: string; depreciationAccount: string }
  fiscalYear: { id: string; year: number }
  disposalDate: string
  kind: DisposalKind
  kindLabel: string
  grossCents: number
  depreciationCents: number
  priceCents: number
  priceRecorded: boolean
  result: DisposalResult
  /** How the profits are taxed (IS or IR), with its source. */
  taxation: string
  lines: DisposalLine[]
  /**
   * Regularisation of the VAT deducted on the asset that the exit triggers
   * (CGI ann. II art. 207, III; lib/vat-deduction/fixed-asset-regularisation.ts):
   * positive for more VAT to deduct, negative for VAT to pay back. From
   * 2027-01-01 it comes from the residual tax of the exit (CIBS art.
   * L223-29 and L223-35 to L223-42), `residualCents`. Null when Kledg
   * cannot compute it (VAT borne not recorded) or nothing is due (period
   * over, asset destroyed, residual tax deductible as other goods). From 2027
   * `treatment` says what becomes of the residual tax (@kledg/law
   * `residualTaxOnExit`). `certificateVatCents`: VAT the buyer may deduct in
   * the seller's place after a sale without VAT (art. 207, III, 3), from 2027
   * only to a buyer that holds the asset as an investment good (CIBS art.
   * L223-39, 2°, b and L223-40).
   */
  vatRegularisation: {
    regime: 'cgi-ann2-207' | 'cibs-l223-35'
    event: 'sale_with_vat' | 'sale_without_vat' | 'no_longer_taxable'
    treatment: 'fully_deductible' | 'not_deductible' | 'new_period' | 'transferred_to_buyer' | 'as_other_goods' | null
    remainingYears: number
    regularisationCents: number
    certificateVatCents: number
    residualCents: number | null
  } | null
  /** Lines of the draft that books the regularisation (44562 with 758 or 6352); empty when there is none. */
  vatLines: DisposalLine[]
  /** That draft, once recorded; a validated one is left as it is. */
  vatEntry: { id: string; entryNumber: string; status: 'draft' | 'validated' } | null
  warnings: string[]
  /** The draft entry, once recorded. */
  entry: { id: string; entryNumber: string } | null
}
