/**
 * How and when the pay of a month is paid (C. trav. art. L3241-1, L3242-1,
 * alinéa 3; penalty R3246-1): by transfer to an account of the employee or
 * by crossed cheque, in cash only at the employee's request and up to a
 * monthly amount set by decree (D3241-1); once a month. Pure, client-safe:
 * the checks are shown on the payroll page and returned to the MCP payroll
 * tools; Kledg pays nothing.
 */

import { formatEuros, formatLawDay } from '@/lib/utils/law-format'
import { addIsoDays, addIsoMonths } from '@/lib/utils/date'

export const SALARY_PAYMENT_METHODS = ['transfer', 'cheque', 'cash'] as const
export type SalaryPaymentMethod = (typeof SALARY_PAYMENT_METHODS)[number]

export const SALARY_PAYMENT_LABELS: Record<SalaryPaymentMethod, string> = {
  transfer: 'Virement sur un compte du salarié',
  cheque: 'Chèque barré',
  cash: 'Espèces',
}

// LAW-MISSING: monthly amount above which the pay is paid by crossed cheque or transfer, 1 500 € (C. trav. art. D3241-1, décret n° 2008-244), not in @kledg/law nor in the local LEGI copy
export const CASH_PAYMENT_LIMIT_CENTS = 150_000

export const salaryPaymentMethodOf = (value: string | null | undefined): SalaryPaymentMethod => SALARY_PAYMENT_METHODS.find((m) => m === value) ?? 'transfer'

export interface SalaryPaymentCheck {
  kind: 'cash_above_limit' | 'late_payment'
  message: string
}

/**
 * What the employer should fix in the payment of the month `month` (yyyy-mm): a net pay paid in cash above the
 * limit, and a payment date after the end of the next month, which leaves a month without pay.
 */
// LAW-MISSING: the monthly payment of L3242-1, alinéa 3 (once a month) as a rule of @kledg/law; Kledg checks the payment date is not after the last day of the next month
export function salaryPaymentChecks(input: { month: string; paymentDate: string | null; method: SalaryPaymentMethod; payslips: ReadonlyArray<{ employeeName: string; netPayCents: number }> }): SalaryPaymentCheck[] {
  const checks: SalaryPaymentCheck[] = []
  if (input.method === 'cash') {
    for (const p of input.payslips) {
      if (p.netPayCents > CASH_PAYMENT_LIMIT_CENTS)
        checks.push({
          kind: 'cash_above_limit',
          message: `${p.employeeName}\u00a0: net à payer de ${formatEuros(p.netPayCents)}, au-delà de ${formatEuros(CASH_PAYMENT_LIMIT_CENTS)} par mois le salaire se paie par chèque barré ou par virement sur un compte du salarié, pas en espèces (C. trav., art. L3241-1 et D3241-1\u00a0; amende de la 3e classe, R3246-1).`,
        })
    }
  }
  const nextMonthEnd = addIsoDays(addIsoMonths(`${input.month}-01`, 2), -1)
  if (input.paymentDate !== null && input.paymentDate > nextMonthEnd)
    checks.push({
      kind: 'late_payment',
      message: `Paie versée le ${formatLawDay(input.paymentDate)}, après la fin du mois suivant (${formatLawDay(nextMonthEnd)})\u00a0: le salaire se paie une fois par mois (C. trav., art. L3242-1, alinéa 3\u00a0; amende de la 3e classe, R3246-1).`,
    })
  return checks
}
