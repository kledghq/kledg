/**
 * Register of passenger vehicles (VehiclesPage): the vehicles, the taxes of
 * each calendar year with where they are declared, what Kledg does not
 * compute; adding, changing and removing a vehicle for a role that writes,
 * nothing to change for a viewer, the checks of the form, and the errors.
 * fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('next/navigation', () => ({
  useParams: () => ({ companyId: 'c1' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/c1/impot-societes/vehicules',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { toast } from 'sonner'
import { VehiclesPage } from '../vehicles-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'

const VEHICLE = {
  id: 'v1',
  registration: 'AB-123-CD',
  label: 'Berline',
  firstRegistrationDate: '2024-03-01',
  co2Scale: 'wltp',
  co2GramsPerKm: 120,
  fiscalHorsepower: null,
  e85: false,
  pollutantCategory: '1',
  exemption: null,
  usedFrom: '2024-03-01',
  usedTo: null,
  purchasePriceCents: 4_000_000,
  holding: 'owned',
  fixedAssetId: 'fa1',
  fixedAssetLabel: 'Berline de direction',
  claimantId: null,
  claimantName: null,
  reimbursedKm: {},
  allocation: null,
  rents: [],
}

const FY26 = { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }
const STATEMENT = {
  fiscalYears: [FY26, { id: 'fy25', year: 2025, startDate: '2025-01-01', endDate: '2025-12-31' }],
  statement: {
    fiscalYear: FY26,
    required: true,
    rows: [{ vehicleId: 'v1', registration: 'AB-123-CD', label: 'Berline', holding: 'owned', claimantName: null, allocation: null, usedFrom: '2026-01-01', usedTo: '2026-12-31', costCents: 4_000_000, depreciationCents: 800_000, nonDeductibleCents: 434_000, capCents: 1_830_000, rentCents: null }],
    omissions: [{ vehicleId: 'v1', vehicle: 'Berline (AB-123-CD)', missing: 'allocation' }],
    totals: { costCents: 4_000_000, depreciationCents: 800_000, nonDeductibleCents: 434_000, rentCents: 0 },
    fine: { missingCents: 15_000, perOmissionCents: 1_500, omissionsCents: 6_000 },
    sources: [],
  },
}
let statement: unknown

const VIEW = {
  today: '2026-12-13',
  vehicles: [VEHICLE],
  years: [
    {
      year: 2026,
      daysInYear: 365,
      lines: [{ vehicleId: 'v1', registration: 'AB-123-CD', label: 'Berline', daysUsed: 365, co2Cents: 18_300, pollutantsCents: 12_515, totalCents: 30_815, co2Exemption: null, pollutantsExemption: null, e85Applied: false, reimbursed: null }],
      notComputed: [],
      co2Cents: 18_300,
      pollutantsCents: 12_515,
      totalCents: 30_815,
      co2Euros: 183,
      pollutantsEuros: 125,
      counts: { wltp: 1, nedc: 0, power: 0, exemptEnergy: 0, exemptOther: 0 },
      reimbursed: null,
      declaration: { month: '2027-01', label: 'En janvier 2027, sur l’annexe 3310-A (lignes 117 et 118) de la déclaration de TVA de décembre ou du quatrième trimestre 2026.' },
    },
  ],
  assets: [{ id: 'fa1', label: 'Berline de direction', acquisitionDate: '2024-03-01' }],
  claimants: [{ id: 'c-pres', name: 'Camille Martin', kind: 'DIRIGEANT' }],
  soleProprietor: false,
  notCovered: ['La taxe annuelle incitative des flottes de 100 véhicules et plus.'],
}

let view: unknown
let fetchMock: ReturnType<typeof vi.fn>
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function renderAs(role: 'accountant' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role === 'viewer' ? 'Lecture seule' : 'Comptable' }}>
      <VehiclesPage companyId="c1" />
    </CompanyAccessProvider>,
  )
}

const calls = (method: string) => fetchMock.mock.calls.filter(([, init]) => init?.method === method) as Array<[string, RequestInit]>

beforeEach(() => {
  view = VIEW
  statement = { fiscalYears: [], statement: null }
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (String(_url).includes('/allocation-statement')) return respond(200, statement)
    if (init?.method === 'POST') return respond(201, { ...VEHICLE, id: 'v2' })
    if (init?.method === 'PUT') return respond(200, VEHICLE)
    if (init?.method === 'DELETE') return respond(200, { id: 'v1' })
    return respond(200, view)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('vehicles register page', () => {
  it('shows the vehicles, the taxes of the year with their declaration, and what is not computed', async () => {
    renderAs('accountant')
    expect(await screen.findByText('Taxes de l’année 2026')).toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/companies/c1/corporate-tax/vehicles')
    const row = screen.getByText('Berline (AB-123-CD)').closest('tr') as HTMLElement
    expect(row).toHaveTextContent('365/365')
    expect(row).toHaveTextContent(/308,15/)
    expect(screen.getByText(/WLTP, 120 g\/km/)).toBeInTheDocument()
    expect(screen.getByText(/annexe 3310-A/)).toBeInTheDocument()
    expect(screen.getByText(/À déclarer, arrondi à l’euro/)).toHaveTextContent(/CO2\s?183/)
    expect(screen.getByText(/taxe annuelle incitative des flottes/)).toBeInTheDocument()
  })

  it('adds a vehicle with the whole register line', async () => {
    view = { ...VIEW, vehicles: [], years: [] }
    renderAs('accountant')
    expect(await screen.findByText('Aucun véhicule au registre')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Ajouter un véhicule/ }))
    await userEvent.type(screen.getByLabelText(/Immatriculation/), 'ef-456-gh')
    await userEvent.type(screen.getByLabelText(/Première immatriculation/), '01032024')
    await userEvent.type(screen.getByLabelText(/Début d’utilisation/), '15032024')
    await userEvent.type(screen.getByLabelText(/Émissions de CO2 \(g\/km\)/), '135')
    await userEvent.click(screen.getByLabelText(/superéthanol E85/))
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter le véhicule' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Véhicule ajouté'))
    const [url, init] = calls('POST')[0]
    expect(url).toBe('/api/companies/c1/corporate-tax/vehicles')
    expect(JSON.parse(String(init.body))).toEqual({
      registration: 'ef-456-gh',
      label: '',
      firstRegistrationDate: '2024-03-01',
      co2Scale: 'wltp',
      co2GramsPerKm: 135,
      fiscalHorsepower: null,
      e85: true,
      pollutantCategory: '1',
      exemption: null,
      usedFrom: '2024-03-15',
      usedTo: null,
      purchasePriceCents: null,
      holding: 'owned',
      fixedAssetId: null,
      claimantId: null,
      reimbursedKm: {},
      allocation: '',
      rents: [],
    })
  })

  it('refuses a vehicle without the figure of its scale', async () => {
    view = { ...VIEW, vehicles: [], years: [] }
    renderAs('accountant')
    await userEvent.click(await screen.findByRole('button', { name: /Ajouter un véhicule/ }))
    await userEvent.type(screen.getByLabelText(/Immatriculation/), 'EF-456-GH')
    await userEvent.type(screen.getByLabelText(/Première immatriculation/), '01032024')
    await userEvent.type(screen.getByLabelText(/Début d’utilisation/), '15032024')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter le véhicule' }))
    expect(toast.error).toHaveBeenCalledWith('Indiquez les émissions de CO2 en grammes entiers par kilomètre.')
    expect(calls('POST')).toHaveLength(0)
  })

  it('changes and removes a vehicle', async () => {
    renderAs('accountant')
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier AB-123-CD' }))
    const co2 = screen.getByLabelText(/Émissions de CO2 \(g\/km\)/)
    await userEvent.clear(co2)
    await userEvent.type(co2, '98')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Véhicule modifié'))
    const [url, init] = calls('PUT')[0]
    expect(url).toBe('/api/companies/c1/corporate-tax/vehicles/v1')
    expect(JSON.parse(String(init.body))).toMatchObject({ registration: 'AB-123-CD', co2GramsPerKm: 98, purchasePriceCents: 4_000_000, fixedAssetId: 'fa1', holding: 'owned' })

    await userEvent.click(await screen.findByRole('button', { name: 'Supprimer AB-123-CD' }))
    const dialog = await screen.findByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Véhicule supprimé'))
    expect(calls('DELETE')[0][0]).toBe('/api/companies/c1/corporate-tax/vehicles/v1')
  })

  it('offers nothing to change to a viewer, and says when the company is a sole proprietor', async () => {
    view = { ...VIEW, soleProprietor: true }
    renderAs('viewer')
    expect(await screen.findByText('Entrepreneur individuel')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ajouter un véhicule/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier AB-123-CD' })).not.toBeInTheDocument()
  })

  it('shows the error of the API with a retry', async () => {
    fetchMock.mockImplementation(async () => respond(404, { error: 'Société introuvable' }))
    renderAs('accountant')
    expect(await screen.findByText('Société introuvable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })

  it('shows the share of a car reimbursed by mileage allowances, the minoration and the statement downloads', async () => {
    const borne = { ...VEHICLE, id: 'v3', registration: 'GH-321-JK', label: 'Voiture du président', holding: 'reimbursed', fixedAssetId: null, fixedAssetLabel: null, claimantId: 'c-pres', claimantName: 'Camille Martin' }
    const year = VIEW.years[0]
    view = {
      ...VIEW,
      vehicles: [borne],
      years: [
        {
          ...year,
          lines: [{ ...year.lines[0], vehicleId: 'v3', registration: 'GH-321-JK', label: 'Voiture du président', co2Cents: 4_575, pollutantsCents: 3_129, totalCents: 7_704, reimbursed: { km: 18_000, source: 'expense-reports', percent: 25 } }],
          co2Cents: 0,
          pollutantsCents: 0,
          totalCents: 0,
          co2Euros: 0,
          pollutantsEuros: 0,
          reimbursed: { cumulatedCents: 7_704, minorationCents: 1_500_000, co2Cents: 0, pollutantsCents: 0, sources: [] },
        },
      ],
    }
    renderAs('accountant')
    expect(await screen.findByText(/18000 km remboursés \(notes de frais\)/)).toHaveTextContent('25 % des taxes')
    expect(screen.getByText('Remboursé')).toBeInTheDocument()
    expect(screen.getAllByText('Camille Martin').length).toBeGreaterThan(0)
    expect(screen.getByText(/Véhicules dont la société rembourse les frais/)).toHaveTextContent(/L.\s?421-111/)
    expect(screen.getByRole('link', { name: /État récapitulatif PDF/ })).toHaveAttribute('href', '/api/companies/c1/corporate-tax/vehicles/statement?year=2026&format=pdf')
    expect(screen.getByRole('link', { name: /CSV/ })).toHaveAttribute('href', '/api/companies/c1/corporate-tax/vehicles/statement?year=2026&format=csv')
  })

  it('shows the statement of CGI art. 54 bis with its omissions, the fine and the downloads', async () => {
    statement = STATEMENT
    renderAs('accountant')
    expect(await screen.findByText(/État des véhicules de tourisme \(CGI, art.\s54\sbis\)/)).toBeInTheDocument()
    expect(screen.getByText('État incomplet').closest('[role="alert"]')).toHaveTextContent(/Berline \(AB-123-CD\) \(affectation\)[\s\S]*15,00[\s\S]*150,00[\s\S]*1729/)
    const row = screen.getAllByText('Berline (AB-123-CD)').map((el) => el.closest('tr') as HTMLElement).find((tr) => tr.textContent?.includes('4 340') || /4\s?340/.test(tr.textContent ?? ''))
    expect(row).toBeDefined()
    expect(row).toHaveTextContent('À compléter')
    expect(screen.getByRole('link', { name: /État PDF/ })).toHaveAttribute('href', '/api/companies/c1/corporate-tax/vehicles/allocation-statement/export?fiscalYearId=fy26&format=pdf')
  })

  it('saves a leased car with its affectation and the rent of the exercice', async () => {
    view = { ...VIEW, vehicles: [], years: [] }
    renderAs('accountant')
    expect(await screen.findByText('Aucun véhicule au registre')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Ajouter un véhicule/ }))
    await userEvent.type(screen.getByLabelText(/Immatriculation/), 'LM-654-NP')
    await userEvent.type(screen.getByLabelText(/Première immatriculation/), '01052025')
    await userEvent.type(screen.getByLabelText(/Début d’utilisation/), '01012026')
    await userEvent.type(screen.getByLabelText(/Émissions de CO2 \(g\/km\)/), '110')
    await userEvent.click(screen.getByRole('combobox', { name: /Détention/ }))
    await userEvent.click(await screen.findByRole('option', { name: /Loué ou en crédit-bail/ }))
    await userEvent.clear(screen.getByLabelText(/Exercice du loyer/))
    await userEvent.type(screen.getByLabelText(/Exercice du loyer/), '2026')
    await userEvent.type(screen.getByLabelText(/Loyers de l’exercice 2026/), '4200')
    await userEvent.type(screen.getByLabelText(/^Affectation/), 'Visites des clients')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter le véhicule' }))
    await waitFor(() => expect(calls('POST')).toHaveLength(1))
    expect(JSON.parse(String(calls('POST')[0][1].body))).toMatchObject({ holding: 'leased', allocation: 'Visites des clients', rents: [{ year: 2026, amountCents: 420_000 }] })
  })

  it('saves a reimbursed car with the claimant and the kilometres typed for the year', async () => {
    view = { ...VIEW, vehicles: [], years: [] }
    renderAs('accountant')
    expect(await screen.findByText('Aucun véhicule au registre')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Ajouter un véhicule/ }))
    await userEvent.type(screen.getByLabelText(/Immatriculation/), 'GH-321-JK')
    await userEvent.type(screen.getByLabelText(/Première immatriculation/), '01052022')
    await userEvent.type(screen.getByLabelText(/Début d’utilisation/), '01012026')
    await userEvent.type(screen.getByLabelText(/Émissions de CO2 \(g\/km\)/), '150')
    await userEvent.click(screen.getByRole('combobox', { name: /Détention/ }))
    await userEvent.click(await screen.findByRole('option', { name: /Frais remboursés/ }))
    await userEvent.click(screen.getByRole('combobox', { name: /Personne remboursée/ }))
    await userEvent.click(await screen.findByRole('option', { name: 'Camille Martin' }))
    await userEvent.clear(screen.getByLabelText(/Année des kilomètres/))
    await userEvent.type(screen.getByLabelText(/Année des kilomètres/), '2026')
    await userEvent.type(screen.getByLabelText(/Kilomètres remboursés en 2026/), '22000')
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter le véhicule' }))
    await waitFor(() => expect(calls('POST')).toHaveLength(1))
    expect(JSON.parse(String(calls('POST')[0][1].body))).toMatchObject({ holding: 'reimbursed', claimantId: 'c-pres', reimbursedKm: { '2026': 22000 }, fixedAssetId: null })
  })
})
