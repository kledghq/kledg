/**
 * Analytic tags in the entry form (#197): per class 6 or 7 line and per
 * active axis, a tag or an allocation key sent with the lines; on a draft
 * edit the saved tags fill the pickers, a split shows read-only with a link
 * to the entry page and is not sent, a tag removed is sent as an axis
 * without tag. Hidden without the right to change tags or without an active
 * axis. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('@/components/ui/date-picker', () => ({
  DatePicker: ({ id }: { id?: string }) => <input id={id} data-testid="date-picker" readOnly />,
}))
// A plain <select> for the account: Radix is exercised by the analytic pickers
vi.mock('@/components/features/accounting/account-combobox', () => ({
  AccountCombobox: ({ label, accounts, value, onValueChange }: { label: string; accounts: Array<{ id: string; code: string }>; value: string; onValueChange: (v: string) => void }) => (
    <select aria-label={label} value={value} onChange={(e) => onValueChange(e.target.value)}>
      <option value="none">Aucun</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.code}
        </option>
      ))}
    </select>
  ),
}))

import { EntryForm } from '../entry-form'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import type { EntryAnalytics } from '@/lib/analytics/set-entry-analytics.service'

const journals = [{ id: 'j-ac', code: 'AC', label: 'Achats' }]
const accounts = [
  { id: 'a-6064', code: '6064', label: 'Fournitures' },
  { id: 'a-512', code: '512000', label: 'Banque' },
]
const tag = (id: string, axisId: string, name: string, archived = false) => ({ id, axisId, name, archived, lineCount: 0 })
const AXES = [
  {
    id: 'ax1',
    name: 'Projet',
    archived: false,
    tags: [tag('t1', 'ax1', 'Nord'), tag('t2', 'ax1', 'Sud')],
    keys: [{ id: 'k1', axisId: 'ax1', name: 'Moitié', archived: false, shares: [{ tagId: 't1', tagName: 'Nord', percent: 50 }, { tagId: 't2', tagName: 'Sud', percent: 50 }] }],
  },
  { id: 'ax2', name: 'Site', archived: false, tags: [tag('t3', 'ax2', 'Lyon'), tag('t4', 'ax2', 'Paris')], keys: [] },
]

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

function serve({ axes = AXES, analytics }: { axes?: unknown; analytics?: EntryAnalytics } = {}) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method) return Response.json({ id: 'e1' }, { status: init.method === 'POST' ? 201 : 200 })
    if (url.startsWith('/api/analytics/axes')) return Response.json(axes)
    if (url === '/api/entries/e1/analytics') return analytics ? Response.json(analytics) : Response.json({ error: 'Erreur' }, { status: 500 })
    if (url.startsWith('/api/entries/next-number')) return Response.json({ nextNumber: 'AC-1' })
    if (url.includes('/fiscal-years')) return Response.json([{ id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }])
    if (url.startsWith('/api/accounts')) return Response.json(accounts)
    return Response.json({})
  })
}

const initialData = {
  journalId: 'j-ac',
  date: '2026-03-02',
  description: 'Fournitures',
  fiscalYearId: 'fy',
  lines: [
    { id: 'l1', accountId: 'a-6064', debit: 100, credit: 0, description: 'Papier' },
    { id: 'l2', accountId: 'a-512', debit: 0, credit: 100, description: 'Banque' },
  ],
}

function renderForm(props: { entryId?: string; roles?: string[] } = {}) {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions(props.roles ?? ['accountant'], false), roleLabel: 'Comptable' }}>
      <EntryForm companyId="c1" journals={journals} accounts={accounts} entryId={props.entryId} initialData={initialData} />
    </CompanyAccessProvider>,
  )
}

async function pick(user: ReturnType<typeof userEvent.setup>, label: string, option: string | RegExp) {
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(await screen.findByRole('option', { name: option }))
}

const submitted = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST' || init?.method === 'PATCH')
  return call ? { method: call[1].method as string, body: JSON.parse(call[1].body as string) } : null
}

describe('EntryForm analytic tags', () => {
  it('sends the tag and the key chosen on an expense line, nothing on the bank line', async () => {
    const user = userEvent.setup()
    serve()
    renderForm()
    const group = await screen.findByRole('group', { name: 'Analytique, ligne 1' })
    expect(screen.queryByRole('group', { name: 'Analytique, ligne 2' })).not.toBeInTheDocument()
    expect(screen.getByText(/enregistrez l'écriture puis utilisez la carte Analytique de sa page/)).toBeInTheDocument()

    await pick(user, 'Projet, ligne 1', 'Nord')
    await pick(user, 'Site, ligne 1', 'Aucune étiquette')
    // Keys of the axis are offered with their split
    await user.click(within(group).getByRole('combobox', { name: 'Projet, ligne 1' }))
    expect(await screen.findByRole('option', { name: 'Moitié (Nord 50 %, Sud 50 %)' })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(submitted()).not.toBeNull())
    const { method, body } = submitted()!
    expect(method).toBe('POST')
    expect(body.lines[0]).toEqual({ accountId: 'a-6064', debit: 100, credit: 0, description: 'Papier', analytics: [{ axisId: 'ax1', tagId: 't1' }] })
    expect(body.lines[1]).not.toHaveProperty('analytics')
    expect(body.lines[1]).not.toHaveProperty('lineId')
  })

  it('shows the saved tags of a draft, keeps a split read-only and sends a removed tag as an axis without tag', async () => {
    const user = userEvent.setup()
    serve({
      analytics: {
        entryId: 'e1',
        entryNumber: 'AC-1',
        status: 'draft',
        editable: true,
        axes: AXES as unknown as EntryAnalytics['axes'],
        history: [],
        lines: [
          {
            id: 'l1',
            accountCode: '6064',
            accountLabel: 'Fournitures',
            description: 'Papier',
            amountCents: 10_000,
            eligible: true,
            allocations: [
              { axisId: 'ax1', tagId: 't1', tagName: 'Nord', amountCents: 10_000 },
              { axisId: 'ax2', tagId: 't3', tagName: 'Lyon', amountCents: 6_000 },
              { axisId: 'ax2', tagId: 't4', tagName: 'Paris', amountCents: 4_000 },
            ],
          },
          { id: 'l2', accountCode: '512000', accountLabel: 'Banque', description: 'Banque', amountCents: -10_000, eligible: false, allocations: [] },
        ],
      },
    })
    renderForm({ entryId: 'e1' })
    const group = await screen.findByRole('group', { name: 'Analytique, ligne 1' })
    await waitFor(() => expect(within(group).getByRole('combobox', { name: 'Projet, ligne 1' })).toHaveTextContent('Nord'))
    // The default normalizer reads no-break spaces as spaces
    expect(within(group).getByText(/Répartie\s: Lyon 60\s%, Paris 40\s%/)).toBeInTheDocument()
    expect(within(group).getByRole('link', { name: "modifier sur la page de l'écriture" })).toHaveAttribute('href', '/c1/entries/e1')
    expect(within(group).queryByRole('combobox', { name: 'Site, ligne 1' })).not.toBeInTheDocument()

    await pick(user, 'Projet, ligne 1', 'Aucune étiquette')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(submitted()).not.toBeNull())
    const { method, body } = submitted()!
    expect(method).toBe('PATCH')
    // The split axis is not sent: the server keeps it
    expect(body.lines[0].analytics).toEqual([{ axisId: 'ax1' }])
    expect(body.lines[1]).not.toHaveProperty('analytics')
  })

  it('offers a picker again when the amount of a split line changes', async () => {
    const user = userEvent.setup()
    serve({
      analytics: {
        entryId: 'e1',
        entryNumber: 'AC-1',
        status: 'draft',
        editable: true,
        axes: AXES as unknown as EntryAnalytics['axes'],
        history: [],
        lines: [
          {
            id: 'l1',
            accountCode: '6064',
            accountLabel: 'Fournitures',
            description: 'Papier',
            amountCents: 10_000,
            eligible: true,
            allocations: [
              { axisId: 'ax2', tagId: 't3', tagName: 'Lyon', amountCents: 6_000 },
              { axisId: 'ax2', tagId: 't4', tagName: 'Paris', amountCents: 4_000 },
            ],
          },
        ],
      },
    })
    renderForm({ entryId: 'e1' })
    const group = await screen.findByRole('group', { name: 'Analytique, ligne 1' })
    await waitFor(() => expect(within(group).getByText(/Répartie/)).toBeInTheDocument())
    const debit = screen.getByRole('textbox', { name: 'Débit, ligne 1' })
    await user.clear(debit)
    await user.type(debit, '80')
    expect(within(group).queryByText(/Répartie/)).not.toBeInTheDocument()
    expect(within(group).getByRole('combobox', { name: 'Site, ligne 1' })).toBeInTheDocument()
  })

  it('leaves the saved tags alone when they do not load', async () => {
    serve()
    renderForm({ entryId: 'e1' })
    expect(await screen.findByText(/ne se sont pas chargées/)).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Analytique, ligne 1' })).not.toBeInTheDocument()
  })

  it('shows nothing without the right to change tags, or without an active axis', async () => {
    serve()
    const { unmount } = renderForm({ roles: ['viewer'] })
    await screen.findByRole('button', { name: 'Enregistrer' })
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/analytics/axes'))).toBe(false)
    expect(screen.queryByRole('group', { name: 'Analytique, ligne 1' })).not.toBeInTheDocument()
    unmount()

    serve({ axes: [{ ...AXES[0], archived: true }, { ...AXES[1], tags: AXES[1].tags.map((t) => ({ ...t, archived: true })) }] })
    renderForm()
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/analytics/axes'))).toBe(true))
    expect(screen.queryByRole('group', { name: 'Analytique, ligne 1' })).not.toBeInTheDocument()
  })
})
