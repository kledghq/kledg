/**
 * What Kledg sends to Qonto for a sales invoice created there (GAPS 148):
 * the legal basis and the mention of an exempt line, the delivery date when
 * it differs from the invoice date. Fictitious data.
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { payloadOf } from '../create-in-qonto.service'

const line = (position: number, vatRateBp: number, vatExemption: string | null) => ({ position, label: `Ligne ${position}`, quantity: { toString: () => '1' }, unitPrice: { toString: () => '100' }, vatRateBp, vatExemption }) as never

const invoice = (over: object = {}) =>
  ({
    issueDate: new Date('2026-03-10T00:00:00Z'),
    dueDate: new Date('2026-04-09T00:00:00Z'),
    deliveryDate: null,
    qontoDraft: false,
    company: { vatExemptionMention: null },
    lines: [line(1, 0, 'training')],
    ...over,
  }) as never

describe('payload of a Qonto client invoice (GAPS 148)', () => {
  it('gives the legal basis and the mention of an exempt line', () => {
    const payload = payloadOf(invoice(), 'client', 'FR7600000000000000000000000')
    expect(payload.items[0]).toMatchObject({ vat_rate: '0', vat_exemption_reason: 'S261' })
    expect(payload.terms_and_conditions).toBe('Exonération de TVA, article 261, 4, 4° a du CGI')
    expect(payload).not.toHaveProperty('performance_start_date')
  })

  it('names the exempt lines of a mixed invoice and leaves the taxed ones alone', () => {
    const payload = payloadOf(invoice({ lines: [line(1, 2000, null), line(2, 0, 'training')] }), 'client', 'FR76')
    expect(payload.items[0]).not.toHaveProperty('vat_exemption_reason')
    expect(payload.terms_and_conditions).toBe('Exonération de TVA, article 261, 4, 4° a du CGI (ligne 2)')
  })

  it('gives the delivery date only when it differs from the invoice date', () => {
    expect(payloadOf(invoice({ deliveryDate: new Date('2026-03-02T00:00:00Z'), lines: [line(1, 2000, null)] }), 'c', 'FR76')).toMatchObject({ performance_start_date: '2026-03-02' })
    const same = payloadOf(invoice({ deliveryDate: new Date('2026-03-10T00:00:00Z'), lines: [line(1, 2000, null)] }), 'c', 'FR76')
    expect(same).not.toHaveProperty('performance_start_date')
    expect(same).not.toHaveProperty('terms_and_conditions')
  })
})
