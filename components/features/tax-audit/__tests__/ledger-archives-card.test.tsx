/**
 * Archives of the ledger (LedgerArchivesCard, Kledg's own books): the
 * closed period left to archive with its button for closing:execute, the
 * archives with their download and check; then the obligation of the
 * company's own cash system, conditional (the proof, what the publisher's
 * attestation must hold, the fine of CGI art. 1770 duodecies), with Kledg
 * saying it is not a cash system and gives no attestation. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { LedgerArchivesCard } from '../ledger-archives-card'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import type { LedgerArchivesView } from '@/lib/accounting/integrity/ledger-archive.service'
import { cashRegisterStatus } from '@/lib/accounting/integrity/cash-register'

const VIEW: LedgerArchivesView = {
  archives: [
    {
      id: 'arc-1',
      fiscalYearId: 'fy26',
      fiscalYear: 2026,
      reason: 'period_lock',
      periodStart: '2026-01-01',
      periodEnd: '2026-01-31',
      entryCount: 2,
      fileName: '123456789_archive_20260101_20260131.zip',
      sha256: 'a'.repeat(64),
      sizeBytes: 1200,
      keepUntil: '2036-12-31',
      createdAt: '2026-02-01T09:00:00.000Z',
    },
  ],
  archivable: [{ fiscalYearId: 'fy26', fiscalYear: 2026, reason: 'period_lock', periodStart: '2026-02-01', periodEnd: '2026-02-28' }],
  cashRegister: cashRegisterStatus({ asOf: '2026-12-19', franchise: false }),
}

const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

function renderAs(role: 'companyAdmin' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role }}>
      <LedgerArchivesCard companyId="c1" />
    </CompanyAccessProvider>,
  )
}

describe('LedgerArchivesCard', () => {
  it('lists the archives and the period to archive, and archives it after confirmation', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return Response.json({ ...VIEW.archives[0], id: 'arc-2' }, { status: 201 })
      if (String(url).endsWith('/verify')) return Response.json({ archiveId: 'arc-1', fileIntact: true, entriesMatch: false, ledgerProblems: [], ok: false })
      return Response.json(VIEW)
    })
    renderAs('companyAdmin')
    expect(await screen.findByText(/période close du 01\/02\/2026 au 28\/02\/2026/)).toBeInTheDocument()
    expect(screen.getByText(/Exercice 2026, du 01\/01\/2026 au 31\/01\/2026/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Télécharger$/ })).toHaveAttribute('href', '/api/companies/c1/ledger-archives/arc-1')
    expect(screen.getByText(/avec leur empreinte \(PCG, art\. 1031-3 ; Code de commerce, art\. L123-22/)).toBeInTheDocument()
    const obligation = screen.getByTestId('cash-register-obligation')
    expect(obligation).toHaveTextContent(/^Si la société enregistre des ventes à des clients particuliers sans facture dans une caisse/)
    expect(obligation).toHaveTextContent(/conditions d’inaltérabilité, sécurisation, conservation et archivage des données/)
    expect(obligation).toHaveTextContent(/l’attestation individuelle de l’éditeur de son système de caisse ou le certificat d’un organisme accrédité/)
    expect(obligation).toHaveTextContent(/À partir du 1er janvier 2027, la règle change et seul le certificat/)
    expect(screen.getByTestId('cash-register-fine')).toHaveTextContent(/7\s500\s€ par logiciel ou système de caisse, avec 60 jours/)
    expect(screen.getByTestId('attestation-check')).toHaveTextContent(/Volet 1, rempli et signé par l’éditeur/)
    expect(screen.getByTestId('attestation-check')).toHaveTextContent(/ne vaut qu’avec le volet 2 rempli et signé/)
    expect(screen.getByTestId('not-a-cash-system')).toHaveTextContent(/Kledg est un logiciel de comptabilité, pas un système de caisse/)
    expect(screen.queryByText(/PROJET NON SIGNÉ|ce que fait Kledg|reste à l’éditeur/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /attestation/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Vérifier' }))
    expect(await screen.findByTestId('archive-check-arc-1')).toHaveTextContent('Les écritures de la période ne correspondent plus à l’archive.')

    fireEvent.click(screen.getByRole('button', { name: 'Archiver la période' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Archiver' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/companies/c1/ledger-archives', expect.objectContaining({ method: 'POST', body: JSON.stringify({ fiscalYearId: 'fy26' }) })))
  })

  it('shows no archive button nor download to a viewer', async () => {
    fetchMock.mockImplementation(async () => Response.json(VIEW))
    renderAs('viewer')
    expect(await screen.findByText(/période close du 01\/02\/2026/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Archiver la période' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Télécharger$/ })).not.toBeInTheDocument()
  })

  it('says a franchise company is exempt until 2026, and that only a certificate proves it from 2027', async () => {
    fetchMock.mockImplementation(async () => Response.json({ ...VIEW, cashRegister: cashRegisterStatus({ asOf: '2026-12-19', franchise: true }) }))
    renderAs('viewer')
    expect(await screen.findByTestId('cash-register-obligation')).toHaveTextContent(/franchise en base\s: elle est dispensée/)
    expect(screen.getByTestId('cash-register-obligation')).toHaveTextContent(/À partir du 1er janvier 2027, la dispense ne vaudra plus et seul le certificat/)
    expect(screen.queryByTestId('attestation-check')).not.toBeInTheDocument()
  })

  it('says when Kledg holds no rule for the day', async () => {
    fetchMock.mockImplementation(async () => Response.json({ ...VIEW, cashRegister: { asOf: '2021-06-30', applicable: false } }))
    renderAs('viewer')
    expect(await screen.findByTestId('cash-register-obligation')).toHaveTextContent(/ne connaît pas la règle des systèmes de caisse en vigueur au 30 juin 2021/)
    expect(screen.queryByTestId('cash-register-fine')).not.toBeInTheDocument()
    expect(screen.getByTestId('not-a-cash-system')).toBeInTheDocument()
  })
})
