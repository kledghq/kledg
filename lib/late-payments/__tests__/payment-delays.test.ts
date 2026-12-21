/**
 * The tables of the payment delays of the management report (C. com.
 * L441-14, D441-6, I; model of A441-2, annexes 4-1 and 4-2): invoices
 * unpaid at the closing by band of delay, their number, amount and share of
 * the purchases or turnover of the exercice. Fictitious figures.
 */

import { describe, expect, it } from 'vitest'
import { paymentDelaysReport } from '@kledg/law'
import { paymentDelaysTables, type DelayInvoice } from '../payment-delays'
import { buildApprovalPack } from '@/lib/approval/pack'
import { buildDocument } from '@/lib/approval/documents/build'
import { renderMarkdown } from '@/lib/approval/documents/markdown'
import { eur } from '@/lib/approval/documents/model'
import { complete, contextFor } from '@/lib/approval/__tests__/fixtures'

const invoice = (over: Partial<DelayInvoice>): DelayInvoice => ({ direction: 'SALE', creditNote: false, issueDate: '2025-10-01', dueDate: '2025-10-31', totalInclTaxCents: 120_000, paidAtClosingCents: 0, paymentDayUnknown: false, ...over })

const law = () => {
  const report = paymentDelaysReport({ asOf: '2025-12-31', certifiedAccounts: true })
  if (!report.applicable) throw new Error('paymentDelaysReport holds no version on 2025-12-31')
  return report
}

// Issued: 1 000 000 € of invoices of the year; received: 400 000 €
const INVOICES: DelayInvoice[] = [
  invoice({ issueDate: '2025-03-01', dueDate: '2025-03-31', totalInclTaxCents: 100_000_000 - 1_000_000, paidAtClosingCents: 100_000_000 - 1_000_000 }),
  // Due 31 December: not late at the closing, the indicative column of 0 day
  invoice({ issueDate: '2025-12-01', dueDate: '2025-12-31', totalInclTaxCents: 200_000 }),
  // 61 days late, half paid before the closing
  invoice({ issueDate: '2025-09-01', dueDate: '2025-10-31', totalInclTaxCents: 400_000, paidAtClosingCents: 200_000 }),
  // 30 days late
  invoice({ issueDate: '2025-11-01', dueDate: '2025-12-01', totalInclTaxCents: 300_000 }),
  // Issued the exercice before, 31 + 365 days late
  invoice({ issueDate: '2024-10-01', dueDate: '2024-11-30', totalInclTaxCents: 100_000 }),
  // A credit note: off the turnover, never unpaid
  invoice({ creditNote: true, issueDate: '2025-06-01', dueDate: '2025-06-01', totalInclTaxCents: 100_000 }),
  // Lettered without its payments: excluded (B)
  invoice({ issueDate: '2025-08-01', dueDate: '2025-08-31', totalInclTaxCents: 50_000, paymentDayUnknown: true }),
  // Issued after the closing: not read
  invoice({ issueDate: '2026-01-05', dueDate: '2026-01-05', totalInclTaxCents: 999_999 }),
  invoice({ direction: 'PURCHASE', issueDate: '2025-01-10', dueDate: '2025-02-10', totalInclTaxCents: 40_000_000 - 500_000, paidAtClosingCents: 40_000_000 - 500_000 }),
  invoice({ direction: 'PURCHASE', issueDate: '2025-11-15', dueDate: '2025-11-30', totalInclTaxCents: 500_000 }),
]

describe('payment delays of the management report (C. com. D441-6, I)', () => {
  const tables = paymentDelaysTables({ startDate: '2025-01-01', closingDate: '2025-12-31', invoices: INVOICES, law: law() })

  it('splits the invoices issued unpaid at the closing by band of delay', () => {
    const cells = Object.fromEntries(tables.issued.cells.map((c) => [c.band, c]))
    // Turnover of the year: the invoices of 2025, the credit note off, the one of 2026 left out
    expect(tables.issued.yearTotalCents).toBe(100_000_000 - 1_000_000 + 200_000 + 400_000 + 300_000 - 100_000 + 50_000)
    expect(cells.d0).toMatchObject({ count: 1, amountCents: 200_000 })
    expect(cells.d1).toMatchObject({ count: 1, amountCents: 300_000 })
    expect(cells.d31).toMatchObject({ count: 0, amountCents: 0 })
    expect(cells.d61).toMatchObject({ count: 1, amountCents: 200_000 })
    expect(cells.d91).toMatchObject({ count: 1, amountCents: 100_000 })
    expect(cells.total).toMatchObject({ label: 'Total (1 jour et plus)', count: 3, amountCents: 600_000 })
    // 6 000 € of 998 500 €: 0,60 %
    expect(cells.total.shareBp).toBe(Math.round((600_000 * 10_000) / tables.issued.yearTotalCents))
    expect(tables.issued.excluded).toEqual({ count: 1, amountCents: 50_000 })
  })

  it('reads the invoices received against the purchases', () => {
    const total = tables.received.cells.find((c) => c.band === 'total')!
    expect(tables.received.yearTotalCents).toBe(40_000_000)
    expect(total).toMatchObject({ count: 1, amountCents: 500_000, shareBp: 125 })
    expect(tables.delaysReference).toBe('legal')
  })

  it('refuses a presentation it does not draw', () => {
    const derogatory = paymentDelaysReport({ asOf: '2025-12-31', certifiedAccounts: true, derogatoryPresentation: true })
    if (!derogatory.applicable) throw new Error('no version')
    if (derogatory.presentation === 'unpaid-at-closing') return
    expect(() => paymentDelaysTables({ startDate: '2025-01-01', closingDate: '2025-12-31', invoices: INVOICES, law: derogatory })).toThrow()
  })

  it('puts the tables in the management report of a company whose accounts are certified, not otherwise', () => {
    const context = contextFor('SAS', { delayInvoices: { invoices: INVOICES, truncated: false } })
    const certified = complete({ hasAuditor: true, size: { category: 'medium', employees: 60 }, managementReport: { produce: true, activity: 'Ventes.', outlook: 'Stable.' } })
    const pack = buildApprovalPack(context, certified)
    expect(pack.managementReport.paymentDelays?.issued.cells.at(-1)?.amountCents).toBe(600_000)
    expect(pack.warnings.join(' ')).not.toContain('délais de paiement')
    const md = renderMarkdown(buildDocument('management-report', { context, details: certified, pack }))
    expect(md).toContain('Délais de paiement des fournisseurs et des clients')
    expect(md).toContain('| Montant total des factures concernées (TTC) |')
    expect(md).toContain(eur(600_000))
    expect(md).toContain('91 jours et plus')
    expect(md).toContain('dont la date de paiement n\'est pas connue\u00a0: émises, 1 pour')
    expect(md).toContain('attestation du commissaire aux comptes')
    // No auditor: no table
    const plain = buildApprovalPack(context, { ...certified, hasAuditor: false })
    expect(plain.managementReport.paymentDelays).toBeNull()
    expect(renderMarkdown(buildDocument('management-report', { context, details: certified, pack: plain }))).not.toContain('Délais de paiement')
  })

  it('warns when Kledg holds no invoice: the tables are empty', () => {
    const certified = complete({ hasAuditor: true, size: { category: 'medium', employees: 60 }, managementReport: { produce: true, activity: 'Ventes.', outlook: 'Stable.' } })
    const pack = buildApprovalPack(contextFor('SAS', { delayInvoices: { invoices: [], truncated: false } }), certified)
    expect(pack.managementReport.paymentDelays?.invoicesRead).toBe(0)
    expect(pack.warnings.join(' ')).toContain('Kledg ne tient aucune facture')
  })
})
