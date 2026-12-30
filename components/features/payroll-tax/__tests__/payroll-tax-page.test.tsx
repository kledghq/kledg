/**
 * Taxe sur les salaires page (PayrollTaxPage): liability and rapport, the
 * computation of the 2502, the schedule, the bases saved in cents by an
 * accountant. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('next/navigation', () => ({
  useParams: () => ({ companyId: 'c1' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/c1/taxe-sur-les-salaires',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { toast } from 'sonner'
import { PayrollTaxPage } from '../payroll-tax-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'

const VIEW = {
  today: '2027-04-05',
  year: 2026,
  years: [2027, 2026],
  covered: true,
  data: { employees: [{ id: 'e1', label: 'Formatrice', baseCents: 3_000_000 }], sectors: [], association: false, ratioPercent: null, previousYearTaxCents: null, territory: 'mainland', note: null },
  reference: { year: 2025, nonDeductibleCents: 5_000_000, totalCents: 10_000_000, toClassifyCents: 0 },
  ratio: { source: 'books', exactBasisPoints: 5_000, truncatedPercent: 50, appliedPercent: 50 },
  liability: 'liable',
  computation: { baseCents: 3_800_000, firstBracketCents: 919_400, secondBracketCents: 1_157_700, taxBaseCents: 161_500, taxFirstCents: 39_100, taxSecondCents: 108_200, grossCents: 308_800, ratioPercent: 50, afterRatioCents: 154_400, franchise: false, decoteCents: 37_200, afterDecoteCents: 117_200, abatementCents: 0, dueCents: 117_200 },
  booksSalariesCents: 3_800_000,
  enteredBasesCents: 3_800_000,
  // Formatrice entered by hand; Alice paid in Kledg (payslips) and two months outside Kledg
  employeeBases: [
    { id: 'e1', label: 'Formatrice', employeeId: null, payslipsCents: 0, enteredCents: 3_000_000, exemptCents: 0, totalCents: 3_000_000, sectorId: null },
    { id: 'payroll:emp1', label: 'Alice Martin', employeeId: 'emp1', payslipsCents: 600_000, enteredCents: 0, totalCents: 600_000, sectorId: null },
  ],
  releves: [] as Array<{ key: string; period: string; date: string; baseCents: number; taxCents: number }>,
  previous: { taxCents: null, source: 'none' },
  frequency: 'annual',
  schedule: [{ key: '2026', label: 'Déclaration annuelle 2502 des salaires 2026', date: '2027-01-15', extendedDate: '2027-01-31' }],
  draft: { reference: 'TS-2026', status: 'none', entryId: null, entryNumber: null },
  hints: [],
  sources: [{ label: 'CGI, art. 231', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051764961' }],
}

let fetchMock: ReturnType<typeof vi.fn>
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function renderAs(role: 'accountant' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role }}>
      <PayrollTaxPage companyId="c1" />
    </CompanyAccessProvider>,
  )
}

beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'PUT' ? respond(200, { year: 2026, computed: { liable: true, frequency: 'annual', dueCents: 117_200 } }) : respond(200, VIEW)))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('taxe sur les salaires page', () => {
  it('shows the liability, the computation and the 2502', async () => {
    renderAs('viewer')
    expect(await screen.findByRole('heading', { level: 2, name: 'Calcul de la déclaration 2502' })).toBeInTheDocument()
    expect(screen.getByText('Redevable')).toBeInTheDocument()
    expect(screen.getByText('Après le rapport de 50 %').closest('div')?.parentElement).toHaveTextContent(/1\s544\s€/)
    expect(screen.getByText('Décote').closest('div')?.parentElement).toHaveTextContent(/372\s€/)
    // The rates of CGI art. 231 (@kledg/law Cgi_231.taxeIndividuelle, Cgi_231.seuils): 4,25 % more on A1, 9,35 % more on A2
    expect(screen.getByText(/^Taxe à 4,25\s%\ssur A$/)).toBeInTheDocument()
    expect(screen.getByText(/^Majoration de 4,25\s%\ssur A1 \(taux de 8,5\s%\)$/)).toBeInTheDocument()
    expect(screen.getByText(/^Majoration de 9,35\s%\ssur A2 \(taux de 13,6\s%\)$/)).toBeInTheDocument()
    expect(screen.getByText('Déclaration annuelle 2502 des salaires 2026')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
  })

  it('shows and keeps the exempt pay of an employee (CGI art. 231 bis)', async () => {
    const exemptions = [{ kind: 'partial_activity_or_unemployment', payCents: 200_000, month: null }]
    const view = { ...VIEW, data: { ...VIEW.data, employees: [{ ...VIEW.data.employees[0], exemptions }] }, employeeBases: [{ ...VIEW.employeeBases[0], exemptCents: 200_000, totalCents: 2_800_000 }, VIEW.employeeBases[1]] }
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => (init?.method === 'PUT' ? respond(200, { year: 2026, computed: { liable: true, frequency: 'annual', dueCents: 117_200 } }) : respond(200, view)))
    const user = userEvent.setup()
    renderAs('accountant')
    expect(await screen.findByText(/^Dont 2\s000.*exonérés hors base \(Indemnités d’activité partielle ou de chômage \(CGI, art\. 231 bis D\)\)\.$/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    expect(JSON.parse(String((put?.[1] as RequestInit).body)).data.employees[0].exemptions).toEqual(exemptions)
  })

  it('enters an exempt sum and a distinct sector on the page, as save_payroll_tax takes them (PAY-119)', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    const [add] = await screen.findAllByRole('button', { name: 'Ajouter une exonération' })
    await user.click(add)
    await user.clear(screen.getByLabelText('Somme exonérée'))
    await user.type(screen.getByLabelText('Somme exonérée'), '1500')
    await user.tab()
    await user.click(screen.getByRole('button', { name: 'Ajouter un secteur' }))
    await user.clear(screen.getByLabelText('Recettes 2025'))
    await user.type(screen.getByLabelText('Recettes 2025'), '20000')
    await user.tab()
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    const body = JSON.parse(String((put?.[1] as RequestInit).body))
    expect(body.data.employees[0].exemptions).toEqual([{ kind: 'partial_activity_or_unemployment', payCents: 150_000, month: null }])
    expect(body.data.sectors).toEqual([expect.objectContaining({ label: 'Secteur 1', totalReceiptsCents: 2_000_000, nonDeductibleReceiptsCents: 0 })])
    // The employees stay in the common staff until assigned
    expect(body.data.employees.every((e: { sectorId: string | null }) => e.sectorId === null)).toBe(true)
  })

  it('shows the columns of the sectors and the regularisation of the higher rates', async () => {
    const computation = {
      ...VIEW.computation,
      regularisation: { months: 12, increaseCents: 147_320 },
      columns: [
        { sectorId: 'fin', label: 'Secteur financier', baseCents: 3_000_000, firstBracketCents: 0, secondBracketCents: 0, grossCents: 274_800, ratioPercent: 100, afterRatioCents: 274_800 },
        { sectorId: null, label: 'Personnel commun', baseCents: 800_000, firstBracketCents: 0, secondBracketCents: 0, grossCents: 34_000, ratioPercent: 50, afterRatioCents: 17_000 },
      ],
    }
    const view = { ...VIEW, computation, sectors: { applied: true, commonPayCents: 800_000, rows: [{ id: 'fin', label: 'Secteur financier', payCents: 3_000_000, exactRatioPercent: 100, ratioPercent: 100, baseCents: 3_000_000 }] }, data: { ...VIEW.data, sectors: [{ id: 'fin', label: 'Secteur financier', totalReceiptsCents: 1_000_000, nonDeductibleReceiptsCents: 1_000_000 }] } }
    fetchMock.mockImplementation(async () => respond(200, view))
    renderAs('viewer')
    expect(await screen.findByText(/^Secteur financier\s: taxe de 2\s748,00\s€ au rapport de 100\s%$/)).toBeInTheDocument()
    expect(screen.getByText('Total des colonnes après le rapport (ligne 13)')).toBeInTheDocument()
    expect(screen.getByText('Majoration de l’année (régularisation annuelle)').closest('div')?.parentElement).toHaveTextContent(/1\s473,20\s€/)
  })

  it('saves the bases in cents for an accountant', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    await user.click(await screen.findByRole('button', { name: 'Ajouter un salarié' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Taxe sur les salaires 2026 enregistrée'))
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    const body = JSON.parse(String((put?.[1] as RequestInit).body))
    expect(body.year).toBe(2026)
    expect(body.data.employees[0]).toEqual({ id: 'e1', label: 'Formatrice', baseCents: 3_000_000, employeeId: null, exemptions: [], sectorId: null })
    // The employee of the payroll keeps its link, its row holding the months outside Kledg only
    expect(body.data.employees[1]).toMatchObject({ label: 'Alice Martin', baseCents: 0, employeeId: 'emp1' })
    expect(body.data.employees).toHaveLength(3)
  })

  it('shows the bases of the payslips, the tax of each relevé and the export of the 2502', async () => {
    fetchMock.mockImplementation(async () =>
      respond(200, {
        ...VIEW,
        frequency: 'monthly',
        schedule: [{ key: '2026-01', label: 'Relevé 2501 de janvier 2026', date: '2026-02-16' }, ...VIEW.schedule],
        releves: [{ key: '2026-01', period: '2026-01', date: '2026-02-16', baseCents: 300_000, taxCents: 12_700 }],
      }),
    )
    renderAs('accountant')
    expect(await screen.findByText(/Bulletins de Kledg : 6\s000,00\s€, total 6\s000,00\s€/)).toBeInTheDocument()
    expect(screen.getByLabelText('Mois hors de Kledg')).toBeInTheDocument()
    expect(screen.getByText('Relevé 2501 de janvier 2026').closest('li')).toHaveTextContent(/127\s€ d’après les bulletins de la période/)
    expect(screen.getByRole('link', { name: 'Données de la 2502 (CSV)' })).toHaveAttribute('href', '/api/companies/c1/payroll-tax/export?year=2026&format=csv')
  })
})
