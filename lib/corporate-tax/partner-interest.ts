/**
 * Interest paid to the partners on the sums they leave with the company
 * (account 6615) that is not deductible (CGI art. 39, 1, 3°): the interest
 * is deductible "dans la limite de ceux calculés à un taux égal à la
 * moyenne annuelle des taux effectifs moyens pratiqués par les
 * établissements de crédit et les sociétés de financement pour des prêts à
 * taux variable aux entreprises, d'une durée initiale supérieure à deux
 * ans", and only when the capital is fully paid up (second paragraph).
 * `partnerInterestLimit` of @kledg/law. Pure, server side.
 *
 * The average of the sums left with the company over the exercice comes
 * from the books: the credit balance of the partners' current accounts
 * (455, `currentAccountAccounts`, PCG art. 1214-45) day by day, opening
 * included, averaged over the days of the exercice (a debit balance counts
 * as nothing left); the user may type another average. The limit rate of
 * the exercice is partnerInterestLimitRate of @kledg/law (the quarterly
 * average effective rates of the avis on usury, weighted by the months of
 * the exercice, rounded to the hundredth of a percent as the administration
 * publishes it); the user types it only for an exercice the law does not
 * cover (a month before 2019). The interest is the debit balance of 6615. The sums are taken as
 * lent for the whole exercice: its months over twelve, or its days over
 * 365. The capital is the answer of the reduced rate question; when it is
 * not answered the worksheet computes as if it were paid up and says so.
 *
 * The add-back goes on line XZ of the 2058-A-SD ("Charges financières
 * (art. 39-1-3° et 212 bis du CGI)", notice n° 2032) and on line 330 of the
 * 2033-B-SD, box 247 ("Divers, dont intérêts excédentaires").
 *
 * Then the limits of art. 212, I and 212 bis (`interestDeductionLimits` of
 * @kledg/law, which runs `relatedLoanInterest` then `netFinancialChargesCap`)
 * on the financial charges of the books after the add-back above. The
 * accounts are those of art. 212 bis, III, 2 (financialChargeAccounts and
 * financialChargeAccountsOf of @kledg/law): charges 661 but 6612, income
 * 7617, 7626, 7627 and 763. The conditional accounts (612, 6272, 665, 666,
 * 6861, 6862; 7621, 764, 765, 766, 768), of which only a part goes there by
 * a fact the number does not tell, are left out and listed for the user.
 * The tax EBITDA of art. 212 bis, II (`taxEbitda` of @kledg/law) comes from
 * the tax result before deficits and before the article, the depreciation
 * and the impairment provisions deducted net of their taxable reversals
 * (`EbitdaInputs`, read by the worksheet): above 3 M€ of net charges per
 * twelve months, the cap is the law's and the excess is added back on the
 * line of the 2058-A or 2033-B (`interestLimitsAdjustment`). A company with
 * net financial charges within 3 M€ and no loan from a related or associée
 * enterprise has nothing disallowed: the simple SASU, whose associé is a
 * natural person. Kledg does not tell which lender of 6615 is an enterprise
 * (no loan from a related enterprise is given to the law): with an associé
 * that is a legal person, the worksheet says so and the user adds the line
 * by hand. The carry-forward of disallowed charges and of unused capacity
 * (VIII) is not followed.
 *
 * Not covered: the indexation clauses and the parent companies lending the
 * proceeds of a bond issue (art. 39, 1, 3°, third and fifth paragraphs).
 *
 * Sources: CGI art. 39, 1, 3° https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680;
 * CGI art. 212, 212 bis; notice n° 2032-NOT-SD 2026.
 */

import { financialChargeAccounts, financialChargeAccountsOf, interestDeductionLimits, partnerInterestLimit, partnerInterestLimitRate, taxEbitda, type LawSource } from '@kledg/law'
import { addIsoDays, isoDateToUtc, utcDaysInclusive } from '@/lib/utils/date'
import type { Adjustment } from './compute'
import { liasseLinesOf } from './liasse-lines'
import type { FiscalYearDuration } from './rules'

export interface PartnerInterestInput {
  /** First day of the exercice. */
  opening: string
  closing: string
  duration: FiscalYearDuration
  /** Interest booked on 6615 (debit balance). */
  interestPaidCents: number
  /** Average sums left with the company over the exercice; null: not known. */
  averageLoansCents: number | null
  /** Where the average comes from: typed by the user, or the 455 balances of the books. */
  averageFrom?: 'typed' | 'books'
  /** Limit rate typed by the user in hundredths of a percent (477 = 4,77 %), used only when the law gives none; null: not typed. */
  rateBp: number | null
  /** Capital fully paid up; null: not answered. */
  capitalPaidUp: boolean | null
  /** Financial charges of the books for art. 212 and 212 bis (financialChargeBalances: 661 but 6612, the 6615 included), cents; default 0. */
  financialChargesCents?: number
  /** Financial income of the books of art. 212 bis, III (financialChargeBalances: 7617, 7626, 7627, 763), cents; default 0. */
  financialIncomeCents?: number
  /** The balances of the conditional accounts of art. 212 bis, III, left out (financialChargeBalances). */
  conditionalFinancial?: ConditionalFinancialBalances
  /** An associé is a legal person: its interest may fall under art. 212, I, which Kledg does not split. */
  legalPersonAssociate?: boolean
}

/** What art. 212, I and 212 bis (interestDeductionLimits) say of the exercice. */
export interface InterestLimits {
  /** Nothing excluded: no covered loan, net financial charges within their cap. */
  nothingDisallowed: boolean
  netChargesCents: number
  /** The higher of 3 M€ (per twelve months) and 30 % of the tax EBITDA, as the law reads it from the inputs Kledg gives. */
  capCents: number
  /** The tax EBITDA of art. 212 bis, II (taxEbitda); null before the worksheet gives its inputs. */
  taxEbitdaCents: number | null
  /** Added back on the return: the excess of the net financial charges over their cap; 0 before the tax EBITDA is known. */
  addBackCents: number
  /** The conditional accounts with a balance, left out of the charges and income. */
  conditional: ConditionalFinancialBalances
  /** An associé is a legal person: the interest paid to it may fall under art. 212, I. */
  legalPersonAssociate: boolean
  sources: LawSource[]
}

export interface PartnerInterest {
  interestPaidCents: number
  averageLoansCents: number | null
  averageFrom: 'typed' | 'books' | null
  /** Limit rate applied, hundredths of a percent; null when neither the law nor the user gives one. */
  rateBp: number | null
  /** law: partnerInterestLimitRate of @kledg/law; typed: the user's, for an exercice the law does not cover. */
  rateFrom: 'law' | 'typed' | null
  /** The quarters the law weighs, with their months and rates (hundredths of a percent), and its sources; null when the law gives no rate. */
  lawRate: { rateBp: number; quarters: Array<{ quarter: string; months: number; rateBp: number }>; sources: LawSource[] } | null
  /** Null when an input is missing: nothing is computed. */
  result: { interestAtLimitRateCents: number; deductibleCents: number; nonDeductibleCents: number; capitalAssumedPaidUp: boolean } | null
  /** Art. 212, I and 212 bis; null before the first version @kledg/law holds (exercices closed before 2019). */
  limits: InterestLimits | null
  adjustments: Adjustment[]
}

/** The conditional accounts of art. 212 bis, III with a balance: only a part goes to the financial charges or income, which Kledg cannot tell. */
export interface ConditionalFinancialBalances {
  chargesCents: number
  incomeCents: number
  accounts: string[]
}

const NO_CONDITIONAL: ConditionalFinancialBalances = { chargesCents: 0, incomeCents: 0, accounts: [] }

/**
 * The financial charges and income of CGI art. 212 bis, III, 2 in the books
 * on `closing`: each account whose number starts with one of
 * financialChargeAccounts goes to the lines financialChargeAccountsOf gives
 * it (a charge in debit, an income in credit); the conditional ones are
 * kept apart. `balances`: the signed balance (debit positive) of each
 * account of the year. Null when @kledg/law holds no version that day.
 */
export function financialChargeBalances(closing: string, balances: ReadonlyArray<{ code: string; balanceCents: number }>): { chargesCents: number; incomeCents: number; conditional: ConditionalFinancialBalances; sources: LawSource[] } | null {
  const law = financialChargeAccounts({ asOf: closing })
  if (!law.applicable) return null
  const roots = law.accounts.flatMap((l) => l.accounts)
  let chargesCents = 0
  let incomeCents = 0
  const conditional = { chargesCents: 0, incomeCents: 0, accounts: [] as string[] }
  for (const { code, balanceCents } of balances) {
    if (balanceCents === 0 || !roots.some((r) => code.startsWith(r))) continue
    const lines = financialChargeAccountsOf({ asOf: closing, account: code })
    const line = lines.applicable ? lines.accounts[0] : undefined
    if (!line) continue
    const cents = line.side === 'charge' ? balanceCents : -balanceCents
    if (line.conditional) {
      if (line.side === 'charge') conditional.chargesCents += cents
      else conditional.incomeCents += cents
      conditional.accounts.push(code)
    } else if (line.side === 'charge') chargesCents += cents
    else incomeCents += cents
  }
  return { chargesCents: Math.max(chargesCents, 0), incomeCents: Math.max(incomeCents, 0), conditional, sources: law.sources }
}

/** The inputs of the tax EBITDA of art. 212 bis, II, from the worksheet (cents). */
export interface EbitdaInputs {
  /** Tax result before deficits and before art. 212 bis (a loss is negative). */
  taxResultCents: number
  /** II, 2°: depreciation deducted, and its taxable reversals. */
  depreciationDeductedCents: number
  depreciationReversalsCents: number
  /** II, 3°: impairment provisions deducted, and their taxable reversals. */
  impairmentProvisionsDeductedCents: number
  impairmentProvisionReversalsCents: number
}

/**
 * Art. 212, I and 212 bis on the financial charges left after the add-back
 * of art. 39, 1, 3° (interestDeductionLimits of @kledg/law), with no loan
 * from a related enterprise; with `ebitda`, the cap of 30 % of the tax
 * EBITDA (taxEbitda) and the add-back of the excess. Null when the law
 * holds no version that day.
 */
export function interestLimitsOf(input: Pick<PartnerInterestInput, 'closing' | 'duration' | 'financialChargesCents' | 'financialIncomeCents' | 'legalPersonAssociate' | 'conditionalFinancial'>, partnerNonDeductibleCents: number, limitRate: number | null, ebitda?: EbitdaInputs): InterestLimits | null {
  const financialChargesCents = Math.max((input.financialChargesCents ?? 0) - partnerNonDeductibleCents, 0)
  const financialIncomeCents = Math.max(input.financialIncomeCents ?? 0, 0)
  const ebitdaLaw = ebitda ? taxEbitda({ asOf: input.closing, financialChargesCents, financialIncomeCents, ...ebitda }) : null
  const law = interestDeductionLimits({
    asOf: input.closing,
    financialChargesCents,
    financialIncomeCents,
    exerciceMonths: input.duration.months ?? (input.duration.days * 12) / 365,
    ...(limitRate !== null ? { limitRate } : {}),
    ...(ebitdaLaw?.applicable
      ? { taxResultCents: ebitda!.taxResultCents, depreciationCents: ebitdaLaw.netDepreciationCents, impairmentProvisionsCents: ebitdaLaw.netImpairmentProvisionsCents }
      : {}),
  })
  if (!law.applicable) return null
  return {
    nothingDisallowed: law.nothingDisallowed,
    netChargesCents: law.netCharges.netChargesCents,
    capCents: law.netCharges.capCents,
    taxEbitdaCents: ebitdaLaw?.applicable ? ebitdaLaw.taxEbitdaCents : null,
    addBackCents: ebitdaLaw?.applicable ? law.addBackCents : 0,
    conditional: input.conditionalFinancial ?? NO_CONDITIONAL,
    legalPersonAssociate: input.legalPersonAssociate ?? false,
    sources: law.sources,
  }
}

/**
 * The add-back of art. 212 bis once the tax EBITDA is known: the excess of
 * the net financial charges over their cap, on line XZ of the 2058-A-SD
 * ("Charges financières (art. 39-1-3° et 212 bis du CGI)") or line 330 of
 * the 2033-B-SD. None when nothing is disallowed.
 */
export function interestLimitsAdjustment(limits: InterestLimits | null, closing: string): Adjustment | null {
  if (!limits || limits.addBackCents <= 0) return null
  const lines = liasseLinesOf(closing, 'excessCurrentAccountInterest')
  const euros = (cents: number) => (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return {
    id: 'interest-limits',
    kind: 'reintegration',
    origin: 'books',
    label: 'Charges financières nettes au-delà de leur plafond (CGI, art. 212 bis)',
    amountCents: limits.addBackCents,
    form: lines.form,
    source: null,
    hint: `Charges financières nettes de ${euros(limits.netChargesCents)} € pour un plafond de ${euros(limits.capCents)} €, le plus élevé de 3 millions d’euros et de 30 % de l’EBITDA fiscal (${euros(limits.taxEbitdaCents ?? 0)} €) ; l’excédent n’est pas déductible cet exercice (CGI, art. 212 bis, I et II). Kledg ne suit pas son report sur les exercices suivants (VIII).`,
  }
}

/** One day's movement of the partners' current accounts: credits less debits. */
export interface CurrentAccountMovement {
  date: string
  netCreditCents: number
}

/**
 * The average credit balance of the partners' current accounts over the
 * days of an exercice, in cents: the opening credit balance (`openingCents`,
 * signed, credit positive) moved by each day's movements, a debit balance
 * counting as zero, each day weighted the same. Movements outside the
 * exercice are ignored.
 */
export function averageSumsLeftCents(input: { startDate: string; endDate: string; openingCents: number; movements: readonly CurrentAccountMovement[] }): number {
  const days = utcDaysInclusive(isoDateToUtc(input.startDate), isoDateToUtc(input.endDate))
  if (days <= 0) return 0
  const byDay = new Map<string, number>()
  for (const m of input.movements) {
    if (m.date < input.startDate || m.date > input.endDate) continue
    byDay.set(m.date, (byDay.get(m.date) ?? 0) + m.netCreditCents)
  }
  let balance = input.openingCents
  // Sum of the end-of-day balances (BigInt: a large balance over 366 days passes 2^53 cents only in theory, kept exact)
  let total = BigInt(0)
  let day = input.startDate
  for (let i = 0; i < days; i++) {
    balance += byDay.get(day) ?? 0
    total += BigInt(Math.max(balance, 0))
    day = addIsoDays(day, 1)
  }
  const n = BigInt(days)
  return Number((total * BigInt(2) + n) / (n * BigInt(2)))
}

const percent = (bp: number) => (bp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** The limit rate of CGI art. 39, 1, 3° for the exercice (partnerInterestLimitRate of @kledg/law); null when the law covers none of it. */
export function lawLimitRate(opening: string, closing: string): PartnerInterest['lawRate'] {
  const law = partnerInterestLimitRate({ openingDate: opening, closingDate: closing })
  if (!law.applicable) return null
  const bp = (rate: number) => Math.round(rate * 10_000)
  return { rateBp: bp(law.roundedRate), quarters: law.quarters.map((q) => ({ quarter: q.quarter, months: q.months, rateBp: bp(q.rate) })), sources: law.sources }
}

export function partnerInterest(input: PartnerInterestInput): PartnerInterest {
  const lawRate = lawLimitRate(input.opening, input.closing)
  const rateBp = lawRate?.rateBp ?? input.rateBp
  const rateFrom = lawRate ? ('law' as const) : input.rateBp !== null ? ('typed' as const) : null
  const rate = rateBp === null ? null : rateBp / 10_000
  const base = { interestPaidCents: input.interestPaidCents, averageLoansCents: input.averageLoansCents, averageFrom: input.averageLoansCents === null ? null : (input.averageFrom ?? 'typed'), rateBp, rateFrom, lawRate }
  if (input.interestPaidCents <= 0 || input.averageLoansCents === null || rateBp === null) return { ...base, result: null, limits: interestLimitsOf(input, 0, rate), adjustments: [] }
  const yearFraction = input.duration.months !== null ? input.duration.months / 12 : input.duration.days / 365
  const rule = partnerInterestLimit({
    asOf: input.closing,
    interestPaidCents: input.interestPaidCents,
    sumsLentCents: Math.max(input.averageLoansCents, 0),
    limitRate: rateBp / 10_000,
    yearFraction,
    capitalFullyPaidUp: input.capitalPaidUp !== false,
  })
  if (!rule.applicable) return { ...base, result: null, limits: interestLimitsOf(input, 0, rate), adjustments: [] }
  const result = { interestAtLimitRateCents: rule.interestAtLimitRateCents, deductibleCents: rule.deductibleCents, nonDeductibleCents: rule.nonDeductibleCents, capitalAssumedPaidUp: input.capitalPaidUp === null }
  const limits = interestLimitsOf(input, rule.nonDeductibleCents, rate)
  if (rule.nonDeductibleCents <= 0) return { ...base, result, limits, adjustments: [] }
  // 2033-B 330 with « dont » 247, 2058-A XZ (liasseAdjustmentLine)
  const lines = liasseLinesOf(input.closing, 'excessCurrentAccountInterest')
  return {
    ...base,
    result,
    limits,
    adjustments: [
      {
        id: 'partner-interest',
        kind: 'reintegration',
        origin: 'books',
        label: 'Intérêts excédentaires des comptes courants d’associés (compte 6615)',
        amountCents: rule.nonDeductibleCents,
        form: lines.form,
        memo: { ...lines.memo, amountCents: rule.nonDeductibleCents, label: 'Dont intérêts excédentaires' },
        source: 'cgi39',
        hint:
          input.capitalPaidUp === false
            ? 'Le capital n’est pas entièrement libéré : aucun intérêt versé aux associés n’est déductible (CGI, art. 39, 1, 3°, deuxième alinéa).'
            : `Intérêts déductibles dans la limite de ${percent(rateBp)} % des sommes laissées par les associés (CGI, art. 39, 1, 3°), soit ${(rule.interestAtLimitRateCents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € pour l’exercice.${input.capitalPaidUp === null ? ' Calcul fait comme si le capital était entièrement libéré : répondez à la question, la déduction en dépend.' : ''} Les intérêts versés à une entreprise liée ou associée suivent en plus l’article 212, I.`,
      },
    ],
  }
}
