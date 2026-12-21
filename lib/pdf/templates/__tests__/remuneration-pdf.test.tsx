/**
 * The remuneration PDF (lib/pdf/templates/remuneration-pdf.tsx) labels the PFU
 * with the rates the page shows: those of the dividends simulated (CGI art.
 * 200 A, prélèvements sociaux with the prélèvement de solidarité of CGI art.
 * 235 ter), GAPS 188.
 */

import { isValidElement, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

// Spy on the labels to see which dividends the PDF reads the rates on (the rates of 2026 do not vary with the amount).
vi.mock('@/lib/remuneration/breakdown', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/remuneration/breakdown')>()
  return { ...actual, taxationLabels: vi.fn(actual.taxationLabels) }
})
import { RemunerationPDF } from '../remuneration-pdf'
import { simulate } from '@/lib/remuneration/simulate'
import { simulatedDividendsCents, taxationLabels } from '@/lib/remuneration/breakdown'
import type { RemunerationInputs } from '@/lib/remuneration/schemas'
import type { RemunerationView } from '@/lib/remuneration/load-remuneration.service'

const k = (euros: number) => Math.round(euros * 100)

/** A SASU whose président holds the whole capital, single, no other income (fictitious figures). */
const SASU: RemunerationInputs = {
  resultBeforePayCents: k(100_000),
  status: 'assimile',
  reducedRate: true,
  reducedRateCeilingCents: k(42_500),
  legalReserveRequired: true,
  capitalCents: k(1_000),
  legalReserveCents: k(100),
  priorLossesCents: 0,
  shareBp: 10_000,
  premiumsCents: 0,
  currentAccountCents: 0,
  familySituation: 'single',
  otherIncomeCents: 0,
  dividendTaxation: 'best',
  distributionBp: 10_000,
  mixBp: 5_000,
  ceilingYear: 2026,
}

/** Every string of a rendered element tree, joined per element. */
function texts(node: ReactNode): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  if (Array.isArray(node)) return node.flatMap(texts)
  if (isValidElement<{ children?: ReactNode }>(node)) {
    const children = node.props.children
    const own = Array.isArray(children) && children.every((c) => typeof c === 'string' || typeof c === 'number') ? [children.join('')] : []
    return [...own, ...texts(children)]
  }
  return []
}

describe('remuneration PDF', () => {
  it('labels the PFU with the rates of the dividends simulated, as the page does (GAPS 188)', () => {
    const simulation = simulate(SASU)
    const view = { simulation, inputs: SASU, fiscalYear: { year: 2026 }, scenario: null, rulesYear: 2026, checks: [], sources: [] } as unknown as RemunerationView
    const all = texts(RemunerationPDF({ view, companyName: 'Exemple SASU', generatedOn: '2026-12-21' })).join('\n')
    expect(simulatedDividendsCents(simulation)).toBeGreaterThan(0)
    expect(vi.mocked(taxationLabels).mock.calls).toEqual([[2026, simulatedDividendsCents(simulation)]])
    const expected = taxationLabels(2026, simulatedDividendsCents(simulation)).pfu
    // CSG 10,6 % + CRDS 0,5 % + prélèvement de solidarité 7,5 % + 12,8 % of CGI art. 200 A
    expect(expected).toBe('Prélèvement forfaitaire unique (31,4\u00a0%)')
    expect(all).toContain(expected)
  })
})
