/**
 * Delivery date, deposit invoices and write-off on the invoice screens
 * (GAPS 34, 36, 37): the form sends the delivery date (null when empty)
 * and the deposit type 386, which Qonto never creates; the page shows the
 * deposit note, the mention of the delivery date, the self-assessed VAT
 * entry booked apart and the write-off; "Passer en perte" appears only on
 * a validated, unpaid sales invoice and its dialog previews the entry
 * before posting it; a draft write-off is cancelled with DELETE.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router, useParams: () => ({}), usePathname: () => '/' }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { DEFAULT_NUMBERING } from '@/lib/invoices/numbering/format'
import { InvoiceForm } from '../invoice-form'
import { InvoiceDetailView } from '../invoice-detail'
import { WriteOffDialog } from '../write-off-dialog'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const plain = (text: string | null | undefined) => (text ?? '').replace(/[\s  ]+/g, ' ').trim()
const fetchMock = vi.fn()

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

const LINE = { label: 'Conseil', quantity: '1', unitPriceCents: 10_000, vatRateBp: '2000', accountCode: '', nature: 'SERVICES' as const, fixedAsset: false }
const tiers = () => json({ tiers: [{ id: 't1', name: 'Martin SA', auxiliaryAccountNumber: 'C00001', defaultAccountCode: null, defaultVatRateBp: null }] })

function postedBody(): Record<string, unknown> {
  const call = fetchMock.mock.calls.find(([url, init]) => (url === '/api/invoices' || String(url).startsWith('/api/invoices/')) && ['POST', 'PATCH'].includes((init as RequestInit | undefined)?.method ?? '')) as [string, RequestInit]
  return JSON.parse(String(call[1].body))
}

describe('InvoiceForm: delivery date and deposit invoice', () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).startsWith('/api/tiers')) return tiers()
      if (url === '/api/companies/c1/invoice-numbering') {
        return json({
          settings: { ...DEFAULT_NUMBERING },
          patterns: { invoice: 'F{YYYY}-{SEQ:4}', creditNote: 'F{YYYY}-{SEQ:4}' },
          next: { invoice: 'F2026-0042', creditNote: 'F2026-0042' },
          qonto: { connected: true, refusal: null, canCreate: true, active: true },
        })
      }
      if (url === '/api/invoices' && init?.method === 'POST') return json({ id: 'inv-1' }, 201)
      if (url === '/api/invoices/inv-9' && init?.method === 'PATCH') return json({ id: 'inv-9' })
      return json({}, 404)
    })
  })

  it('sends the delivery date typed, as a calendar day', async () => {
    const user = userEvent.setup()
    render(<InvoiceForm companyId="c1" direction="PURCHASE" initial={{ tiersId: 't1', number: 'A-1', numbering: 'recorded', issueDate: '2026-03-02', dueDate: '', typeCode: '380', label: '', lines: [LINE] }} />)
    const field = screen.getByLabelText(/Date de livraison ou de réalisation/)
    await user.type(field, '15/01/2026')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la facture' }))
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(postedBody()).toMatchObject({ deliveryDate: '2026-01-15', typeCode: '380' })
  })

  it('sends null without a delivery date, and keeps an existing one on edit', async () => {
    const user = userEvent.setup()
    const { unmount } = render(
      <InvoiceForm companyId="c1" direction="PURCHASE" initial={{ tiersId: 't1', number: 'A-1', numbering: 'recorded', issueDate: '2026-03-02', dueDate: '', typeCode: '380', label: '', lines: [LINE] }} />,
    )
    await user.click(screen.getByRole('button', { name: 'Enregistrer la facture' }))
    await waitFor(() => expect(router.push).toHaveBeenCalled())
    expect(postedBody().deliveryDate).toBeNull()
    unmount()
    fetchMock.mockClear()
    router.push.mockClear()

    render(
      <InvoiceForm
        companyId="c1"
        direction="PURCHASE"
        invoiceId="inv-9"
        initial={{ tiersId: 't1', number: 'A-1', numbering: 'recorded', issueDate: '2026-03-02', dueDate: '', deliveryDate: '2026-02-10', typeCode: '380', label: '', lines: [LINE] }}
      />,
    )
    expect(screen.getByLabelText(/Date de livraison ou de réalisation/)).toHaveValue('10/02/2026')
    await user.click(screen.getByRole('button', { name: /Enregistrer/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')).toBe(true))
    expect(postedBody()).toMatchObject({ deliveryDate: '2026-02-10' })
  })

  it('records a deposit invoice (386): the date becomes the day of the deposit, Qonto is not offered', async () => {
    const user = userEvent.setup()
    render(<InvoiceForm companyId="c1" direction="SALE" initial={{ tiersId: 't1', number: '', numbering: 'kledg', issueDate: '2026-03-02', dueDate: '', typeCode: '380', label: '', lines: [LINE] }} />)
    // Qonto-first: the invoice goes to Qonto by default
    await screen.findByRole('button', { name: 'Créer la facture dans Qonto' })
    expect(screen.queryByTestId('deposit-hint')).toBeNull()

    await user.click(screen.getByRole('radio', { name: 'Acompte' }))
    expect(plain(screen.getByTestId('deposit-hint').textContent)).toContain('comptabilisée en avances et acomptes (4191)')
    expect(screen.getByLabelText(/Date de versement de l’acompte/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Date de livraison ou de réalisation/)).toBeNull()
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Créer la facture dans Qonto' })).toBeDisabled())
    expect(screen.queryByRole('button', { name: 'Créer la facture dans Qonto' })).toBeNull()

    await user.type(screen.getByLabelText(/Date de versement de l’acompte/), '20/02/2026')
    await user.click(screen.getByRole('button', { name: /Enregistrer/ }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/c1/invoices/inv-1'))
    expect(postedBody()).toMatchObject({ typeCode: '386', deliveryDate: '2026-02-20', numbering: 'kledg' })
  })
})

const PREVIEW = {
  receivableCents: 120_000,
  lossCents: 100_000,
  lossAccountCode: '6541',
  collectedVatCents: 20_000,
  pendingVatCents: 0,
  mention: 'Facture demeurée impayée pour la somme de 1 000,00 € (prix net) et pour la somme de 200,00 € (TVA correspondante) qui ne peut faire l’objet d’une déduction (CGI, art. 272)',
  correctionRequired: true,
  refusal: 'Rectifiez d’abord la facture initiale.',
  source: 'CGI art. 272, 1',
}

describe('WriteOffDialog', () => {
  it('previews the entry, asks for the corrected invoice, then posts the write-off', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return json({ entryId: 'e9' }, 201)
      const corrected = new URL(String(url), 'http://localhost').searchParams.get('invoiceCorrected') === 'true'
      return json({ ...PREVIEW, refusal: corrected ? null : PREVIEW.refusal })
    })
    render(<WriteOffDialog invoiceId="inv_1" onDone={onDone} />)
    await user.click(screen.getByRole('button', { name: 'Passer en perte' }))

    const date = screen.getByLabelText(/Date du passage en perte/)
    await user.clear(date)
    await user.type(date, '30/06/2026')
    const preview = await screen.findByTestId('write-off-preview')
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('date=2026-06-30'))).toBe(true))
    const lastGet = new URL(String(fetchMock.mock.calls.at(-1)![0]), 'http://localhost')
    expect(lastGet.pathname).toBe('/api/invoices/inv_1/write-off')
    expect(Object.fromEntries(lastGet.searchParams)).toEqual({ date: '2026-06-30', event: 'irrecoverable', invoiceCorrected: 'false', exceptional: 'false' })
    expect(plain(preview.textContent)).toContain('Perte hors taxe, compte 6541')
    expect(plain(preview.textContent)).toContain('TVA collectée récupérée (CGI art. 272, 1)')
    expect(plain(preview.textContent)).toContain('Facture demeurée impayée pour la somme de')

    // Refused until the duplicate was sent
    const submit = screen.getAllByRole('button', { name: 'Passer en perte' }).at(-1)!
    expect(submit).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: /duplicata/ }))
    await waitFor(() => expect(submit).toBeEnabled())
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('invoiceCorrected=true'))).toBe(true)

    await user.click(submit)
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === 'POST') as [string, RequestInit]
    expect(url).toBe('/api/invoices/inv_1/write-off')
    expect(JSON.parse(String(init.body))).toEqual({ date: '2026-06-30', event: 'irrecoverable', invoiceCorrected: true, exceptional: false })
  })

  it('previews again with the event chosen, and shows why the server refuses', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes('event=court_ordered_liquidation')
        ? json({ error: 'Aucun exercice ne contient le 30/06/2030.' }, 400)
        : json({ ...PREVIEW, correctionRequired: false, refusal: null }),
    )
    render(<WriteOffDialog invoiceId="inv_1" onDone={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Passer en perte' }))
    await screen.findByTestId('write-off-preview')
    expect(screen.queryByRole('checkbox', { name: /duplicata/ })).toBeNull()
    // An exceptional loss (PCG art. 1221-67) is asked for: 678
    await user.click(screen.getByRole('checkbox', { name: /Perte exceptionnelle.*678/ }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes('exceptional=true'))).toBe(true))

    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'Liquidation judiciaire du client prononcée' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Aucun exercice ne contient le 30/06/2030.')
    expect(screen.queryByTestId('write-off-preview')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Passer en perte' }).at(-1)).toBeDisabled()
  })
})

const SALE = {
  id: 'inv_1',
  direction: 'SALE',
  number: 'F2026-0001',
  origin: 'AUTO',
  createdInQonto: false,
  qontoPending: false,
  qontoDraft: false,
  qontoId: null,
  provisionalNumber: null,
  typeCode: '380',
  issueDate: '2026-03-02',
  dueDate: '2026-04-01',
  label: null,
  status: 'posted',
  source: 'MANUAL',
  externalStatus: null,
  hasAttachment: false,
  letteringCode: null,
  totalExclTaxCents: 100_000,
  totalVatCents: 20_000,
  totalInclTaxCents: 120_000,
  paidCents: 0,
  remainingCents: 120_000,
  tiers: { id: 't1', name: 'Studio Nord', auxiliaryAccountNumber: 'C00001' },
  parties: { sellerSiren: null, sellerVatNumber: null, buyerSiren: null, buyerVatNumber: null },
  entry: { id: 'e1', entryNumber: '12', status: 'validated' },
  lines: [],
  vatBreakdown: [],
  payments: [],
}

function mockDetail(patch: object) {
  const invoice = { ...SALE, ...patch }
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/invoices/inv_1/write-off' && init?.method === 'DELETE') return json({ invoiceId: 'inv_1' })
    if (url === '/api/invoices/inv_1') return json(invoice)
    if (String(url).includes('/payments/candidates')) return json({ remainingCents: 0, candidates: [] })
    return json({}, 404)
  })
}

describe('InvoiceDetailView: deposit, delivery date, VAT due entry and write-off', () => {
  it('offers "Passer en perte" on a validated, unpaid sales invoice', async () => {
    mockDetail({})
    render(<InvoiceDetailView companyId="atelier" invoiceId="inv_1" />)
    expect(await screen.findByRole('button', { name: 'Passer en perte' })).toBeInTheDocument()
  })

  it.each([
    ['a draft entry', { entry: { id: 'e1', entryNumber: '12', status: 'draft' } }],
    ['a paid invoice', { remainingCents: 0, paidCents: 120_000, status: 'paid' }],
    ['a lettered invoice', { letteringCode: 'AA' }],
    ['a credit note', { typeCode: '381' }],
    ['a deposit invoice', { typeCode: '386' }],
    ['a purchase', { direction: 'PURCHASE' }],
  ])('does not offer it for %s', async (_, patch) => {
    mockDetail(patch)
    render(<InvoiceDetailView companyId="atelier" invoiceId="inv_1" />)
    await screen.findByText(/Écriture n°\s12/)
    expect(screen.queryByRole('button', { name: 'Passer en perte' })).toBeNull()
  })

  it('shows a draft write-off with its entry, and cancels it with DELETE', async () => {
    const user = userEvent.setup()
    mockDetail({
      status: 'written_off',
      remainingCents: 0,
      writeOff: { entry: { id: 'e7', entryNumber: '31', status: 'draft', date: '2026-06-30' }, amountCents: 120_000 },
    })
    render(<InvoiceDetailView companyId="atelier" invoiceId="inv_1" />)
    const link = await screen.findByTestId('write-off-entry')
    expect(plain(link.textContent)).toBe('Passage en perte : écriture n° 31 (brouillon)')
    expect(link).toHaveAttribute('href', '/atelier/entries/e7')
    expect(plain(screen.getByTestId('write-off-note').textContent)).toMatch(/^1 200,00 € passés en perte le/)
    expect(screen.queryByRole('button', { name: 'Passer en perte' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Annuler le passage en perte' }))
    // The confirmation dialog
    const confirms = await screen.findAllByRole('button', { name: 'Annuler le passage en perte' })
    await user.click(confirms.at(-1)!)
    await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) => url === '/api/invoices/inv_1/write-off' && (init as RequestInit | undefined)?.method === 'DELETE')).toBe(true))
  })

  it('offers no cancellation once the write-off entry is validated', async () => {
    mockDetail({ status: 'written_off', remainingCents: 0, writeOff: { entry: { id: 'e7', entryNumber: '31', status: 'validated', date: '2026-06-30' }, amountCents: 120_000 } })
    render(<InvoiceDetailView companyId="atelier" invoiceId="inv_1" />)
    expect(plain((await screen.findByTestId('write-off-entry')).textContent)).toContain('(validée)')
    expect(screen.queryByRole('button', { name: 'Annuler le passage en perte' })).toBeNull()
  })

  it('shows the note of a deposit invoice and the mention of a delivery date', async () => {
    mockDetail({
      typeCode: '386',
      deliveryDate: '2026-02-20',
      deliveryMention: 'Date de versement de l’acompte : 20/02/2026',
      depositNote: 'Facture d’acompte : l’acompte est comptabilisé au compte 4191.',
    })
    render(<InvoiceDetailView companyId="atelier" invoiceId="inv_1" />)
    expect(plain((await screen.findByTestId('deposit-note')).textContent)).toBe('Facture d’acompte : l’acompte est comptabilisé au compte 4191.')
    const mention = screen.getByTestId('delivery-mention')
    expect(plain(mention.textContent)).toContain('Date de versement de l’acompte : 20/02/2026')
    expect(plain(mention.textContent)).toContain('CGI, ann. II, art. 242 nonies A, I, 10°')
    expect(screen.queryByTestId('delivery-date')).toBeNull()
  })

  it('shows the delivery date of a purchase, and the entry of the self-assessed VAT booked apart', async () => {
    mockDetail({
      direction: 'PURCHASE',
      number: 'A-77',
      deliveryDate: '2026-01-20',
      deliveryMention: null,
      vatDueEntry: { id: 'e5', entryNumber: '8', status: 'draft', date: '2026-02-15' },
    })
    render(<InvoiceDetailView companyId="atelier" invoiceId="inv_1" />)
    expect(plain((await screen.findByTestId('delivery-date')).textContent)).toMatch(/^Livraison ou réalisation le .*2026\.$/)
    const vatDue = screen.getByTestId('vat-due-entry')
    expect(plain(vatDue.textContent)).toMatch(/^TVA autoliquidée : écriture n° 8 du /)
    expect(vatDue).toHaveAttribute('href', '/atelier/entries/e5')
    expect(screen.queryByTestId('delivery-mention')).toBeNull()
  })
})
