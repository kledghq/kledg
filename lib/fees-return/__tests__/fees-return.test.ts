/**
 * The amounts of the declaration of fees (DAS2) per beneficiary (rules.ts),
 * pure. Sources: CGI art. 240, 1 and 1 bis, art. 241;
 * BOI-BIC-DECLA-30-70-20 § 140 (threshold, @kledg/law Cgi_240.seuilDoctrinal:
 * 2 400 € from the payments of 2024, 1 200 € before), § 160 (sums paid in
 * the calendar year), § 170 (gross amount), § 300 and § 310 (allowances
 * and reimbursements shown apart). Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import * as Cgi_240 from '@kledg/law/Cgi_240'
import * as Das2_etat from '@kledg/law/Das2_etat'
import { cents, integer, money } from '@kledg/law/valeurs'
import { das2Form, feeColumns, feesAccounts, feesAllowanceAccounts, FEE_NATURES, onlineFormLimit } from '../law-missing'
import { feesPaid, natureOf, type FeesEntry, type FeesLine } from '../rules'

const accounts = feesAccounts('2026-12-31')
const allowanceRoots = feesAllowanceAccounts('2026-12-31').map((a) => a.number)

let n = 0
const line = (accountCode: string, debitEuros: number, creditEuros: number, over: Partial<FeesLine> = {}): FeesLine => ({ accountCode, auxiliary: null, auxiliaryLabel: null, debitCents: Math.round(debitEuros * 100), creditCents: Math.round(creditEuros * 100), letteringCode: null, ...over })
const supplier = (aux: string, debitEuros: number, creditEuros: number, letteringCode: string | null = null) => line('401000', debitEuros, creditEuros, { auxiliary: aux, auxiliaryLabel: `Fournisseur ${aux}`, letteringCode })
const entry = (date: string, lines: FeesLine[], over: Partial<FeesEntry> = {}): FeesEntry => ({ id: `e${++n}`, date, fiscalYearId: date < '2026-01-01' ? 'fy2025' : 'fy2026', opening: false, description: null, lines, ...over })

/** An invoice of a lawyer: 1 000 € HT of fees, 200 € of VAT, 1 200 € TTC. */
const lawyerInvoice = (date: string, letteringCode: string | null = null) => entry(date, [line('622600', 1_000, 0), line('445660', 200, 0), supplier('F-AVOCAT', 0, 1_200, letteringCode)])
const payment = (date: string, aux: string, euros: number, letteringCode: string | null = null) => entry(date, [supplier(aux, euros, 0, letteringCode), line('512000', 0, euros)])

const run = (entries: FeesEntry[], year = 2026, windowStart = '2025-01-01') => feesPaid({ year, windowStart, entries, accounts, allowanceRoots })

describe('law-missing of the DAS2', () => {
  it('maps the fee accounts to the columns of the declaration, the longest root first', () => {
    expect(accounts.map((a) => [a.number, a.nature])).toEqual([
      ['6226', 'fees'],
      ['6221', 'commissions'],
      ['6222', 'commissions'],
      ['6228', 'other'],
      ['6516', 'authorRights'],
      ['6511', 'inventorRights'],
      ['653', 'directorsFees'],
    ])
    expect(natureOf('622600', accounts, allowanceRoots)).toBe('fees')
    expect(natureOf('6251', accounts, allowanceRoots)).toBe('allowance-candidate')
    // Customs brokers (6224, BOI § 200), factoring (6225), legal deeds (6227): not declared
    for (const code of ['6224', '6225', '6227', '6064']) expect(natureOf(code, accounts, allowanceRoots)).toBeNull()
    expect(onlineFormLimit().beneficiaries).toBe(50)
  })

  it('lays the columns out as the form of the year of payment, from colonnesDeLEtat of the Das2 module', () => {
    const form = feeColumns(2026)
    expect(form.heldMillesime).toBe(2026)
    expect(form.columns.map((c) => c.nature)).toEqual([...FEE_NATURES])
    expect(form.columns.map((c) => [c.label, c.natureCode, c.zones])).toEqual([
      ['Honoraires et vacations', 'H', [4, 5]],
      ['Commissions', 'C', [4, 5]],
      ['Courtages', 'CO', [4, 5]],
      ['Ristournes', 'R', [4, 5]],
      ['Jetons de présence', 'JP', [4, 5]],
      ['Droits d’auteur', 'DA', [4, 5]],
      ['Droits d’inventeur', 'DI', [4, 5]],
      ['Autres rémunérations', 'AR', [4, 5]],
      ['Avantages en nature', null, [6]],
      ['Indemnités et remboursements', null, [7]],
    ])
    // No form held for 2024 nor 2027: the closest one, said
    expect(feeColumns(2024).heldMillesime).toBe(2025)
    expect(feeColumns(2027).heldMillesime).toBe(2026)
  })

  it('lists a beneficiary above 2 400 € on the form, and declares the sums VAT included (sommesAIndiquer, montantADeclarer)', () => {
    const listed = (yearCents: number) => Das2_etat.sommesAIndiquer({ millesimeIn: integer(2026), sommesDeLAnneeIn: money(yearCents) })
    expect([cents(listed(240_000).seuil), listed(240_000).aIndiquer]).toEqual([240_000, false])
    expect(listed(240_001).aIndiquer).toBe(true)
    // Above 2^31 cents
    expect(cents(Das2_etat.montantADeclarer({ millesimeIn: integer(2026), sommesToutesTaxesComprisesIn: money(3_000_000_000), retenueALaSourceIn: money(0) }).montant)).toBe(3_000_000_000)
    expect(das2Form(2024)).toBeNull()
  })

  it('reads the threshold from @kledg/law: more than 2 400 € from 2024, 1 200 € before', () => {
    const threshold = (year: number, paidCents: number) => {
      const r = Cgi_240.seuilDoctrinal({ anneeDeVersementIn: integer(year), sommesVerseesIn: money(paidCents) })
      return { thresholdCents: cents(r.seuil), toDeclare: r.aDeclarer }
    }
    expect(threshold(2026, 240_000)).toEqual({ thresholdCents: 240_000, toDeclare: false })
    expect(threshold(2026, 240_001)).toMatchObject({ toDeclare: true })
    expect(threshold(2023, 130_000)).toEqual({ thresholdCents: 120_000, toDeclare: true })
  })
})

describe('feesPaid', () => {
  it('declares what was paid in the year, VAT included, not what was billed', () => {
    // Billed in December 2025, paid in January 2026: 2026. Billed in December 2026, paid in 2027: not 2026.
    const result = run([lawyerInvoice('2025-12-10'), payment('2026-01-15', 'F-AVOCAT', 1_200), lawyerInvoice('2026-12-10'), payment('2027-01-10', 'F-AVOCAT', 1_200)])
    expect(result.beneficiaries).toHaveLength(1)
    expect(result.beneficiaries[0]).toMatchObject({ auxiliary: 'F-AVOCAT', lineLabel: 'Fournisseur F-AVOCAT', totalCents: 120_000, paidInYearCents: 120_000, unsettledCents: 0 })
    expect(result.beneficiaries[0].amounts.fees).toBe(120_000)
    expect(result.beneficiaries[0].payments).toEqual([{ entryId: expect.any(String), date: '2026-01-15', paidCents: 120_000, declaredCents: 120_000 }])
  })

  it('declares a part payment by the shares of the invoice it settles', () => {
    const result = run([lawyerInvoice('2026-03-01'), payment('2026-03-20', 'F-AVOCAT', 600)])
    expect(result.beneficiaries[0].amounts.fees).toBe(60_000)
  })

  it('splits an invoice of fees and costs: fees, allowances apart, nothing for the other lines', () => {
    // 2 000 € of fees, 300 € of travel billed with them (625), 100 € of supplies; VAT 480 €, 2 880 € TTC
    const invoice = entry('2026-04-01', [line('6226', 2_000, 0), line('6251', 300, 0), line('6064', 100, 0), line('44566', 480, 0), supplier('F-CONSEIL', 0, 2_880)])
    const result = run([invoice, payment('2026-04-30', 'F-CONSEIL', 2_880)])
    const b = result.beneficiaries[0]
    // Shares of the HT expense base (2 400 €), applied to the 2 880 € paid
    expect(b.amounts.fees).toBe(240_000)
    expect(b.amounts.allowances).toBe(36_000)
    expect(b.totalCents).toBe(276_000)
  })

  it('does not count the travel of a supplier that bills no fees, and lists only suppliers of fees', () => {
    const hotel = entry('2026-05-01', [line('6256', 500, 0), supplier('F-HOTEL', 0, 500)])
    const result = run([hotel, payment('2026-05-02', 'F-HOTEL', 500)])
    expect(result.beneficiaries).toEqual([])
  })

  it('counts each column: commissions, author rights, directors fees', () => {
    const invoice = entry('2026-06-01', [line('6222', 1_000, 0), line('6516', 500, 0), line('653', 300, 0), supplier('F-MULTI', 0, 1_800)])
    const b = run([invoice, payment('2026-06-15', 'F-MULTI', 1_800)]).beneficiaries[0]
    expect([b.amounts.commissions, b.amounts.authorRights, b.amounts.directorsFees]).toEqual([100_000, 50_000, 30_000])
  })

  it('settles the invoice it is lettered with first, then the oldest open one', () => {
    // A supply invoice first (no fee), then a fee invoice; the payment is lettered with the fee invoice
    const supplies = entry('2026-01-10', [line('6064', 1_200, 0), supplier('F-MIXTE', 0, 1_200)])
    const fees = entry('2026-02-10', [line('6226', 1_000, 0), line('44566', 200, 0), supplier('F-MIXTE', 0, 1_200, 'AB')])
    const lettered = run([supplies, fees, payment('2026-03-01', 'F-MIXTE', 1_200, 'AB')])
    expect(lettered.beneficiaries[0].totalCents).toBe(120_000)
    // Without lettering: first in, first out, the supply invoice is settled
    const fifo = run([supplies, fees, payment('2026-03-01', 'F-MIXTE', 1_200)])
    expect(fifo.beneficiaries[0].totalCents).toBe(0)
    expect(fifo.beneficiaries[0].paidInYearCents).toBe(120_000)
  })

  it('settles the opening balance first, a credit note without cash, and reports an advance beyond the invoices', () => {
    const opening = entry('2025-01-01', [supplier('F-AVOCAT', 0, 1_200), line('890000', 1_200, 0)], { opening: true })
    const laterOpening = entry('2026-01-01', [supplier('F-AVOCAT', 0, 9_999), line('890000', 9_999, 0)], { opening: true })
    const creditNote = entry('2026-03-05', [line('622600', 0, 500), line('445660', 0, 100), supplier('F-AVOCAT', 600, 0)])
    const result = run([opening, laterOpening, lawyerInvoice('2026-03-01'), creditNote, payment('2026-02-01', 'F-AVOCAT', 1_200), payment('2026-04-01', 'F-AVOCAT', 1_000)])
    const b = result.beneficiaries[0]
    // 1 200 € paid in February settle the opening balance (unknown nature): nothing declared; the credit note settles
    // 600 € of the March invoice, the April payment the 600 € left, and 400 € are an advance
    expect(b.amounts.fees).toBe(60_000)
    expect(b.paidInYearCents).toBe(220_000)
    expect(b.unsettledCents).toBe(40_000)
  })

  it('lists fees paid straight from the bank, without a supplier account, apart', () => {
    const direct = entry('2026-07-01', [line('6226', 800, 0), line('512000', 0, 800)], { description: 'Honoraires notaire' })
    const result = run([direct])
    expect(result.beneficiaries).toEqual([])
    expect(result.unidentified).toEqual([{ entryId: direct.id, date: '2026-07-01', description: 'Honoraires notaire', amounts: expect.objectContaining({ fees: 80_000 }), totalCents: 80_000 }])
    // Outside the year: not listed
    expect(run([direct], 2025).unidentified).toEqual([])
  })

  it('orders the beneficiaries by amount', () => {
    const big = entry('2026-01-05', [line('6226', 5_000, 0), supplier('F-B', 0, 5_000)])
    const small = entry('2026-01-05', [line('6226', 3_000, 0), supplier('F-A', 0, 3_000)])
    const result = run([small, big, payment('2026-01-20', 'F-A', 3_000), payment('2026-01-20', 'F-B', 5_000)])
    expect(result.beneficiaries.map((b) => b.auxiliary)).toEqual(['F-B', 'F-A'])
  })
})
