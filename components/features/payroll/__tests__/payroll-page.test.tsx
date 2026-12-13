/**
 * Payroll page (PayrollPage): the employees, the inputs of a month, a
 * computed payslip with its lines and sources, the computation sent in
 * basis points and cents, the payroll entry; hidden from the read-only
 * role. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('next/navigation', () => ({
  useParams: () => ({ companyId: 'c1' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/c1/paie',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { toast } from 'sonner'
import { PayrollPage, parseRateBp } from '../payroll-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'

const SOURCE = { label: 'CSS, art. D242-3', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000036679615' }
const EMPLOYEES = {
  employees: [{ id: 'e1', firstName: 'Alice', lastName: 'Martin', jobTitle: null, contracts: [{ id: 'k1', kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: null }] }],
}
const SETTINGS = { hourlySmicCents: 1_202, headcount: 3, elevenOrMore: false, accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
const PERIOD = {
  month: '2026-03',
  settings: SETTINGS,
  payslips: [
    {
      id: 'p1',
      employeeId: 'e1',
      contractId: 'k1',
      employeeName: 'Alice Martin',
      grossCents: 250_000,
      employeeContributionsCents: 52_101,
      employerContributionsCents: 60_775,
      taxableCents: 205_022,
      withholdingCents: 5_946,
      netPayCents: 191_953,
      employerCostCents: 310_775,
      lines: [{ key: 'maladie', label: 'Maladie, maternité, invalidité, décès', baseCents: 250_000, employeeRateBp: 0, employerRateBp: 1_300, employeeCents: 0, employerCents: 32_500, collector: 'urssaf', chargeAccount: '6451', nonDeductible: false, version: 'v', sources: [SOURCE] }],
      notes: ['Prélèvement à la source au taux neutre (Grille2025) faute de taux transmis par l’administration.'],
    },
  ],
  skipped: [],
  draft: { reference: 'PAIE-2026-03', status: 'none', entryId: null, entryNumber: null },
}

let fetchMock: ReturnType<typeof vi.fn>
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function renderAs(role: 'accountant' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role }}>
      <PayrollPage companyId="c1" initialMonth="2026-03" />
    </CompanyAccessProvider>,
  )
}

beforeEach(() => {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/employees')) return respond(200, EMPLOYEES)
    if (url.includes('/entries')) return respond(201, { status: 'created', reference: 'PAIE-2026-03', entryId: 'x', entryNumber: 'BR-1', lines: [], message: 'Écriture de paie préparée en brouillon' })
    if (init?.method === 'PUT') return respond(200, PERIOD)
    return respond(200, PERIOD)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('payroll page', () => {
  it('lists the employees and shows the payslip of the month with its sources', async () => {
    renderAs('accountant')
    expect(await screen.findByText('Alice Martin', { selector: 'td' })).toBeInTheDocument()
    expect(screen.getByText('CDI', { selector: 'td' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 3, name: 'Bulletin de Alice Martin' })).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Maladie, maternité, invalidité, décès' })
    expect(link).toHaveAttribute('href', SOURCE.url)
    expect(within(link.closest('tr') as HTMLElement).getByText('13 %')).toBeInTheDocument()
    expect(screen.getByText('Net à payer').closest('div')).toHaveTextContent(/1\s919,53\s€/)
    expect(screen.getByText('Coût employeur').closest('div')).toHaveTextContent(/3\s107,75\s€/)
    expect(screen.getByText(/au taux neutre \(Grille2025\)/)).toBeInTheDocument()
  })

  it('computes the month with rates in basis points and the SMIC in cents, then prepares the entry', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    const accident = await screen.findByLabelText('Taux AT/MP notifié')
    expect(accident).toHaveValue('0,75')
    await user.clear(accident)
    await user.type(accident, '1,2')
    await user.click(screen.getByRole('button', { name: 'Calculer les bulletins' }))
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    expect(put?.[0]).toBe('/api/companies/c1/payroll/periods')
    expect(JSON.parse((put?.[1] as RequestInit).body as string)).toEqual({ month: '2026-03', settings: { ...SETTINGS, accidentRateBp: 120 } })

    await user.click(await screen.findByRole('button', { name: 'Préparer l’écriture de paie' }))
    const post = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/payroll/entries'))
    expect(JSON.parse((post?.[1] as RequestInit).body as string)).toEqual({ month: '2026-03' })
    expect(toast.success).toHaveBeenCalledWith('Écriture de paie préparée en brouillon')
  })

  it('shows nothing of the salaries to the read-only role', () => {
    renderAs('viewer')
    expect(screen.getByText('Réservé aux administrateurs et aux comptables')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads a rate typed in French', () => {
    expect(parseRateBp('0,75')).toBe(75)
    expect(parseRateBp('10')).toBe(1_000)
    expect(parseRateBp('1,234')).toBeNull()
    expect(parseRateBp('abc')).toBeNull()
  })
})
