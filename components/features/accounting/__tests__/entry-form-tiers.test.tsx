/**
 * Customer and supplier of the lines of the entry form (#268): searching a
 * tiers in the account field picks its collective account and the tiers,
 * a 41 line offers the customers and a 40 line the suppliers, the tiers is
 * sent as the auxiliary account of the line, shown again on a draft edit,
 * and dropped when the account changes to another kind. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('@/components/ui/date-picker', () => ({
  DatePicker: ({ id }: { id?: string }) => <input id={id} data-testid="date-picker" readOnly />,
}))

import { EntryForm } from '../entry-form'

const journals = [{ id: 'j-ve', code: 'VE', label: 'Ventes' }]
const accounts = [
  { id: 'a-401', code: '401', label: 'Fournisseurs' },
  { id: 'a-411', code: '411', label: 'Clients' },
  { id: 'a-4111', code: '4111', label: 'Clients export' },
  { id: 'a-6064', code: '6064', label: 'Fournitures' },
  { id: 'a-706', code: '706000', label: 'Prestations de services' },
]
const TIERS = [
  { id: 't1', kind: 'CUSTOMER', name: 'Dupont SARL', auxiliaryAccountNumber: 'C00012', collectiveAccountCode: null },
  { id: 't2', kind: 'CUSTOMER', name: 'Durand Export', auxiliaryAccountNumber: 'C00020', collectiveAccountCode: '4111' },
  { id: 't3', kind: 'SUPPLIER', name: 'Papeterie Martin', auxiliaryAccountNumber: 'F00003', collectiveAccountCode: null },
]

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

function serve() {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method) return Response.json({ id: 'e1' }, { status: init.method === 'POST' ? 201 : 200 })
    if (url.startsWith('/api/tiers')) return Response.json({ tiers: TIERS, total: TIERS.length, truncated: false, nextCursor: null })
    if (url.startsWith('/api/entries/next-number')) return Response.json({ nextNumber: 'VE-1' })
    if (url.includes('/fiscal-years')) return Response.json([{ id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }])
    if (url.startsWith('/api/accounts')) return Response.json(accounts)
    return Response.json({})
  })
}

const submitted = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST' || init?.method === 'PATCH')
  return call ? { method: call[1].method as string, body: JSON.parse(call[1].body as string) } : null
}

const saleLines = (first: { accountId: string; auxiliaryAccountNumber?: string; auxiliaryAccountLabel?: string }) => ({
  journalId: 'j-ve',
  date: '2026-03-02',
  description: 'Facture 42',
  fiscalYearId: 'fy',
  lines: [
    { id: 'l1', debit: 120, credit: 0, description: 'Facture 42', ...first },
    { id: 'l2', accountId: 'a-706', debit: 0, credit: 120, description: 'Prestation' },
  ],
})

async function pickAccount(user: ReturnType<typeof userEvent.setup>, line: number, search: string, option: RegExp) {
  await user.click(screen.getByRole('combobox', { name: `Compte, ligne ${line}` }))
  await user.keyboard(search)
  await user.click(await screen.findByRole('option', { name: option }))
}

describe('EntryForm customers and suppliers', () => {
  it('finds a customer by its auxiliary code in the account field and sends it on its 411 line', async () => {
    const user = userEvent.setup()
    serve()
    render(<EntryForm companyId="c1" journals={journals} accounts={accounts} entryId="e1" initialData={saleLines({ accountId: 'a-6064' })} />)
    await screen.findByText('2026')
    expect(screen.queryByRole('combobox', { name: 'Client, ligne 1' })).not.toBeInTheDocument()

    await pickAccount(user, 1, 'C00012', /C00012.*Dupont SARL.*411 Clients/)

    expect(screen.getByRole('combobox', { name: 'Compte, ligne 1' })).toHaveValue('411 - Clients')
    expect(screen.getByRole('combobox', { name: 'Client, ligne 1' })).toHaveValue('C00012 - Dupont SARL')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(submitted()).not.toBeNull())
    expect(submitted()!.body.lines[0]).toMatchObject({ accountId: 'a-411', auxiliaryAccountNumber: 'C00012', auxiliaryAccountLabel: 'Dupont SARL' })
    expect(submitted()!.body.lines[1]).not.toHaveProperty('auxiliaryAccountNumber')
  })

  it('puts a customer with its own collective account on that account, by name', async () => {
    const user = userEvent.setup()
    serve()
    render(<EntryForm companyId="c1" journals={journals} accounts={accounts} entryId="e1" initialData={saleLines({ accountId: 'a-6064' })} />)
    await screen.findByText('2026')
    await pickAccount(user, 1, 'Durand', /C00020.*Durand Export.*4111/)
    expect(screen.getByRole('combobox', { name: 'Compte, ligne 1' })).toHaveValue('4111 - Clients export')
    expect(screen.getByRole('combobox', { name: 'Client, ligne 1' })).toHaveValue('C00020 - Durand Export')
  })

  it('offers the customers on a 411 line and the suppliers on a 401 line', async () => {
    const user = userEvent.setup()
    serve()
    render(<EntryForm companyId="c1" journals={journals} accounts={accounts} entryId="e1" initialData={saleLines({ accountId: 'a-401' })} />)
    await screen.findByText('2026')

    await user.click(await screen.findByRole('combobox', { name: 'Fournisseur, ligne 1' }))
    expect(screen.queryByRole('option', { name: /Dupont SARL/ })).not.toBeInTheDocument()
    await user.keyboard('papeterie')
    await user.click(await screen.findByRole('option', { name: /F00003.*Papeterie Martin/ }))
    expect(screen.getByRole('combobox', { name: 'Fournisseur, ligne 1' })).toHaveValue('F00003 - Papeterie Martin')

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(submitted()).not.toBeNull())
    expect(submitted()!.body.lines[0]).toMatchObject({ accountId: 'a-401', auxiliaryAccountNumber: 'F00003', auxiliaryAccountLabel: 'Papeterie Martin' })
  })

  it('shows the customer of a saved draft line and keeps it on save', async () => {
    const user = userEvent.setup()
    serve()
    render(
      <EntryForm
        companyId="c1"
        journals={journals}
        accounts={accounts}
        entryId="e1"
        initialData={saleLines({ accountId: 'a-411', auxiliaryAccountNumber: 'C00012', auxiliaryAccountLabel: 'Dupont SARL' })}
      />,
    )
    expect(await screen.findByRole('combobox', { name: 'Client, ligne 1' })).toHaveValue('C00012 - Dupont SARL')
    await screen.findByText('2026')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(submitted()).not.toBeNull())
    expect(submitted()!.method).toBe('PATCH')
    expect(submitted()!.body.lines[0]).toMatchObject({ accountId: 'a-411', auxiliaryAccountNumber: 'C00012', auxiliaryAccountLabel: 'Dupont SARL' })
  })

  it('removes the customer when the line is set back to no tiers or moves to another kind of account', async () => {
    const user = userEvent.setup()
    serve()
    render(
      <EntryForm
        companyId="c1"
        journals={journals}
        accounts={accounts}
        entryId="e1"
        initialData={saleLines({ accountId: 'a-411', auxiliaryAccountNumber: 'C00012', auxiliaryAccountLabel: 'Dupont SARL' })}
      />,
    )
    await screen.findByText('2026')
    await pickAccount(user, 1, '6064', /6064.*Fournitures/)
    expect(screen.queryByRole('combobox', { name: 'Client, ligne 1' })).not.toBeInTheDocument()
    await pickAccount(user, 1, '411 Clients', /^411.*Clients$/)
    expect(screen.getByRole('combobox', { name: 'Client, ligne 1' })).toHaveValue('')

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(submitted()).not.toBeNull())
    expect(submitted()!.body.lines[0]).not.toHaveProperty('auxiliaryAccountNumber')
  })

  it('keeps an auxiliary account that is no tiers of the company (FEC import)', async () => {
    serve()
    render(
      <EntryForm
        companyId="c1"
        journals={journals}
        accounts={accounts}
        entryId="e1"
        initialData={saleLines({ accountId: 'a-411', auxiliaryAccountNumber: 'CLI099', auxiliaryAccountLabel: 'Ancien client' })}
      />,
    )
    expect(await screen.findByRole('combobox', { name: 'Client, ligne 1' })).toHaveValue('CLI099 - Ancien client')
  })
})
