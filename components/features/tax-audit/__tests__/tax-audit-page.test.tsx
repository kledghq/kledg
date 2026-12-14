/**
 * Contrôle fiscal (TaxAuditPage): the pack of a fiscal year to download,
 * the storage place of the invoices (LPF L102 C), their integrity (LPF
 * L102 B bis) with the altered ones listed and the old ones sealed on
 * demand, the retention schedule. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { TaxAuditPage } from '../tax-audit-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import { invoiceStoragePlace } from '@/lib/tax-audit/storage-place'
import { retentionSchedule } from '@/lib/accounting-procedures/retention'
import type { TaxAuditView } from '@/lib/tax-audit/get-tax-audit.service'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const view = (integrity: Partial<TaxAuditView['integrity']> = {}): TaxAuditView => ({
  today: '2026-12-14',
  storagePlace: invoiceStoragePlace({ KLEDG_S3_REGION: 'eu-central-1' }),
  integrity: { verified: 12, altered: [], unsealed: 0, files: { verified: 3, altered: [], skipped: 0 }, ok: true, required: false, requiredFrom: '2027-01-01', ...integrity },
  retention: retentionSchedule([{ id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }], '2026-12-14'),
  fiscalYears: [{ id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }],
  communicationFineCents: 1_000_000,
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
})
