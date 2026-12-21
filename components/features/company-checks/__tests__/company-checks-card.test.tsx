/**
 * The standing checks on the dashboard (CompanyChecksCard): each check
 * with its message, its sources and the page to act on; nothing when all
 * is well or without the right to read the books. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

import { CompanyChecksCard } from '../company-checks-card'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import { companyChecks } from '@/lib/company-checks/rules'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const checks = companyChecks({ asOf: '2026-12-14', bankAccounts: 0, bankLedgerAccountsUsed: 0, commercial: true, president: { name: 'Camille Martin', naturalPerson: true }, currentAccounts: [{ code: '455100', label: 'Camille Martin', debitBalanceCents: 120_000 }], fiscalYear: { year: 2026 } })

function renderAs(role: 'companyAdmin' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role }}>
      <CompanyChecksCard companyId="c1" />
    </CompanyAccessProvider>,
  )
}

describe('CompanyChecksCard', () => {
  it('shows each check with its sources and its page', async () => {
    fetchMock.mockResolvedValue(Response.json({ checks }))
    renderAs('viewer')
    expect(await screen.findByText('Aucun compte bancaire enregistré')).toBeInTheDocument()
    expect(screen.getByText('Compte courant d’associé débiteur (455100)')).toBeInTheDocument()
    expect(screen.getByText(/CGI, art. 111 ; CGI, art. 117/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Connecter une banque' })).toHaveAttribute('href', '/c1/banking/connect')
    expect(fetchMock).toHaveBeenCalledWith('/api/company-checks?companyId=c1')
  })

  it('shows nothing when all is well or on an error', async () => {
    fetchMock.mockResolvedValue(Response.json({ checks: [] }))
    const { container } = renderAs('companyAdmin')
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
    fetchMock.mockResolvedValue(Response.json({ error: 'x' }, { status: 500 }))
    const other = renderAs('companyAdmin')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(other.container).toBeEmptyDOMElement()
  })
})
