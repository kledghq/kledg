/**
 * Budget page: "Suivi" (the comparison with the books) and "Saisie" (the
 * lines) are stacked sections, both visible, no tabs
 * (docs/design-system.md). Creating a budget brings its lines into view.
 * The comparison is built by the real pure module (lib/budgets/report.ts).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { BudgetPage } from '../budget-page'
import { buildBudgetComparison } from '@/lib/budgets/report'
import type { BudgetDetail } from '@/lib/budgets/manage-budgets.service'
import type { BudgetReport } from '@/lib/budgets/get-budget-report.service'

const FISCAL_YEAR = { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }
const FISCAL_YEARS = [{ ...FISCAL_YEAR, startDate: '2026-01-01T00:00:00.000Z', endDate: '2026-12-31T00:00:00.000Z' }]
const MONTHS = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
const planned = MONTHS.map(() => 10_000)
const DETAIL: BudgetDetail = {
  id: 'b1',
  fiscalYear: FISCAL_YEAR,
  tag: null,
  lineCount: 1,
  chargesCents: 120_000,
  produitsCents: 0,
  resultatCents: -120_000,
  months: MONTHS,
  editable: true,
  lines: [{ id: 'l1', accountPrefix: '6061', label: 'Fournitures', side: 'charges', amounts: [], recurringItems: [], plannedMonths: planned, annualCents: 120_000 }],
}
const REPORT: BudgetReport = {
  budgetId: 'b1',
  fiscalYear: FISCAL_YEAR,
  tag: null,
  ...buildBudgetComparison({ months: MONTHS, lines: [{ id: 'l1', accountPrefix: '6061', label: 'Fournitures', months: planned }], accounts: [] }),
}

describe('BudgetPage', () => {
  let created = true
  let axes: unknown[] = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/companies/acme/fiscal-years')) return new Response(JSON.stringify(FISCAL_YEARS), { status: 200 })
    if (init?.method === 'POST' && url === '/api/budgets') {
      created = true
      return new Response(JSON.stringify(DETAIL), { status: 201 })
    }
    if (url.startsWith('/api/analytics/axes')) return new Response(JSON.stringify(axes), { status: 200 })
    if (url.startsWith('/api/budgets?')) return new Response(JSON.stringify({ items: created ? [DETAIL] : [] }), { status: 200 })
    if (url.startsWith('/api/budgets/b1/report')) return new Response(JSON.stringify(REPORT), { status: 200 })
    if (url === '/api/budgets/b1') return new Response(JSON.stringify(DETAIL), { status: 200 })
    return new Response(JSON.stringify({ error: 'inattendu' }), { status: 500 })
  })

  beforeEach(() => {
    created = true
    axes = []
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('shows Suivi and Saisie one under the other, with no tabs', async () => {
    render(<BudgetPage companyId="acme" />)
    const suivi = await screen.findByRole('region', { name: 'Suivi' })
    const saisie = screen.getByRole('region', { name: 'Saisie' })
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(suivi.compareDocumentPosition(saisie) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(saisie).getByText('Lignes du budget')).toBeVisible()
    expect(within(saisie).getAllByText('Fournitures')[0]).toBeVisible()
    expect(within(suivi).getAllByText(/Fournitures/).length).toBeGreaterThan(0)
  })

  it('brings the lines into view after creating the budget', async () => {
    created = false
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    const user = userEvent.setup()
    render(<BudgetPage companyId="acme" />)
    await user.click(await screen.findByRole('button', { name: 'Créer le budget' }))
    const saisie = await screen.findByRole('region', { name: 'Saisie' })
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1))
    expect(scrollIntoView.mock.contexts[0]).toBe(saisie)
  })

  it('opens the budget of a tag from the link, and creates it for that tag (#197)', async () => {
    axes = [{ id: 'a1', name: 'Projet', archived: false, tags: [{ id: 't1', name: 'Nord', archived: false }], keys: [] }]
    const user = userEvent.setup()
    render(<BudgetPage companyId="acme" initialTagId="t1" />)
    // The company budget exists, the tag has none yet
    expect(await screen.findByText('Aucun budget pour « Nord » en 2026')).toBeVisible()
    expect(screen.getByLabelText('Budget de')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Créer le budget' }))
    const post = fetchMock.mock.calls.find(([url, init]) => url === '/api/budgets' && init?.method === 'POST')!
    expect(JSON.parse(post[1]!.body as string)).toMatchObject({ companyId: 'acme', fiscalYearId: 'fy26', template: 'posts', tagId: 't1' })
  })

  it('keeps the chosen project in the address, so a reload or a shared link opens it (#197)', async () => {
    axes = [{ id: 'a1', name: 'Projet', archived: false, tags: [{ id: 't1', name: 'Nord', archived: false }], keys: [] }]
    window.history.replaceState(null, '', '/acme/budget')
    const user = userEvent.setup()
    render(<BudgetPage companyId="acme" />)
    await user.click(await screen.findByRole('combobox', { name: 'Budget de' }))
    await user.click(await screen.findByRole('option', { name: 'Nord' }))
    expect(window.location.search).toBe('?tagId=t1')
    await user.click(screen.getByRole('combobox', { name: 'Budget de' }))
    await user.click(await screen.findByRole('option', { name: "Toute l'entreprise" }))
    expect(window.location.search).toBe('')
  })
})
