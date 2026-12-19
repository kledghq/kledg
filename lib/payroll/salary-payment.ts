/**
 * How and when the pay of a month is paid (C. trav. art. L3241-1, L3242-1,
 * alinéa 3; décret n° 85-1073 du 7 octobre 1985, art. 1 and 2; penalty
 * R3246-1): by transfer to an account of the employee, by crossed cheque or
 * in cash up to the monthly limit, in cash when the employee asks for it under
 * the limit, the advances in cash only at its request; once a month, with the
 * advance of the fortnight on request. The rules are those of @kledg/law
 * (salaryPaymentMethod, salaryCashAdvances, monthlySalaryPayment); this file
 * maps Kledg's settings and the employee's requests to them and words the checks. Pure, client-safe: the checks are shown on the payroll page and
 * returned to the MCP payroll tools; Kledg pays nothing.
 */

import { monthlySalaryPayment, salaryCashAdvances, salaryCashLimit, salaryPaymentMethod } from '@kledg/law'
import { formatEuros, formatLawDay } from '@/lib/utils/law-format'
import { addIsoDays, addIsoMonths } from '@/lib/utils/date'

export const SALARY_PAYMENT_METHODS = ['transfer', 'cheque', 'cash'] as const
export type SalaryPaymentMethod = (typeof SALARY_PAYMENT_METHODS)[number]

export const SALARY_PAYMENT_LABELS: Record<SalaryPaymentMethod, string> = {
  transfer: 'Virement sur un compte du salarié',
  cheque: 'Chèque barré',
  cash: 'Espèces',
}

export const salaryPaymentMethodOf = (value: string | null | undefined): SalaryPaymentMethod => SALARY_PAYMENT_METHODS.find((m) => m === value) ?? 'transfer'

/** The hint of the payment method field: the cash limit of the day, or none when @kledg/law holds no rule then. */
export function salaryPaymentHint(asOf: string): string {
  const limit = salaryCashLimit({ asOf })
  return limit.applicable ? `Au-delà de ${formatEuros(limit.limitCents)} par mois, par chèque barré ou virement (C. trav., art. L3241-1).` : 'Par chèque barré ou virement au-delà du plafond mensuel des paiements en espèces (C. trav., art. L3241-1).'
}

export interface SalaryPaymentCheck {
  kind: 'cash_above_limit' | 'cash_advance_without_request' | 'cash_request_refused' | 'late_payment' | 'fortnight_advance' | 'no_rule'
  message: string
  /** `info`: what the employer owes, not a fault (the advance of the fortnight asked for); otherwise a fault to fix. */
  level?: 'info'
}

/** Kledg's payment methods as @kledg/law salaryPaymentMethod names them. */
const LAW_METHOD = { transfer: 'transfer', cheque: 'crossed_cheque', cash: 'cash' } as const

/**
 * Whether L3242-1 covers the employee of a contract of `kind`. Its third alinéa leaves out homeworkers, seasonal,
 * intermittent and temporary workers (@kledg/law monthlySalaryPayment `excluded`): Kledg's kinds (permanent, fixed_term,
 * corporate_officer) hold none of them, a CDD being none of those by its kind alone. A corporate officer holds a
 * mandat social, not a contract of employment: the Code du travail, and so the monthly payment, does not govern it.
 */
export const monthlyPaymentExcluded = (kind: string | null | undefined): boolean => kind === 'corporate_officer'

/**
 * What the employer should fix in the payment of the month `month` (yyyy-mm), and what it owes:
 * - a pay paid in cash above the limit of L3241-1 (salaryPaymentMethod of @kledg/law, on the payment date or the month
 *   end), the pay of the month, all payments together; with an advance paid during the month, salaryCashAdvances
 *   (décret n° 85-1073, art. 2) decides on the net and the advance, and the advance in cash needs the employee's request;
 * - a pay under the limit paid by cheque or transfer to an employee who asked for cash (L3241-1, alinéa 3). A pay in
 *   cash under the limit without a request is not a fault: cash is one of the three methods of alinéa 1;
 * - a payment more than one month after the previous one (monthlySalaryPayment of @kledg/law, L3242-1), for the
 *   employees it covers (monthlyPaymentExcluded): after the payment date of the month before when it is recorded
 *   (`previousPaymentDate`), else after the end of the month of the pay, so a pay of March is late after 30 April;
 * - the advance of the fortnight, half the monthly pay, of an employee who asked for it (L3242-1, alinéa 3): said as
 *   owed, and as a fault when the advance paid in the month is lower.
 * Kledg holds no account of the employee: the transfer "à un compte dont le salarié est le titulaire ou le
 * cotitulaire" (L3241-1 from 27 December 2022) is not checked.
 */
export function salaryPaymentChecks(input: {
  month: string
  paymentDate: string | null
  previousPaymentDate?: string | null
  method: SalaryPaymentMethod
  payslips: ReadonlyArray<{ employeeName: string; netPayCents: number; advanceCents?: number; cashRequested?: boolean; advanceRequested?: boolean; contractKind?: string | null }>
}): SalaryPaymentCheck[] {
  const checks: SalaryPaymentCheck[] = []
  const monthEnd = addIsoDays(addIsoMonths(`${input.month}-01`, 1), -1)
  const asOf = input.paymentDate ?? monthEnd
  for (const p of input.payslips) {
    // The pay of the month, all payments together: the net paid at the end and the advance paid during the month.
    const advanceCents = p.advanceCents ?? 0
    const totalCents = p.netPayCents + advanceCents
    const requested = p.cashRequested ?? false
    if (input.method !== 'cash' && !requested) continue
    const rule =
      input.method === 'cash' && advanceCents > 0
        ? salaryCashAdvances({ asOf, totalPayCents: totalCents, requestedByEmployee: requested })
        : salaryPaymentMethod({ asOf, monthlyPayCents: totalCents, method: LAW_METHOD[input.method], cashRequestedByEmployee: requested })
    if (!rule.applicable) {
      checks.push({ kind: 'no_rule', message: `Paiement en espèces non vérifié au ${formatLawDay(asOf)}\u00a0: Kledg ne connaît pas la règle de l’article L3241-1 du Code du travail à cette date.` })
      break
    }
    if ('cashAdvancesAllowed' in rule) {
      if (rule.cashAdvancesAllowed) continue
      checks.push(
        totalCents > rule.cashLimitCents
          ? {
              kind: 'cash_above_limit',
              message: `${p.employeeName}\u00a0: paie du mois de ${formatEuros(totalCents)} avec l’acompte, au-delà de ${formatEuros(rule.cashLimitCents)} par mois le salaire et ses acomptes se paient par chèque barré ou par virement sur un compte du salarié, pas en espèces (C. trav., art. L3241-1 et D3241-1\u00a0; amende de la 3e classe, R3246-1).`,
            }
          : {
              kind: 'cash_advance_without_request',
              message: `${p.employeeName}\u00a0: acompte de ${formatEuros(advanceCents)} versé en espèces sans demande du salarié\u00a0: les acomptes ne se versent en espèces que sur sa demande (décret n° 85-1073 du 7 octobre 1985, art. 2). Notez sa demande sur sa fiche, ou versez l’acompte par chèque barré ou virement.`,
            },
      )
      continue
    }
    if (rule.compliant) continue
    checks.push(
      input.method === 'cash'
        ? {
            kind: 'cash_above_limit',
            message: `${p.employeeName}\u00a0: net à payer de ${formatEuros(totalCents)}, au-delà de ${formatEuros(rule.cashLimitCents)} par mois le salaire se paie par chèque barré ou par virement sur un compte du salarié, pas en espèces (C. trav., art. L3241-1 et D3241-1\u00a0; amende de la 3e classe, R3246-1).`,
          }
        : {
            kind: 'cash_request_refused',
            message: `${p.employeeName}\u00a0: le salarié a demandé à être payé en espèces et sa paie du mois, ${formatEuros(totalCents)}, ne dépasse pas ${formatEuros(rule.cashLimitCents)}\u00a0: elle lui est payée en espèces (C. trav., art. L3241-1, alinéa 3), pas par ${input.method === 'cheque' ? 'chèque' : 'virement'}.`,
          },
    )
  }
  // L3242-1 for the employees it covers: one month at most between two payments, and the advance of the fortnight on request
  const previousPaymentOn = input.previousPaymentDate ?? monthEnd
  const paymentOn = input.paymentDate ?? monthEnd
  let late: { latestPaymentOn: string } | null = null
  // Without payslips, the date of the period is still checked
  const covered = input.payslips.length > 0 ? input.payslips : [{ employeeName: '', netPayCents: 0 } as (typeof input.payslips)[number]]
  for (const p of covered) {
    const advanceCents = p.advanceCents ?? 0
    const monthly = monthlySalaryPayment({ asOf: paymentOn, excluded: monthlyPaymentExcluded(p.contractKind), monthlyPayCents: Math.max(p.netPayCents + advanceCents, 0), advanceRequested: p.advanceRequested ?? false, previousPaymentOn, paymentOn })
    if (!monthly.applicable) {
      if (input.paymentDate !== null) checks.push({ kind: 'no_rule', message: `Date de paiement non vérifiée au ${formatLawDay(paymentOn)}\u00a0: Kledg ne connaît pas la règle de l’article L3242-1 du Code du travail à cette date.` })
      break
    }
    if (!monthly.applies) continue
    if (input.paymentDate !== null && !monthly.compliant) late = { latestPaymentOn: monthly.latestPaymentOn }
    if (p.advanceRequested && monthly.advanceCents > 0) {
      const short = advanceCents < monthly.advanceCents
      checks.push({
        kind: 'fortnight_advance',
        message: `${p.employeeName}\u00a0: acompte de quinzaine demandé, ${formatEuros(monthly.advanceCents)}, la moitié de la rémunération mensuelle (C. trav., art. L3242-1, alinéa 3)\u00a0; ${advanceCents > 0 ? `acompte versé ${formatEuros(advanceCents)}` : 'aucun acompte versé'} ce mois.`,
        ...(short ? {} : { level: 'info' as const }),
      })
    }
  }
  if (late && input.paymentDate !== null)
    checks.push({
      kind: 'late_payment',
      message: input.previousPaymentDate
        ? `Paie versée le ${formatLawDay(input.paymentDate)}, plus d’un mois après la paie précédente du ${formatLawDay(input.previousPaymentDate)} (au plus tard le ${formatLawDay(late.latestPaymentOn)})\u00a0: le salaire se paie une fois par mois (C. trav., art. L3242-1, alinéa 3\u00a0; amende de la 3e classe, R3246-1).`
        : `Paie versée le ${formatLawDay(input.paymentDate)}, après la fin du mois suivant (${formatLawDay(late.latestPaymentOn)})\u00a0: le salaire se paie une fois par mois (C. trav., art. L3242-1, alinéa 3\u00a0; amende de la 3e classe, R3246-1).`,
    })
  return checks
}
