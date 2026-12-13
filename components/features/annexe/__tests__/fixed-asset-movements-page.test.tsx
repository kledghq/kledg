/**
 * Immobilisations et amortissements: the forms 2054, 2055 and 2033-C are
 * stacked on the page, each under its heading, all visible at once (no
 * tabs, docs/design-system.md). Data built by the real pure module
 * (lib/annexe/fixed-asset-report.ts).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { FixedAssetMovementsPage } from '../fixed-asset-movements-page'
import { buildFixedAssetReport } from '@/lib/annexe/fixed-asset-report'

const FISCAL_YEARS = [{ id: 'fy26', year: 2026, startDate: '2026-01-01T00:00:00.000Z', endDate: '2026-12-31T00:00:00.000Z', isClosed: false }]
const INPUT = {
  fiscalYear: { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' },
  lines: [
    { entryId: 'e1', reversalOfId: null, opening: false, code: '218300', debitCents: 240_000, creditCents: 0 },
    { entryId: 'e1', reversalOfId: null, opening: false, code: '404000', debitCents: 0, creditCents: 240_000 },
    { entryId: 'e2', reversalOfId: null, opening: false, code: '681120', debitCents: 40_000, creditCents: 0 },
    { entryId: 'e2', reversalOfId: null, opening: false, code: '281830', debitCents: 0, creditCents: 40_000 },
  ],
  impairmentCents: 0,
  balanceSheet: { grossCents: 240_000, depreciationCents: 40_000 },
  register: [
    {
      id: 'pc',
      label: 'Ordinateur',
      assetAccountCode: '218300',
      depreciationAccountCode: '281830',
      grossCents: 120_000,
      acquisitionDate: '2024-01-01',
      disposalDate: '2026-06-30',
      depreciationAtStartCents: 60_000,
      depreciationAtEndCents: 80_000,
      disposal: { kind: 'sale', priceCents: 50_000, depreciable: true, taxation: 'IS' },
    },
  ],
  draftEntries: 0,
} satisfies Parameters<typeof buildFixedAssetReport>[0]
const REPORT = buildFixedAssetReport(INPUT)
let report = REPORT

describe('FixedAssetMovementsPage', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('/api/companies/acme/fiscal-years')) return new Response(JSON.stringify(FISCAL_YEARS), { status: 200 })
        if (url.startsWith('/api/reports/fixed-asset-movements')) return new Response(JSON.stringify(report), { status: 200 })
        if (url.startsWith('/api/reports/liasse/answers')) return new Response(JSON.stringify({ fiscalYear: { id: 'fy26', year: 2026 }, answers: {}, updatedAt: null }), { status: 200 })
        return new Response(JSON.stringify({ error: 'inattendu' }), { status: 500 })
      }),
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    report = REPORT
  })

  it('stacks the forms, each under its heading, with no tabs', async () => {
    render(<FixedAssetMovementsPage companyId="acme" />)
    const headings = await screen.findAllByRole('heading', { level: 2 })
    expect(headings.map((h) => h.textContent)).toEqual(['2054, immobilisations', '2055, amortissements', '2033-C, régime simplifié', 'Plus et moins-values (2033-C cadre III, 2059-A)'])
    expect(screen.queryByRole('tablist')).toBeNull()
    // Every form table is in the page at once
    for (const caption of ['2054-SD, cadre A', '2054-SD, cadre B', '2055-SD, cadre A', '2033-C-SD, cadre I', '2033-C-SD, cadre II']) {
      expect(screen.getByRole('table', { name: caption })).toBeVisible()
    }
    const section2055 = screen.getByRole('region', { name: '2055, amortissements' })
    expect(within(section2055).getByRole('table', { name: '2055-SD, cadre A' })).toBeInTheDocument()
  })

  it('lists the exits of the year with their gain and the boxes of 2033-C cadre III', async () => {
    render(<FixedAssetMovementsPage companyId="acme" />)
    const disposals = await screen.findByRole('table', { name: "Plus et moins-values de l'exercice" })
    // Gross 1 200 €, depreciation 800 €, residual 400 €, price 500 €: gain 100 €
    const row = within(disposals).getAllByRole('row')[1]
    expect(row.textContent?.replace(/[\u00a0\u202f]/g, ' ')).toMatch(/Ordinateur.*Cession \(vente\).*1 200 €.*800 €.*400 €.*500 €.*100 €/)
    const totals = screen.getByRole('table', { name: '2033-C-SD, cadre III, totaux' })
    expect(within(totals).getByText('584')).toBeInTheDocument()
    expect(within(totals).getAllByText('Non suivi').length).toBeGreaterThan(0)
  })

  it('shows the typed columns 3 and 5, the lines 13 to 20 and the results of the 2059-A, and the components of the 2054', async () => {
    report = buildFixedAssetReport({
      ...INPUT,
      answers: { disposals2059A: { pc: { revaluedNetValue: 150_000 } }, otherItems2059A: { '14': { shortTerm: 30_000 } }, components2054: { L9: { components: 50_000 } } },
    })
    render(<FixedAssetMovementsPage companyId="acme" />)
    const disposals = await screen.findByRole('table', { name: "Plus et moins-values de l'exercice" })
    // Residual from the revalued net value: 1 500 - 800 = 700 €, gain 500 - 700 = -200 €
    const row = within(disposals).getAllByRole('row')[1]
    expect(row.textContent?.replace(/[\u00a0\u202f]/g, ' ')).toMatch(/Ordinateur.*1 200 €.*1 500 €.*800 €.*0 €.*700 €.*500 €.*-200 €/)
    const others = screen.getByRole('table', { name: '2059-A-SD, autres éléments' })
    expect(within(others).getByText(/Amortissements irrégulièrement différés/)).toBeInTheDocument()
    const results = screen.getByRole('table', { name: '2059-A-SD, résultats' })
    expect(within(results).getAllByRole('row')[1].textContent?.replace(/[\u00a0\u202f]/g, ' ')).toMatch(/Cadre A.*100 €/)
    expect(within(screen.getByRole('table', { name: '2054-SD, dont composants' })).getByText('L9')).toBeInTheDocument()
  })

  it('offers the grids of the 2054 and the 2059-A, with a row per asset that left in the year', async () => {
    render(<FixedAssetMovementsPage companyId="acme" />)
    fireEvent.click(await screen.findByRole('button', { name: /colonnes 3 et 5/ }))
    const grid = await screen.findByRole('table', { name: /colonnes 3 et 5/ })
    expect(within(grid).getByRole('textbox', { name: 'Ordinateur, Valeur nette réévaluée (col. 3)' })).toBeInTheDocument()
    for (const name of [/Cadre B, colonne 4/, /dont composants/, /lignes 13 à 20/]) expect(screen.getByRole('button', { name })).toBeInTheDocument()
  })
})
