/**
 * Foreign currency fields of the manual entry form: the amount in the
 * currency and its ISO code per line (FEC Montantdevise and Idevise, LPF
 * art. A47 A-1), shown on demand, sent as an exact decimal with the upper
 * case code, kept when a draft is edited, and both required together. The
 * closing converts the receivables, debts and cash that carry them (PCG
 * art. 420-5 and 420-7, lib/year-end/foreign-currency.ts).
 */

import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EntryForm } from '../entry-form'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('@/components/ui/date-picker', () => ({
  DatePicker: ({ id }: { id?: string }) => <input data-testid="date-picker" id={id} type="date" readOnly />,
}))
vi.mock('@/components/features/accounting/account-combobox', () => ({
  AccountCombobox: ({ accounts, value, onValueChange }: { accounts: Array<{ id: string; code: string }>; value: string; onValueChange: (v: string) => void }) => (
    <select data-testid="account-combobox" value={value} onChange={(e) => onValueChange(e.target.value)}>
      <option value="none">Sélectionner un compte</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.code}
        </option>
      ))}
    </select>
  ),
}))

const journals = [{ id: 'journal-ve', code: 'VE', label: 'Ventes' }]
const accounts = [
  { id: 'acc-1', code: '411000', label: 'Clients' },
  { id: 'acc-2', code: '706000', label: 'Prestations de services' },
]
const FY = { id: 'fy-2026', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }

const draft = (lines: Array<{ currencyAmountCents?: number | null; currencyCode?: string | null }> = [{}, {}]) => ({
  journalId: 'journal-ve',
  date: '2026-11-10',
  description: 'Facture Acme Inc.',
  reference: 'F-2026-012',
  fiscalYearId: 'fy-2026',
  lines: [
    { id: 'l1', accountId: 'acc-1', debit: 950, credit: 0, description: 'Acme Inc.', ...lines[0] },
    { id: 'l2', accountId: 'acc-2', debit: 0, credit: 950, description: 'Prestation', ...lines[1] },
  ],
})

describe('EntryForm, operation in a foreign currency', () => {
  const submitted: Array<{ method: string; body: { lines: Array<Record<string, unknown>> } }> = []

  beforeEach(() => {
    submitted.length = 0
    const json = (data: unknown) => ({ ok: true, json: async () => data }) as unknown as Response
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.includes('/fiscal-years')) return json([FY])
        if (url.includes('/api/accounts')) return json(accounts)
        if (init?.method === 'PATCH' || init?.method === 'POST') {
          submitted.push({ method: init.method, body: JSON.parse(init.body as string) })
          return json({ id: 'entry-1' })
        }
        return json({})
      }),
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  const renderForm = async (initialData = draft()) => {
    render(<EntryForm companyId="company-1" journals={journals} accounts={accounts} entryId="entry-1" initialData={initialData} />)
    await waitFor(() => expect(screen.getByText('2026')).toBeInTheDocument())
  }
  const save = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: /Enregistrer/i }))

  it('hides the fields until the operation is said to be in a foreign currency, and sends nothing without them', async () => {
    const user = userEvent.setup()
    await renderForm()
    const option = screen.getByRole('checkbox', { name: 'Opération en devise étrangère' })
    expect(option).not.toBeChecked()
    expect(option).toHaveAccessibleDescription(/Les débits et crédits restent en euros.*converties au dernier cours \(PCG art\. 420-5 et 420-7\)/)
    expect(screen.queryByLabelText('Montant en devise, ligne 1')).toBeNull()
    await save(user)
    await waitFor(() => expect(submitted).toHaveLength(1))
    expect(submitted[0].body.lines).toEqual([
      { accountId: 'acc-1', debit: 950, credit: 0, description: 'Acme Inc.' },
      { accountId: 'acc-2', debit: 0, credit: 950, description: 'Prestation' },
    ])
  })

  it('sends the amount as an exact decimal with the upper case code, on the lines that carry one', async () => {
    const user = userEvent.setup()
    await renderForm()
    await user.click(screen.getByRole('checkbox', { name: 'Opération en devise étrangère' }))
    const first = within(screen.getByRole('listitem', { name: 'Ligne 1' }))
    // Above 2^31 hundredths
    await user.type(first.getByLabelText('Montant en devise, ligne 1'), '30000000,55')
    await user.type(first.getByLabelText('Devise, ligne 1'), 'usd')
    expect(screen.getByLabelText('Montant en devise, ligne 2')).toHaveValue('')
    await save(user)
    await waitFor(() => expect(submitted).toHaveLength(1))
    expect(submitted[0].method).toBe('PATCH')
    expect(submitted[0].body.lines).toEqual([
      { accountId: 'acc-1', debit: 950, credit: 0, description: 'Acme Inc.', currencyAmount: '30000000.55', currencyCode: 'USD' },
      { accountId: 'acc-2', debit: 0, credit: 950, description: 'Prestation' },
    ])
  })

  it('shows and keeps the foreign amount of a draft being edited', async () => {
    const user = userEvent.setup()
    await renderForm(draft([{ currencyAmountCents: 100_000, currencyCode: 'USD' }, {}]))
    expect(screen.getByRole('checkbox', { name: 'Opération en devise étrangère' })).toBeChecked()
    // Grouped as French amounts are (the separator is a no-break space)
    expect((screen.getByLabelText('Montant en devise, ligne 1') as HTMLInputElement).value.replace(/\s/g, ' ')).toBe('1 000,00')
    expect(screen.getByLabelText('Devise, ligne 1')).toHaveValue('USD')
    await save(user)
    await waitFor(() => expect(submitted).toHaveLength(1))
    expect(submitted[0].body.lines[0]).toEqual({ accountId: 'acc-1', debit: 950, credit: 0, description: 'Acme Inc.', currencyAmount: '1000.00', currencyCode: 'USD' })
  })

  it('asks for the amount and the currency together, and for a three letter code that is not the euro', async () => {
    const user = userEvent.setup()
    await renderForm()
    await user.click(screen.getByRole('checkbox', { name: 'Opération en devise étrangère' }))
    const amount = screen.getByLabelText('Montant en devise, ligne 1')
    const code = screen.getByLabelText('Devise, ligne 1')

    await user.type(amount, '1000')
    await save(user)
    expect(await screen.findByText('Indiquez la devise du montant, par exemple USD')).toBeInTheDocument()
    expect(code).toHaveAttribute('aria-invalid', 'true')

    await user.type(code, 'EUR')
    await save(user)
    expect(await screen.findByText(/Devise invalide.*le code à trois lettres de la devise étrangère, par exemple USD/)).toBeInTheDocument()

    await user.clear(code)
    await user.type(code, 'GBP')
    await user.clear(amount)
    await save(user)
    expect(await screen.findByText('Indiquez le montant en devise')).toBeInTheDocument()
    expect(submitted).toEqual([])

    await user.type(amount, '850')
    await save(user)
    await waitFor(() => expect(submitted).toHaveLength(1))
    expect(submitted[0].body.lines[0]).toMatchObject({ currencyAmount: '850.00', currencyCode: 'GBP' })
  })

  it('drops the foreign amounts when the operation is put back in euros only', async () => {
    const user = userEvent.setup()
    await renderForm(draft([{ currencyAmountCents: 100_000, currencyCode: 'USD' }, { currencyAmountCents: 100_000, currencyCode: 'USD' }]))
    await user.click(screen.getByRole('checkbox', { name: 'Opération en devise étrangère' }))
    expect(screen.queryByLabelText('Devise, ligne 1')).toBeNull()
    await save(user)
    await waitFor(() => expect(submitted).toHaveLength(1))
    expect(submitted[0].body.lines).toEqual([
      { accountId: 'acc-1', debit: 950, credit: 0, description: 'Acme Inc.' },
      { accountId: 'acc-2', debit: 0, credit: 950, description: 'Prestation' },
    ])
  })
})
