/**
 * Acomptes of the impôt sur les sociétés (relevés 2571-SD) of the fiscal
 * year that follows a worksheet, and the balance (relevé de solde 2572-SD)
 * of the worksheet's own year. Pure.
 *
 * Rules (CGI art. 1668; CGI, annexe III, art. 359; BOI-IS-DECLA-20-10):
 * - each acompte is a quarter of the IS of the reference profit, the profit
 *   of the last exercice whose return was due, "rapporté à une période de
 *   douze mois", taxed at the rates of art. 219, I (15 % up to 42 500 €
 *   when the company had the reduced rate, 25 % above), rounded to the
 *   euro (§ 60 and 110). The profit brought to twelve months is rounded to
 *   the euro before the rates, as art. 219, I does for any taxable profit
 *   ("le bénéfice imposable est arrondi à l'euro le plus proche");
 * - the relevé 2571-SD computes the acompte line by line, each rounded to
 *   the euro (notice n° 2571-NOT-SD): A01, the profit at the normal rate
 *   x 6,25 %; A02, the profit at the reduced rate x 3,75 %; A04 their sum.
 *   The amount scheduled is that sum, the one the user types: it may differ
 *   by 1 € from a quarter of the annual tax;
 * - contribution sociale (CGI art. 1668 D; line B03 of the 2571-SD): four
 *   versements anticipés of 0,825 % (a quarter of 3,3 %) of the reference
 *   IS above the allowance of 763 000 €; none when the company is exempt
 *   from the contribution or when it does not exceed 3 000 € (notice);
 * - contribution sur les revenus locatifs (line B01): 2,5 % of the rents
 *   subject to it received during the exercice before, no acompte at 100 €
 *   or less, one single acompte paid with the last acompte of IS (notice
 *   n° 2571-NOT-SD, line B01). Kledg does not know which rents are subject:
 *   the user types them on the worksheet (manual line "rental-income");
 * - credits set off on a relevé (lines A07 to A16; A17 their total, each
 *   rounded to the euro; A18 = A06 - A17, not below zero): typed by the
 *   user line by line. Kledg sets them off on the acomptes in the order of
 *   their dates, what an acompte cannot absorb going to the next one; line
 *   A16 (the excess of the exercice before, box 13 of its relevé de solde)
 *   "ne concerne que le 1er acompte" (form 2571-SD): it is set off on the
 *   first acompte before the other lines, and what that acompte cannot
 *   absorb of it is not carried further;
 * - last acompte of a company whose chiffre d'affaires of the last
 *   exercice closed, brought to twelve months, is of 250 M€ or more (CGI
 *   art. 1668, 1, a and b): at least 95 % (98 % above 1 Md€) of the IS
 *   estimated for the exercice less the acomptes paid (lastAcompteFloor of
 *   rules.ts); the schedule flags it, the estimate is the company's;
 * - no acompte for an organism of art. 206, 1 bis with a chiffre
 *   d'affaires under 84 000 € or a body taxed at the rate of art. 219 bis
 *   (art. 1668, 1), and a company may stop paying once the acomptes paid
 *   reach the IS it expects for the exercice (4 bis);
 * - the first acompte falls before the return of the last exercice is due:
 *   it is computed on the exercice before (§ 120 to 130) and regularised
 *   with the second, which brings the first two to half of the IS of the
 *   last exercice. A new company (the year after its first exercice) does
 *   not pay that first acompte and regularises on the second
 *   (BOI-IS-DECLA-20-30);
 * - no acompte when the IS of the reference profit does not exceed 3 000 €,
 *   judged at each due date (§ 360 and 370);
 * - an exercice pays as many acomptes as it holds quarterly dates (the
 *   dates come from the deadline calendar, lib/deadlines/engine.ts).
 * - each acompte gets its own relevé (`releve` of a scheduled acompte):
 *   the lines A01 to A06 on the bases of its reference (the exercice before
 *   for a first acompte computed on it), A05 the regularisation on the
 *   second, A17 and A18 the credits set off, B03 to B05 the versement of
 *   the contribution sociale on the same reference as the IS line (the
 *   first on the exercice before, regularised on the second by B04), B01
 *   on the last acompte, and the total to pay (A18 + B05 + B01, page 1 of
 *   the 2571-SD), all from `releveDAcompte` of the 2571 modules.
 * - contribution exceptionnelle of large companies (loi n° 2025-127, art.
 *   48, VIII; `exceptionalContributionPayment`): an advance payment of 98 %
 *   of the contribution estimated, with the last acompte of the exercice
 *   concerned, the balance with the IS balance. Kledg takes the contribution
 *   its worksheet computes as the estimate and records no payment of it.
 * Not covered: the estimate of the IS of the exercice in progress (it is
 * the company's), patent income (A03), the contribution of shipping
 * companies (B10 and B11) and the SIIC lines (C). Lines B07, B08 and B09
 * (empty: Kledg holds no tonnage tax) of the contribution exceptionnelle
 * are given for the last acompte of the exercice concerned
 * (`exceptionalReleveLines`).
 * __tests__/law-rules.test.ts and __tests__/compute.test.ts check these
 * rules against @kledg/law (Cgian3_359.acompte, releveDAcompte,
 * Cgi_1668_d.versementsAnticipes, Cgi_1668.dernierAcompte, Cgi_1668.dispenseAcomptes).
 */

import * as Acompte2571_releve from '@kledg/law/Acompte2571_releve'
import * as Acompte2571_releve_types from '@kledg/law/Acompte2571_releve_types'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import * as Cgi_1668 from '@kledg/law/Cgi_1668'
import * as Cgi_1668_d from '@kledg/law/Cgi_1668_d'
import * as Cgi_1681_septies from '@kledg/law/Cgi_1681_septies'
import * as Cgi_1731 from '@kledg/law/Cgi_1731'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_235_ter_zc from '@kledg/law/Cgi_235_ter_zc'
import * as Cgian3_359 from '@kledg/law/Cgian3_359'
import * as Cgian3_366_l from '@kledg/law/Cgian3_366_l'
import * as Loi_2025_127_48 from '@kledg/law/Loi_2025_127_48'
import { UNIT, absent, cents, date, integer, isoDate, money, percentOf, present, textInForce } from '@kledg/law/valeurs'
import { formatEuros } from '@/lib/utils/law-format'
import { addIsoDays } from '@/lib/utils/date'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { corporateTaxAsFiled, dureeOf, largeCompanyTurnoverCents, lastAcompteFloor, roundTaxToEuro, roundToEuro, type FiscalYearDuration } from './rules'
import { heldScope, LawNotHeldError } from '@/lib/law/held'


/** The millésime of the relevé 2571-SD of the year of `asOf`, else the nearest one held (lib/forms/millesime.ts). */
function releve2571Module(asOf: string): { millesime: number; requestedMillesime: number } {
  const held = nearestHeldMillesime(Number(asOf.slice(0, 4)), (millesime) => holdsMillesime(Acompte2571_releve, millesime))
  if (!held) throw new LawNotHeldError('le relevé d’acompte 2571-SD', asOf)
  return held
}

/** What Kledg puts on a relevé 2571-SD, in cents; a line not given is zero, boxes 04 and 09 are left blank without their estimate. */
interface Releve2571Input {
  normalRateProfitCents?: number
  reducedRateProfitCents?: number
  firstInstalmentAdjustmentCents?: number
  creditsCents?: number[]
  rentalIncomeCents?: number
  socialContributionReferenceTaxCents?: number
  socialContributionAdjustmentCents?: number
  exceptionalContributionCents?: number
  estimatedCorporateTaxCents?: number
  isInstalmentsAlreadyPaidCents?: number
}

/** The relevé 2571-SD of the year of `asOf` (`releveDAcompte` and `casesDuReleve` of its module), each amount in cents (a whole euro). */
function releve2571(asOf: string, input: Releve2571Input) {
  const { millesime, requestedMillesime } = releve2571Module(asOf)
  const m = (v: number | undefined, name: string) => money(v ?? 0, name)
  const args = {
    beneficeTauxNormalIn: m(input.normalRateProfitCents, 'normalRateProfitCents'),
    beneficeTauxReduitIn: m(input.reducedRateProfitCents, 'reducedRateProfitCents'),
    resultatBrevetsIn: money(0),
    regularisationPremierAcompteIn: m(input.firstInstalmentAdjustmentCents, 'firstInstalmentAdjustmentCents'),
    imputationsIn: (input.creditsCents ?? []).map((c) => money(c, 'creditsCents')),
    recettesRevenusLocatifsIn: m(input.rentalIncomeCents, 'rentalIncomeCents'),
    impotDeReferenceContributionSocialeIn: m(input.socialContributionReferenceTaxCents, 'socialContributionReferenceTaxCents'),
    regularisationContributionSocialeIn: m(input.socialContributionAdjustmentCents, 'socialContributionAdjustmentCents'),
    contributionExceptionnelleEstimeeIn: m(input.exceptionalContributionCents, 'exceptionalContributionCents'),
    assietteTransportMaritimeIn: money(0),
    plusValueSiicIn: money(0),
  }
  const year = millesimeIn(Acompte2571_releve, millesime, '2571-SD')
  const r = Acompte2571_releve.releveDAcompte({ millesimeIn: year, ...args })
  const c = Acompte2571_releve.casesDuReleve({
    millesimeIn: year,
    ...args,
    impotSurLesSocietesEstimeIn: input.estimatedCorporateTaxCents === undefined ? absent : present(money(input.estimatedCorporateTaxCents, 'estimatedCorporateTaxCents')),
    acomptesDIsDejaVersesIn: m(input.isInstalmentsAlreadyPaidCents, 'isInstalmentsAlreadyPaidCents'),
    contributionSocialeEstimeeIn: absent,
    acomptesDeContributionSocialeDejaVersesIn: money(0),
  })
  return {
    millesime,
    requestedMillesime,
    a01: cents(r.a01), a02: cents(r.a02), a04: cents(r.a04), a06: cents(r.a06), a17: cents(r.a17), a18: cents(r.a18),
    b01: cents(r.b01), b02: cents(r.b02), b03: cents(r.b03), b05: cents(r.b05), b08: cents(r.b08),
    box04: c.case04, box35: cents(c.ligne35),
  }
}

/**
 * Whether the IS paid on `asOf` (acomptes and solde) is paid by télérèglement (CGI art. 1681 septies, 4,
 * `electronicPaymentRequired`); null when @kledg/law holds no rule for that day.
 */
export function paidOnline(asOf: string): boolean | null {
  if (textInForce(Cgi_1681_septies, asOf) === null) return null
  return Cgi_1681_septies.telereglement({ dateAppreciationIn: date(asOf), impositionIn: Cgi_1681_septies.Imposition.ImpotSurLesSocietes(UNIT), contribuable1649QuaterBQuaterIn: false }).obligatoire
}

/** What an exercice says for the acomptes it is the reference of. */
export interface AcompteReference {
  /** "exercice 2026". */
  label: string
  /** Taxable profit after deficits, for the year (not annualized). */
  profitCents: number
  duration: FiscalYearDuration
  reducedRate: boolean
  /** Figures of a filed return (true) or of the worksheet (false). */
  filed: boolean
}

/** The figures of a filed return an acompte rests on (profit after deficits, duration, rate). */
export type FiledReference = Pick<AcompteReference, 'profitCents' | 'duration' | 'reducedRate'>

/**
 * The reference profit brought to twelve months (CGI ann. III, art. 359, 1,
 * `corporateTaxInstalment`), rounded to the euro and split between the two
 * rates of `asOf` as the reference exercice had them (art. 219, I,
 * `corporateTax` on twelve months).
 */
function referenceBases(reference: FiledReference, asOf: string) {
  const annual = instalmentOf(reference, asOf).profitTwelveMonthsCents
  return corporateTaxAsFiled(asOf, annual, reference.reducedRate, { months: 12, days: 365 })
}

/** The acompte of a reference on its due day `asOf` (CGI art. 1668, 1; BOI-IS-DECLA-20-10 § 60, 360 and 370), `corporateTaxInstalment`: the IS of the reference profit brought to twelve months, none when it does not exceed 3 000 €. */
function instalmentOf(reference: FiledReference, asOf: string) {
  const what = 'les acomptes d’impôt sur les sociétés (CGI, art. 1668)'
  heldScope(Cgi_219, what, asOf)
  heldScope(Cgian3_359, what, asOf)
  const r = Cgian3_359.acompte({ dateAppreciationIn: date(asOf), beneficeReferenceIn: money(Math.max(reference.profitCents, 0)), dureeExerciceIn: dureeOf(reference.duration), tauxReduitIn: reference.reducedRate })
  return { profitTwelveMonthsCents: cents(r.beneficeDouzeMois), referenceTaxCents: cents(r.impotReference), exempt: r.dispense }
}

/** IS of a reference profit brought to twelve months (BOI-IS-DECLA-20-10 § 60). */
export function referenceTax(reference: FiledReference, asOf: string): number {
  return instalmentOf(reference, asOf).referenceTaxCents
}

/** The lines of the relevé 2571-SD an acompte is computed on. */
// LABELS: the names of lines A01, A02 and A04 of the relevé 2571-SD (aide au calcul)
export const ACOMPTE_LINES = { a01: 'A01', a02: 'A02', a04: 'A04' } as const

/** Lines A01, A02 and A04 of the aide au calcul of the relevé 2571-SD: each base and each amount in whole euros. */
export interface AcompteFormLines {
  normalBaseCents: number
  reducedBaseCents: number
  /** A01: the profit at the normal rate x 6,25 %. */
  a01Cents: number
  /** A02: the profit at the reduced rate x 3,75 %. */
  a02Cents: number
  /** A04: A01 + A02 (Kledg has no line A03, patent income). */
  a04Cents: number
}

/** Lines A01, A02 and A04 of the relevé of `asOf` (`releveDAcompte` of the 2571 modules of @kledg/law: 6,25 % and 3,75 % of the bases). */
export function acompteFormLines(reference: FiledReference, asOf: string): AcompteFormLines {
  const bases = referenceBases(reference, asOf)
  const form = releve2571(asOf, { normalRateProfitCents: bases.normalBaseCents, reducedRateProfitCents: bases.reducedBaseCents })
  return { normalBaseCents: bases.normalBaseCents, reducedBaseCents: bases.reducedBaseCents, a01Cents: form.a01, a02Cents: form.a02, a04Cents: form.a04 }
}

/**
 * The relevé 2571-SD of one acompte: the reference its bases rest on (null
 * when no IS acompte is due on it: dispensed or unknown), line A05 (the
 * regularisation of the first acompte, an excess of it taken off the next
 * ones), the base of the contribution sociale (B03) and its regularisation
 * (B04), the rents of line B01 (last acompte only).
 */
interface AcompteReleve {
  reference: FiledReference | null
  asOf: string
  adjustmentCents: number
  socialBaseCents?: number
  socialAdjustmentCents?: number
  rentalIncomeCents?: number
}

/** The lines of the relevé 2571-SD of one acompte, in cents (each a whole euro), from `releveDAcompte` of the 2571 modules. */
export interface AcompteReleveLines {
  /** The millésime of the relevé filled: the year of the acompte (`requestedMillesime`), else the nearest one @kledg/law holds. */
  millesime: number
  requestedMillesime: number
  normalBaseCents: number
  reducedBaseCents: number
  a01Cents: number
  a02Cents: number
  a04Cents: number
  /** A05: the regularisation of the first acompte, signed. */
  a05Cents: number
  /** A06: A04 + A05, not below zero. */
  a06Cents: number
  /** A17: credits set off (A07 to A16). */
  a17Cents: number
  /** A18: A06 - A17, not below zero. */
  a18Cents: number
  /** B01: contribution sur les revenus locatifs payable (nothing at 100 € or less). */
  b01Cents: number
  /** B03: versement of the contribution sociale; B04 its regularisation; B05 what is due. */
  b03Cents: number
  b04Cents: number
  b05Cents: number
  /** Total to pay with the relevé: A18 + B05 + B01. */
  totalCents: number
}

/** The relevé of an acompte line by line (`releveDAcompte` of the 2571 modules), the credits `creditsCents` set off. */
function releveLines(releve: AcompteReleve, creditsCents: number[] = []): AcompteReleveLines {
  const bases = releve.reference ? referenceBases(releve.reference, releve.asOf) : { normalBaseCents: 0, reducedBaseCents: 0 }
  const adjustment = releve.reference ? releve.adjustmentCents : 0
  const form = releve2571(releve.asOf, {
    normalRateProfitCents: bases.normalBaseCents,
    reducedRateProfitCents: bases.reducedBaseCents,
    firstInstalmentAdjustmentCents: adjustment,
    creditsCents: releve.reference ? creditsCents : [],
    socialContributionReferenceTaxCents: roundToEuro(Math.max(releve.socialBaseCents ?? 0, 0), releve.asOf),
    socialContributionAdjustmentCents: releve.socialAdjustmentCents ?? 0,
    rentalIncomeCents: roundToEuro(Math.max(releve.rentalIncomeCents ?? 0, 0), releve.asOf),
  })
  const b04Cents = form.b05 - form.b03
  return {
    millesime: form.millesime,
    requestedMillesime: form.requestedMillesime,
    normalBaseCents: bases.normalBaseCents,
    reducedBaseCents: bases.reducedBaseCents,
    a01Cents: form.a01,
    a02Cents: form.a02,
    a04Cents: form.a04,
    a05Cents: adjustment === 0 ? 0 : Math.sign(adjustment) * roundToEuro(Math.abs(adjustment), releve.asOf),
    a06Cents: form.a06,
    a17Cents: form.a17,
    a18Cents: form.a18,
    b01Cents: form.b02,
    b03Cents: form.b03,
    b04Cents,
    b05Cents: form.b05,
    totalCents: form.a18 + form.b05 + form.b02,
  }
}

/** Lines A06 (acompte due, A04 ± A05, not below zero) and A18 (to pay, A06 - A17, not below zero) of a relevé, in cents (`releveDAcompte` of the 2571 modules). */
function releveDue(releve: AcompteReleve, creditsCents: number[] = []): { a06Cents: number; a18Cents: number } {
  const lines = releveLines({ ...releve, socialBaseCents: 0, socialAdjustmentCents: 0, rentalIncomeCents: 0 }, creditsCents)
  return { a06Cents: lines.a06Cents, a18Cents: lines.a18Cents }
}

/** The rates the notice of the relevé 2571-SD of the year of `asOf` gives for its lines (the nearest millésime held otherwise), from `releveDAcompte` (its taux). */
export function releve2571Rates(asOf: string) {
  const { millesime, requestedMillesime } = releve2571Module(asOf)
  const zero = money(0)
  const r = Acompte2571_releve.releveDAcompte({
    millesimeIn: millesimeIn(Acompte2571_releve, millesime, '2571-SD'),
    beneficeTauxNormalIn: zero, beneficeTauxReduitIn: zero, resultatBrevetsIn: zero, regularisationPremierAcompteIn: zero, imputationsIn: [],
    recettesRevenusLocatifsIn: zero, impotDeReferenceContributionSocialeIn: zero, regularisationContributionSocialeIn: zero,
    contributionExceptionnelleEstimeeIn: zero, assietteTransportMaritimeIn: zero, plusValueSiicIn: zero,
  })
  return {
    millesime,
    requestedMillesime,
    normalRatePercent: percentOf(r.tauxA01),
    reducedRatePercent: percentOf(r.tauxA02),
    rentalRatePercent: percentOf(r.tauxB01),
    rentalExemptUpToCents: cents(r.dispenseB01),
    socialContributionRatePercent: percentOf(r.tauxB03),
  }
}

/** Rates of lines A01 and A02 of the relevé of `asOf` (6,25 % and 3,75 %) and of one versement of the contribution sociale (B03, 0,825 %), in percent, from `releveDAcompte` (its taux). */
export function acompteFormRates(asOf: string): { a01Percent: number; a02Percent: number; b03Percent: number } {
  const rates = releve2571Rates(asOf)
  return { a01Percent: rates.normalRatePercent, a02Percent: rates.reducedRatePercent, b03Percent: rates.socialContributionRatePercent }
}

/** Versements anticipés of the contribution sociale on a reference exercice (CGI art. 1668 D; 2571-SD line B03). */
export interface SocialContributionAcompte {
  /** Reference IS above the allowance of 763 000 €. */
  baseCents: number
  /** 3,3 % of the base: the four versements together. */
  annualCents: number
  /** One versement: 0,825 % of the base, rounded to the euro. */
  instalmentCents: number
  /** Nothing to pay: the company is exempt from the contribution, or it does not exceed 3 000 €. */
  exempt: boolean
}

/**
 * The versements of `asOf` (`socialContributionInstalments`, and
 * `socialContributionAdvancePayment` for one versement and its dispense
 * when the contribution on the reference IS does not exceed 3 000 €, CGI
 * ann. III art. 366 L; line B03 of `releveDAcompte` of the 2571 modules): the allowance of
 * 763 000 € per twelve months is that of `socialContribution`. The
 * reference IS is already brought to twelve months.
 */
export function socialContributionAcompte(asOf: string, referenceTaxCents: number, contributionExempt: boolean): SocialContributionAcompte {
  const allowance = heldScope(Cgi_235_ter_zc, 'la contribution sociale sur l’impôt sur les sociétés (CGI, art. 235 ter ZC)', asOf, () =>
    Cgi_235_ter_zc.contributionSociale({ dateAppreciationIn: date(asOf), impotSurLesSocietesIn: money(0), chiffreAffairesIn: money(0), dureeExerciceIn: Cgi_219.DureeExercice.MoisEntiers(integer(12)), capitalEntierementLibereIn: false, detentionPersonnesPhysiquesIn: false }).abattement,
  )
  const referenceCents = contributionExempt ? 0 : Math.max(referenceTaxCents, 0)
  heldScope(Cgi_1668_d, 'les versements anticipés de la contribution sociale (CGI, art. 1668 D)', asOf)
  const rule = Cgi_1668_d.versementsAnticipes({ dateAppreciationIn: date(asOf), impotSocietesPrecedentIn: money(referenceCents), abattementIn: allowance, versementsDejaPayesIn: money(0), contributionPrevueIn: money(0) })
  heldScope(Cgian3_366_l, 'la dispense des versements anticipés de la contribution sociale (CGI, ann. III, art. 366 L)', asOf)
  const payment = Cgian3_366_l.versementAnticipe({ dateAppreciationIn: date(asOf), impotDeReferenceIn: money(referenceCents), dureeExerciceEnMoisIn: integer(12), abattementIn: allowance })
  const baseCents = cents(rule.base)
  const annualCents = cents(rule.montantDesVersements)
  const exempt = contributionExempt || payment.dispense
  return { baseCents, annualCents, instalmentCents: exempt ? 0 : releve2571(asOf, { socialContributionReferenceTaxCents: roundToEuro(baseCents, asOf) }).b03, exempt }
}

/** Acompte of the contribution sur les revenus locatifs (2571-SD line B01, `releveDAcompte` of the 2571 modules): 2,5 % of the rents subject to it, nothing at 100 € or less. */
export function rentalContributionAcompte(asOf: string, rentsCents: number): { grossCents: number; payableCents: number } {
  const form = releve2571(asOf, { rentalIncomeCents: roundToEuro(Math.max(rentsCents, 0), asOf) })
  return { grossCents: form.b01, payableCents: form.b02 }
}

export interface AcompteDue {
  number: number
  /** Due day after the postponement of a weekend or holiday. */
  date: string
  legalDate: string
  /** Id of the deadline in the calendar (lib/deadlines). */
  deadlineId: string
}

/** A credit set off on a relevé d'acompte, by its line of the 2571-SD (A07 to A16). */
export interface AcompteCredit {
  line: string
  cents: number
}

export interface ScheduledAcompte extends AcompteDue {
  /** The acompte due (line A06). Null when the reference is unknown (the previous return not recorded). */
  amountCents: number | null
  /** Credits set off on this relevé (line A17), by line. */
  credits: AcompteCredit[]
  creditsCents: number
  /** What is paid (line A18: A06 - A17, not below zero); null when the amount is not known. */
  payableCents: number | null
  reference: 'current' | 'previous' | 'none'
  exempt: boolean
  note: string
  /** The relevé 2571-SD of this acompte line by line; null when its amount is not known. */
  releve: AcompteReleveLines | null
}

export interface AcompteSchedule {
  /** IS of the worksheet's year brought to twelve months: the reference of the acomptes. */
  referenceTaxCents: number
  /** The worksheet's IS does not exceed 3 000 €: no acompte on it. */
  exempt: boolean
  items: ScheduledAcompte[]
  /** Sum of the known amounts. */
  totalCents: number
  /** Lines of the relevé 2571-SD on the worksheet's year (a regular acompte is its line A04). */
  form: AcompteFormLines
  /** Versements anticipés of the contribution sociale, due with each acompte (CGI art. 1668 D). */
  socialContribution: SocialContributionAcompte
  /** Large company (chiffre d'affaires of 250 M€ or more): the floor of the last acompte, in percent of the IS estimated for the exercice; null below. */
  lastAcompteFloorPercent: 95 | 98 | null
  /** Acompte of the contribution sur les revenus locatifs (line B01), paid with the last acompte; null when no rent is typed. */
  rentalContribution: { rentsCents: number; grossCents: number; payableCents: number; number: number | null } | null
  /** Part of the credits typed that no acompte could absorb. */
  creditsLeftCents: number
  /** The acomptes are paid by télérèglement (CGI art. 1681 septies, 4, `paidOnline`) on the first due day; null when the law holds no rule for it. */
  paidOnline: boolean | null
}

export interface ScheduleInput {
  dues: AcompteDue[]
  /** Closing day of the worksheet's year: the day the rules are read at when no acompte falls. */
  asOf: string
  /** The worksheet's year. */
  current: AcompteReference
  /** The year before it: a reference, 'none' when there is no such exercice, null when it is not known. */
  previous: AcompteReference | 'none' | null
  /** The first due date falls before the return of the worksheet's year is due. */
  firstOnPrevious: boolean
  /** The worksheet's year is exempt from the contribution sociale (CGI art. 235 ter ZC); absent: taken as not exempt. */
  socialContributionExempt?: boolean
  /** Chiffre d'affaires of the worksheet's year brought to twelve months (the last exercice closed when the acomptes fall). */
  turnoverTwelveMonthsCents?: number
  /** Rents of the worksheet's year subject to the contribution sur les revenus locatifs; null or absent: none typed. */
  rentalIncomeCents?: number | null
  /** Credits to set off on the acomptes (2571-SD lines A07 to A16). */
  credits?: AcompteCredit[]
}

/** A credit or surplus a relevé 2571-SD sets off (lines A07 to A16). */
export type InstalmentCredit =
  | 'cice' | 'carryBack' | 'corsicaInvestment' | 'research' | 'patronage' | 'overseas'
  | 'collaborativeResearch' | 'intermediateHousing' | 'zeroRateMobilityLoan' | 'previousYearSurplus'

/** Each credit as the `Imputation` of the relevé 2571-SD. */
const IMPUTATIONS = {
  cice: 'CreditDImpotCompetitiviteEmploi',
  carryBack: 'ReportEnArriereDeDeficit',
  corsicaInvestment: 'CreditDImpotInvestissementCorse',
  research: 'CreditDImpotRecherche',
  patronage: 'ReductionDImpotMecenat',
  overseas: 'ReductionDImpotOutreMer',
  collaborativeResearch: 'CreditDImpotRechercheCollaborative',
  intermediateHousing: 'CreanceLogementLocatifIntermediaire',
  zeroRateMobilityLoan: 'ReductionDImpotPretATauxZeroMobilite',
  previousYearSurplus: 'ExcedentDuPrecedentExercice',
} as const satisfies Record<InstalmentCredit, keyof typeof Acompte2571_releve_types.Imputation>

/**
 * The lines of the relevé 2571-SD of the year of `asOf` (the nearest
 * millésime held otherwise) on which a credit is set off, with whether the notice
 * allows it on the first acompte only (`ligneDImputation`).
 */
export function instalmentCreditLines(asOf: string): Array<{ credit: InstalmentCredit; line: string; code: number; firstInstalmentOnly: boolean }> {
  const year = millesimeIn(Acompte2571_releve, releve2571Module(asOf).millesime, '2571-SD')
  return (Object.keys(IMPUTATIONS) as InstalmentCredit[]).map((credit) => {
    const r = Acompte2571_releve.ligneDImputation({ millesimeIn: year, imputationIn: Acompte2571_releve_types.Imputation[IMPUTATIONS[credit]](UNIT) })
    return { credit, line: r.ligne.tag.replace(/^Ligne/, ''), code: Number(r.code), firstInstalmentOnly: r.premierAcompteSeulement }
  })
}

/**
 * Sets the credits off on the acomptes in the order of their dates (lines
 * A07 to A16 of each relevé), each credit rounded to the euro; A18 is what
 * stays to pay (`releveDAcompte` of the 2571 modules: A17 their total, A18 = A06 - A17). An
 * acompte whose amount is not known absorbs nothing. Which credit goes on
 * which acompte, within its amount, is Kledg's order.
 */
function setOffCredits(items: Array<Omit<ScheduledAcompte, 'credits' | 'creditsCents' | 'payableCents' | 'releve'>>, releves: ReadonlyArray<AcompteReleve | null>, credits: readonly AcompteCredit[], asOf: string): { items: ScheduledAcompte[]; leftCents: number } {
  const left = credits.map((credit) => ({ line: credit.line, cents: roundTaxToEuro(Math.max(credit.cents, 0), asOf) })).filter((credit) => credit.cents > 0)
  // The lines the notice allows on the first acompte only (A16, the excess of the exercice before)
  const firstOnly = new Set(instalmentCreditLines(asOf).filter((l) => l.firstInstalmentOnly).map((l) => l.line))
  const out = items.map((item, index) => {
    if (item.amountCents === null) return { ...item, credits: [], creditsCents: 0, payableCents: null, releve: null }
    let room = item.amountCents
    const used: AcompteCredit[] = []
    // A line for the first acompte only is set off there before the other lines.
    const order = index === 0 ? [...left.filter((c) => firstOnly.has(c.line)), ...left.filter((c) => !firstOnly.has(c.line))] : left
    for (const credit of order) {
      if (firstOnly.has(credit.line) && index > 0) continue
      const part = Math.min(credit.cents, room)
      if (part <= 0) continue
      used.push({ line: credit.line, cents: part })
      credit.cents -= part
      room -= part
    }
    const creditsCents = used.reduce((s, credit) => s + credit.cents, 0)
    const releve = releves[index]
    const lines = releve ? releveLines(releve, used.map((credit) => credit.cents)) : null
    const payableCents = lines?.a18Cents ?? item.amountCents - creditsCents
    return { ...item, credits: used, creditsCents, payableCents, releve: lines }
  })
  return { items: out, leftCents: left.reduce((s, credit) => s + credit.cents, 0) }
}

/**
 * The regularisation of a first acompte computed on the exercice before last, on the acompte of `rank` due on `asOf`
 * (@kledg/law Cgian3_359.regularisationPremierAcompte, CGI ann. III art. 359, 1, third paragraph): `regularInstalmentCents` is the
 * acompte of the new reference (A04), `firstPaidCents` the first acompte paid.
 */
export function regularisationOn(asOf: string, regularInstalmentCents: number, firstPaidCents: number, rank: number) {
  if (!Number.isSafeInteger(rank) || rank <= 0) throw new RangeError(`rank must be a positive whole number, got ${rank}`)
  heldScope(Cgian3_359, 'la régularisation du premier acompte d’impôt sur les sociétés', asOf)
  const r = Cgian3_359.regularisationPremierAcompte({ dateAppreciationIn: date(asOf), acompteRegulierIn: money(regularInstalmentCents), premierAcompteVerseIn: money(firstPaidCents), rangIn: integer(rank) })
  return { regularisationCents: cents(r.regularisation), rankAdjustmentCents: cents(r.partDuRang), dueCents: cents(r.acompteDu), excessLeftCents: cents(r.excedentRestant) }
}

/**
 * Whether the first acompte due on `firstDueDate` rests on the exercice before the one closed on `lastClosing`, and is
 * then regularised with the second (@kledg/law Cgian3_359.exerciceDeReference, CGI ann. III art. 359, 1): the return of
 * that exercice (due on `lastReturnDue`) is not yet due on that day. False when no acompte falls.
 */
export function firstAcompteOnPrevious(firstDueDate: string | null, lastClosing: string, lastReturnDue: string): boolean {
  if (firstDueDate === null) return false
  heldScope(Cgian3_359, 'la règle de l’article 359 de l’annexe III au CGI', firstDueDate)
  return Cgian3_359.exerciceDeReference({ dateAppreciationIn: date(firstDueDate), clotureDernierExerciceIn: date(lastClosing), dateLimiteDeclarationIn: date(lastReturnDue) }).regulariseALAcompteSuivant
}

export function scheduleAcomptes(input: ScheduleInput): AcompteSchedule {
  // The rules of the first due day (the closing day of the worksheet's year when none falls)
  const at = input.dues[0]?.legalDate ?? input.asOf
  const current = instalmentOf(input.current, at)
  const referenceTaxCents = current.referenceTaxCents
  const exempt = current.exempt
  const form = acompteFormLines(input.current, at)
  // The amount of the 2571-SD: A01 + A02, each rounded to the euro.
  const quarter = exempt ? 0 : form.a04Cents
  const exemptNote = `Impôt de référence de ${formatEuros(referenceTaxCents)} : dispensé d’acompte (CGI, art. 1668, 1).`
  const contributionExempt = input.socialContributionExempt ?? false
  const socialContribution = socialContributionAcompte(at, referenceTaxCents, contributionExempt)
  const floorPercent = lastAcompteFloor(at, input.turnoverTwelveMonthsCents ?? 0, 0, 0).percent
  const lastAcompteFloorPercent = floorPercent === 0 ? null : floorPercent
  const items: Array<Omit<ScheduledAcompte, 'credits' | 'creditsCents' | 'payableCents' | 'releve'>> = []
  // The relevé of each acompte (null when its amount is not known)
  const releves: Array<AcompteReleve | null> = []
  const push = (item: (typeof items)[number], releve: AcompteReleve | null) => {
    items.push(item)
    releves.push(releve)
  }
  let firstPaid: number | null = null
  // The versement of the contribution sociale of the first acompte, on its own reference (CGI art. 1668 D; B04 regularises it)
  let firstSocialCents: number | null = null
  const regularise = input.firstOnPrevious && input.dues.length > 1
  const regular = (asOf: string, adjustmentCents: number, socialAdjustmentCents = 0): AcompteReleve => ({
    reference: exempt ? null : input.current,
    asOf,
    adjustmentCents,
    socialBaseCents: socialContribution.exempt ? 0 : socialContribution.baseCents,
    socialAdjustmentCents,
  })

  input.dues.forEach((due, index) => {
    if (index === 0 && input.firstOnPrevious) {
      const previous = input.previous
      if (previous === 'none') {
        firstPaid = 0
        firstSocialCents = 0
        push({ ...due, amountCents: 0, reference: 'none', exempt: false, note: 'Pas d’exercice de référence à cette date : rien à verser, le deuxième acompte régularise.' }, { reference: null, asOf: due.legalDate, adjustmentCents: 0 })
        return
      }
      if (previous === null) {
        push({ ...due, amountCents: null, reference: 'previous', exempt: false, note: 'Calculé sur l’impôt de l’exercice précédent, dont le dépôt n’est pas enregistré dans Kledg.' }, null)
        return
      }
      const previousInstalment = instalmentOf(previous, due.legalDate)
      const previousExempt = previousInstalment.exempt
      const previousSocial = socialContributionAcompte(due.legalDate, previousInstalment.referenceTaxCents, contributionExempt)
      firstSocialCents = previousSocial.instalmentCents
      const releve: AcompteReleve = { reference: previousExempt ? null : previous, asOf: due.legalDate, adjustmentCents: 0, socialBaseCents: previousSocial.exempt ? 0 : previousSocial.baseCents }
      const amount = previousExempt ? 0 : releveDue(releve).a06Cents
      firstPaid = amount
      push({
        ...due,
        amountCents: amount,
        reference: 'previous',
        exempt: previousExempt,
        note: previousExempt
          ? `Impôt de référence de l’${previous.label} de ${formatEuros(previousInstalment.referenceTaxCents)} : dispensé d’acompte (CGI, art. 1668, 1).`
          : `Acompte calculé sur l’impôt de l’${previous.label}, la déclaration de l’exercice suivant n’étant pas encore due.`,
      }, releve)
      return
    }
    if (index === 1 && regularise) {
      if (firstPaid === null) {
        push({ ...due, amountCents: null, reference: 'current', exempt, note: 'Régularisation : deux acomptes de l’impôt de référence, moins le premier acompte versé.' }, null)
        return
      }
      // Line A05: the part of the regularisation of the first acompte the second one takes (@kledg/law
      // Cgian3_359.regularisationPremierAcompte, CGI ann. III art. 359, 1, third paragraph), A06 = A04 + A05 not below zero; what the first
      // paid beyond the two acomptes is taken off the next ones. B04 does the same for the contribution sociale (CGI art. 1668 D).
      const definitive = 2 * quarter
      const regularisation = regularisationOn(due.legalDate, quarter, firstPaid, 2)
      const releve = regular(at, regularisation.rankAdjustmentCents, socialContribution.instalmentCents - (firstSocialCents ?? 0))
      const amount = exempt ? 0 : releveDue(releve).a06Cents
      push({
        ...due,
        amountCents: amount,
        reference: 'current',
        exempt,
        note: exempt
          ? exemptNote
          : `Régularisation : deux acomptes de l’impôt de référence (${(definitive / 100).toLocaleString('fr-FR')} €), moins le premier acompte.`,
      }, releve)
      return
    }
    // A later acompte takes off, within its amount, what the first paid beyond the two acomptes and the second could not absorb
    // (@kledg/law Cgian3_359.regularisationPremierAcompte; notice 2571-SD « régularisation sur les acomptes suivants »).
    const adjustment = regularise && firstPaid !== null && index > 1 ? regularisationOn(due.legalDate, quarter, firstPaid, index + 1).rankAdjustmentCents : 0
    const releve = regular(at, adjustment)
    const amount = exempt ? 0 : releveDue(releve).a06Cents
    push({
      ...due,
      amountCents: amount,
      reference: 'current',
      exempt,
      note: exempt ? exemptNote : `Acompte de l’impôt de référence (relevé 2571-SD, ligne ${ACOMPTE_LINES.a04}).`,
    }, releve)
  })

  if (lastAcompteFloorPercent !== null && items.length > 0) {
    const last = items[items.length - 1]
    last.note = `${last.note} Chiffre d’affaires de ${formatEuros(largeCompanyTurnoverCents(at))} ou plus : ce dernier acompte ne peut être inférieur à ${lastAcompteFloorPercent} % de l’impôt estimé pour l’exercice, moins les acomptes déjà versés (CGI, art. 1668, 1).`
  }
  const rental = input.rentalIncomeCents === null || input.rentalIncomeCents === undefined ? null : rentalContributionAcompte(input.dues[input.dues.length - 1]?.legalDate ?? at, input.rentalIncomeCents)
  const rentalContribution = rental ? { rentsCents: roundToEuro(Math.max(input.rentalIncomeCents ?? 0, 0), at), ...rental, number: items.length > 0 ? items[items.length - 1].number : null } : null
  // Line B01 goes on the relevé of the last acompte (notice n° 2571-NOT-SD)
  const lastReleve = releves[releves.length - 1]
  if (rental && lastReleve) releves[releves.length - 1] = { ...lastReleve, rentalIncomeCents: input.rentalIncomeCents ?? 0 }
  const setOff = setOffCredits(items, releves, input.credits ?? [], at)
  return { referenceTaxCents, exempt, items: setOff.items, totalCents: items.reduce((s, i) => s + (i.amountCents ?? 0), 0), form, socialContribution, lastAcompteFloorPercent, rentalContribution, creditsLeftCents: setOff.leftCents, paidOnline: paidOnline(at) }
}

export interface AcomptePaid {
  number: number
  paidOn: string
  /** The whole payment of the relevé 2571-SD: the acompte of IS, the versement of the contribution sociale and the contribution sur les revenus locatifs. */
  amountCents: number
  /** Part of the payment that is the versement of the contribution sociale (line B05), as the relevé printed it; absent: Kledg infers it. */
  socialContributionCents?: number
  /** Part of the payment that is the contribution sur les revenus locatifs (line B01); absent: Kledg infers it. */
  rentalContributionCents?: number
}

/** What the payments of the acomptes of an exercice paid of the contribution sociale and of the contribution sur les revenus locatifs. */
export interface ContributionsPaid {
  socialCents: number
  rentalCents: number
  /** recorded: every payment counted gives its parts; schedule: some or all are inferred from the relevés due; none: nothing paid. */
  from: 'recorded' | 'schedule' | 'none'
}

/**
 * The parts of the payments of the acomptes of an exercice (one amount per
 * relevé 2571-SD, CGI art. 1668 and 1668 D) that pay the contribution
 * sociale (2572-SD III-A04) and the contribution sur les revenus locatifs
 * (IV-A03): those recorded with each payment, else the lines B05 and B01 of
 * the relevé due for that acompte (`schedule`, the acomptes of the
 * exercice on its own reference: the first on the exercice before when it
 * falls before that return is due, regularised on the second by B04). With
 * payments read from the books, the relevés due by `asOf` count. The parts
 * never exceed what was paid.
 */
export function contributionsPaid(input: { schedule: AcompteSchedule | null; paid: readonly AcomptePaid[]; paidFrom: 'recorded' | 'books'; paidCents: number; asOf: string }): ContributionsPaid {
  if (input.paidCents <= 0) return { socialCents: 0, rentalCents: 0, from: 'none' }
  const items = input.schedule?.items ?? []
  const lines = (number: number) => items.find((item) => item.number === number)?.releve ?? null
  let social = 0
  let rental = 0
  let inferred = false
  if (input.paidFrom === 'recorded') {
    for (const p of input.paid) {
      const releve = lines(p.number)
      if (p.socialContributionCents === undefined || p.rentalContributionCents === undefined) inferred = true
      social += p.socialContributionCents ?? releve?.b05Cents ?? 0
      rental += p.rentalContributionCents ?? releve?.b01Cents ?? 0
    }
  } else {
    inferred = true
    for (const item of items) {
      if (item.legalDate > input.asOf) continue
      social += item.releve?.b05Cents ?? 0
      rental += item.releve?.b01Cents ?? 0
    }
  }
  const socialCents = Math.min(social, input.paidCents)
  const rentalCents = Math.min(rental, input.paidCents - socialCents)
  return { socialCents, rentalCents, from: inferred ? 'schedule' : 'recorded' }
}

export interface AcompteExemptionInput {
  /** The acomptes of the exercice, with the legal day of each. */
  dues: Array<Pick<AcompteDue, 'number' | 'legalDate'>>
  /** The exercice before theirs, as filed; null when its return is not recorded. */
  previous: FiledReference | null
  /** The exercice before that one, as filed; 'none' when the previous one was the company's first; null when not recorded. */
  beforePrevious: FiledReference | 'none' | null
  /** Day the return of the previous exercice is due (liasseLegalDate): a first acompte falling before it rests on the exercice before. */
  previousReturnDue: string
  /**
   * Bodies that pay no acompte at all (CGI art. 1668, 1, fourth paragraph):
   * an organism of art. 206, 1 bis whose chiffre d'affaires of the last
   * exercice closed is under 84 000 €, or one taxed at the rate of art. 219 bis.
   */
  body?: { nonProfit?: boolean; lastTurnoverCents?: number; article219bis?: boolean }
}

/** Whether a body pays no acompte at all on `asOf` (CGI art. 1668, 1, fourth paragraph, `instalmentExemption`): an organism of art. 206, 1 bis under 84 000 € of chiffre d'affaires, or one taxed at the rate of art. 219 bis. */
export function bodyExemptFromAcomptes(asOf: string, body: AcompteExemptionInput['body']): boolean {
  if (!body) return false
  heldScope(Cgi_1668, 'les dispenses d’acomptes d’impôt sur les sociétés (CGI, art. 1668, 1)', asOf)
  return Cgi_1668.dispenseAcomptes({
    dateAppreciationIn: date(asOf),
    premierExerciceIn: false,
    // A non-profit body whose chiffre d'affaires is not known is not exempt: the law would read it as nil
    organismeSansButLucratifIn: body.nonProfit === true && body.lastTurnoverCents != null,
    chiffreAffairesDernierExerciceIn: money(body.lastTurnoverCents ?? 0),
    tauxArticle219BisIn: body.article219bis === true,
    acomptesCouvrentLImpotIn: false,
  }).dispense
}

/**
 * The company may stop paying acomptes once those paid for the exercice
 * reach the IS it expects for it, before credits (CGI art. 1668, 4 bis):
 * whether they cover it is box 04 of the relevé 2571-SD of `asOf`
 * (`releveDAcompte` of the 2571 modules, the estimate and the acomptes already paid), the
 * exemption that follows is that of Cgi_1668.dispenseAcomptes (@kledg/law) on `asOf`.
 * Nothing paid yet stops nothing. False when the law holds no text that day.
 */
export function mayStopAcomptes(paidCents: number, expectedTaxCents: number, asOf: string): boolean {
  if (paidCents <= 0) return false
  let box04: boolean
  try {
    box04 = releve2571(asOf, { estimatedCorporateTaxCents: Math.max(expectedTaxCents, 0), isInstalmentsAlreadyPaidCents: paidCents }).box04
  } catch (error) {
    // No relevé of that year: no box to tick, the law decides nothing
    if (error instanceof LawNotHeldError) return false
    throw error
  }
  if (textInForce(Cgi_1668, asOf) === null) return false
  return Cgi_1668.dispenseAcomptes({ dateAppreciationIn: date(asOf), premierExerciceIn: false, organismeSansButLucratifIn: false, chiffreAffairesDernierExerciceIn: money(0), tauxArticle219BisIn: false, acomptesCouvrentLImpotIn: box04 }).dispense
}

/**
 * The acomptes of an exercice known not to be due, from filed returns only
 * (CGI art. 1668, 1; BOI-IS-DECLA-20-10 § 360 and 370: no acompte when the
 * IS of the reference exercice, brought to twelve months, does not exceed
 * 3 000 €). The reference is the exercice before theirs, except the first
 * acompte when it falls before that exercice's return is due: it then
 * rests on the exercice before (§ 120), and nothing is due on it when that
 * one was the company's first (BOI-IS-DECLA-20-30). A reference not
 * recorded decides nothing: the deadline stays due until the user says
 * otherwise. The worksheet of an unfiled year is never a reference here,
 * its figures are provisional. A body of art. 206, 1 bis under 84 000 € of
 * chiffre d'affaires, or taxed at the rate of art. 219 bis, pays none.
 */
export function acomptesNotDue(input: AcompteExemptionInput): number[] {
  // A day @kledg/law holds no rule for decides nothing, like a reference not recorded
  const exemptReference = (reference: FiledReference | 'none' | null, asOf: string) => {
    if (reference === null || reference === 'none') return false
    try {
      return instalmentOf(reference, asOf).exempt
    } catch (error) {
      if (error instanceof LawNotHeldError) return false
      throw error
    }
  }
  const exemptBody = (asOf: string) => {
    try {
      return bodyExemptFromAcomptes(asOf, input.body)
    } catch (error) {
      if (error instanceof LawNotHeldError) return false
      throw error
    }
  }
  return input.dues
    .filter((due) => {
      if (exemptBody(due.legalDate)) return true
      const onBeforePrevious = due.number === 1 && due.legalDate < input.previousReturnDue
      if (!onBeforePrevious) return exemptReference(input.previous, due.legalDate)
      return input.beforePrevious === 'none' || exemptReference(input.beforePrevious, due.legalDate)
    })
    .map((due) => due.number)
}

/** The advance payment and the balance of the contribution exceptionnelle of an exercice (loi n° 2025-127, art. 48, VIII). */
export interface ExceptionalContributionSchedule {
  /** The estimate of the contribution the advance payment rests on: typed (facts.ts exceptionalEstimate), else the contribution computed. */
  estimatedCents: number
  estimateFrom: 'typed' | 'worksheet'
  /** 98 % of the contribution estimated, paid with the last acompte of IS of the exercice. */
  advancePaymentCents: number
  /** Day the balance is due: that of the IS balance (CGI art. 1668, 2). */
  balanceDue: string
  /** The advance payment taken: the one typed (2572-SD V-A07), else the one due on the estimate. */
  paidCents: number
  paidFrom: 'typed' | 'due'
  /** The contribution less the advance payment. */
  balanceCents: number
  /** Advance payment above the contribution, refunded within thirty days of the balance day. */
  refundCents: number
  refundBy: string
  /** Shortfall of the advance payment against 98 % of the contribution, and whether interest and surcharge apply to it (above 20 % and 1,2 M€, not from forecast accounts). */
  shortfallCents: number
  lateInterestAndSurcharge: boolean
  /**
   * The figures the text applies (`Loi_2025_127_48.versementAnticipe`): the share of the estimate paid in advance (98 %),
   * the shortfall above which interest and surcharge apply (20 % of the contribution and 1,2 M€), and the surcharge of
   * CGI art. 1731 on a sum paid late (5 %, `Cgi_1731.majoration`; null when no version is held that day).
   */
  figures: { advancePercent: number; shortfallPercent: number; shortfallThresholdCents: number; surchargePercent: number | null }
  /**
   * The lines of the relevé 2571-SD of the last acompte of the exercice the advance payment is paid with
   * (`releveDAcompte` of the 2571 modules): B07 the contribution estimated, B08 its 98 % (box 35 of page 1), B09 the turnover of a
   * shipping company under the tonnage tax (CGI art. 209-0 B) and whether it exceeds 1 milliard € (null, the line
   * left empty, without it: Kledg holds no tonnage tax, so B09 is empty for its companies). B10 and B11 are the
   * contribution of shipping companies, not this one. Null when @kledg/law holds no relevé.
   */
  releve2571: { millesime: number; requestedMillesime: number; b07Cents: number; b08Cents: number; box35Cents: number; b09Cents: number | null; shippingTurnoverConditionMet: boolean | null } | null
}

/**
 * The payment of the contribution exceptionnelle due for the exercice closed
 * on `asOf` (`exceptionalContributionPayment`): the advance payment on the
 * estimate the user typed (else the contribution the worksheet computes),
 * the balance and refund on the advance typed (else the one due), and the
 * shortfall and its interest. Null when @kledg/law holds no text for that
 * day.
 */
export function exceptionalContributionSchedule(asOf: string, dueCents: number, options: { estimate?: { estimatedCents: number; fromForecastAccounts?: boolean } | null; paidCents?: number | null } = {}): ExceptionalContributionSchedule | null {
  const estimatedCents = options.estimate?.estimatedCents ?? dueCents
  const fromForecastAccounts = options.estimate?.fromForecastAccounts ?? false
  if (textInForce(Loi_2025_127_48, asOf) === null) return null
  const payment = (paidCents: number) =>
    Loi_2025_127_48.versementAnticipe({ dateAppreciationIn: date(asOf), contributionEstimeeIn: money(estimatedCents), contributionDueIn: money(dueCents), versementPayeIn: money(paidCents), estimationParComptePrevisionnelIn: fromForecastAccounts })
  const advancePaymentCents = cents(payment(0).versementAnticipe)
  const paidCents = options.paidCents ?? advancePaymentCents
  const paid = payment(paidCents)
  return {
    estimatedCents,
    estimateFrom: options.estimate ? 'typed' : 'worksheet',
    advancePaymentCents,
    balanceDue: isoDate(paid.dateLimiteSolde),
    paidCents,
    paidFrom: options.paidCents == null ? 'due' : 'typed',
    balanceCents: cents(paid.solde),
    refundCents: cents(paid.excedentRestitue),
    refundBy: isoDate(paid.dateLimiteRestitution),
    shortfallCents: cents(paid.insuffisance),
    lateInterestAndSurcharge: paid.interetEtMajoration,
    figures: {
      advancePercent: percentOf(paid.tauxVersementAnticipe),
      shortfallPercent: percentOf(paid.seuilInsuffisanceProportion),
      shortfallThresholdCents: cents(paid.seuilInsuffisanceMontant),
      surchargePercent: surchargePercentOn(isoDate(paid.dateLimiteSolde)),
    },
    releve2571: exceptionalReleveLines(asOf, estimatedCents),
  }
}

/** The rate of the surcharge of CGI art. 1731, 1 on a sum paid after `dueOn` (`Cgi_1731.majoration`); null when no version is held that day. */
function surchargePercentOn(dueOn: string): number | null {
  if (textInForce(Cgi_1731, dueOn) === null) return null
  const r = Cgi_1731.majoration({ dateAppreciationIn: date(dueOn), versementIn: Cgi_1731.Versement.ImpositionAutreQueLArticle1730(UNIT), dateLimiteIn: date(dueOn), datePaiementIn: date(addIsoDays(dueOn, 1)), montantIn: money(0), depotTardifAvecPaiementIntegralIn: false, inexactsDePlusDuDixiemeIn: false })
  return r.concerne ? percentOf(r.taux) : null
}

/**
 * Lines B07, B08 and B09 of the relevé 2571-SD of `asOf` for a contribution estimated at `estimatedCents`
 * (`releveDAcompte` of the 2571 modules, rounded to the euro); B09 only with `shippingTurnoverCents`, the turnover of a shipping
 * company under the tonnage tax brought to twelve months.
 */
export function exceptionalReleveLines(asOf: string, estimatedCents: number, shippingTurnoverCents?: number): ExceptionalContributionSchedule['releve2571'] {
  const held = nearestHeldMillesime(Number(asOf.slice(0, 4)), (millesime) => holdsMillesime(Acompte2571_releve, millesime))
  if (!held) return null
  const b07Cents = roundTaxToEuro(Math.max(estimatedCents, 0), asOf)
  const form = releve2571(asOf, { exceptionalContributionCents: b07Cents })
  const b09 = shippingTurnoverCents === undefined ? null : Acompte2571_releve.ligneB09({ millesimeIn: millesimeIn(Acompte2571_releve, held.millesime, '2571-SD'), chiffreDAffairesIn: money(Math.max(shippingTurnoverCents, 0), 'shippingTurnoverCents') })
  return {
    millesime: form.millesime,
    requestedMillesime: form.requestedMillesime,
    b07Cents,
    b08Cents: form.b08,
    box35Cents: form.box35,
    b09Cents: b09 === null ? null : cents(b09.b09),
    shippingTurnoverConditionMet: b09 === null ? null : b09.conditionRemplie,
  }
}
