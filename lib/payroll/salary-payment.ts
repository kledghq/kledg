/**
 * How and when the pay of a month is paid (C. trav. art. L3241-1, L3242-1,
 * alinéa 3; décret n° 85-1073 du 7 octobre 1985, art. 1 and 2; penalty
 * R3246-1): by transfer to an account of the employee or by crossed cheque,
 * in cash only at the employee's request and up to the monthly limit; once a
 * month. The cash limit is the one of @kledg/law (salaryPaymentMethod); this
 * file maps Kledg's settings to it and words the checks. Pure, client-safe: the checks are shown on the payroll page and
 * returned to the MCP payroll tools; Kledg pays nothing.
 */

import { salaryCashAdvances, salaryCashLimit, salaryPaymentMethod } from '@kledg/law'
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
  kind: 'cash_above_limit' | 'late_payment' | 'no_rule'
  message: string
}

/**
 * What the employer should fix in the payment of the month `month` (yyyy-mm): a pay paid in cash above the limit
 * of L3241-1 (salaryPaymentMethod of @kledg/law, on the payment date or the month end), and a payment date after
 * the end of the next month, which leaves a month without pay. The limit applies to the pay of the month, all
 * payments together: with an advance paid during the month, salaryCashAdvances (décret n° 85-1073, art. 2) decides
 * on the net and the advance. Kledg does not record whether the employee asked for cash: a cash payment under the
 * limit is not flagged.
 */
export function salaryPaymentChecks(input: { month: string; paymentDate: string | null; method: SalaryPaymentMethod; payslips: ReadonlyArray<{ employeeName: string; netPayCents: number; advanceCents?: number }> }): SalaryPaymentCheck[] {
  const checks: SalaryPaymentCheck[] = []
  const monthEnd = addIsoDays(addIsoMonths(`${input.month}-01`, 1), -1)
  const asOf = input.paymentDate ?? monthEnd
  if (input.method === 'cash') {
    for (const p of input.payslips) {
      // The pay of the month, all payments together: the net paid at the end and the advance paid during the month.
      const advanceCents = p.advanceCents ?? 0
      const totalCents = p.netPayCents + advanceCents
      const rule = advanceCents > 0 ? salaryCashAdvances({ asOf, totalPayCents: totalCents, requestedByEmployee: true }) : salaryPaymentMethod({ asOf, monthlyPayCents: totalCents, method: 'cash' })
      if (!rule.applicable) {
        checks.push({ kind: 'no_rule', message: `Paiement en espèces non vérifié au ${formatLawDay(asOf)}\u00a0: Kledg ne connaît pas la règle de l’article L3241-1 du Code du travail à cette date.` })
        break
      }
      const allowed = 'cashAdvancesAllowed' in rule ? rule.cashAdvancesAllowed : rule.compliant
      if (!allowed)
        checks.push({
          kind: 'cash_above_limit',
          message:
            advanceCents > 0
              ? `${p.employeeName}\u00a0: paie du mois de ${formatEuros(totalCents)} avec l’acompte, au-delà de ${formatEuros(rule.cashLimitCents)} par mois le salaire et ses acomptes se paient par chèque barré ou par virement sur un compte du salarié, pas en espèces (C. trav., art. L3241-1 et D3241-1\u00a0; amende de la 3e classe, R3246-1).`
              : `${p.employeeName}\u00a0: net à payer de ${formatEuros(totalCents)}, au-delà de ${formatEuros(rule.cashLimitCents)} par mois le salaire se paie par chèque barré ou par virement sur un compte du salarié, pas en espèces (C. trav., art. L3241-1 et D3241-1\u00a0; amende de la 3e classe, R3246-1).`,
        })
    }
  }
  // LAW-MISSING: a monthly payment rule (C. trav. art. L3242-1, alinéa 3) that accepts a payment on the last day of each month; monthlySalaryPayment of @kledg/law 0.42.0 gives 30 May as the latest day after a payment on 30 April, so a pay paid on 31 May is flagged. Kledg checks the payment is not after the last day of the next month.
  const nextMonthEnd = addIsoDays(addIsoMonths(`${input.month}-01`, 2), -1)
  if (input.paymentDate !== null && input.paymentDate > nextMonthEnd)
    checks.push({
      kind: 'late_payment',
      message: `Paie versée le ${formatLawDay(input.paymentDate)}, après la fin du mois suivant (${formatLawDay(nextMonthEnd)})\u00a0: le salaire se paie une fois par mois (C. trav., art. L3242-1, alinéa 3\u00a0; amende de la 3e classe, R3246-1).`,
    })
  return checks
}
