/** Payment of the pay (C. trav. art. L3241-1, D3241-1, L3242-1): cash above 1 500 € a month, a month without pay. */

import { describe, expect, it } from 'vitest'
import { CASH_PAYMENT_LIMIT_CENTS, salaryPaymentChecks, salaryPaymentMethodOf } from '../salary-payment'

describe('salaryPaymentChecks', () => {
  const payslips = [
    { employeeName: 'Alice Martin', netPayCents: 191_953 },
    { employeeName: 'Bob Durand', netPayCents: 120_000 },
  ]

  it('refuses cash above the monthly limit, employee by employee', () => {
    expect(CASH_PAYMENT_LIMIT_CENTS).toBe(150_000)
    const checks = salaryPaymentChecks({ month: '2026-03', paymentDate: '2026-03-31', method: 'cash', payslips })
    expect(checks).toHaveLength(1)
    expect(checks[0]).toMatchObject({ kind: 'cash_above_limit' })
    expect(checks[0].message).toMatch(/^Alice Martin\u00a0: net à payer de 1\u202f919,53\u00a0€, au-delà de 1\u202f500\u00a0€ par mois/)
    expect(salaryPaymentChecks({ month: '2026-03', paymentDate: null, method: 'transfer', payslips })).toEqual([])
    expect(salaryPaymentChecks({ month: '2026-03', paymentDate: null, method: 'cheque', payslips })).toEqual([])
  })

  it('flags a payment after the end of the next month (once a month, L3242-1)', () => {
    expect(salaryPaymentChecks({ month: '2026-03', paymentDate: '2026-04-30', method: 'transfer', payslips })).toEqual([])
    const late = salaryPaymentChecks({ month: '2026-03', paymentDate: '2026-05-04', method: 'transfer', payslips })
    expect(late).toEqual([{ kind: 'late_payment', message: expect.stringMatching(/après la fin du mois suivant/) }])
  })

  it('reads an unknown stored method as a transfer', () => {
    expect(salaryPaymentMethodOf('cash')).toBe('cash')
    expect(salaryPaymentMethodOf('bitcoin')).toBe('transfer')
  })
})
