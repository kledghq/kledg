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
 * the exercice is typed (the administration publishes it each quarter, by
 * closing date; LAW-MISSING in law-missing.ts). The interest is the debit balance of 6615. The sums are taken as
 * lent for the whole exercice: its months over twelve, or its days over
 * 365. The capital is the answer of the reduced rate question; when it is
 * not answered the worksheet computes as if it were paid up and says so.
 *
 * The add-back goes on line XZ of the 2058-A-SD ("Charges financières
 * (art. 39-1-3° et 212 bis du CGI)", notice n° 2032) and on line 330 of the
 * 2033-B-SD, box 247 ("Divers, dont intérêts excédentaires").
 *
 * Not covered: the second limit of art. 212, I for the interest paid to
 * related companies (the rate the company could have had from a bank when
 * it is higher), the cap on net financial charges of art. 212 bis, the
 * indexation clauses and the parent companies lending the proceeds of a
 * bond issue (art. 39, 1, 3°, third and fifth paragraphs).
 *
 * Sources: CGI art. 39, 1, 3° https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680;
 * notice n° 2032-NOT-SD 2026.
 */

import { partnerInterestLimit } from '@kledg/law'
import { addIsoDays, isoDateToUtc, utcDaysInclusive } from '@/lib/utils/date'
import type { Adjustment } from './compute'
import { liasseLinesOf } from './liasse-lines'
import type { FiscalYearDuration } from './rules'

export interface PartnerInterestInput {
  closing: string
  duration: FiscalYearDuration
  /** Interest booked on 6615 (debit balance). */
  interestPaidCents: number
  /** Average sums left with the company over the exercice; null: not known. */
  averageLoansCents: number | null
  /** Where the average comes from: typed by the user, or the 455 balances of the books. */
  averageFrom?: 'typed' | 'books'
  /** Limit rate of the exercice in hundredths of a percent (477 = 4,77 %); null: not typed. */
  rateBp: number | null
  /** Capital fully paid up; null: not answered. */
  capitalPaidUp: boolean | null
}

export interface PartnerInterest {
  interestPaidCents: number
  averageLoansCents: number | null
  averageFrom: 'typed' | 'books' | null
  rateBp: number | null
  /** Null when an input is missing: nothing is computed. */
  result: { interestAtLimitRateCents: number; deductibleCents: number; nonDeductibleCents: number; capitalAssumedPaidUp: boolean } | null
  adjustments: Adjustment[]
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

export function partnerInterest(input: PartnerInterestInput): PartnerInterest {
  const base = { interestPaidCents: input.interestPaidCents, averageLoansCents: input.averageLoansCents, averageFrom: input.averageLoansCents === null ? null : (input.averageFrom ?? 'typed'), rateBp: input.rateBp }
  if (input.interestPaidCents <= 0 || input.averageLoansCents === null || input.rateBp === null) return { ...base, result: null, adjustments: [] }
  const yearFraction = input.duration.months !== null ? input.duration.months / 12 : input.duration.days / 365
  const rule = partnerInterestLimit({
    asOf: input.closing,
    interestPaidCents: input.interestPaidCents,
    sumsLentCents: Math.max(input.averageLoansCents, 0),
    limitRate: input.rateBp / 10_000,
    yearFraction,
    capitalFullyPaidUp: input.capitalPaidUp !== false,
  })
  if (!rule.applicable) return { ...base, result: null, adjustments: [] }
  const result = { interestAtLimitRateCents: rule.interestAtLimitRateCents, deductibleCents: rule.deductibleCents, nonDeductibleCents: rule.nonDeductibleCents, capitalAssumedPaidUp: input.capitalPaidUp === null }
  if (rule.nonDeductibleCents <= 0) return { ...base, result, adjustments: [] }
  // 2033-B 330 with « dont » 247, 2058-A XZ (liasseAdjustmentLine)
  const lines = liasseLinesOf(input.closing, 'excessCurrentAccountInterest')
  return {
    ...base,
    result,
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
            : `Intérêts déductibles dans la limite de ${percent(input.rateBp)} % des sommes laissées par les associés (CGI, art. 39, 1, 3°), soit ${(rule.interestAtLimitRateCents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € pour l’exercice.${input.capitalPaidUp === null ? ' Calcul fait comme si le capital était entièrement libéré : répondez à la question, la déduction en dépend.' : ''} Les intérêts versés à une société liée suivent en plus l’article 212, que Kledg ne calcule pas.`,
      },
    ],
  }
}
