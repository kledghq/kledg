/**
 * Payroll pages: Paie du mois (the month to work on from GET .../months, its six steps, the computation sent in basis
 * points, the pay elements, the payroll entry, closing only once the DSN is exported), the payslip on its own page
 * (rows of the model opened to their sources), the DSN page (import), and nothing for the read-only role. fetch is
 * mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  useParams: () => ({ companyId: 'c1' }),
  useRouter: () => ({ push: vi.fn(), replace: nav.replace, refresh: vi.fn() }),
  usePathname: () => '/c1/paie',
  useSearchParams: () => nav.search,
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { toast } from 'sonner'
import { DsnPage, PayrollPage, PayslipPage, parseRateBp } from '../payroll-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import { employerHeadcountOf } from '@/lib/payroll/headcount'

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
  dsnDeadline: { deadline: '2026-04-15', postponed: false },
  dsnExportedAt: null as string | null,
  dsnFiledOn: null as string | null,
  employerHeadcount: employerHeadcountOf(2026, { 2025: { value: 2.5, from: 'payroll' }, 2024: { value: 0, from: 'none' } }),
  paymentChecks: [] as Array<{ kind: string; message: string; level?: 'info' }>,
}
const MONTHS = {
  current: '2026-03',
  months: [
    { month: '2026-03', status: 'open', source: 'kledg', payslips: 1, dsnExportedAt: null },
    { month: '2026-02', status: 'closed', source: 'dsn', payslips: 1, dsnExportedAt: null },
  ],
}

let fetchMock: ReturnType<typeof vi.fn>
let period: object
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function renderAs(role: 'accountant' | 'viewer', page: React.ReactNode = <PayrollPage companyId="c1" />) {
  return render(<CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role }}>{page}</CompanyAccessProvider>)
}

beforeEach(() => {
  period = { ...PERIOD }
  nav.search = new URLSearchParams()
  fetchMock = vi.fn(async (url: string) => {
    if (url.includes('/payroll/months')) return respond(200, MONTHS)
    if (url.includes('/payroll/annual')) return respond(200, { year: 2026, years: [2026], inProgress: true, facts: {}, headcounts: [], obligations: [], deadlines: [], needs: {}, employer: PERIOD.employerHeadcount })
    if (url.includes('/payroll/stoppages')) return respond(200, { stoppages: [], contractEnds: [] })
    if (url.includes('/employees')) return respond(200, EMPLOYEES)
    if (url.includes('/payroll/settings')) return respond(200, PAYROLL_SETTINGS)
    if (url.includes('/payroll/payslips')) return respond(200, PERIOD.payslips[0])
    if (url.includes('/payroll/dsn')) return respond(201, { month: '2026-02', employeesCreated: 1, contractsCreated: 1, payslips: 1, warnings: ['Bloc S21.G00.52 non repris.'] })
    if (url.includes('/payroll/elements')) return respond(200, PERIOD.contracts[0])
    if (url.includes('/entries')) return respond(201, { status: 'created', reference: 'PAIE-2026-03', entryId: 'x', entryNumber: 'BR-1', lines: [], message: 'Écriture de paie préparée en brouillon' })
    if (url.includes('/periods/close')) return respond(200, { ...period, status: 'closed' })
    return respond(200, period)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const bodyOf = (match: (url: string, init?: RequestInit) => boolean) => {
  const call = fetchMock.mock.calls.find(([url, init]) => match(String(url), init as RequestInit | undefined))
  return JSON.parse((call?.[1] as RequestInit).body as string) as unknown
}

describe('Paie du mois', () => {
  it('opens on the month to work on, with its steps in order and its payslips linked to their pages', async () => {
    renderAs('accountant')
    expect(await screen.findByRole('heading', { level: 2, name: '1. Éléments du mois' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/companies/c1/payroll/periods?month=2026-03'))).toBe(true)
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['1. Éléments du mois', '2. Calculer les bulletins', '3. Vérifier les bulletins', '4. Écriture de paie', '5. DSN', '6. Clôturer le mois', 'Obligations liées à l’effectif'])
    expect(screen.getByRole('combobox', { name: 'Mois' })).toHaveTextContent('mars 2026 · Calculée')
    expect(screen.getByRole('link', { name: 'Alice Martin' })).toHaveAttribute('href', '/c1/paie/bulletins/p1')
    expect(screen.getByRole('link', { name: 'Bulletin PDF de Alice Martin' })).toHaveAttribute('href', '/api/companies/c1/payroll/payslips?payslipId=p1')
    expect(screen.getByRole('link', { name: 'Exporter la DSN' })).toHaveAttribute('href', '/c1/paie/dsn?mois=2026-03')
  })

  it('shows the payment faults as warnings and the advance of the fortnight asked for apart', async () => {
    period = {
      ...PERIOD,
      paymentChecks: [
        { kind: 'cash_request_refused', message: 'Bob Durand : le salarié a demandé à être payé en espèces.' },
        { kind: 'fortnight_advance', level: 'info', message: 'Alice Martin : acompte de quinzaine demandé, 750 €.' },
      ],
    }
    renderAs('accountant')
    const faults = await screen.findByRole('list', { name: 'Paiement des salaires' })
    expect(within(faults).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Bob Durand : le salarié a demandé à être payé en espèces.'])
    expect(within(screen.getByRole('list', { name: 'Acomptes demandés' })).getByText('Alice Martin : acompte de quinzaine demandé, 750 €.')).toBeInTheDocument()
  })

  it('takes the month from the address', async () => {
    nav.search = new URLSearchParams('mois=2026-02')
    renderAs('accountant')
    await screen.findByRole('combobox', { name: 'Mois' })
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/companies/c1/payroll/periods?month=2026-02'))).toBe(true)
  })

  it('computes the month with rates in basis points, then prepares the entry', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    const accident = await screen.findByLabelText('Taux AT/MP notifié')
    expect(accident).toHaveValue('0,75')
    await user.clear(accident)
    await user.type(accident, '1,2')
    await user.click(screen.getByRole('button', { name: 'Recalculer les bulletins' }))
    expect(bodyOf((url, init) => init?.method === 'PUT' && url.endsWith('/payroll/periods'))).toEqual({ month: '2026-03', settings: { ...SETTINGS, accidentRateBp: 120, paymentDate: null, paymentMethod: 'transfer' } })

    await user.click(await screen.findByRole('button', { name: 'Préparer l’écriture de paie' }))
    expect(bodyOf((url) => url.endsWith('/payroll/entries'))).toEqual({ month: '2026-03' })
    expect(toast.success).toHaveBeenCalledWith('Écriture de paie préparée en brouillon')
  })

  it('saves the pay elements of a contract in cents and hours', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    await user.click(await screen.findByRole('button', { name: 'Éléments de Alice Martin' }))
    await user.type(screen.getByLabelText('Heures d’absence non payées'), '7')
    await user.type(screen.getByLabelText('Heures au-delà de la durée du contrat, par semaine'), '4 ; 2,5')
    await user.type(screen.getByLabelText('Prime'), '200')
    // Transport passes (refunded at half, C. trav. art. R3261-1), intéressement and the daily allowances of a stoppage.
    await user.type(screen.getByLabelText('Titres de transport achetés pour le mois'), '86,40')
    await user.type(screen.getByLabelText('Intéressement versé'), '1000')
    await user.type(screen.getByLabelText('Indemnités journalières du mois'), '150')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(bodyOf((url) => url.endsWith('/payroll/elements'))).toEqual({
      month: '2026-03',
      contractId: 'k1',
      elements: { ...ELEMENTS, meals: null, absenceHours: 7, weeklyOvertimeHours: [4, 2.5], bonusCents: 20_000, transportPassCostCents: 8_640, incentiveBonusCents: 100_000, profitSharingCents: 0, sickAllowancesCents: 15_000, terminationIndemnityCents: 0, terminationConventionalCents: 0, terminationPensionEntitled: false, terminationKind: null, leaveDaysOwed: 0 },
    })
  })

  it('asks the days of leave owed and the legal indemnity in the month a contract ends', async () => {
    const user = userEvent.setup()
    const base = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const response = await base(url, init)
      if (!url.includes('/payroll/periods') || init?.method) return response
      const view = await response.json()
      return respond(200, { ...view, contracts: view.contracts.map((c: { endDate: string | null }) => ({ ...c, endDate: '2026-03-31' })) })
    })
    renderAs('accountant')
    await user.click(await screen.findByRole('button', { name: 'Éléments de Alice Martin' }))
    expect(screen.getByText(/Kledg porte l’indemnité légale d’après le motif de fin du contrat/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Jours de congés payés dus'), '12,5')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(bodyOf((url) => url.endsWith('/payroll/elements'))).toMatchObject({ contractId: 'k1', elements: { leaveDaysOwed: 12.5 } })
  })

  it('sends the conventional indemnity and, for a rupture conventionnelle, the pension entitlement (CGI art. 80 duodecies)', async () => {
    const user = userEvent.setup()
    const base = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const response = await base(url, init)
      if (!url.includes('/payroll/periods') || init?.method) return response
      const view = await response.json()
      return respond(200, { ...view, contracts: view.contracts.map((c: { endDate: string | null }) => ({ ...c, endDate: '2026-03-31' })) })
    })
    renderAs('accountant')
    await user.click(await screen.findByRole('button', { name: 'Éléments de Alice Martin' }))
    await user.type(screen.getByLabelText('Indemnité de rupture'), '20000')
    await user.click(screen.getByRole('combobox', { name: 'Fin du contrat' }))
    await user.click(await screen.findByRole('option', { name: 'Rupture conventionnelle' }))
    await user.type(screen.getByLabelText('Indemnité conventionnelle'), '5000')
    await user.click(screen.getByLabelText(/peut liquider une pension de retraite/))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(bodyOf((url) => url.endsWith('/payroll/elements'))).toMatchObject({
      contractId: 'k1',
      elements: { terminationIndemnityCents: 2_000_000, terminationKind: 'agreed_termination', terminationConventionalCents: 500_000, terminationPensionEntitled: true },
    })
    expect(screen.queryByLabelText('Dont part non imposable')).not.toBeInTheDocument()
  })

  it('closes the month only once its DSN is exported, after a confirmation', async () => {
    const user = userEvent.setup()
    const { unmount } = renderAs('accountant')
    expect(await screen.findByRole('button', { name: 'Clôturer mars 2026' })).toBeDisabled()
    expect(screen.getByText('Possible une fois la DSN du mois exportée.')).toBeInTheDocument()
    unmount()

    period = { ...PERIOD, draft: { ...PERIOD.draft, status: 'draft', entryId: 'x', entryNumber: 'BR-1' }, dsnExportedAt: '2026-04-03T09:00:00.000Z' }
    renderAs('accountant')
    await user.click(await screen.findByRole('button', { name: 'Clôturer mars 2026' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Clôturer' }))
    expect(bodyOf((url) => url.endsWith('/payroll/periods/close'))).toEqual({ month: '2026-03' })
    expect(toast.success).toHaveBeenCalledWith('Paie de mars 2026 clôturée')
  })

  it('keeps the filing a step after the export: exported but not marked filed, then filed', async () => {
    period = { ...PERIOD, draft: { ...PERIOD.draft, status: 'draft', entryId: 'x', entryNumber: 'BR-1' }, dsnExportedAt: '2026-04-03T09:00:00.000Z' }
    const { unmount } = renderAs('accountant')
    expect(await screen.findByText(/L’export n’est pas le dépôt/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Échéances' })).toHaveAttribute('href', '/c1/echeances')
    unmount()

    period = { ...period, dsnFiledOn: '2026-04-06' }
    renderAs('accountant')
    expect(await screen.findByText(/Déposée le/)).toBeInTheDocument()
    expect(screen.queryByText(/L’export n’est pas le dépôt/)).not.toBeInTheDocument()
  })

  it('shows nothing of the salaries to the read-only role', () => {
    renderAs('viewer')
    expect(screen.getByText('Réservé aux administrateurs et aux comptables')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('Bulletin de paie', () => {
  it('shows a payslip on its own page, its rows opening to their computed lines and sources', async () => {
    renderAs('accountant', <PayslipPage companyId="c1" payslipId="p1" />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Bulletin de Alice Martin, mars 2026' })).toBeInTheDocument()
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/companies/c1/payroll/payslips?payslipId=p1&format=json')
    // The row of the model (arrêté du 25 février 2016), opened to its computed line and the source of its rule.
    const row = screen.getByRole('button', { name: 'Sécurité sociale - Maladie Maternité Invalidité Décès' })
    expect(within(row.closest('tr') as HTMLElement).getByText('13 %')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: SOURCE.label })).not.toBeInTheDocument()
    await userEvent.setup().click(row)
    expect(screen.getByRole('link', { name: SOURCE.label })).toHaveAttribute('href', SOURCE.url)
    expect(screen.getByText('Net payé').closest('div')).toHaveTextContent(/1\s919,53\s€/)
    expect(screen.getByText('Brut cumulé de l’année').closest('div')).toHaveTextContent(/7\s500,00\s€/)
    expect(screen.getByRole('link', { name: 'Bulletin PDF' })).toHaveAttribute('href', '/api/companies/c1/payroll/payslips?payslipId=p1')
    expect(screen.getByRole('link', { name: 'Bulletins de mars 2026' })).toHaveAttribute('href', '/c1/paie/bulletins?mois=2026-03')
    expect(screen.getByText(/au taux neutre \(Grille2025\)/)).toBeInTheDocument()
  })
})

describe('DSN', () => {
  it('imports a DSN file and shows what was taken', async () => {
    const user = userEvent.setup()
    const { container } = renderAs('accountant', <DsnPage companyId="c1" />)
    await screen.findByRole('button', { name: 'Importer' })
    expect(screen.getByRole('button', { name: 'Exporter la DSN de mars 2026' })).toBeInTheDocument()
    const file = new File(["S10.G00.00.001,'Logiciel'\n"], 'fevrier.dsn', { type: 'text/plain' })
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, file)
    await user.click(screen.getByRole('button', { name: 'Importer' }))
    expect(bodyOf((url, init) => url.endsWith('/payroll/dsn') && init?.method === 'POST')).toEqual({ fileName: 'fevrier.dsn', content: "S10.G00.00.001,'Logiciel'\n" })
    expect(await screen.findByText('Bloc S21.G00.52 non repris.')).toBeInTheDocument()
    expect(nav.replace).toHaveBeenCalledWith('/c1/paie?mois=2026-02', { scroll: false })
  })

  it('lists the work stoppages and ends of contract to signal, and records a stoppage', async () => {
    const user = userEvent.setup()
    const stoppage = { id: 's1', contractId: 'k1', employeeName: 'Élodie Martin', reason: '01', reasonLabel: 'maladie', lastWorkedDay: '2026-03-09', expectedEndDate: '2026-03-20', knownOn: '2026-03-10', accidentDate: null, subrogation: false, subrogationStartDate: null, subrogationEndDate: null, returnDate: '2026-03-16', returnReason: '01', earlyReturn: true, stoppageSignal: { orderNumber: 4, createdOn: '2026-03-10', type: 'normal' }, returnSignal: null }
    const end = { contractId: 'k2', employeeName: 'Chloé Petit', endDate: '2026-03-31', endReason: '031', noticeType: null, payComputed: false, signal: null }
    const base = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => (url.includes('/payroll/stoppages') && !init?.method ? respond(200, { stoppages: [stoppage], contractEnds: [end] }) : base(url, init)))
    renderAs('accountant', <DsnPage companyId="c1" />)
    expect(await screen.findByRole('button', { name: 'Remplacer le signalement' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Signaler la reprise' })).toBeInTheDocument()
    expect(screen.getByText('À renseigner dans la fiche du salarié')).toBeInTheDocument()
    expect(screen.getByText('Calculez la paie du mois de la fin')).toBeInTheDocument()
    // The drafts of the documents of the end, never sent.
    expect(screen.getByRole('link', { name: 'Certificat de travail' })).toHaveAttribute('href', '/api/companies/c1/payroll/end-of-contract?contractId=k2&document=certificate&format=pdf')
    expect(screen.getByRole('link', { name: 'Solde de tout compte' })).toHaveAttribute('href', expect.stringContaining('document=receipt'))
    expect(screen.getByRole('link', { name: 'Attestation France Travail' })).toHaveAttribute('href', expect.stringContaining('document=france-travail'))
    // A stoppage already signalled is replaced, never deleted.
    expect(screen.queryByRole('button', { name: 'Supprimer l’arrêt de Élodie Martin' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Modifier l’arrêt de Élodie Martin' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(bodyOf((url, init) => url.endsWith('/payroll/stoppages') && init?.method === 'PATCH')).toMatchObject({ stoppageId: 's1', reason: '01', returnDate: '2026-03-16', returnReason: '01' })
  })
})

it('reads a rate typed in French', () => {
  expect(parseRateBp('0,75')).toBe(75)
  expect(parseRateBp('10')).toBe(1_000)
  expect(parseRateBp('1,234')).toBeNull()
  expect(parseRateBp('abc')).toBeNull()
})
