/**
 * The register of goods moved with another member state without a sale:
 * what Cgi_286_quater.registre, Cibs_l216_42.registre, Cibs_l216_43.registre and Cgi_1788_a.amende of @kledg/law say of each
 * movement (CGI art. 286 quater until 2026; CIBS art. L216-42 and L216-43
 * from 2027; CGI art. 1788 A for the fines).
 */

import { describe, expect, it } from 'vitest'
import { EU_REGISTER_SITUATIONS, euGoodsRegisterEntries, euGoodsRegisterFines } from '../eu-goods-register'

const movement = (situation: (typeof EU_REGISTER_SITUATIONS)[number], movedOn: string) => ({ id: situation, situation, memberState: 'DE', movedOn, description: 'Moules', quantity: null, valueCents: null, counterparty: null, closedOn: null })
const labels = (sources: Array<{ label: string }>) => sources.map((s) => s.label)

describe('euGoodsRegisterEntries', () => {
  it('asks the register for every situation in 2026, under CGI art. 286 quater', () => {
    const entries = euGoodsRegisterEntries(EU_REGISTER_SITUATIONS.map((s) => movement(s, '2026-06-01')))
    expect(entries.every((e) => e.required === true)).toBe(true)
    expect(labels(entries[0].sources)).toEqual(['CGI, art. 286 quater'])
  })

  it('moves to the CIBS in 2027: goods sent under L216-42, goods received under L216-43', () => {
    const [sent, , received, processing] = euGoodsRegisterEntries(EU_REGISTER_SITUATIONS.map((s) => movement(s, '2027-06-01')))
    expect(labels(sent.sources)).toEqual(['CIBS, art. L216-42'])
    expect(labels(received.sources)).toEqual(['CIBS, art. L216-43'])
    expect(labels(processing.sources)).toContain('CIBS, art. L216-43')
    expect(processing.required).toBe(true)
  })

  it('holds no rule before 2020', () => {
    expect(euGoodsRegisterEntries([movement('callOffStockSent', '2019-06-01')])[0]).toMatchObject({ required: null, sources: [] })
  })
})

describe('euGoodsRegisterFines', () => {
  it('gives 750 € for a register not kept and 15 € per omission (CGI art. 1788 A)', () => {
    expect(euGoodsRegisterFines('2027-06-01')).toMatchObject({ notKeptCents: 75_000, perOmissionCents: 1_500, sources: [expect.objectContaining({ label: 'CGI, art. 1788 A' })] })
  })
})
