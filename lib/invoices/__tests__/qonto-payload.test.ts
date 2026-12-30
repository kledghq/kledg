/**
 * What Kledg sends to Qonto for a sales invoice created there (GAPS 148):
 * the legal basis and the mention of an exempt line, the delivery date when
 * it differs from the invoice date. Fictitious data.
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { customerSelfAssesses, payloadOf } from '../create-in-qonto.service'
import { zeroRatedOperationsOf } from '../zero-rated'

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
  it('carries the reference of the exemption of an intra-Community supply or an export (12°, exemptionReference)', () => {
    const goods = (position: number) => ({ ...(line(position, 0, null) as object), nature: 'GOODS' }) as never
    const payload = payloadOf(invoice({ lines: [goods(1)] }), 'c', 'FR76', { franchise: false, professionalCustomer: false, zeroRated: ['intra-eu-supply', 'export', 'service-outside-france'] })
    expect(payload.terms_and_conditions).toBe('Exonération de TVA, CGI, art. 262 ter, I (livraison intracommunautaire)\nExonération de TVA, CGI, art. 262, I (exportation)')
    expect(zeroRatedOperationsOf({ lines: [{ vatRateBp: 0, vatExemption: null, nature: 'GOODS' }, { vatRateBp: 0, vatExemption: null, nature: 'GOODS' }], tiers: { vatNumber: 'DE123456789', address: { country: 'DE' } } }, '2026-06-01')).toEqual(['intra-eu-supply'])
    expect(zeroRatedOperationsOf({ lines: [{ vatRateBp: 0, vatExemption: null, nature: 'GOODS' }], tiers: { vatNumber: null, address: { country: 'US' } } }, '2026-06-01')).toEqual(['export'])
    // Goods to a customer of another member state without a VAT number, or to a French customer: none
    expect(zeroRatedOperationsOf({ lines: [{ vatRateBp: 0, vatExemption: null, nature: 'GOODS' }], tiers: { vatNumber: null, address: { country: 'DE' } } }, '2026-06-01')).toEqual([])
    expect(zeroRatedOperationsOf({ lines: [{ vatRateBp: 2000, vatExemption: null, nature: 'GOODS' }], tiers: { vatNumber: null, address: { country: 'FR' } } }, '2026-06-01')).toEqual([])

    // A customer of Northern Ireland (address in GB, VAT prefix XI): an intra-Community supply of goods from 2021-01-01 (Protocol on Ireland and Northern Ireland art. 8 and 13), an export without the XI number
    const xi = { vatNumber: 'XI123456789', address: { country: 'GB' } }
    expect(zeroRatedOperationsOf({ lines: [{ vatRateBp: 0, vatExemption: null, nature: 'GOODS' }], tiers: xi }, '2026-06-01')).toEqual(['intra-eu-supply'])
    expect(zeroRatedOperationsOf({ lines: [{ vatRateBp: 0, vatExemption: null, nature: 'GOODS' }], tiers: { vatNumber: 'GB123456789', address: { country: 'GB' } } }, '2026-06-01')).toEqual(['export'])
    expect(zeroRatedOperationsOf({ lines: [{ vatRateBp: 0, vatExemption: null, nature: 'SERVICES' }], tiers: xi }, '2026-06-01')).toEqual(['service-outside-france'])
  })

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

  it('carries the franchise mention, and the recovery indemnity for a professional customer (GAPS 166, CO-073)', () => {
    const franchise = payloadOf(invoice({ lines: [line(1, 0, null)] }), 'c', 'FR76', { franchise: true, professionalCustomer: false })
    // CGI art. 293 E, II word for word (Cgi_293_e.consequencesFranchise of @kledg/law)
    expect(franchise.terms_and_conditions).toBe('TVA non applicable, article 293 B du CGI')
    const in2027 = payloadOf(invoice({ issueDate: new Date('2027-02-01T00:00:00Z'), lines: [line(1, 0, null)] }), 'c', 'FR76', { franchise: true, professionalCustomer: false })
    // From 2027 too: ordonnance n° 2025-1247, art. 15 defers the repeal of CGI art. 293 E, II and CIBS art. L233-21 prescribes no mention (GAPS 276)
    expect(in2027.terms_and_conditions).toBe('TVA non applicable, article 293 B du CGI')
    const professional = payloadOf(invoice({ lines: [line(1, 2000, null)] }), 'c', 'FR76', { franchise: false, professionalCustomer: true })
    expect(professional.terms_and_conditions).toBe('Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement\u00a0: 40\u00a0€ (C. com. art. L. 441-10 et D. 441-5).')
  })

  it('marks a service the customer self-assesses "Autoliquidation" (GAPS 177)', () => {
    const service = (vatRateBp: number, vatExemption: string | null = null, nature = 'SERVICES') => ({ vatRateBp, vatExemption, nature })
    const day = '2026-03-10'
    expect(customerSelfAssesses({ lines: [service(0)], tiers: { vatNumber: 'DE123456789' } }, day)).toBe(true)
    expect(customerSelfAssesses({ lines: [service(0)], tiers: { vatNumber: 'EL123456789' } }, '2027-03-10')).toBe(true)
    // French customer, customer outside the Union, no VAT number: not a reverse charge Kledg can tell
    expect(customerSelfAssesses({ lines: [service(0)], tiers: { vatNumber: 'FR40303265045' } }, day)).toBe(false)
    expect(customerSelfAssesses({ lines: [service(0)], tiers: { vatNumber: 'CHE123456789' } }, day)).toBe(false)
    expect(customerSelfAssesses({ lines: [service(0)], tiers: null }, day)).toBe(false)
    // Goods at 0 % (intra-Community supply), exempt or taxed services
    expect(customerSelfAssesses({ lines: [service(0, null, 'GOODS')], tiers: { vatNumber: 'DE123456789' } }, day)).toBe(false)
    expect(customerSelfAssesses({ lines: [service(0, 'training')], tiers: { vatNumber: 'DE123456789' } }, day)).toBe(false)
    expect(customerSelfAssesses({ lines: [service(2000)], tiers: { vatNumber: 'DE123456789' } }, day)).toBe(false)
    const payload = payloadOf(invoice({ lines: [line(1, 0, null)] }), 'c', 'FR76', { franchise: false, professionalCustomer: true, customerSelfAssesses: true })
    expect(payload.terms_and_conditions?.split('\n')[0]).toBe('Autoliquidation')
  })
})
