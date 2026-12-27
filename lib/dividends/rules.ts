/**
 * Dividends paid by a company at the impôt sur les sociétés (docs/dividendes.md):
 * the withholding on each payment, the 2777-SD of a month, the IFU (2561)
 * of a calendar year and the nine months to pay the dividends voted. Pure
 * and client-safe: amounts in cents, days as yyyy-mm-dd.
 *
 * On each payment, by beneficiary (read on the day of the payment):
 * - natural person domiciled in France: the prélèvement forfaitaire non
 *   libératoire of CGI art. 117 quater (dividendWithholdingOf, law.ts), unless the
 *   associé asked in time for the exemption with a revenu fiscal de
 *   référence under its threshold (art. 117 quater, I, 1; art. 242 quater),
 *   and always the prélèvements sociaux of CSS art. L136-7: CSG, CRDS and
 *   prélèvement de solidarité (dividendSocialLeviesOf, law.ts), each on the
 *   gross amount, rounded to the cent;
 * - beneficiary whose tax domicile or seat is outside France: the retenue à
 *   la source of art. 119 bis, 2 when the payment is in its scope, at the
 *   rate of art. 187 (Cgi_119_bis.retenueSurLesProduitsDistribues: scope, rate and
 *   amount, the 75 % of art. 187, 2 when the user says the payment is made
 *   in a non-cooperative State), or the treaty rate the user enters, or
 *   none when exempt (parent company of art. 119 ter, treaty); no
 *   prélèvements sociaux (L136-7, I: persons domiciled in France);
 * - legal person established in France: nothing withheld (the dividend
 *   enters its own result).
 *
 * The 2777 adds up the payments of a month (Rcm2777_declaration, Cgi_1671_c),
 * the retenue of non-residents on the lines of cadre 7 (HE, HK at the rate
 * of art. 187, 1; HF, HA at the 75 % of art. 187, 2; a conventional line
 * for any other rate entered);
 * it is filed and paid by the company (Kledg prepares it, never sends it).
 * The IFU lists, per beneficiary, what was paid and withheld in the year
 * (ifuObligationOf, Ifu2561_feuillet; CGI art. 242 ter).
 */

import * as Cgi_158 from '@kledg/law/Cgi_158'
import * as Ccom_l232_13 from '@kledg/law/Ccom_l232_13'
import { date, isoDate, UNIT, cents, decimal, money, textInForce } from '@kledg/law/valeurs'
import * as Cgi_119_bis from '@kledg/law/Cgi_119_bis'
import * as Cgi_1671_c from '@kledg/law/Cgi_1671_c'
import * as Cgi_187 from '@kledg/law/Cgi_187'
import * as Ifu2561_feuillet from '@kledg/law/Ifu2561_feuillet'
import * as Ifu2561_feuillet_types from '@kledg/law/Ifu2561_feuillet_types'
import * as Rcm2777_declaration from '@kledg/law/Rcm2777_declaration'
import * as Rcm2777_declaration_types from '@kledg/law/Rcm2777_declaration_types'
import { millesimeIn } from '@/lib/law/millesime'
import { percentOf4 } from '@/lib/law/numbers'
import { textSource, textSources, type TextSource } from '@/lib/law/text-source'
import { dividendSocialLeviesOf, dividendWithholdingOf, form2561Sources, form2777Sources, holds2561, holds2777, ifuObligationOf } from './law'
import { millesimeWarning, nearestHeldMillesime } from '@/lib/forms/millesime'
import { LawNotHeldError } from '@/lib/corporate-tax/rules'
import { form2777LineLabels, ifuZoneLabels, TREATY_FORMS, type Form2777LineCode, type IfuZone } from './law-missing'

/** A line at a rate of the 2777-SD (cadres 6 and 7). */
type Form2777RateLine = keyof typeof Rcm2777_declaration_types.LigneATaux

export const BENEFICIARY_KINDS = ['natural', 'legal'] as const
export type BeneficiaryKind = (typeof BENEFICIARY_KINDS)[number]

/** An associé of a distribution, with the share of the dividend voted to it. */
export interface DividendBeneficiary {
  /** Stable key within the distribution (payments refer to it). */
  id: string
  /** The shareholder of the company record, when it is one (identity of the IFU). */
  shareholderId: string | null
  name: string
  kind: BeneficiaryKind
  /** Tax domicile (natural person) or seat (legal person) in France. */
  resident: boolean
  /**
   * Resident natural person: exemption from the prélèvement forfaitaire
   * asked (CGI art. 242 quater); granted by @kledg/law from the revenu
   * fiscal de référence and the day of the request. Non-resident: exempt
   * from the retenue à la source (CGI art. 119 ter, treaty). Ignored for a
   * resident legal person.
   */
  withholdingExempt: boolean
  /** Exemption asked: revenu fiscal de référence of the household two years before the payment, cents. */
  referenceIncomeCents: number | null
  /** Exemption asked: married or PACS partners taxed together (higher threshold). */
  jointTaxation: boolean
  /** Exemption asked: day the associé gave the company the attestation. */
  exemptionRequestedOn: string | null
  /**
   * Non-resident: paid outside France in a non-cooperative State or
   * territory (CGI art. 238-0 A): the 75 % of art. 187, 2, from
   * @kledg/law. Kledg holds no list of these States: the user says so.
   */
  nonCooperativeState?: boolean
  /** Non-resident: rate of a tax treaty, applied instead of the one of art. 187 (the treaty stays the caller's), basis points. */
  rateOverrideBp: number | null
  /**
   * Non-resident: the company holds the forms 5000 and 5001 filled by the
   * beneficiary (law-missing.ts, TREATY_FORMS); the treaty rate applies only
   * then, the rate of art. 187 otherwise.
   */
  treatyFormsHeld?: boolean
  grossCents: number
}

export const WITHHOLDING_REGIMES = ['pfnl', 'pfnl-dispensed', 'non-resident', 'non-resident-exempt', 'none'] as const
export type WithholdingRegime = (typeof WITHHOLDING_REGIMES)[number]

export interface PaymentWithholding {
  regime: WithholdingRegime
  /** Rate of the prélèvement forfaitaire or of the retenue à la source, basis points; 0 when none. */
  incomeTaxRateBp: number
  incomeTaxCents: number
  csgCents: number
  crdsCents: number
  solidarityCents: number
  socialCents: number
  /** What the associé receives: gross less everything withheld. */
  netCents: number
  /** The exemption from the prélèvement forfaitaire was asked but @kledg/law does not grant it: why, in French. */
  exemptionRefused: string | null
  /** A treaty rate typed without the forms 5000 and 5001 held: the rate of art. 187 applies; why, in French. */
  treatyNotice: string | null
  sources: TextSource[]
}

const bpOf = (rate: number) => Math.round(rate * 10_000)

/**
 * The retenue à la source of CGI art. 119 bis, 2 on `grossCents` of
 * dividends paid on `asOf` (scope, rate of art. 187 and amount; the
 * beneficiary taken as the beneficial owner, no foreign fund); null when
 * @kledg/law holds no rule that day.
 */
function nonResidentDividendOf(asOf: string, grossCents: number, kind: BeneficiaryKind, beneficiaryAbroad: boolean, nonCooperativeState: boolean): { inScope: boolean; ratePercent: number; withholdingCents: number; sources: TextSource[] } | null {
  if (!textInForce(Cgi_119_bis, asOf)) return null
  const r = Cgi_119_bis.retenueSurLesProduitsDistribues({
    dateAppreciationIn: date(asOf),
    produitsDesArticles108A117BisIn: true,
    montantBrutIn: money(grossCents, 'grossCents'),
    beneficiaireHorsDeFranceIn: beneficiaryAbroad,
    beneficiaireEffectifHorsDeFranceIn: beneficiaryAbroad,
    organismeDePlacementCollectifEtrangerIn: false,
    payeDansUnEtatNonCooperatifIn: nonCooperativeState,
    sommesDuADeLArticle111In: false,
    distributionDeSocieteDeCapitalRisqueIn: false,
    beneficiaireIn: kind === 'natural' ? Cgi_187.Beneficiaire.PersonnePhysique(UNIT) : Cgi_187.Beneficiaire.PersonneMorale(UNIT),
    produitIn: Cgi_187.Produit.AutresRevenus(UNIT),
    preuveDuDebiteurIn: false,
  })
  if (!r.applicable) return null
  const sources = [...textSources(asOf, [['CGI, art. 119 bis', Cgi_119_bis]]), ...(r.dansLeChamp ? textSources(asOf, [['CGI, art. 187', Cgi_187]]) : [])]
  return { inScope: r.dansLeChamp, ratePercent: percentOf4(r.taux), withholdingCents: cents(r.retenue), sources }
}

/**
 * Rate of the retenue à la source of CGI art. 119 bis, 2 on dividends paid
 * on `asOf` to a beneficiary with no tax domicile or seat in France, outside
 * a non-cooperative State (art. 187, 1: 12,8 % for a natural person, the
 * normal rate of art. 219 for a legal person), basis points; null when
 * @kledg/law holds no rule that day (Cgi_187.tauxDeLaRetenue).
 */
export function nonResidentRateBp(input: { asOf: string; kind: BeneficiaryKind; nonCooperativeState?: boolean }): { rateBp: number; sources: TextSource[] } | null {
  if (!textInForce(Cgi_187, input.asOf)) return null
  const law = Cgi_187.tauxDeLaRetenue({
    dateAppreciationIn: date(input.asOf),
    beneficiaireIn: input.kind === 'natural' ? Cgi_187.Beneficiaire.PersonnePhysique(UNIT) : Cgi_187.Beneficiaire.PersonneMorale(UNIT),
    produitIn: Cgi_187.Produit.AutresRevenus(UNIT),
    payeDansUnEtatNonCooperatifIn: input.nonCooperativeState ?? false,
    preuveDuDebiteurIn: false,
  })
  return law.applicable ? { rateBp: Math.round(percentOf4(law.taux) * 100), sources: textSources(input.asOf, [['CGI, art. 187', Cgi_187]]) } : null
}

/** The prélèvements sociaux on `grossCents` of dividends paid on `asOf` to a natural person domiciled in France (dividendSocialLeviesOf: CSS art. L136-7, L136-8; ordonnance n° 96-50; CGI art. 235 ter). */
export function socialLeviesOn(asOf: string, grossCents: number) {
  const law = dividendSocialLeviesOf(asOf, grossCents)
  if (!law) throw new LawNotHeldError('les prélèvements sociaux sur les revenus distribués (CSS, art. L136-7)', asOf)
  return law
}

/** The 12,8 % withholding on `grossCents` paid on `paidOn` to a natural person domiciled in France, with its exemption (dividendWithholdingOf: CGI art. 117 quater, 242 quater). */
export function flatWithholdingOn(paidOn: string, grossCents: number, beneficiary: Pick<DividendBeneficiary, 'withholdingExempt' | 'referenceIncomeCents' | 'jointTaxation' | 'exemptionRequestedOn'>) {
  const asked = beneficiary.withholdingExempt && beneficiary.referenceIncomeCents !== null
  const law = dividendWithholdingOf({
    asOf: paidOn,
    referenceIncomeCents: asked ? (beneficiary.referenceIncomeCents as number) : 0,
    jointTaxation: beneficiary.jointTaxation,
    exemptionRequestedOn: asked ? beneficiary.exemptionRequestedOn : null,
    grossCents,
  })
  if (!law) throw new LawNotHeldError('le prélèvement forfaitaire sur les dividendes (CGI, art. 117 quater)', paidOn)
  return law
}

/** What is withheld on a payment of `grossCents` to `beneficiary` on `paidOn`. Throws LawNotHeldError when @kledg/law holds no rule that day. */
export function withholdingOn(input: {
  paidOn: string
  grossCents: number
  beneficiary: Pick<DividendBeneficiary, 'kind' | 'resident' | 'withholdingExempt' | 'rateOverrideBp' | 'referenceIncomeCents' | 'jointTaxation' | 'exemptionRequestedOn' | 'nonCooperativeState' | 'treatyFormsHeld'>
}): PaymentWithholding {
  const { paidOn, grossCents, beneficiary } = input
  const none = { incomeTaxRateBp: 0, incomeTaxCents: 0, csgCents: 0, crdsCents: 0, solidarityCents: 0, socialCents: 0, exemptionRefused: null, treatyNotice: null }
  if (!beneficiary.resident) {
    if (beneficiary.withholdingExempt) return { regime: 'non-resident-exempt', ...none, netCents: grossCents, sources: [] }
    // Scope, rate and amount of CGI art. 119 bis, 2 and 187, the 75 % of a non-cooperative State included; Kledg records no beneficial owner or fund apart: the beneficiary is the beneficial owner
    const law = nonResidentDividendOf(paidOn, grossCents, beneficiary.kind, true, beneficiary.nonCooperativeState ?? false)
    if (!law) throw new LawNotHeldError('la retenue à la source sur les revenus distribués (CGI, art. 119 bis, 2 et 187)', paidOn)
    if (!law.inScope) return { regime: 'non-resident-exempt', ...none, netCents: grossCents, sources: law.sources }
    // A treaty rate typed by the user replaces the rate of art. 187 (the treaty stays the caller's), once the company holds the forms 5000 and 5001
    const statutoryBp = Math.round(law.ratePercent * 100)
    const treaty = beneficiary.rateOverrideBp !== null && beneficiary.rateOverrideBp !== statutoryBp
    const formsHeld = beneficiary.treatyFormsHeld ?? false
    if (treaty && !formsHeld) {
      const typed = `${((beneficiary.rateOverrideBp as number) / 100).toLocaleString('fr-FR')}\u00a0%`
      const notice = `Le taux conventionnel de ${typed} suppose que la société détienne, avant le paiement, les formulaires ${TREATY_FORMS.forms} remplis par le bénéficiaire et visés par l’administration de son pays (${TREATY_FORMS.source})\u00a0: Kledg applique le taux de l’article 187 du CGI tant qu’ils ne sont pas indiqués comme reçus.`
      return { regime: 'non-resident', ...none, incomeTaxRateBp: statutoryBp, incomeTaxCents: law.withholdingCents, netCents: grossCents - law.withholdingCents, treatyNotice: notice, sources: law.sources }
    }
    const rateBp = treaty ? (beneficiary.rateOverrideBp as number) : statutoryBp
    const tax = treaty ? Math.round((grossCents * rateBp) / 10_000) : law.withholdingCents
    return { regime: 'non-resident', ...none, incomeTaxRateBp: rateBp, incomeTaxCents: tax, netCents: grossCents - tax, sources: law.sources }
  }
  // Domiciled or seated in France but paid outside France in a non-cooperative State or territory: the retenue of CGI art. 119 bis, 2 at the 75 % of art. 187, 2
  // (nonResidentDividendOf with the beneficiary in France). Kledg's reading: it replaces the prélèvement forfaitaire of art. 117 quater; the prélèvements sociaux stay due by a natural person domiciled in France.
  if (beneficiary.nonCooperativeState) {
    const law = nonResidentDividendOf(paidOn, grossCents, beneficiary.kind, false, true)
    if (!law) throw new LawNotHeldError('la retenue à la source sur les revenus distribués payés dans un État ou territoire non coopératif (CGI, art. 119 bis, 2 et 187, 2)', paidOn)
    if (law.inScope) {
      const social = beneficiary.kind === 'natural' ? socialLeviesOn(paidOn, grossCents) : null
      const levies = social ? { csgCents: social.csgCents, crdsCents: social.crdsCents, solidarityCents: social.solidarityCents, socialCents: social.totalCents } : { csgCents: 0, crdsCents: 0, solidarityCents: 0, socialCents: 0 }
      return {
        regime: 'non-resident',
        ...none,
        ...levies,
        incomeTaxRateBp: Math.round(law.ratePercent * 100),
        incomeTaxCents: law.withholdingCents,
        netCents: grossCents - law.withholdingCents - levies.socialCents,
        sources: [...law.sources, ...(social?.sources ?? [])],
      }
    }
  }
  if (beneficiary.kind === 'legal') return { regime: 'none', ...none, netCents: grossCents, sources: [] }
  const social = socialLeviesOn(paidOn, grossCents)
  const levies = { csgCents: social.csgCents, crdsCents: social.crdsCents, solidarityCents: social.solidarityCents, socialCents: social.totalCents }
  const flat = flatWithholdingOn(paidOn, grossCents, beneficiary)
  const sources = [...flat.sources, ...social.sources]
  if (!flat.withheldByPayer) return { regime: 'pfnl-dispensed', incomeTaxRateBp: 0, incomeTaxCents: 0, ...levies, netCents: grossCents - social.totalCents, exemptionRefused: null, treatyNotice: null, sources }
  return {
    regime: 'pfnl',
    incomeTaxRateBp: bpOf(flat.rate),
    incomeTaxCents: flat.withholdingCents,
    ...levies,
    netCents: grossCents - flat.withholdingCents - social.totalCents,
    exemptionRefused: beneficiary.withholdingExempt ? exemptionRefusal(flat, beneficiary) : null,
    treatyNotice: null,
    sources,
  }
}

/** Why the exemption asked was not granted, in French: no revenu fiscal de référence or day given, above the threshold, or late. */
function exemptionRefusal(
  flat: { exemptionAllowed: boolean; exemptionThresholdCents: number; exemptionRequestDeadline: string },
  beneficiary: Pick<DividendBeneficiary, 'referenceIncomeCents' | 'exemptionRequestedOn'>,
): string {
  const euros = (cents: number) => `${Math.round(cents / 100).toLocaleString('fr-FR')}\u00a0€`
  const day = (iso: string) => iso.split('-').reverse().join('/')
  if (beneficiary.referenceIncomeCents === null || !beneficiary.exemptionRequestedOn) return 'la dispense est cochée sans revenu fiscal de référence ni date de la demande'
  if (!flat.exemptionAllowed) return `le revenu fiscal de référence dépasse ${euros(flat.exemptionThresholdCents)}`
  return `la demande devait être remise au plus tard le ${day(flat.exemptionRequestDeadline)}`
}

/** A payment as recorded: the amounts withheld are frozen on the day it is recorded. */
export interface RecordedPayment {
  id: string
  distributionId: string
  beneficiaryId: string
  paidOn: string
  regime: WithholdingRegime
  incomeTaxRateBp: number
  grossCents: number
  incomeTaxCents: number
  csgCents: number
  crdsCents: number
  solidarityCents: number
  netCents: number
}

export const withheldCents = (p: Pick<RecordedPayment, 'incomeTaxCents' | 'csgCents' | 'crdsCents' | 'solidarityCents'>) => p.incomeTaxCents + p.csgCents + p.crdsCents + p.solidarityCents

/** Month of a day: "2026-07". */
export const monthOf = (day: string) => day.slice(0, 7)

/**
 * The millésime of a form to use for a return filed in `wanted`: that one
 * when @kledg/law holds it, else the nearest one it holds
 * (lib/forms/millesime.ts), with a notice. Null when it holds none.
 */
function formMillesime(wanted: number, held: (millesime: number) => boolean, form: string): { millesime: number; notice: string | null } | null {
  const choice = nearestHeldMillesime(wanted, held)
  return choice ? { millesime: choice.millesime, notice: millesimeWarning(form, choice) } : null
}

export interface Form2777Line {
  /** Code of the line on the form (Rcm2777_declaration.declaration of @kledg/law); `conventional` for a line of cadre 7 at a conventional rate, printed without a code. */
  code: Form2777LineCode
  label: string
  /** Base, whole euros in cents (the form is in euros). */
  baseCents: number
  amountCents: number
}

export interface Form2777 {
  month: string
  dueDate: string
  /** Millésime of the form the lines follow, and why it is not the one of the filing year when so. */
  millesime: number
  notice: string | null
  lines: Form2777Line[]
  /** Total to pay (line QR of @kledg/law, the retenue à la source of non-residents included), cents of whole euros. */
  totalCents: number
  /** What the payments of the month withheld, in the books: cents, before the rounding of the form. */
  withheld: { incomeTaxCents: number; socialCents: number; nonResidentCents: number }
  /** Payments the return covers. */
  paymentIds: string[]
  sources: TextSource[]
}

/** The kind of each beneficiary, by `${distributionId}:${beneficiaryId}`: the line of cadre 7 of a non-resident depends on it. */
export type BeneficiaryKinds = ReadonlyMap<string, Pick<DividendBeneficiary, 'kind'>>

/**
 * Where the retenue of a payment to a non-resident goes on cadre 7: HE
 * (natural person) or HK (legal person) at the rate of art. 187, 1; HF or
 * HA at the 75 % of art. 187, 2 (rate of @kledg/law for a non-cooperative
 * State); any other rate entered (treaty) on a conventional line.
 */
function cadre7Line(p: RecordedPayment, kind: BeneficiaryKind): { line: Form2777RateLine } | { conventionalBp: number } {
  const statutory = nonResidentRateBp({ asOf: p.paidOn, kind })
  const nonCooperative = nonResidentRateBp({ asOf: p.paidOn, kind, nonCooperativeState: true })
  if (statutory && p.incomeTaxRateBp === statutory.rateBp) return { line: kind === 'natural' ? 'HE' : 'HK' }
  if (nonCooperative && p.incomeTaxRateBp === nonCooperative.rateBp) return { line: kind === 'natural' ? 'HF' : 'HA' }
  return { conventionalBp: p.incomeTaxRateBp }
}

/**
 * The 2777-SD of the payments of `month` (Rcm2777_declaration.declaration of @kledg/law: the
 * payments to natural persons domiciled in France, and the bases of the
 * retenue of non-residents on cadre 7, each base and amount rounded to the
 * euro; due the 15th of the next month, Cgi_1671_c.versement, Cgi_1678_quater.versement). Lines with
 * nothing are left out. Null when nothing was withheld that month: no
 * return. Throws LawNotHeldError when @kledg/law holds no due date or no
 * millésime of the form, or when a non-resident's kind is not in `kinds`.
 */
export function form2777Of(month: string, payments: readonly RecordedPayment[], kinds: BeneficiaryKinds): Form2777 | null {
  const of = payments.filter((p) => monthOf(p.paidOn) === month)
  const withheld = of.filter((p) => withheldCents(p) > 0)
  if (withheld.length === 0) return null
  const firstDay = `${month}-01`
  const due = form2777DueDateOf(month)
  if (!due) throw new LawNotHeldError('le jour de dépôt de la 2777 (CGI, art. 1671 C)', firstDay)
  const residents = of.filter((p) => p.regime === 'pfnl' || p.regime === 'pfnl-dispensed')
  const lawPayments = residents.map((p) => ({
    income: 'dividends' as const,
    paidOn: p.paidOn,
    withholdingBaseCents: p.regime === 'pfnl' ? p.grossCents : 0,
    socialLeviesBaseCents: p.csgCents + p.crdsCents + p.solidarityCents > 0 ? p.grossCents : 0,
  }))
  // The retenue of non-residents: bases by line of cadre 7, the conventional lines by kind and rate
  const nonResident = of.filter((p) => p.regime === 'non-resident')
  const nonResidentCents = nonResident.reduce((s, p) => s + p.incomeTaxCents, 0)
  const bases = new Map<Form2777RateLine, number>()
  const conventional = new Map<string, { naturalPerson: boolean; rateBasisPoints: number; baseCents: number }>()
  for (const p of nonResident) {
    const kind = kinds.get(`${p.distributionId}:${p.beneficiaryId}`)?.kind
    if (!kind) throw new Error(`No beneficiary ${p.beneficiaryId} in distribution ${p.distributionId}`)
    const placed = cadre7Line(p, kind)
    if ('line' in placed) {
      bases.set(placed.line, (bases.get(placed.line) ?? 0) + p.grossCents)
      continue
    }
    const key = `${kind}:${placed.conventionalBp}`
    const entry = conventional.get(key) ?? { naturalPerson: kind === 'natural', rateBasisPoints: placed.conventionalBp, baseCents: 0 }
    entry.baseCents += p.grossCents
    conventional.set(key, entry)
  }
  const more = {
    month: firstDay,
    bases: [...bases].map(([line, baseCents]) => ({ line, baseCents })),
    conventionalWithholdings: [...conventional.values()],
  }
  const chosen = formMillesime(Number(due.dueDate.slice(0, 4)), holds2777, '2777-SD')
  if (!chosen) throw new LawNotHeldError('les lignes de la 2777-SD', due.dueDate)
  const r = Rcm2777_declaration.declaration({
    millesimeIn: millesimeIn(Rcm2777_declaration, chosen.millesime, '2777-SD'),
    moisDeclareIn: date(more.month),
    ligneServieIn: Rcm2777_declaration_types.Declaration2777.Mensuelle(UNIT),
    paiementsIn: lawPayments.map((p, i) => ({
      nature: Rcm2777_declaration_types.NatureDuPaiement.RevenusDistribues(UNIT),
      datePaiement: date(p.paidOn),
      basePrelevement: money(p.withholdingBaseCents, `payments[${i}].withholdingBaseCents`),
      baseContributions: money(p.socialLeviesBaseCents, `payments[${i}].socialLeviesBaseCents`),
    })),
    basesIn: more.bases.map((b, i) => ({ ligne: Rcm2777_declaration_types.LigneATaux[b.line](UNIT), base: money(b.baseCents, `bases[${i}].baseCents`) })),
    cadre5In: [],
    retenuesConventionnellesIn: more.conventionalWithholdings.map((w, i) => ({ personnePhysique: w.naturalPerson, taux: decimal(`${w.rateBasisPoints}/10000`), base: money(w.baseCents, `conventionalWithholdings[${i}].baseCents`) })),
    montantHlIn: money(0),
    montantHjIn: money(0),
    montantJkIn: money(0),
    regularisations5000In: [],
    montantMmIn: money(0),
    montantNpIn: money(0),
    montantNqIn: money(0),
    baseRyIn: money(0),
    baseAbaIn: money(0),
    baseAbbIn: money(0),
    baseAbcIn: money(0),
    baseAbdIn: money(0),
    verseRyIn: money(0),
    verseAbaIn: money(0),
    verseAbbIn: money(0),
    verseAbcIn: money(0),
    verseAbdIn: money(0),
    creditTcIn: money(0),
    demandeIn: Rcm2777_declaration_types.DemandeSurCredit.AucuneDemande(UNIT),
  })
  const form = {
    AB: { baseCents: cents(r.baseAb), amountCents: cents(r.ligneAb) },
    EA: { baseCents: cents(r.baseEa), amountCents: cents(r.ligneEa) },
    QG: { baseCents: cents(r.baseQg), amountCents: cents(r.ligneQg) },
    QI: { baseCents: cents(r.baseQi), amountCents: cents(r.ligneQi) },
    QH: { baseCents: cents(r.baseQh), amountCents: cents(r.ligneQh) },
    AAC: { baseCents: cents(r.baseAac), amountCents: cents(r.ligneAac) },
    AAI: { baseCents: cents(r.baseAai), amountCents: cents(r.ligneAai) },
    HE: { baseCents: cents(r.baseHe), amountCents: cents(r.ligneHe) },
    HF: { baseCents: cents(r.baseHf), amountCents: cents(r.ligneHf) },
    HK: { baseCents: cents(r.baseHk), amountCents: cents(r.ligneHk) },
    HA: { baseCents: cents(r.baseHa), amountCents: cents(r.ligneHa) },
  }
  const labels = form2777LineLabels()
  const line = (code: Form2777LineCode, baseCents: number, amountCents: number, label = labels[code]): Form2777Line => ({ code, label, baseCents, amountCents })
  const percent = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}\u00a0%`
  const lines = [
    ...(['AB', 'EA', 'QG', 'QI', 'QH', 'AAC', 'AAI', 'HE', 'HF', 'HK', 'HA'] as const).map((code) => line(code, form[code].baseCents, form[code].amountCents)),
    ...more.conventionalWithholdings.map((c, i) =>
      line('conventional', Math.round(c.baseCents / 100) * 100, cents(r.retenuesConventionnellesCalculees[i]), `${labels.conventional} (${c.naturalPerson ? 'personne physique' : 'personne morale'}, ${percent(c.rateBasisPoints)})`),
    ),
  ].filter((l) => l.amountCents > 0)
  return {
    month,
    dueDate: due.dueDate,
    millesime: chosen.millesime,
    notice: chosen.notice,
    lines,
    totalCents: cents(r.ligneQr),
    withheld: {
      incomeTaxCents: of.filter((p) => p.regime === 'pfnl').reduce((s, p) => s + p.incomeTaxCents, 0),
      socialCents: residents.reduce((s, p) => s + p.csgCents + p.crdsCents + p.solidarityCents, 0),
      nonResidentCents,
    },
    paymentIds: withheld.map((p) => p.id),
    sources: [...due.sources, ...form2777Sources(chosen.millesime)],
  }
}

/** The months with a 2777 to file, in order. */
export function form2777Months(payments: readonly RecordedPayment[], kinds: BeneficiaryKinds): Form2777[] {
  const months = [...new Set(payments.map((p) => monthOf(p.paidOn)))].sort()
  return months.flatMap((m) => form2777Of(m, payments, kinds) ?? [])
}

export interface IfuBox {
  /** Zone of the IFU (Ifu2561_feuillet.feuillet of @kledg/law). */
  zone: IfuZone
  /** Box of the 2042 it prefills; null for the zones of a non-resident (BN, BP). */
  box: string | null
  label: string
  /** Whole euros, in cents. */
  amountCents: number
}

export interface IfuBeneficiary {
  beneficiaryId: string
  shareholderId: string | null
  name: string
  kind: BeneficiaryKind
  resident: boolean
  grossCents: number
  incomeTaxCents: number
  socialCents: number
  /** Retenue à la source of a non-resident. */
  nonResidentCents: number
  boxes: IfuBox[]
}

export interface Ifu {
  year: number
  /** Last day to file it and give each beneficiary its copy (ifuObligation: 15 February of the next year). */
  dueDate: string
  /** Filed online only; a copy to each beneficiary (ifuObligation). */
  electronicFiling: boolean
  beneficiaryCopy: boolean
  /** Millésime of the form the zones follow, and why it is not the one of the filing year when so. */
  millesime: number | null
  notice: string | null
  beneficiaries: IfuBeneficiary[]
  sources: TextSource[]
}

/**
 * The IFU of the payments of `year`, one record per beneficiary paid in the
 * year (CGI art. 242 ter, 1: identity, amount and what was withheld; due
 * date and copy from ifuObligationOf). The dividends of a company at the IS
 * whose seat is in France and that were regularly decided are eligible to
 * the 40 % abatement (CGI art. 158, 3, 2°, Cgi_158.eligibiliteAbattement);
 * `corporateTax` says the company is at the IS. The zones of a natural
 * person domiciled in France come from Ifu2561_feuillet. Null when nothing was paid
 * in the year, or when @kledg/law holds no rule of the IFU for it.
 */
export function ifuOf(year: number, payments: readonly RecordedPayment[], beneficiaries: ReadonlyMap<string, DividendBeneficiary>, corporateTax: boolean): Ifu | null {
  const ofYear = payments.filter((p) => p.paidOn.startsWith(`${year}-`))
  if (ofYear.length === 0) return null
  const asOf = `${year}-12-31`
  const obligation = ifuObligationOf(year)
  if (!obligation || !obligation.required) return null
  const eligibilitySource = textSource('CGI, art. 158, 3, 2°', Cgi_158, asOf)
  const eligible = eligibilitySource !== null && Cgi_158.eligibiliteAbattement({ dateAppreciationIn: date(asOf), distributricePassibleIsIn: corporateTax, siegeUeOuConventionIn: true, decisionReguliereIn: true, casExcluIn: false }).eligible
  const byBeneficiary = new Map<string, RecordedPayment[]>()
  for (const p of ofYear) byBeneficiary.set(`${p.distributionId}:${p.beneficiaryId}`, [...(byBeneficiary.get(`${p.distributionId}:${p.beneficiaryId}`) ?? []), p])
  // The same associé in two distributions of the year is one beneficiary of the IFU: grouped by shareholder, else by name and kind
  const records = new Map<string, IfuBeneficiary & { payments: RecordedPayment[] }>()
  for (const [key, list] of byBeneficiary) {
    const b = beneficiaries.get(key)
    if (!b) continue
    const identity = b.shareholderId ?? `${b.kind}:${b.name.trim().toLowerCase()}`
    const record = records.get(identity) ?? { beneficiaryId: b.id, shareholderId: b.shareholderId, name: b.name, kind: b.kind, resident: b.resident, grossCents: 0, incomeTaxCents: 0, socialCents: 0, nonResidentCents: 0, boxes: [], payments: [] }
    for (const p of list) {
      record.grossCents += p.grossCents
      record.socialCents += p.csgCents + p.crdsCents + p.solidarityCents
      if (p.regime === 'non-resident') record.nonResidentCents += p.incomeTaxCents
      else record.incomeTaxCents += p.incomeTaxCents
      record.payments.push(p)
    }
    records.set(identity, record)
  }
  const chosen = formMillesime(year + 1, holds2561, '2561')
  const zones = ifuZoneLabels()
  for (const record of records.values()) {
    if (!chosen) continue
    if (!record.resident) {
      // A beneficiary not domiciled in France: the gross in BN and the retenue operated (social levies excluded, 0 when exempted) in BP (the millésime chosen)
      const law = Ifu2561_feuillet.zonesDuNonResident({ millesimeIn: millesimeIn(Ifu2561_feuillet, chosen.millesime, '2561'), paiementsIn: record.payments.map((p, i) => ({ montantBrut: money(p.grossCents, `payments[${i}].grossCents`), retenue: money(p.incomeTaxCents, `payments[${i}].incomeTaxCents`) })) })
      const amounts = { BN: cents(law.bn), BP: cents(law.bp) }
      record.boxes = (['BN', 'BP'] as const).map((zone) => ({ zone, box: zones[zone].box, label: zones[zone].label, amountCents: amounts[zone] })).filter((b) => b.zone === 'BN' || b.amountCents > 0)
      continue
    }
    if (record.kind !== 'natural') continue
    const N = Ifu2561_feuillet_types.NatureDuRevenu
    const L = Ifu2561_feuillet_types.PrelevementsSociaux
    const law = Ifu2561_feuillet.zonesDuBeneficiaire({
      millesimeIn: millesimeIn(Ifu2561_feuillet, chosen.millesime, '2561'),
      paiementsIn: record.payments.map((p, i) => ({
        nature: (eligible ? N.RevenusDistribuesEligibles : N.RevenusDistribuesNonEligibles)(UNIT),
        montantBrut: money(p.grossCents, `payments[${i}].grossCents`),
        prelevement: money(p.regime === 'pfnl' ? p.incomeTaxCents : 0, `payments[${i}].incomeTaxCents`),
        prelevementsSociaux: (p.csgCents + p.crdsCents > 0 ? L.Appliques : p.solidarityCents > 0 ? L.SeulPrelevementDeSolidarite : L.NonAppliques)(UNIT),
      })),
    })
    const amounts: Record<IfuZone, number> = { AY: cents(law.ay), AZ: cents(law.az), AR: cents(law.ar), AD: cents(law.ad), DQ: cents(law.dq), BX: cents(law.bx), BN: 0, BP: 0 }
    record.boxes = (Object.keys(amounts) as IfuZone[]).map((zone) => ({ zone, box: zones[zone].box, label: zones[zone].label, amountCents: amounts[zone] })).filter((b) => b.amountCents > 0)
  }
  const formSources = chosen ? form2561Sources(chosen.millesime) : []
  return {
    year,
    dueDate: obligation.deadline,
    electronicFiling: obligation.electronicFiling,
    beneficiaryCopy: obligation.beneficiaryCopy,
    millesime: chosen?.millesime ?? null,
    notice: chosen?.notice ?? null,
    beneficiaries: [...records.values()].map((record): IfuBeneficiary => ({ beneficiaryId: record.beneficiaryId, shareholderId: record.shareholderId, name: record.name, kind: record.kind, resident: record.resident, grossCents: record.grossCents, incomeTaxCents: record.incomeTaxCents, socialCents: record.socialCents, nonResidentCents: record.nonResidentCents, boxes: record.boxes })).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    sources: [...obligation.sources, ...formSources, ...(eligibilitySource ? [eligibilitySource] : [])],
  }
}

/** The 2777 and IFU deadlines, for the calendar: due dates from @kledg/law (Cgi_1671_c.versement, ifuObligationOf); null when no rule is held. */
export function form2777DueDateOf(month: string): { dueDate: string; sources: TextSource[] } | null {
  const asOf = `${month}-01`
  if (!textInForce(Cgi_1671_c, asOf)) return null
  const law = Cgi_1671_c.versement({ dateAppreciationIn: date(asOf) })
  return law.applicable ? { dueDate: isoDate(law.dateLimite), sources: textSources(asOf, [['CGI, art. 1671 C', Cgi_1671_c]]) } : null
}

export function ifuDueDateOf(year: number): { dueDate: string; sources: TextSource[] } | null {
  const law = ifuObligationOf(year)
  return law ? { dueDate: law.deadline, sources: law.sources } : null
}

/** Last day to pay the dividends voted on the accounts of an exercice closed on `closing` (C. com. L232-13, Ccom_l232_13.miseEnPaiementDividendes); null before the first version held. */
export function paymentDeadlineOf(closing: string): { deadline: string; sources: TextSource[] } | null {
  const source = textSource('Code de commerce, art. L232-13, al. 2', Ccom_l232_13, closing)
  if (!source) return null
  return { deadline: isoDate(Ccom_l232_13.miseEnPaiementDividendes({ dateAppreciationIn: date(closing) }).dateLimite), sources: [source] }
}

/** What is left to pay to each beneficiary of a distribution: gross voted less gross paid. */
export function remainingByBeneficiary(beneficiaries: readonly DividendBeneficiary[], payments: readonly Pick<RecordedPayment, 'beneficiaryId' | 'grossCents'>[]): Map<string, number> {
  const paid = new Map<string, number>()
  for (const p of payments) paid.set(p.beneficiaryId, (paid.get(p.beneficiaryId) ?? 0) + p.grossCents)
  return new Map(beneficiaries.map((b) => [b.id, b.grossCents - (paid.get(b.id) ?? 0)]))
}
