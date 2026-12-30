/**
 * Taxe sur les salaires (CGI art. 231, 1679, 1679 A; BOI-TPS-TS; notices
 * 2501-SD and 2502-SD). Pure: plain values, cents, whole percents.
 *
 * - Liability (art. 231, 1): employers not subject to VAT, or subject to it
 *   on less than 90 % of their turnover of the calendar year before the
 *   payment of the remunerations; employers whose turnover of that year is
 *   within the VAT franchise ceilings are not liable, whether or not they
 *   apply the franchise (art. 231, 1, second paragraph: ceilings of art.
 *   293 B, I, for the remunerations of 2026, of CIBS art. L233-9 from 2027,
 *   the same 85 000 € and 37 500 € of the previous calendar year). That
 *   turnover is "l'ensemble des recettes et autres produits", outside the
 *   scope of VAT included (BOI-TPS-TS-10-10-20 §180): see
 *   withinFranchiseCeilings.
 * - Rapport d'assujettissement (art. 231, 1; BOI-TPS-TS-20-30): receipts
 *   that did not open a right to deduct VAT over all receipts, of the year
 *   before. It "peut être arrondi à l'unité inférieure" (§80): Kledg takes
 *   the whole percent below, the employer's option. Between 10 % and 20 %
 *   the notice gives a smoothing table (10 -> 0, 11 -> 2 ... 20 -> 20,
 *   §220), read here on the whole percent (the sources give only whole
 *   percent columns).
 * - Computation of the 2502 (notice, section C): each employee's annual
 *   base split between the brackets; bases summed across employees (A, A1,
 *   A2) and rounded to the euro; 4,25 % of A, 4,25 % more of A1 and 9,35 %
 *   more of A2 (rates of 4,25 %, 8,50 % and 13,60 %), each rounded to the
 *   euro; the rapport applied to their total; then franchise (1 200 € or
 *   less: nothing due) and décote (up to 2 040 €: 3/4 of the difference,
 *   art. 1679); then the abattement of associations (art. 1679 A), "après
 *   les mesures d'allègement" (notice 2502, C.4), never refunded. For the
 *   years whose form @kledg/law holds (`liquidation` of Ts2502_declaration, 2025 and 2026), every
 *   line from the bases is the law's; for the others, the lines are computed
 *   here at the rates, franchise, décote and abattement of the year (also
 *   from @kledg/law).
 * - Payment (ann. III art. 369; notice 2501): monthly when the tax of the
 *   year before exceeded 10 000 €, quarterly from 4 000 € to 10 000 €,
 *   annually below; no relevé for December or the fourth quarter, paid with
 *   the 2502 by 15 January of the following year (31 January admitted,
 *   BOI-TPS-TS-40 §280). After a transfer or an end of business the 2502 is
 *   due within sixty days, after the death of the employer within six
 *   months, and by 15 January of the following year at the latest (ann. III
 *   art. 369, 4, b and c).
 * - Overseas (art. 231, 2 bis, second paragraph, and 5): one rate of 2,95 %
 *   in Guadeloupe, Martinique and La Réunion, 2,55 % in Guyane and Mayotte,
 *   without the higher rates.
 * - Member of a VAT group (assujetti unique; art. 231 A, from 16 February
 *   2025): the pay is exempt when the member would not be liable on its own
 *   and at least 90 % of the group's taxable turnover of the year before
 *   opens a right to deduct. Otherwise the member, which is no longer a VAT
 *   taxable person itself (BOI-TVA-AU-30 §1), is liable, on its own rapport:
 *   see vatGroupMemberRatioPercent.
 *
 * The limits of the higher rates, the abattement of associations, the
 * exemption of art. 231 A and the day of the annual return are the Catala
 * rules of @kledg/law (`Cgi_231.seuils`, `Cgi_1679_a.abattement`,
 * `Cgi_231_a.exonerationMembre`, `payrollTaxAnnualReturnDueDate`), each read
 * in the version of the article that holds the year: the scale is known
 * from 2019 to the last year whose limits are published. This module is
 * imported by server code and the deadline engine only.
 */

import * as Ts2502_declaration from '@kledg/law/Ts2502_declaration'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { cents, decimal, money, UNIT, date, integer, textInForce, isoDate, absent, cents as centsOf } from '@kledg/law/valeurs'
import { held } from '@/lib/law/held'
import * as Cgi_1679 from '@kledg/law/Cgi_1679'
import * as Cgi_1679_a from '@kledg/law/Cgi_1679_a'
import * as Cgi_231 from '@kledg/law/Cgi_231'
import * as Cgi_231_a from '@kledg/law/Cgi_231_a'
import * as Cgian2_142 from '@kledg/law/Cgian2_142'
import * as Cgian2_143 from '@kledg/law/Cgian2_143'
import * as Securite_sociale_l136_2 from '@kledg/law/Securite_sociale_l136_2'
import * as Cgian3_369 from '@kledg/law/Cgian3_369'
import * as Cibs_l233_3 from '@kledg/law/Cibs_l233_3'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import { percentOf4, quantity } from '@/lib/law/numbers'
import { versionSource, type TextSource } from '@/lib/law/text-source'
import { ValidationError } from '@/lib/accounting/errors'
import { PAYROLL_TAX_EXEMPT_LABELS, type PayrollTaxExemptKind } from './schemas'

export interface PayrollTaxYearRules {
  /** Year of the remunerations. */
  year: number
  /** Lower and upper thresholds of the annual individual remuneration, cents. */
  lowerCents: number
  upperCents: number
  /** Abattement of associations (art. 1679 A), cents. */
  associationAbatementCents: number
}

/**
 * Values of the remunerations paid in `year` (CGI art. 231, 2 bis and art.
 * 1679 A, in the version that holds the amounts of that year), with the
 * articles read; null for a year whose amounts Kledg does not hold (before
 * 2019, or not published yet).
 */
export function payrollTaxYearRules(year: number): (PayrollTaxYearRules & { sources: TextSource[] }) | null {
  const thresholds = Cgi_231.seuils({ millesimeIn: millesime(year) })
  const abatement = Cgi_1679_a.abattement({ millesimeIn: millesime(year), taxeIn: money(0) })
  if (!thresholds.seuilsConnus || !abatement.montantConnu) return null
  return {
    year,
    lowerCents: cents(thresholds.seuilBas),
    upperCents: cents(thresholds.seuilHaut),
    associationAbatementCents: cents(abatement.abattement),
    sources: [versionSource('CGI, art. 231, 2 bis', Cgi_231.versions, thresholds.texte.tag), versionSource('CGI, art. 1679 A', Cgi_1679_a.versions, abatement.texte.tag)].filter((x) => x !== null),
  }
}

/** Where the employer is established: mainland, or an overseas department with its own single rate (art. 231, 5). */
export const PAYROLL_TAX_TERRITORIES = ['mainland', 'guadeloupe_martinique_reunion', 'guyane_mayotte'] as const
export type PayrollTaxTerritory = (typeof PAYROLL_TAX_TERRITORIES)[number]

/** Kledg's territories as the Territoire of Cgi_231 names them. */
const TERRITORY: Record<PayrollTaxTerritory, Cgi_231.Territoire> = {
  mainland: Cgi_231.Territoire.Metropole(UNIT),
  guadeloupe_martinique_reunion: Cgi_231.Territoire.GuadeloupeMartiniqueReunion(UNIT),
  guyane_mayotte: Cgi_231.Territoire.GuyaneMayotte(UNIT),
}

/** A calendar year as the millésime of the scopes of the taxe sur les salaires. */
function millesime(year: number) {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new RangeError(`year must be a calendar year, got ${year}`)
  return integer(year, 'year')
}

/** Cents never negative, for the amounts of the taxe sur les salaires. */
function amount(c: number, name: string) {
  if (c < 0) throw new RangeError(`${name} must not be negative, got ${c}`)
  return money(c, name)
}

/**
 * The rates of the lines of the 2502, in hundredths of a percent: on all
 * the pay (A: 4,25 %, or 2,95 % and 2,55 % overseas), more on the pay
 * between the limits (A1: 4,25 % more, the 8,50 % rate) and above the upper
 * limit (A2: 9,35 % more, the 13,60 % rate), from @kledg/law
 * (`Cgi_231.taxeIndividuelle`). Overseas the bases A1 and A2 are nil (art. 231, 5:
 * the scope puts all the pay in the base of the single rate),
 * so their increments are 0. Null for a year whose limits are not held.
 */
export function payrollTaxRates(year: number, territory: PayrollTaxTerritory): { base: number; first: number; second: number } | null {
  const law = Cgi_231.taxeIndividuelle({ millesimeIn: millesime(year), territoireIn: TERRITORY[territory], remunerationAnnuelleIn: money(0) })
  if (!law.seuilsConnus) return null
  const hundredths = (rate: Cgi_231.TaxeIndividuelle['tauxNormal']) => Math.round(percentOf4(rate) * 100)
  const base = hundredths(law.tauxNormal)
  // No higher rates overseas (art. 231, 2 bis, second alinéa): the law says whether they apply to the territory
  if (!law.tauxMajoresApplicables) return { base, first: 0, second: 0 }
  return { base, first: hundredths(law.tauxPremierMajore) - base, second: hundredths(law.tauxSecondMajore) - base }
}

/** Cents to the nearest euro, in cents (half up; amounts are never negative). */
const roundEuro = (cents: number) => Math.floor((cents + 50) / 100) * 100

/** cents x rate (hundredths of a percent) / 10 000, exact then rounded to the euro. */
function taxOf(cents: number, rateHundredths: number): number {
  const exact = (BigInt(cents) * BigInt(rateHundredths) * BigInt(2) + BigInt(10_000)) / BigInt(20_000)
  return roundEuro(Number(exact))
}

/**
 * The rapport in whole percent on `asOf` (CGI art. 231, 1, `Cgi_231.rapportAdmis`):
 * truncated to the unit, then the smoothing table between 10 and 20 %
 * (BOI-TPS-TS-20-30 §80 and §220, which the module holds).
 */
export function appliedRatio(nonDeductibleCents: number, totalCents: number, asOf: string): { exactBasisPoints: number; truncatedPercent: number; appliedPercent: number } | null {
  if (totalCents <= 0) return null
  const share = Math.min(Math.max(nonDeductibleCents, 0), totalCents)
  const bp = Number((BigInt(share) * BigInt(10_000)) / BigInt(totalCents))
  const law = Cgi_231.rapportAdmis({ dateAppreciationIn: date(asOf), rapportIn: decimal(`${share}/${totalCents}`) })
  held(law, 'l’article 231 du CGI', asOf)
  return { exactBasisPoints: bp, truncatedPercent: Math.round(percentOf4(law.rapportTronque)), appliedPercent: Math.round(percentOf4(law.partDesRemunerations)) }
}

/**
 * Liable for the pay of `year` when the turnover subject to VAT of the year
 * before is under 90 %, i.e. the share without a right to deduct is above
 * 10 % (CGI art. 231, 1, @kledg/law `Cgi_231.assujettissement`); null when no
 * version of the article is held for the year.
 */
export function isLiable(year: number, nonDeductibleCents: number, totalCents: number): boolean | null {
  if (totalCents <= 0) return false
  const law = Cgi_231.assujettissement({ dateAppreciationIn: date(`${year}-12-31`), recettesTotalesIn: money(totalCents), recettesSansDroitADeductionIn: money(Math.min(Math.max(nonDeductibleCents, 0), totalCents)), dansLimitesFranchiseIn: false })
  return law.texte.tag === 'AucunTexte' ? null : law.redevable
}

/** Lines D0, D1, D2 and G of the 2502 from the bases A, A1 and A2 (rounded to the euro), at the rates of payrollTaxRates. */
export function lineTaxes(A: number, A1: number, A2: number, rates: { base: number; first: number; second: number }): { d0: number; d1: number; d2: number; gross: number } {
  const d0 = taxOf(A, rates.base)
  const d1 = taxOf(A1, rates.first)
  const d2 = taxOf(A2, rates.second)
  return { d0, d1, d2, gross: d0 + d1 + d2 }
}

export interface PayrollTaxComputation {
  /** Lines of the 2502, in cents rounded to the euro (in several sectors, the total of the columns). */
  baseCents: number
  firstBracketCents: number
  secondBracketCents: number
  /** Rate applied to A, in hundredths of a percent: 425, or 295 or 255 overseas. */
  baseRateHundredths: number
  taxBaseCents: number
  taxFirstCents: number
  taxSecondCents: number
  grossCents: number
  /** Line 12 (H): the rapport applied; in several sectors, the one of the common staff (the general rapport). */
  ratioPercent: number
  afterRatioCents: number
  franchise: boolean
  decoteCents: number
  afterDecoteCents: number
  abatementCents: number
  dueCents: number
  /**
   * Annual regularisation of the higher rates (CGI ann. II art. 143, @kledg/law `Cgian2_143.regularisation`): the
   * increase of the year of each employee, its pay of the year and the months of the higher rates (12: they apply to
   * the whole year), summed, before the rapport, to the cent. Lines D1 and D2 give it at the euro (each base rounded).
   * Null overseas (no higher rates) or for a year whose version of the article @kledg/law does not hold.
   */
  regularisation: { months: number; increaseCents: number } | null
  /**
   * The columns of the 2502 of an employer with distinct sectors (BOI-TPS-TS-20-30 § 190; notice 2502, line H): each
   * sector with its own rapport, the common staff with the general one. Null for a single sector.
   */
  columns: PayrollTaxColumn[] | null
  /**
   * Lines 18 to 23 of the 2502 (millésimes @kledg/law holds): line 18 the instalments paid, line 20 the balance to pay,
   * line 21 the surplus, lines 22, 22 bis and 23 its use when the employer gave it (`fullyAllocated`: 22 and 22 bis not
   * both, and with 23 they make line 21). Cents rounded to the euro. Null for another year.
   */
  balance: {
    instalmentsPaidCents: number
    toPayCents: number
    surplusCents: number
    surplusUse: { refundCents: number; imputationCents: number; carryForwardCents: number; fullyAllocated: boolean } | null
  } | null
}

/** A column of the 2502: a sector (`sectorId`) or the common staff (null), its bases, its rapport (line H) and its tax (line 13). */
export interface PayrollTaxColumn {
  sectorId: string | null
  label: string
  baseCents: number
  firstBracketCents: number
  secondBracketCents: number
  grossCents: number
  ratioPercent: number
  afterRatioCents: number
}

/** How the employer uses the surplus of line 21 of the 2502: refund (22), imputation on a later due date (22 bis), carried to the 2501 of next year (23). */
export interface PayrollTaxSurplusUse {
  refundCents?: number
  imputationCents?: number
  carryForwardCents?: number
}

/**
 * The higher rates apply to the whole year (CGI ann. II art. 143: "la période d'application de la majoration"):
 * Kledg holds one territory a year, so a mainland employer has them for the twelve months, an overseas one never.
 */
const HIGHER_RATES_MONTHS = 12

/**
 * The bases A, A1 and A2 of a group of employees and the regularisation of their higher rates: each employee's pay
 * split between the brackets by @kledg/law (`Cgi_231.taxeIndividuelle`; no higher brackets overseas, art. 231, 2 bis),
 * and the increase of the year by the annual regularisation (`Cgian2_143.regularisation`) on its
 * pay of the year over the months of the higher rates.
 */
function bracketBases(year: number, territory: PayrollTaxTerritory, employeeBasesCents: readonly number[]): { base: number; first: number; second: number; regularisation: { months: number; increaseCents: number } | null } {
  let base = 0
  let first = 0
  let second = 0
  let increase = 0
  let regularised = territory === 'mainland'
  for (const raw of employeeBasesCents) {
    const pay = Math.max(raw, 0)
    if (pay === 0) continue
    const law = Cgi_231.taxeIndividuelle({ millesimeIn: millesime(year), territoireIn: TERRITORY[territory], remunerationAnnuelleIn: amount(pay, 'annualPayCents') })
    if (!law.seuilsConnus) throw new Error(`No rule of CGI art. 231 held for ${year}`)
    base += pay
    first += cents(law.basePremierTauxMajore)
    second += cents(law.baseSecondTauxMajore)
    if (!regularised) continue
    // CGI ann. II art. 143 (Cgian2_143.regularisation), millésimes 2018 to 2026; none known for a later one: the lines then come from the bases alone
    const reg = textInForce(Cgian2_143, `${year}-12-31`) ? Cgian2_143.regularisation({ millesimeIn: millesime(year), remunerationAnnuelleIn: money(pay), remunerationPeriodeIn: money(pay), moisPeriodeIn: quantity(HIGHER_RATES_MONTHS, 'months') }) : null
    if (!reg || !reg.seuilsConnus) regularised = false
    else increase += cents(reg.majoration)
  }
  return { base, first, second, regularisation: regularised ? { months: HIGHER_RATES_MONTHS, increaseCents: increase } : null }
}

/** Cents x whole percent, half up to the euro (line 13: G x H). */
const afterRatioOf = (gross: number, ratioPercent: number) => roundEuro(Number((BigInt(gross) * BigInt(Math.round(ratioPercent * 100)) * BigInt(2) + BigInt(10_000)) / BigInt(20_000)))

interface Form2502Input {
  baseACents?: number
  baseA1Cents?: number
  baseA2Cents?: number
  baseBCents?: number
  baseCCents?: number
  taxablePercent: number
  article1679AEmployer: boolean
  instalmentsPaidCents: number
  surplus?: { refundCents: number; imputationCents: number; carryForwardCents: number }
}

/** The 2502-SD of `year` (`liquidation`, `excedentDeVersement` of its module), whole euros; null for a millésime not held. */
function payrollTax2502(year: number, input: Form2502Input) {
  if (!holdsMillesime(Ts2502_declaration, year)) return null
  const zero = money(0)
  const r = Ts2502_declaration.liquidation({
    millesimeIn: millesimeIn(Ts2502_declaration, year, '2502-SD'),
    baseAIn: money(input.baseACents ?? 0, 'baseACents'),
    baseA1In: money(input.baseA1Cents ?? 0, 'baseA1Cents'),
    baseA2In: money(input.baseA2Cents ?? 0, 'baseA2Cents'),
    baseBIn: money(input.baseBCents ?? 0, 'baseBCents'),
    baseCIn: money(input.baseCCents ?? 0, 'baseCCents'),
    pourcentageDImpositionIn: decimal(input.taxablePercent),
    employeurArticle1679AIn: input.article1679AEmployer,
    acomptesVersesIn: money(input.instalmentsPaidCents, 'instalmentsPaidCents'),
    soldeDejaVerseIn: zero,
    remboursementDejaDemandeIn: zero,
  })
  const euros = (m: Parameters<typeof cents>[0]) => cents(m) / 100
  const e = input.surplus
    ? Ts2502_declaration.excedentDeVersement({ millesimeIn: millesimeIn(Ts2502_declaration, year, '2502-SD'), ligneQIn: r.ligneQ, remboursementIn: money(input.surplus.refundCents, 'refundCents'), imputationIn: money(input.surplus.imputationCents, 'imputationCents'), reportIn: money(input.surplus.carryForwardCents, 'carryForwardCents') })
    : null
  return {
    lineA: euros(r.ligneA), lineA1: euros(r.ligneA1), lineA2: euros(r.ligneA2), lineB: euros(r.ligneB), lineC: euros(r.ligneC),
    lineD0: euros(r.ligneD0), lineD1: euros(r.ligneD1), lineD2: euros(r.ligneD2), lineE: euros(r.ligneE), lineF: euros(r.ligneF), lineG: euros(r.ligneG),
    lineI: euros(r.ligneI), lineJ: euros(r.ligneJ), lineK: euros(r.ligneK), lineL: euros(r.ligneL), lineM: euros(r.ligneM),
    lineN: euros(r.ligneN), lineP: euros(r.ligneP), lineQ: euros(r.ligneQ),
    surplus: e ? { line22: euros(e.ligne22), line22bis: euros(e.ligne22Bis), line23: euros(e.ligne23), fullyAllocated: e.excedentReparti } : null,
  }
}

/** The 2502 bases of a territory as payrollTax2502 takes them: A, A1, A2 in mainland France, B or C overseas. */
const formBases = (territory: PayrollTaxTerritory, b: { base: number; first: number; second: number }) =>
  territory === 'mainland' ? { baseACents: b.base, baseA1Cents: b.first, baseA2Cents: b.second } : territory === 'guadeloupe_martinique_reunion' ? { baseBCents: b.base } : { baseCCents: b.base }

/**
 * A column of the 2502 (one sector, or the common staff): its bases rounded to the euro, the tax of each line and the
 * tax after its rapport (line 13), from `payrollTax2502` for the millésimes it holds, else at the rates of the year.
 */
function columnOf(year: number, territory: PayrollTaxTerritory, rates: { base: number; first: number; second: number }, b: { base: number; first: number; second: number }, ratioPercent: number) {
  const form = payrollTax2502(year, { ...formBases(territory, b), taxablePercent: ratioPercent, article1679AEmployer: false, instalmentsPaidCents: 0 })
  if (form) {
    const euros = (n: number) => n * 100
    const formBase = territory === 'mainland' ? form.lineA : territory === 'guadeloupe_martinique_reunion' ? form.lineB : form.lineC
    return { A: euros(formBase), A1: euros(form.lineA1), A2: euros(form.lineA2), d0: euros(form.lineD0 + form.lineE + form.lineF), d1: euros(form.lineD1), d2: euros(form.lineD2), gross: euros(form.lineG), afterRatio: euros(form.lineI) }
  }
  // LAW-MISSING: the lines of the 2502-SD of a millésime before 2024 (bases rounded, each line rounded, rapport applied), notice 2502-SD section C (payrollTax2502 holds 2024 to 2026; impots.gouv.fr serves the millésimes from 2024 only, the 2019 to 2023 files are no longer published)
  const A = roundEuro(b.base)
  const A1 = roundEuro(b.first)
  const A2 = roundEuro(b.second)
  const { d0, d1, d2, gross } = lineTaxes(A, A1, A2, rates)
  return { A, A1, A2, d0, d1, d2, gross, afterRatio: afterRatioOf(gross, ratioPercent) }
}

/** The employees of a sector of the 2502 and its rapport (line H): a sector's own, or the general one for the common staff (`sectorId` null). */
export interface PayrollTaxSectorColumnInput {
  sectorId: string | null
  label: string
  ratioPercent: number
  employeeBasesCents: readonly number[]
}

export function computePayrollTax(input: {
  rules: PayrollTaxYearRules
  employeeBasesCents: readonly number[]
  ratioPercent: number
  association: boolean
  territory?: PayrollTaxTerritory
  /** Line 18: the instalments of the year paid (relevés 2501) and the surplus carried from the year before. */
  instalmentsPaidCents?: number
  /** Lines 22 to 23: the use of the surplus, as the employer chose it. */
  surplus?: PayrollTaxSurplusUse | null
  /**
   * Distinct sectors (BOI-TPS-TS-20-30 § 190): the columns of the 2502, each with its employees and its rapport; the
   * column of the common staff carries the general rapport. `employeeBasesCents` and `ratioPercent` are then not read.
   */
  sectors?: readonly PayrollTaxSectorColumnInput[] | null
}): PayrollTaxComputation {
  const year = input.rules.year
  const territory = input.territory ?? 'mainland'
  const rates = payrollTaxRates(year, territory)
  if (!rates) throw new Error(`No rates of the taxe sur les salaires held for ${year}`)
  if (input.sectors && input.sectors.length > 0) return computeBySectors({ ...input, sectors: input.sectors, year, territory, rates })
  // A is all the pay, A1 the part between the limits, A2 the part above; the regularisation of art. 143 on each pay of the year
  const bases = bracketBases(year, territory, input.employeeBasesCents)
  const { base, first, second } = bases
  // The 2502 of the year when @kledg/law holds its form: every line from the bases, which it rounds to the euro.
  const form = payrollTax2502(year, {
    ...formBases(territory, bases),
    taxablePercent: input.ratioPercent,
    article1679AEmployer: input.association,
    instalmentsPaidCents: Math.max(input.instalmentsPaidCents ?? 0, 0),
    ...(input.surplus
      ? { surplus: { refundCents: Math.max(input.surplus.refundCents ?? 0, 0), imputationCents: Math.max(input.surplus.imputationCents ?? 0, 0), carryForwardCents: Math.max(input.surplus.carryForwardCents ?? 0, 0) } }
      : {}),
  })
  if (form) {
    const euros = (n: number) => n * 100
    // Line J (franchise) takes the whole tax of line I; a nil tax is within the franchise too.
    const franchise = form.lineJ > 0 || form.lineI === 0
    // The bases as the form takes them, rounded to the euro: A, A1, A2 in mainland France, B or C overseas
    const formBase = territory === 'mainland' ? form.lineA : territory === 'guadeloupe_martinique_reunion' ? form.lineB : form.lineC
    return {
      baseCents: euros(formBase),
      firstBracketCents: euros(form.lineA1),
      secondBracketCents: euros(form.lineA2),
      baseRateHundredths: rates.base,
      taxBaseCents: euros(form.lineD0 + form.lineE + form.lineF),
      taxFirstCents: euros(form.lineD1),
      taxSecondCents: euros(form.lineD2),
      grossCents: euros(form.lineG),
      ratioPercent: input.ratioPercent,
      afterRatioCents: euros(form.lineI),
      franchise,
      decoteCents: euros(franchise ? form.lineJ : form.lineK),
      afterDecoteCents: euros(form.lineI - form.lineJ - form.lineK),
      abatementCents: euros(form.lineL),
      dueCents: euros(form.lineM),
      regularisation: bases.regularisation,
      columns: null,
      balance: {
        instalmentsPaidCents: euros(form.lineN),
        toPayCents: euros(form.lineP),
        surplusCents: euros(form.lineQ),
        surplusUse: form.surplus
          ? { refundCents: euros(form.surplus.line22), imputationCents: euros(form.surplus.line22bis), carryForwardCents: euros(form.surplus.line23), fullyAllocated: form.surplus.fullyAllocated }
          : null,
      },
    }
  }
  // A year whose 2502 @kledg/law does not hold: the lines of the notice (section C) at the rates of the year.
  const column = columnOf(year, territory, rates, { base, first, second }, input.ratioPercent)
  const relief = reliefOf(year, column.afterRatio, input.association)
  return {
    baseCents: column.A,
    firstBracketCents: column.A1,
    secondBracketCents: column.A2,
    baseRateHundredths: rates.base,
    taxBaseCents: column.d0,
    taxFirstCents: column.d1,
    taxSecondCents: column.d2,
    grossCents: column.gross,
    ratioPercent: input.ratioPercent,
    afterRatioCents: column.afterRatio,
    ...relief,
    regularisation: bases.regularisation,
    columns: null,
    balance: null,
  }
}

/** Franchise and décote of art. 1679 (@kledg/law `Cgi_1679.liquidation`, the décote rounded to the euro as the 2502 does), then the abattement of art. 1679 A after them (`Cgi_1679_a.abattement`). */
function reliefOf(year: number, afterRatio: number, association: boolean): { franchise: boolean; decoteCents: number; afterDecoteCents: number; abatementCents: number; dueCents: number } {
  const relief = Cgi_1679.liquidation({ dateAppreciationIn: date(`${year}-12-31`), montantAnnuelIn: amount(afterRatio, 'annualTaxCents') })
  if (relief.texte.tag === 'AucunTexte') throw new Error(`No rule of CGI art. 1679 held for ${year}`)
  const franchise = relief.franchise
  const decote = franchise ? afterRatio : roundEuro(cents(relief.decote))
  const afterDecote = Math.max(afterRatio - decote, 0)
  const abated = Cgi_1679_a.abattement({ millesimeIn: millesime(year), taxeIn: money(afterDecote) })
  if (association && !abated.montantConnu) throw new Error(`No rule of CGI art. 1679 A held for ${year}`)
  const abatement = association && abated.montantConnu ? afterDecote - cents(abated.taxeExigible) : 0
  return { franchise, decoteCents: decote, afterDecoteCents: afterDecote, abatementCents: abatement, dueCents: afterDecote - abatement }
}

/**
 * The 2502 of an employer with distinct sectors (notice 2502, line H: "Pour les salariés affectés de manière
 * permanente et exclusive à un secteur, le pourcentage d'imposition (ligne H) correspond au prorata spécifique [...]
 * Pour le personnel commun, on retient le pourcentage général"): one column a sector and one for the common staff,
 * each with its bases, its tax and its rapport (line 13 = G x H); the total column adds lines 13, then franchise,
 * décote and abattement apply to the total (lines 14 to 17).
 */
function computeBySectors(input: {
  year: number
  territory: PayrollTaxTerritory
  rates: { base: number; first: number; second: number }
  sectors: readonly PayrollTaxSectorColumnInput[]
  association: boolean
  instalmentsPaidCents?: number
  surplus?: PayrollTaxSurplusUse | null
}): PayrollTaxComputation {
  const { year, territory, rates } = input
  let increase = 0
  let regularised = true
  const sectorBases = input.sectors.map((s) => {
    const bases = bracketBases(year, territory, s.employeeBasesCents)
    if (bases.regularisation) increase += bases.regularisation.increaseCents
    else if (bases.base > 0) regularised = false
    return bases
  })
  const regularisation = territory === 'mainland' && regularised ? { months: HIGHER_RATES_MONTHS, increaseCents: increase } : null
  const common = input.sectors.find((s) => s.sectorId === null)
  // The 2502 of the year when @kledg/law holds its form: the columns, their total and lines 14 to 23 (`liquidationParSecteurs`)
  if (holdsMillesime(Ts2502_declaration, year)) {
    const zero = money(0)
    const r = Ts2502_declaration.liquidationParSecteurs({
      millesimeIn: millesimeIn(Ts2502_declaration, year, '2502-SD'),
      colonnesIn: input.sectors.map((s, i) => {
        const b = { baseACents: 0, baseA1Cents: 0, baseA2Cents: 0, baseBCents: 0, baseCCents: 0, ...formBases(territory, sectorBases[i]) }
        return { baseA: money(b.baseACents, 'baseACents'), baseA1: money(b.baseA1Cents, 'baseA1Cents'), baseA2: money(b.baseA2Cents, 'baseA2Cents'), baseB: money(b.baseBCents, 'baseBCents'), baseC: money(b.baseCCents, 'baseCCents'), pourcentageDImposition: decimal(s.ratioPercent) }
      }),
      employeurArticle1679AIn: input.association,
      acomptesVersesIn: money(Math.max(input.instalmentsPaidCents ?? 0, 0), 'instalmentsPaidCents'),
      soldeDejaVerseIn: zero,
      remboursementDejaDemandeIn: zero,
    })
    const baseOf = (l: { ligneA: Parameters<typeof cents>[0]; ligneB: Parameters<typeof cents>[0]; ligneC: Parameters<typeof cents>[0] }) => cents(territory === 'mainland' ? l.ligneA : territory === 'guadeloupe_martinique_reunion' ? l.ligneB : l.ligneC)
    const columns: PayrollTaxColumn[] = input.sectors.map((s, i) => {
      const l = r.lignesDesColonnes[i]
      return { sectorId: s.sectorId, label: s.label, baseCents: baseOf(l), firstBracketCents: cents(l.ligneA1), secondBracketCents: cents(l.ligneA2), grossCents: cents(l.ligneG), ratioPercent: s.ratioPercent, afterRatioCents: cents(l.ligneI) }
    })
    const surplus = input.surplus
      ? Ts2502_declaration.excedentDeVersement({
          millesimeIn: millesimeIn(Ts2502_declaration, year, '2502-SD'),
          ligneQIn: r.ligneQ,
          remboursementIn: money(Math.max(input.surplus.refundCents ?? 0, 0), 'refundCents'),
          imputationIn: money(Math.max(input.surplus.imputationCents ?? 0, 0), 'imputationCents'),
          reportIn: money(Math.max(input.surplus.carryForwardCents ?? 0, 0), 'carryForwardCents'),
        })
      : null
    // Line J (franchise) takes the whole tax of line I; a nil tax is within the franchise too.
    const franchise = cents(r.ligneJ) > 0 || cents(r.ligneI) === 0
    return {
      baseCents: baseOf(r),
      firstBracketCents: cents(r.ligneA1),
      secondBracketCents: cents(r.ligneA2),
      baseRateHundredths: rates.base,
      taxBaseCents: cents(r.ligneD0) + cents(r.ligneE) + cents(r.ligneF),
      taxFirstCents: cents(r.ligneD1),
      taxSecondCents: cents(r.ligneD2),
      grossCents: cents(r.ligneG),
      ratioPercent: common?.ratioPercent ?? 0,
      afterRatioCents: cents(r.ligneI),
      franchise,
      decoteCents: cents(franchise ? r.ligneJ : r.ligneK),
      afterDecoteCents: cents(r.ligneI) - cents(r.ligneJ) - cents(r.ligneK),
      abatementCents: cents(r.ligneL),
      dueCents: cents(r.ligneM),
      regularisation,
      columns,
      balance: {
        instalmentsPaidCents: cents(r.ligneN),
        toPayCents: cents(r.ligneP),
        surplusCents: cents(r.ligneQ),
        surplusUse: surplus ? { refundCents: cents(surplus.ligne22), imputationCents: cents(surplus.ligne22Bis), carryForwardCents: cents(surplus.ligne23), fullyAllocated: surplus.excedentReparti } : null,
      },
    }
  }
  // A year whose 2502 @kledg/law does not hold: the columns of the notice (line H) at the rates of the year, lines 14 to 17 on their total
  const totals = { A: 0, A1: 0, A2: 0, d0: 0, d1: 0, d2: 0, gross: 0, afterRatio: 0 }
  const columns: PayrollTaxColumn[] = []
  for (const [i, s] of input.sectors.entries()) {
    const col = columnOf(year, territory, rates, sectorBases[i], s.ratioPercent)
    for (const k of Object.keys(totals) as Array<keyof typeof totals>) totals[k] += col[k]
    columns.push({ sectorId: s.sectorId, label: s.label, baseCents: col.A, firstBracketCents: col.A1, secondBracketCents: col.A2, grossCents: col.gross, ratioPercent: s.ratioPercent, afterRatioCents: col.afterRatio })
  }
  const relief = reliefOf(year, totals.afterRatio, input.association)
  return {
    baseCents: totals.A,
    firstBracketCents: totals.A1,
    secondBracketCents: totals.A2,
    baseRateHundredths: rates.base,
    taxBaseCents: totals.d0,
    taxFirstCents: totals.d1,
    taxSecondCents: totals.d2,
    grossCents: totals.gross,
    ratioPercent: common?.ratioPercent ?? 0,
    afterRatioCents: totals.afterRatio,
    ...relief,
    regularisation,
    columns,
    balance: null,
  }
}

/**
 * The rapport of each distinct sector for the pay of `year` (BOI-TPS-TS-20-30 § 190 and § 200, @kledg/law
 * `Cgi_231.assietteParSecteurs`, read on 31 December): the receipts of the sector of the year before without a right to
 * deduct over all its receipts, truncated to the whole percent (§ 80, the employer's option, as for the general
 * rapport). The table of § 220 smooths the jump at the threshold of liability of the employer as a whole, which its
 * receipts decide (art. 231, 1): it is not applied to the rapport of a sector, which is the "prorata spécifique" of
 * line H. `baseCents`: the pay of the sector times its exact rapport, as the doctrine words the base. Null when the
 * doctrine is not held for the year (before its publication of 5 February 2025).
 */
export function sectorRatios(input: {
  year: number
  sectors: ReadonlyArray<{ payCents: number; totalReceiptsCents: number; nonDeductibleReceiptsCents: number }>
  commonPayCents: number
  totalReceiptsCents: number
  nonDeductibleReceiptsCents: number
}): { sectors: Array<{ ratioPercent: number; exactRatioPercent: number; baseCents: number }>; commonBaseCents: number; sources: TextSource[] } | null {
  const law = Cgi_231.assietteParSecteurs({
    dateAppreciationIn: date(`${input.year}-12-31`),
    secteursIn: input.sectors.map((s) => ({ remunerations: money(Math.max(s.payCents, 0)), recettesTotales: money(Math.max(s.totalReceiptsCents, 0)), recettesSansDroitADeduction: money(Math.min(Math.max(s.nonDeductibleReceiptsCents, 0), Math.max(s.totalReceiptsCents, 0))) })),
    remunerationsCommunesIn: money(Math.max(input.commonPayCents, 0)),
    recettesTotalesIn: money(Math.max(input.totalReceiptsCents, 0)),
    recettesSansDroitADeductionIn: money(Math.min(Math.max(input.nonDeductibleReceiptsCents, 0), Math.max(input.totalReceiptsCents, 0))),
  })
  if (!law.applicable) return null
  return {
    sectors: law.parSecteur.map((s) => ({ ratioPercent: Math.floor(percentOf4(s.rapport) + 1e-9), exactRatioPercent: percentOf4(s.rapport), baseCents: cents(s.assiette) })),
    commonBaseCents: cents(law.assietteCommune),
    // DOCTRINE: the link of the doctrine is not a version of a module (BOI-TPS-TS-20-30, § 190 and § 200, doctrine of 5 February 2025)
    sources: [{ label: 'BOI-TPS-TS-20-30, § 190 et § 200 (doctrine administrative)', url: 'https://bofip.impots.gouv.fr/bofip/5975-PGP.html/identifiant=BOI-TPS-TS-20-30-20250205' }],
  }
}

/** The kind of pay of Cgi_231.ExonérationsParNature for each kind Kledg records. */
const EXEMPT_NATURE: Record<PayrollTaxExemptKind, () => Cgi_231.NatureExoneree> = {
  partial_activity_or_unemployment: () => Cgi_231.NatureExoneree.ActivitePartielleOuChomage(UNIT),
  cae_or_contrat_avenir: () => Cgi_231.NatureExoneree.ContratAide(UNIT),
  cfa_teacher: () => Cgi_231.NatureExoneree.EnseignantCfa(UNIT),
  reserved_capital_increase: () => Cgi_231.NatureExoneree.AugmentationDeCapitalReservee(UNIT),
  technical_industrial_centre: () => Cgi_231.NatureExoneree.CentreTechniqueIndustriel(UNIT),
  consular_school_staff: () => Cgi_231.NatureExoneree.PersonnelEtablissementConsulaire(UNIT),
}

/**
 * The part of an employee's annual pay `payCents` of `year` that is exempt (CGI art. 231 bis D, N, R, S, U, V, through
 * Cgi_231.ExonérationsParNature, read on 31 December): the sums the employer qualified, each kind for the whole sum,
 * never more than the pay. Throws a French error when the law holds no version of an article for the year.
 */
export function exemptPayOf(year: number, payCents: number, exemptions: ReadonlyArray<{ kind: PayrollTaxExemptKind; payCents: number }>): number {
  if (!exemptions.some((e) => e.payCents > 0)) return 0
  const r = Cgi_231.exonerationsParNature({
    dateAppreciationIn: date(`${year}-12-31`),
    remunerationIn: money(payCents, 'payCents'),
    sommesIn: exemptions.map((e) => ({ nature: EXEMPT_NATURE[e.kind](), montant: money(e.payCents, 'payCents') })),
  })
  if (!r.applicable) {
    const kinds = [...new Set(exemptions.filter((e) => e.payCents > 0).map((e) => PAYROLL_TAX_EXEMPT_LABELS[e.kind]))].join(', ')
    throw new ValidationError(`Exonération de taxe sur les salaires non connue de Kledg pour ${year}\u00a0: ${kinds}.`)
  }
  return cents(r.partExoneree)
}

export type PayrollTaxFrequency = 'monthly' | 'quarterly' | 'annual'

/** Frequency of the relevés 2501 of `year` from the tax of the year before (ann. III art. 369, 1, @kledg/law `Cgian3_369.periodiciteVersements`). */
export function frequencyOf(year: number, previousYearTaxCents: number): PayrollTaxFrequency {
  const asOf = `${year}-01-01`
  if (textInForce(Cgian3_369, asOf) === null) throw new Error(`No rule of CGI ann. III art. 369 held for ${year}`)
  const law = Cgian3_369.periodiciteVersements({ dateAppreciationIn: date(asOf), taxeAnneePrecedenteIn: money(Math.max(previousYearTaxCents, 0)) })
  return FREQUENCIES[law.periodicite.tag]
}

const FREQUENCIES: Record<Cgian3_369.Periodicite['tag'], PayrollTaxFrequency> = { Annuelle: 'annual', Trimestrielle: 'quarterly', Mensuelle: 'monthly' }
const PERIODICITES: Record<PayrollTaxFrequency, Cgian3_369.Periodicite> = { annual: Cgian3_369.Periodicite.Annuelle(UNIT), quarterly: Cgian3_369.Periodicite.Trimestrielle(UNIT), monthly: Cgian3_369.Periodicite.Mensuelle(UNIT) }

/** An event of ann. III art. 369, 4, b and c as the Catala reads it. */
function evenementOf(event: PayrollTaxEvent | null | undefined): Cgian3_369.Evenement {
  if (!event) return Cgian3_369.Evenement.Aucun(UNIT)
  return event.kind === 'death' ? Cgian3_369.Evenement.Deces(date(event.date)) : Cgian3_369.Evenement.CessionOuCessation(date(event.date))
}

/** The day a relevé of the period ending on `periodEnd` is due: the 15th day after it (ann. III art. 369, 1, @kledg/law `Cgian3_369.dateLimiteVersement`). */
function releveDueDate(periodEnd: string): string {
  if (textInForce(Cgian3_369, periodEnd) === null) throw new Error(`No rule of CGI ann. III art. 369 held on ${periodEnd}`)
  return isoDate(Cgian3_369.dateLimiteVersement({ dateAppreciationIn: date(periodEnd), finPeriodeIn: date(periodEnd) }).dateLimite)
}

/** A transfer or an end of business (ann. III art. 369, 4, b) or the death of the employer (4, c) during the year, and its day. */
export interface PayrollTaxEvent {
  kind: 'transfer_or_end' | 'death'
  date: string
}

/**
 * Days of the relevés 2501 of a year ("dans les quinze premiers jours" of
 * the next month or quarter). Which periods carry a relevé is the law's
 * (ann. III art. 369, 2 and 4, @kledg/law `Cgian3_369.releveDeVersement`, as
 * the administration admits it, BOI-TPS-TS-40 § 260 and § 270): none for
 * the annual payment, none for December or Q4, none for a period ending on
 * or after a transfer, an end of business or a death in the year (the
 * annual return, due early, settles it).
 */
export function releveDates(year: number, frequency: PayrollTaxFrequency, event?: PayrollTaxEvent | null): Array<{ key: string; period: string; date: string }> {
  const pad = (n: number) => String(n).padStart(2, '0')
  const ends = (month: number) => `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`
  // An event of another year does not concern the relevés of this one
  const inYear = event && event.date.slice(0, 4) === String(year) ? event : null
  const periods =
    frequency === 'monthly'
      ? Array.from({ length: 12 }, (_, i) => ({ key: `${year}-${pad(i + 1)}`, end: ends(i + 1) }))
      : frequency === 'quarterly'
        ? [1, 2, 3, 4].map((q) => ({ key: `${year}-T${q}`, end: ends(q * 3) }))
        : []
  return periods
    .filter(({ end }) => {
      if (textInForce(Cgian3_369, end) === null) throw new Error(`No rule of CGI ann. III art. 369 held on ${end}`)
      return Cgian3_369.releveDeVersement({ dateAppreciationIn: date(end), periodiciteIn: PERIODICITES[frequency], finPeriodeIn: date(end), evenementIn: evenementOf(inYear) }).releveSelonLaDoctrine
    })
    .map(({ key, end }) => ({ key, period: key, date: releveDueDate(end) }))
}

/**
 * The annual declaration 2502 of the remunerations of `year`: 15 January of
 * the following year (CGI ann. III art. 369, 3). After a transfer or an end
 * of business in the year it is due within sixty days, after the death of
 * the employer within six months, and by 15 January of the following year
 * at the latest (art. 369, 4, b and c). `extendedDate`: the day the
 * administration admits instead (BOI-TPS-TS-40, § 50 and § 280), 31 January
 * of the following year, or the sixty days or six months when they end
 * before; null when it is not later than the legal day, or before the
 * publication of 24 June 2020. Both days are the Catala rules of
 * @kledg/law (`Cgian3_369.declarationAnnuelle`, `Cgian3_369.toleranceDeclarationAnnuelle`).
 */
export function annualDeclarationDate(year: number, event?: PayrollTaxEvent | null): { date: string; extendedDate: string | null; early: boolean } {
  const early = event !== null && event !== undefined && event.date.slice(0, 4) === String(year)
  const asOf = early ? event.date : `${year}-12-31`
  if (textInForce(Cgian3_369, asOf) === null) throw new Error(`No rule of CGI ann. III art. 369 held for ${year}`)
  if (!Number.isInteger(year) || year < 1 || year > 9998) throw new RangeError(`year must be a calendar year, got ${year}`)
  const input = { dateAppreciationIn: date(asOf), anneeTaxeIn: integer(year), evenementIn: evenementOf(early ? event : null) }
  const dueDate = isoDate(Cgian3_369.declarationAnnuelle(input).dateLimite)
  const tolerance = Cgian3_369.toleranceDeclarationAnnuelle(input)
  const admitted = tolerance.applicable ? isoDate(tolerance.dateAdmise) : null
  const extendedDate = admitted !== null && admitted > dueDate ? admitted : null
  return { date: dueDate, extendedDate, early }
}

/**
 * Exemption of the pay of a member of a VAT group (assujetti unique) under
 * CGI art. 231 A, for the pay of `year`: the member would not be liable on
 * its own and at least 90 % of the group's taxable turnover of the year
 * before opens a right to deduct. Null when the article does not apply yet
 * (in force from 16 February 2025).
 */
export function vatGroupExemption(input: { year: number; liableOnItsOwn: boolean; deductibleTurnoverCents: number; taxableTurnoverCents: number }): { exempt: boolean; deductibleSharePercent: number; sources: TextSource[] } | null {
  const result = Cgi_231_a.exonerationMembre({
    dateAppreciationIn: date(`${input.year}-12-31`),
    redevableHorsAssujettiUniqueIn: input.liableOnItsOwn,
    chiffreAffairesOuvrantDroitADeductionIn: money(input.deductibleTurnoverCents, 'deductibleTurnoverCents'),
    chiffreAffairesImposableIn: money(input.taxableTurnoverCents, 'taxableTurnoverCents'),
  })
  if (result.texte.tag === 'AucunTexte') return null
  const source = versionSource('CGI, art. 231 A', Cgi_231_a.versions, result.texte.tag)
  return { exempt: result.exoneration, deductibleSharePercent: percentOf4(result.partOuvrantDroit), sources: source ? [source] : [] }
}

/**
 * Rapport applied to the pay of a member of a VAT group that is liable only
 * because it is a member: it would not be liable on its own (its rapport is
 * 10 % or less) and is not exempt under art. 231 A. The group is "sans
 * incidence sur les autres impôts [...] dont sont redevables ses membres"
 * (CGI art. 256 C, III, 7, LEGIARTI000046872949; CIBS from 2027), so the
 * base is the member's pay times its own rapport (art. 231, 1: receipts
 * that did not open a right to deduct over all its receipts of the year
 * before), the receipts of its operations with the other members counted
 * as not opening a right to deduct, in the numerator and the denominator
 * (BOI-TVA-AU-30 §80). The rapport is the whole percent below (BOI-TPS-TS-20-30
 * §80, the employer's option), without the table of §220, which smooths
 * the jump at the 10 % threshold of a taxable person: a member is liable
 * whatever its rapport, so it applies as it is.
 */
export function vatGroupMemberRatioPercent(ratio: { truncatedPercent: number | null }): number {
  return ratio.truncatedPercent ?? 0
}

/**
 * A receipt from a sale of goods for the services ceiling (CGI art. 293 B, I, 2°): an account of 70 whose label in the
 * list of PCG art. 1121-1 says it sells goods (@kledg/law Pcg_1121_1.natureDesVentes, read for `asOf`; the list of the 2019
 * consolidation, Pcg2019_932_1.natureDesVentes, for the years before 2025): 701 to 703 and 707, and their rebates 7091, 7092 and
 * 7097. An account the label does not settle (70, 708 and 7098 "by operation"), an account outside 70, or a year no list
 * is held for (before 2019), counts as services: a company is never shown exempt by mistake.
 */
// 7093 is not in the list of PCG art. 1121-1: Kledg reads it as the rebates of 703 (products sold), as 7091 and 7092 follow 701 and 702
const KLEDG_GOODS_REBATE_ROOTS = ['7093']
function isSaleOfGoods(code: string, asOf: string): boolean {
  if (KLEDG_GOODS_REBATE_ROOTS.some((root) => code.startsWith(root))) return true
  const input = salesDigitsIn(code, asOf)
  const listed = Pcg_1121_1.natureDesVentes(input)
  const law = listed.applicable ? listed : Pcg2019_932_1.natureDesVentes(input)
  return law.applicable && law.nature.tag === 'VenteDeBiens'
}

/** The root (three digits) and subdivision (four digits, 0 when none) of an account code, as `natureDesVentes` takes them; 70 alone reads as 700. */
function salesDigitsIn(code: string, asOf: string): { dateAppreciationIn: ReturnType<typeof date>; racineIn: bigint; subdivisionIn: bigint } {
  const digits = /^\d*/.exec(code)?.[0] ?? ''
  const racineIn = digits === '70' ? BigInt(700) : digits.length >= 3 ? BigInt(digits.slice(0, 3)) : BigInt(-1)
  return { dateAppreciationIn: date(asOf), racineIn, subdivisionIn: digits.length >= 4 ? BigInt(digits.slice(0, 4)) : BigInt(0) }
}

/**
 * Receipts of a year as art. 231, 1 reads them: the credit balance of the
 * class 7 accounts, reversals (78) and transfers (79) left out, and the part
 * that is not a sale of goods (isSaleOfGoods, read on `asOf`, the last day
 * of that year), compared with the services ceiling.
 */
export function receiptsOf(accounts: ReadonlyArray<{ code: string; totalCents: number }>, asOf: string): { totalCents: number; servicesCents: number } {
  let totalCents = 0
  let servicesCents = 0
  for (const a of accounts) {
    if (!/^7[0-7]/.test(a.code)) continue
    totalCents += a.totalCents
    if (!isSaleOfGoods(a.code, asOf)) servicesCents += a.totalCents
  }
  return { totalCents: Math.max(totalCents, 0), servicesCents: Math.max(servicesCents, 0) }
}

/** A probe, not a legal value: receipts above any ceiling of the franchise (10 000 000 000 €), to read the rule alone. */
const RECEIPTS_PROBE = 1_000_000_000_000

/**
 * The VAT franchise ceilings the receipts of the year before are compared
 * with for the pay of `year` (CGI art. 231, 1, second paragraph: art. 293
 * B, I; CIBS art. L233-9 from 2027), from @kledg/law (`entrepriseFranchisee`
 * of Cgi_293_b and Cibs_l233_3, previous-year ceilings): 85 000 € in all and 37 500 € of services
 * (other than sales to eat on the premises, catering and lodging). The
 * higher ceilings of lawyers, authors and performers (293 B, I bis; CIBS
 * L233-10) are not applied: the cautious reading. Before 2025 the higher
 * ceilings of 293 B, I held when the receipts of the year before last did
 * not exceed the lower ones; Kledg does not read them and takes the lower
 * ceilings, the cautious reading too. Null before the first version held
 * (2002-03-31).
 */
export function franchiseCeilingsForPay(year: number): { totalCents: number; servicesCents: number } | null {
  const asOf = `${year}-12-31`
  const none = { toutesOperations: money(0), prestationsDeServices: money(0), operationsMetiers: money(0), autresOperations: money(0) }
  // PRODUCT: the receipts of the year before last are not read: taken above every ceiling, so that the lower ceilings apply (before 2025)
  const unread = { toutesOperations: money(RECEIPTS_PROBE), prestationsDeServices: money(RECEIPTS_PROBE), operationsMetiers: money(0), autresOperations: money(0) }
  const facts = { dateAppreciationIn: date(asOf), territoireIn: true, renonciationIn: false, chiffreAffairesAnneePrecedenteIn: none, chiffreAffairesAnneeEnCoursIn: none, chiffreAffairesPenultiemeAnneeIn: unread, activiteOcculteIn: false, outreMerIn: false, debutActiviteIn: absent }
  const law = Ordonnance_2025_1247_49.franchise({ ...facts, activiteIn: Cibs_l233_3.Activite.Generale(UNIT) })
  return law.code.tag !== 'AucunCode' ? { totalCents: centsOf(law.plafondPrincipal.anneeCivilePrecedente), servicesCents: centsOf(law.plafondSecondaire.anneeCivilePrecedente) } : null
}

/**
 * The receipts of the year before do not exceed the franchise ceilings: the
 * remunerations of `year` are exempt (CGI art. 231, 1, second paragraph).
 * False when Kledg holds no ceilings for the year: never exempt by mistake.
 */
export function withinFranchiseCeilings(year: number, receipts: { totalCents: number; servicesCents: number }): boolean {
  const ceilings = franchiseCeilingsForPay(year)
  return ceilings !== null && receipts.totalCents <= ceilings.totalCents && receipts.servicesCents <= ceilings.servicesCents
}

/**
 * Franchise and limit of the décote of art. 1679 on `asOf`, from @kledg/law
 * (`Cgi_1679.liquidation`). Null when the law holds no version that day.
 */
export function reliefAmounts(asOf: string): { franchiseCents: number; decoteLimitCents: number; url: string } | null {
  const url = textInForce(Cgi_1679, asOf)?.text?.url
  if (!url) return null
  const law = Cgi_1679.liquidation({ dateAppreciationIn: date(asOf), montantAnnuelIn: money(0) })
  return { franchiseCents: cents(law.seuilFranchise), decoteLimitCents: cents(law.seuilDecote), url }
}

/**
 * The reduction of the base of the CSG on pay (CSS art. L136-2, I), in
 * percent, for the pay of `year`: what the base of the taxe sur les salaires
 * leaves out. Null when the law holds no version.
 */
export function csgReductionPercent(year: number): number | null {
  if (!textInForce(Securite_sociale_l136_2, `${year}-12-31`)) return null
  return Math.round(percentOf4(Securite_sociale_l136_2.parametresReduction({ dateAppreciationIn: date(`${year}-12-31`) }).taux) * 100) / 100
}

/**
 * Nothing to file for a year (CGI ann. III art. 369, 5, @kledg/law
 * `Cgian3_369.dispenseDepot`): no relevé when the tax the employer expects
 * does not exceed the franchise of art. 1679 or, for an association, the
 * abattement of art. 1679 A; no annual declaration when the tax of the year
 * does not. `annualTaxCents` is the tax of the year after the rapport, before
 * franchise, décote and abattement (line of the 2502 the franchise is read
 * on); null when not known (rows saved before it), then the deadlines are
 * shown. Nothing to file either when the employer is not liable.
 */
export function nothingToFile(tax: { year: number; liable: boolean; known: boolean; annualTaxCents: number | null; association: boolean }): boolean {
  if (!tax.liable) return true
  if (!tax.known || tax.annualTaxCents === null) return false
  const asOf = `${tax.year}-12-31`
  const relief = reliefAmounts(asOf)
  const rules = payrollTaxYearRules(tax.year)
  if (!relief || (tax.association && !rules)) return false
  if (textInForce(Cgian3_369, asOf) === null) return false
  const abatementCents = tax.association && rules ? rules.associationAbatementCents : undefined
  return Cgian3_369.dispenseDepot({
    dateAppreciationIn: date(asOf),
    taxeAnnuelleIn: money(Math.max(tax.annualTaxCents, 0)),
    franchiseIn: money(relief.franchiseCents),
    beneficieAbattementIn: abatementCents !== undefined,
    abattementIn: money(abatementCents ?? 0),
  }).dispense
}

export const payrollTaxReference = (year: number) => `TS-${year}`

/** The months of a relevé period: `2026-03` one month, `2026-T1` the three months of the quarter. */
export function monthsOfPeriod(period: string): string[] {
  const quarter = /^(\d{4})-T([1-4])$/.exec(period)
  if (!quarter) return [period]
  const first = (Number(quarter[2]) - 1) * 3 + 1
  return [0, 1, 2].map((i) => `${quarter[1]}-${String(first + i).padStart(2, '0')}`)
}

export interface ReleveAmount {
  key: string
  period: string
  date: string
  /** Bases of the period from the payslips of Kledg, all employees. */
  baseCents: number
  /** Tax of the period after the rapport, rounded to the euro: what the relevé 2501 pays. */
  taxCents: number
}

/**
 * The tax each relevé 2501 of the year pays, from the bases of the payslips of each employee by month: the tax of
 * the period is that of the pay of the period with the limits of the brackets brought to the twelfths of the months
 * of the period (CGI ann. II art. 142, @kledg/law `Cgian2_142.taxeDuMois`, 1 month or 3), each employee apart, times the
 * rapport d'assujettissement, rounded to the euro.
 */
export function releveAmounts(input: {
  year: number
  frequency: PayrollTaxFrequency
  territory: PayrollTaxTerritory
  ratioPercent: number
  /** Base of each employee by month (yyyy-mm), from the payslips. */
  monthlyBases: ReadonlyArray<Readonly<Record<string, number>>>
  event?: PayrollTaxEvent | null
}): ReleveAmount[] {
  const periods = releveDates(input.year, input.frequency, input.event)
  return periods.map((p) => {
    const months = monthsOfPeriod(p.period)
    const periodEnd = months[months.length - 1]
    const asOf = `${periodEnd}-${String(new Date(Date.UTC(input.year, Number(periodEnd.slice(5)), 0)).getUTCDate()).padStart(2, '0')}`
    let baseCents = 0
    let taxCents = 0
    for (const bases of input.monthlyBases) {
      const pay = months.reduce((s, m) => s + Math.max(bases[m] ?? 0, 0), 0)
      if (pay === 0) continue
      const law = textInForce(Cgian2_142, asOf) ? Cgian2_142.taxeDuMois({ dateAppreciationIn: date(asOf), millesimeIn: millesime(input.year), territoireIn: TERRITORY[input.territory], remunerationIn: amount(pay, 'payCents'), periodeEnMoisIn: quantity(months.length, 'months') }) : null
      if (!law || !law.seuilsConnus) throw new Error(`No rule of CGI ann. II art. 142 held for ${input.year}`)
      baseCents += pay
      taxCents += cents(law.taxe)
    }
    return { key: p.key, period: p.period, date: p.date, baseCents, taxCents: roundEuro(Number((BigInt(taxCents) * BigInt(input.ratioPercent) * BigInt(2) + BigInt(100)) / BigInt(200))) }
  })
}
