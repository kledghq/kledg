/**
 * Déclarations rectificatives (CorrectiveReturnsSection, page Obligations
 * en retard): a correction Kledg proposes after the books changed, with the
 * cost of correcting now from the pure assessment (corrective-return.ts,
 * @kledg/law); the president drafts it (PUT .../corrective-returns) or sets
 * it aside; a reader sees no button. The data comes from a mocked fetch.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { CorrectiveReturnsSection } from '../corrective-returns-section'
import { assessCorrection, type CorrectionFacts } from '@/lib/late-obligations/corrective-return'
import type { CorrectiveReturnsView } from '@/lib/late-obligations/corrective-returns.service'

const TODAY = '2026-12-19'
const FACTS: CorrectionFacts = {
  deadlineId: 'tva-ca3:2026-03',
  ruleId: 'tva-ca3',
  label: 'Déclaration de TVA de mars 2026',
  filingDueDate: '2026-04-21',
  dueDate: '2026-04-21',
  filedOn: '2026-04-20',
  paidOn: '2026-04-20',
  filedCents: 2_500_000_000,
  correctedCents: 2_600_000_000,
  periodEnd: '2026-03-31',
  conduct: 'good-faith',
  firstOffence: true,
  omissions: 0,
  correctionFiledOn: null,
}

const view = (): CorrectiveReturnsView => ({
  today: TODAY,
  items: [
    {
      deadlineId: FACTS.deadlineId,
      ruleId: FACTS.ruleId,
      label: FACTS.label,
      form: 'CA3',
      filedOn: FACTS.filedOn,
      state: 'proposed',
      origin: 'books',
      changedEntries: 2,
      filedCents: FACTS.filedCents,
      computedCents: FACTS.correctedCents,
      correction: { correctedCents: FACTS.correctedCents, conduct: 'good-faith', firstOffence: true, omissions: 0, reason: null, correctionFiledOn: null },
      assessment: assessCorrection(FACTS, TODAY),
    },
  ],
  filed: [{ deadlineId: 'das2:2025', label: 'DAS2 2025', form: 'DAS2', filedOn: '2026-05-10', filedCents: null }],
})

let fetchMock: ReturnType<typeof vi.fn>
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => respond(200, init?.method ? { item: null } : view()))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('CorrectiveReturnsSection', () => {
  it('shows a proposal with the cost from @kledg/law: duties, interest halved, no surcharge, the audit comparison and the limit', async () => {
    render(<CorrectiveReturnsSection companyId="c1" canWrite />)
    const card = (await screen.findByRole('heading', { name: 'Déclaration de TVA de mars 2026' })).closest('[data-slot="card"]') as HTMLElement
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/companies/c1/corrective-returns')
    expect(within(card).getByText('Proposée par Kledg')).toBeInTheDocument()
    expect(within(card).getByText(/2 écritures de la période validées après le dépôt/)).toBeInTheDocument()
    expect(within(card).getByText('Intérêt de retard')).toBeInTheDocument()
    expect(within(card).getByText(/réduit de 50/)).toBeInTheDocument()
    expect(within(card).getByText(/Régularisée pendant un contrôle/)).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'LPF, art. L176' })).toBeInTheDocument()
  })

  it('drafts the correction (PUT) and sets a proposal aside', async () => {
    render(<CorrectiveReturnsSection companyId="c1" canWrite />)
    const card = (await screen.findByRole('heading', { name: 'Déclaration de TVA de mars 2026' })).closest('[data-slot="card"]') as HTMLElement
    await userEvent.click(within(card).getByRole('button', { name: 'Préparer la rectificative' }))
    const dialog = await screen.findByRole('dialog', { name: 'Déclaration rectificative' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer le brouillon' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')).toBe(true))
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')!
    expect(JSON.parse(String((put[1] as RequestInit).body))).toMatchObject({ deadlineId: 'tva-ca3:2026-03', correctedCents: 2_600_000_000, conduct: 'good-faith', firstOffence: true, status: 'draft' })

    fetchMock.mockClear()
    await userEvent.click(screen.getByRole('button', { name: 'Écarter' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')).toBe(true))
    const dismiss = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')!
    expect(JSON.parse(String((dismiss[1] as RequestInit).body))).toEqual({ deadlineId: 'tva-ca3:2026-03', status: 'dismissed' })
  })

  it('offers no button to a reader', async () => {
    render(<CorrectiveReturnsSection companyId="c1" canWrite={false} />)
    await screen.findByRole('heading', { name: 'Déclaration de TVA de mars 2026' })
    expect(screen.queryByRole('button', { name: /Préparer la rectificative/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Écarter' })).toBeNull()
  })
})
