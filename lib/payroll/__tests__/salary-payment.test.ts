/** Payment of the pay (C. trav. art. L3241-1, D3241-1, L3242-1): cash above 1 500 € a month, a month without pay. */

import { describe, expect, it } from 'vitest'
import { salaryPaymentChecks, salaryPaymentHint, salaryPaymentMethodOf } from '../salary-payment'

describe('salaryPaymentChecks', () => {
  const payslips = [
    { employeeName: 'Alice Martin', netPayCents: 191_953 },
    { employeeName: 'Bob Durand', netPayCents: 120_000 },
  ]

  it('refuses cash above the monthly limit, employee by employee', () => {
    const checks = salaryPaymentChecks({ month: '2026-03', paymentDate: '2026-03-31', method: 'cash', payslips })
    expect(checks).toHaveLength(1)
    expect(checks[0]).toMatchObject({ kind: 'cash_above_limit' })
    expect(checks[0].message).toMatch(/^Alice Martin\u00a0: net à payer de 1\u202f919,53\u00a0€, au-delà de 1\u202f500\u00a0€ par mois/)
    expect(salaryPaymentChecks({ month: '2026-03', paymentDate: null, method: 'transfer', payslips })).toEqual([])
    expect(salaryPaymentChecks({ month: '2026-03', paymentDate: null, method: 'cheque', payslips })).toEqual([])
  })

  it('takes the limit of the payment date, for any amount of cash', () => {
    const big = salaryPaymentChecks({ month: '2026-03', paymentDate: null, method: 'cash', payslips: [{ employeeName: 'Chloé Petit', netPayCents: 3_000_000_000 }, { employeeName: 'Dan Roux', netPayCents: 150_000 }] })
    expect(big).toHaveLength(1)
    expect(big[0].message).toMatch(/^Chloé Petit\u00a0: net à payer de 30\u202f000\u202f000\u00a0€, au-delà de 1\u202f500\u00a0€ par mois/)
  })

  it('counts the advance of the month in the cash limit (décret n° 85-1073, art. 2)', () => {
    const withAdvance = salaryPaymentChecks({ month: '2026-03', paymentDate: '2026-03-31', method: 'cash', payslips: [{ employeeName: 'Bob Durand', netPayCents: 120_000, advanceCents: 40_000 }] })
    expect(withAdvance).toEqual([{ kind: 'cash_above_limit', message: expect.stringMatching(/^Bob Durand\u00a0: paie du mois de 1\u202f600\u00a0€ avec l’acompte/) }])
    expect(salaryPaymentChecks({ month: '2026-03', paymentDate: '2026-03-31', method: 'cash', payslips: [{ employeeName: 'Bob Durand', netPayCents: 100_000, advanceCents: 50_000 }] })).toEqual([])
  })

  it('gives the cash limit of the day in the hint of the method', () => {
    expect(salaryPaymentHint('2026-03-01')).toBe('Au-delà de 1\u202f500\u00a0€ par mois, par chèque barré ou virement (C. trav., art. L3241-1).')
    expect(salaryPaymentHint('1990-03-01')).not.toMatch(/€/)
  })

  it('tells when no rule of L3241-1 is known on the day', () => {
    expect(salaryPaymentChecks({ month: '1990-03', paymentDate: '1990-03-31', method: 'cash', payslips })).toEqual([
      { kind: 'no_rule', message: expect.stringMatching(/Kledg ne connaît pas la règle de l’article L3241-1/) },
      { kind: 'no_rule', message: expect.stringMatching(/Kledg ne connaît pas la règle de l’article L3242-1/) },
    ])
  })

  it('flags a payment after the end of the next month (once a month, L3242-1)', () => {
    expect(salaryPaymentChecks({ month: '2026-03', paymentDate: '2026-04-30', method: 'transfer', payslips })).toEqual([])
    const late = salaryPaymentChecks({ month: '2026-03', paymentDate: '2026-05-04', method: 'transfer', payslips })
    expect(late).toEqual([{ kind: 'late_payment', message: expect.stringMatching(/après la fin du mois suivant/) }])
  })

  it('counts the month from the payment of the month before (L3242-1, monthlySalaryPayment)', () => {
    // Paid on the last day of each month: 30 April, then 31 May, is monthly.
    expect(salaryPaymentChecks({ month: '2026-05', paymentDate: '2026-05-31', previousPaymentDate: '2026-04-30', method: 'transfer', payslips })).toEqual([])
    expect(salaryPaymentChecks({ month: '2026-04', paymentDate: '2026-05-31', method: 'transfer', payslips })).toEqual([])
    const late = salaryPaymentChecks({ month: '2026-03', paymentDate: '2026-03-31', previousPaymentDate: '2026-02-05', method: 'transfer', payslips })
    expect(late).toEqual([{ kind: 'late_payment', message: expect.stringMatching(/plus d’un mois après la paie précédente du 5 février 2026 \(au plus tard le 5 mars 2026\)/) }])
  })

  it('tells when no rule of L3242-1 is known on the payment day', () => {
    expect(salaryPaymentChecks({ month: '1950-01', paymentDate: '1950-01-31', method: 'transfer', payslips })).toEqual([{ kind: 'no_rule', message: expect.stringMatching(/Kledg ne connaît pas la règle de l’article L3242-1/) }])
  })

  it('reads an unknown stored method as a transfer', () => {
    expect(salaryPaymentMethodOf('cash')).toBe('cash')
    expect(salaryPaymentMethodOf('bitcoin')).toBe('transfer')
  })
})
