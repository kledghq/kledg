/**
 * Contrôle fiscal (TaxAuditPage): the pack of a fiscal year to download,
 * the storage place of the invoices (LPF L102 C), their integrity (LPF
 * L102 B bis) with the altered ones listed and the old ones sealed on
 * demand, the retention schedule, the requests of CGI art. 117 with their
 * beneficiaries, due day and draft answer. fetch is mocked; the archives
 * of the ledger have their own test (ledger-archives-card.test.tsx).
 */

import { cashRegisterStatus } from '@/lib/accounting/integrity/cash-register'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { TaxAuditPage } from '../tax-audit-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import { invoiceStoragePlace } from '@/lib/tax-audit/storage-place'
import { auditRules } from '@/lib/tax-audit/audit-rules'
import { retentionSchedule } from '@/lib/accounting-procedures/retention'
import type { TaxAuditView } from '@/lib/tax-audit/get-tax-audit.service'
import type { DistributionInquiriesView, InquiryView } from '@/lib/tax-audit/manage-distribution-inquiries.service'

const fetchMock = vi.fn()
/** The card of the requests of CGI art. 117 loads its own list. */
const inquiriesMock = vi.fn()
const NO_INQUIRIES: DistributionInquiriesView = { today: '2026-12-14', answerDays: 30, inquiries: [] }
beforeEach(() => {
  inquiriesMock.mockImplementation(async () => Response.json(NO_INQUIRIES))
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    String(url).includes('/ledger-archives')
      ? Promise.resolve(Response.json({ archives: [], archivable: [], cashRegister: cashRegisterStatus({ asOf: '2026-12-19', franchise: false }) }))
      : String(url).includes('/distribution-inquiries')
        ? inquiriesMock(url, init)
        : fetchMock(url, init),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  inquiriesMock.mockReset()
})

const INQUIRY: InquiryView = {
  id: 'inq-1',
  receivedOn: '2026-12-01',
  reference: 'DGFiP 2026-117',
  period: 'Exercice 2026',
  amountCents: 600_000,
  answeredOn: null,
  note: null,
  dueOn: '2026-12-31',
  status: 'open',
  beneficiaries: [
    { holderId: 'h1', name: 'Claire Martin', address: '12 rue des Lilas, 69003 Lyon', amountCents: 400_000, details: [] },
    { holderId: null, name: 'À attribuer (excédent constaté par l’administration, non expliqué par les comptes courants)', address: null, amountCents: 200_000, details: [] },
  ],
  attributedCents: 400_000,
  unattributedCents: 200_000,
  fineAtStakeCents: 600_000,
  fineRateBp: 10_000,
}

const view = (integrity: Partial<TaxAuditView['integrity']> = {}): TaxAuditView => ({
  today: '2026-12-14',
  storagePlace: invoiceStoragePlace('2026-12-14', { KLEDG_S3_REGION: 'eu-central-1' }),
  integrity: { verified: 12, altered: [], unsealed: 0, files: { verified: 3, altered: [], skipped: 0 }, ok: true, required: false, requiredFrom: '2027-01-01', compliant: null, ...integrity },
  retention: retentionSchedule([{ id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }], '2026-12-14'),
  fiscalYears: [{ id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }],
  communicationFineCents: 1_000_000,
  audit: auditRules('2026-12-14'),
})

function renderAs(role: 'companyAdmin' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role }}>
      <TaxAuditPage companyId="c1" />
    </CompanyAccessProvider>,
  )
}

describe('TaxAuditPage', () => {
  it('offers the pack of the fiscal year, says where the invoices are stored and that none was altered', async () => {
    fetchMock.mockImplementation(async () => Response.json(view()))
    renderAs('companyAdmin')
    const link = await screen.findByRole('link', { name: /Télécharger le dossier/ })
    expect(link).toHaveAttribute('href', '/api/tax-audit/pack?companyId=c1&fiscalYearId=fy26')
    expect(screen.getByRole('link', { name: /Documentation des traitements/ })).toHaveAttribute('href', '/api/accounting-procedures/export?companyId=c1&format=pdf')
    expect(screen.getByTestId('storage-place')).toHaveTextContent('autre État de l’Union européenne (DE)')
    expect(screen.getByTestId('integrity-ok')).toHaveTextContent('12 factures comptabilisées vérifiées, 3 fichiers reçus vérifiés')
    expect(screen.getByText(/10 000/)).toBeInTheDocument()
    // The rules of an audit of the books, from @kledg/law (LPF L47 A, L47 AA, L13 IV; CGI 1729 D)
    const audit = screen.getByTestId('audit-rules')
    expect(audit).toHaveTextContent('dans les 15 jours de la demande')
    expect(audit).toHaveTextContent('dans les 15 jours de la réception de l’avis')
    expect(audit).toHaveTextContent('6 mois')
    expect(audit).toHaveTextContent('ou 10 % des droits rappelés')
    expect(audit).toHaveTextContent('LPF, art. L13, IV')
  })

  it('lists the altered invoices and seals the old ones on demand', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === 'POST' ? Response.json({ sealed: 2 }) : Response.json(view({ ok: false, unsealed: 2, altered: [{ id: 'i1', number: 'F-7', direction: 'SALE', issueDate: '2026-09-15' }] })),
    )
    renderAs('companyAdmin')
    expect(await screen.findByTestId('integrity-altered')).toHaveTextContent('Facture de vente F-7')
    fireEvent.click(screen.getByRole('button', { name: 'Les sceller maintenant' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/tax-audit/seal-invoices', expect.objectContaining({ method: 'POST', body: JSON.stringify({ companyId: 'c1' }) })))
  })

  it('shows a viewer the page without the download nor the sealing', async () => {
    fetchMock.mockImplementation(async () => Response.json(view({ unsealed: 2 })))
    renderAs('viewer')
    expect(await screen.findByTestId('storage-place')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Télécharger le dossier/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Les sceller maintenant' })).not.toBeInTheDocument()
  })

  it('lists a request of article 117 with its beneficiaries, due day and draft answer, and marks it answered', async () => {
    fetchMock.mockImplementation(async () => Response.json(view()))
    inquiriesMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'PATCH' ? Response.json({ ...INQUIRY, status: 'answered', answeredOn: '2026-12-14' }) : Response.json({ ...NO_INQUIRIES, inquiries: [INQUIRY] })))
    renderAs('companyAdmin')
    const item = await screen.findByTestId('article-117-inquiry')
    expect(item).toHaveTextContent('DGFiP 2026-117')
    expect(item).toHaveTextContent('À répondre')
    expect(item).toHaveTextContent('Claire Martin')
    expect(item).toHaveTextContent('12 rue des Lilas, 69003 Lyon')
    expect(item).toHaveTextContent(/4\s000,00/)
    expect(item).toHaveTextContent('CGI, art. 1759')
    expect(screen.getByRole('link', { name: /Projet de réponse/ })).toHaveAttribute('href', '/api/tax-audit/distribution-inquiries/inq-1/answer?companyId=c1')
    fireEvent.click(screen.getByRole('button', { name: /Marquer comme répondue/ }))
    await waitFor(() => expect(inquiriesMock).toHaveBeenCalledWith('/api/tax-audit/distribution-inquiries/inq-1?companyId=c1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ answeredOn: '2026-12-14' }) })))
  })

  it('records a request received, and hides the writes from a viewer', async () => {
    fetchMock.mockImplementation(async () => Response.json(view()))
    inquiriesMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? Response.json(INQUIRY, { status: 201 }) : Response.json(NO_INQUIRIES)))
    const { unmount } = renderAs('companyAdmin')
    fireEvent.click(await screen.findByRole('button', { name: /Enregistrer une demande/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Indiquez la date de réception')
    fireEvent.change(screen.getByLabelText(/Reçue le/), { target: { value: '01/12/2026' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(inquiriesMock).toHaveBeenCalledWith('/api/tax-audit/distribution-inquiries', expect.objectContaining({ method: 'POST' })))
    expect(JSON.parse(inquiriesMock.mock.calls.find((c) => c[1]?.method === 'POST')![1].body)).toMatchObject({ companyId: 'c1', receivedOn: '2026-12-01' })
    unmount()

    inquiriesMock.mockImplementation(async () => Response.json({ ...NO_INQUIRIES, inquiries: [INQUIRY] }))
    renderAs('viewer')
    expect(await screen.findByTestId('article-117-inquiry')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enregistrer une demande/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Marquer comme répondue/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Projet de réponse/ })).not.toBeInTheDocument()
  })
})
