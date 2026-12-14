/**
 * Payroll page (PayrollPage): the settings, the employees, the inputs of a
 * month and its pay elements, a computed payslip with its items, lines and
 * sources, the computation sent in basis points, closing the month, the
 * payroll entry, the DSN import; hidden from the read-only role. fetch is
 * mocked.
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
  employees: [
    {
      id: 'e1',
      firstName: 'Alice',
      lastName: 'Martin',
      usageName: null,
      jobTitle: null,
      employeeNumber: null,
      nir: null,
      birthDate: null,
      birthPlace: null,
      birthDepartment: null,
      birthCountry: null,
      addressLine: null,
      postalCode: null,
      city: null,
      contracts: [{ id: 'k1', kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: null, contractNumber: null, conventionalStatus: null, pcsEse: null, idcc: null, endReason: null, fixedTermReason: null }],
    },
  ],
}
const PAYROLL_SETTINGS = { establishmentId: null, contactName: null, contactEmail: null, contactPhone: null, urssafId: null, pensionId: null, paymentIban: null, accidentRiskCode: null, previousHeadcounts: [], establishments: [{ id: 'est1', siret: '12345678900011', name: 'Siège', isMain: true }] }
const SETTINGS = { headcount: 3, accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
const ELEMENTS = { absenceHours: 0, absenceDays: 0, weeklyOvertimeHours: [], bonusCents: 0, benefitInKindCents: 0, advanceCents: 0, leaveDaysTaken: 0, endIndemnityOwed: true }
const YTD = { grossCents: 750_000, ceilingsCents: 1_201_500, cappedBaseCents: 750_000, minimumWageCents: 546_909, reductionCents: 128_925, overtimePayCents: 0, overtimeExemptCents: 0, taxableCents: 615_066, withholdingCents: 17_838, netPayCents: 575_859 }
const PERIOD = {
  month: '2026-03',
  status: 'open',
  source: 'kledg',
  settings: SETTINGS,
  defaults: null,
  contracts: [{ contractId: 'k1', employeeId: 'e1', employeeName: 'Alice Martin', kind: 'permanent', startDate: '2025-09-01', endDate: null, elements: ELEMENTS }],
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
      benefitsInKindCents: 0,
      advanceCents: 0,
      netPayCents: 191_953,
      employerCostCents: 310_775,
      source: 'kledg',
      month: '2026-03',
      items: [{ key: 'salaire-base', label: 'Salaire de base', quantity: 151.67, unit: 'heures', rateCents: 1_648, amountCents: 250_000, version: 'v', sources: [SOURCE] }],
      yearToDate: YTD,
      daysEmployed: 31,
      daysInMonth: 31,
      contractHours: 151.67,
      workedHours: 151.67,
      overtimeHours: 0,
      hourlySmicCents: 1_202,
      ceilingCents: 400_500,
      withholdingRateBp: 290,
      netBeforeTaxCents: 197_899,
      leaveDaysTaken: 0,
      overtimeExemptCents: 0,
      lines: [{ key: 'maladie', label: 'Maladie, maternité, invalidité, décès', baseCents: 250_000, employeeRateBp: 0, employerRateBp: 1_300, employeeCents: 0, employerCents: 32_500, collector: 'urssaf', chargeAccount: '6451', nonDeductible: false, version: 'v', sources: [SOURCE] }],
      notes: ['Prélèvement à la source au taux neutre (Grille2025) faute de taux transmis par l’administration.'],
    },
  ],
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
    if (url.includes('/payroll/settings')) return respond(200, PAYROLL_SETTINGS)
    if (url.includes('/payroll/dsn')) return respond(201, { month: '2026-02', employeesCreated: 1, contractsCreated: 1, payslips: 1, warnings: ['Bloc S21.G00.52 non repris.'] })
    if (url.includes('/payroll/elements')) return respond(200, PERIOD.contracts[0])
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
    expect((await screen.findAllByText('Alice Martin', { selector: 'td' })).length).toBe(2) // employees and pay elements
    expect(screen.getByText('NIR manquant')).toBeInTheDocument()
    expect(screen.getByText('CDI', { selector: 'td' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 3, name: 'Bulletin de Alice Martin' })).toBeInTheDocument()
    // The row of the model (arrêté du 25 février 2016), opened to its computed line and the source of its rule.
    const row = screen.getByRole('button', { name: 'Sécurité sociale - Maladie Maternité Invalidité Décès' })
    expect(within(row.closest('tr') as HTMLElement).getByText('13 %')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: SOURCE.label })).not.toBeInTheDocument()
    await userEvent.setup().click(row)
    expect(screen.getByRole('link', { name: SOURCE.label })).toHaveAttribute('href', SOURCE.url)
    expect(screen.getByText('Maladie, maternité, invalidité, décès')).toBeInTheDocument()
    expect(screen.getByText('Net payé').closest('div')).toHaveTextContent(/1\s919,53\s€/)
    expect(screen.getByText('Brut cumulé de l’année').closest('div')).toHaveTextContent(/7\s500,00\s€/)
    expect(screen.getByRole('link', { name: 'Bulletin PDF' })).toHaveAttribute('href', '/api/companies/c1/payroll/payslips?payslipId=p1')
    expect(screen.getByText('Salaire de base')).toBeInTheDocument()
    expect(screen.getByText('Coût employeur').closest('div')).toHaveTextContent(/3\s107,75\s€/)
    expect(screen.getByText(/au taux neutre \(Grille2025\)/)).toBeInTheDocument()
  })

  it('computes the month with rates in basis points, then prepares the entry', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    const accident = await screen.findByLabelText('Taux AT/MP notifié')
    expect(accident).toHaveValue('0,75')
    await user.clear(accident)
    await user.type(accident, '1,2')
    await user.click(screen.getByRole('button', { name: 'Recalculer les bulletins' }))
    const put = fetchMock.mock.calls.find(([url, init]) => (init as RequestInit | undefined)?.method === 'PUT' && String(url).endsWith('/periods'))
    expect(put?.[0]).toBe('/api/companies/c1/payroll/periods')
    expect(JSON.parse((put?.[1] as RequestInit).body as string)).toEqual({ month: '2026-03', settings: { ...SETTINGS, accidentRateBp: 120, paymentDate: null } })

    await user.click(await screen.findByRole('button', { name: 'Préparer l’écriture de paie' }))
    const post = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/payroll/entries'))
    expect(JSON.parse((post?.[1] as RequestInit).body as string)).toEqual({ month: '2026-03' })
    expect(toast.success).toHaveBeenCalledWith('Écriture de paie préparée en brouillon')
  })

  it('saves the pay elements of a contract in cents and hours', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    await user.click(await screen.findByRole('button', { name: 'Éléments de Alice Martin' }))
    await user.type(screen.getByLabelText('Heures d’absence non payées'), '7')
    await user.type(screen.getByLabelText('Heures au-delà de la durée du contrat, par semaine'), '4 ; 2,5')
    await user.type(screen.getByLabelText('Prime'), '200')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    const put = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/payroll/elements'))
    expect(JSON.parse((put?.[1] as RequestInit).body as string)).toEqual({ month: '2026-03', contractId: 'k1', elements: { ...ELEMENTS, absenceHours: 7, weeklyOvertimeHours: [4, 2.5], bonusCents: 20_000 } })
  })

  it('closes the month', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    await user.click(await screen.findByRole('button', { name: 'Clôturer le mois' }))
    const post = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/payroll/periods/close'))
    expect(JSON.parse((post?.[1] as RequestInit).body as string)).toEqual({ month: '2026-03' })
  })

  it('imports a DSN file and shows what was taken', async () => {
    const user = userEvent.setup()
    const { container } = renderAs('accountant')
    await screen.findByRole('button', { name: 'Importer' })
    const file = new File(["S10.G00.00.001,'Logiciel'\n"], 'fevrier.dsn', { type: 'text/plain' })
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, file)
    await user.click(screen.getByRole('button', { name: 'Importer' }))
    const post = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith('/payroll/dsn') && (init as RequestInit | undefined)?.method === 'POST')
    expect(JSON.parse((post?.[1] as RequestInit).body as string)).toEqual({ fileName: 'fevrier.dsn', content: "S10.G00.00.001,'Logiciel'\n" })
    expect(await screen.findByText('Bloc S21.G00.52 non repris.')).toBeInTheDocument()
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
