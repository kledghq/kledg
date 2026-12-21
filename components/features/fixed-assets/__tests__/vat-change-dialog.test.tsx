import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { VatChangeDialog, type VatChangeResult } from '../vat-change-dialog'

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

const norm = (s: string | null | undefined) => (s ?? '').replace(/[  ]/g, ' ')

// 30 000 000 € of VAT (above 2^31 cents) deducted at 80 %, two years left: 30 000 000 x (0 - 0,80) x 2 / 5
const RESULT: VatChangeResult = {
  previousPercent: 80,
  newPercent: 0,
  remainingYears: 2,
  regularisationCents: -960_000_000,
  lines: [
    { code: '6352', label: "Taxe sur le chiffre d'affaires non récupérables", debitCents: 960_000_000, creditCents: 0 },
    { code: '44562', label: 'TVA sur immobilisations', debitCents: 0, creditCents: 960_000_000 },
  ],
  draft: null,
  referenceUpdated: false,
  message: 'Coefficient de taxation de 80 % à 0 % : reversement de 9 600 000,00 €.',
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => handler(url, init))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('VatChangeDialog', () => {
  it('computes the regularisation with a dry run, then prepares the draft (CGI ann. II art. 207, III, 1, 4°)', async () => {
    const user = userEvent.setup()
    const fetchMock = mockFetch((_url, init) => {
      const body = JSON.parse(String(init?.body))
      return Response.json(body.dryRun ? RESULT : { ...RESULT, draft: { entryNumber: 'BR-7', status: 'created' }, referenceUpdated: true })
    })
    const onChanged = vi.fn()
    const onOpenChange = vi.fn()
    render(<VatChangeDialog open onOpenChange={onOpenChange} asset={{ id: 'fa-1', label: 'Machine' }} onChanged={onChanged} />)

    expect(screen.getByRole('button', { name: 'Calculer' })).toBeDisabled()
    expect(screen.getByRole('button', { name: "Préparer l'écriture de régularisation" })).toBeDisabled()
    await user.type(screen.getByLabelText('Date du changement'), '30/09/2025')
    await user.type(screen.getByLabelText('Nouveau coefficient (%)'), '0')
    await user.click(screen.getByRole('button', { name: 'Calculer' }))

    const table = await screen.findByRole('table', { name: 'Écriture de régularisation de TVA' })
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(norm(table.textContent)).toContain('9 600 000,00')
    expect(screen.getByText(/reversement de/)).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/fixed-assets/fa-1/vat-change')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ date: '2025-09-30', kind: 'taxation_change', newPercent: 0, dryRun: true })

    await user.click(screen.getByRole('button', { name: "Préparer l'écriture de régularisation" }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).dryRun).toBe(false)
    expect(toast.success).toHaveBeenCalledWith('Écriture de régularisation n° BR-7 préparée en brouillon', expect.anything())
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('sends the coefficient d’admission, drops a stale result and shows a refusal', async () => {
    const user = userEvent.setup()
    let refuse = false
    const fetchMock = mockFetch(() => (refuse ? Response.json({ error: 'La période de régularisation de cette immobilisation est terminée.' }, { status: 409 }) : Response.json(RESULT)))
    render(<VatChangeDialog open onOpenChange={() => {}} asset={{ id: 'fa-1', label: 'Machine' }} onChanged={vi.fn()} />)

    await user.type(screen.getByLabelText('Date du changement'), '01/02/2026')
    await user.click(screen.getByRole('combobox', { name: 'Coefficient modifié' }))
    await user.click(await screen.findByRole('option', { name: 'Coefficient d’admission' }))
    expect(screen.getByText(/art\. 207, III, 1, 3°/)).toBeInTheDocument()
    // Above 100: not sent
    await user.type(screen.getByLabelText('Nouveau coefficient (%)'), '150')
    expect(screen.getByRole('button', { name: 'Calculer' })).toBeDisabled()
    await user.clear(screen.getByLabelText('Nouveau coefficient (%)'))
    await user.type(screen.getByLabelText('Nouveau coefficient (%)'), '50')
    await user.click(screen.getByRole('button', { name: 'Calculer' }))
    await screen.findByRole('table', { name: 'Écriture de régularisation de TVA' })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ kind: 'admission_change', newPercent: 50 })

    await user.type(screen.getByLabelText('Nouveau coefficient (%)'), '0')
    expect(screen.queryByRole('table', { name: 'Écriture de régularisation de TVA' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Préparer l'écriture de régularisation" })).toBeDisabled()

    refuse = true
    await user.clear(screen.getByLabelText('Nouveau coefficient (%)'))
    await user.type(screen.getByLabelText('Nouveau coefficient (%)'), '40')
    await user.click(screen.getByRole('button', { name: 'Calculer' }))
    expect(await screen.findByText('La période de régularisation de cette immobilisation est terminée.')).toBeInTheDocument()
  })
})
