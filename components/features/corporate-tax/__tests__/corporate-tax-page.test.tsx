/**
 * Impôt sur les sociétés page (CorporateTaxPage): the tax result with the
 * lines of the 2033-B-SD, the IS at 15 % and 25 %, the checks, the acomptes
 * of the next year, the drafts and inputs by role, the company at the impôt
 * sur le revenu with nothing to compute, and the errors; the inputs of the
 * partners' interest, the vehicles above the depreciation cap, the figures
 * of form 2039-SD, the credits and the rental contribution of the 2571-SD.
 * fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const replace = vi.fn()
vi.mock('next/navigation', () => ({
  useParams: () => ({ companyId: 'c1' }),
  useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn() }),
  usePathname: () => '/c1/impot-societes',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { toast } from 'sonner'
import { CorporateTaxPage } from '../corporate-tax-page'
import { previousDeficitsBox } from '../is-law-figures'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'

const VIEW = {
  today: '2027-02-10',
  status: 'ready',
  fiscalYears: [
    { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false, filed: false },
    { id: 'fy25', year: 2025, startDate: '2025-01-01', endDate: '2025-12-31', isClosed: true, filed: true },
  ],
  fiscalYear: { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false, filed: false },
  regime: 'simplified',
  formTitle: 'Déclaration 2065-SD et tableau 2033-B-SD (régime simplifié)',
  duration: { months: 12, days: 365 },
  computation: {
    regime: 'simplified',
    lines: [
      { id: 'result', kind: 'result', origin: 'books', label: 'Bénéfice comptable de l’exercice', formLine: '312', amountCents: 14_850_000, euros: 148_500, hint: 'Résultat du compte de résultat.', source: null },
      { id: 'books-penalties', kind: 'reintegration', origin: 'books', label: 'Pénalités, amendes fiscales et pénales (compte 6582, ou 6712)', formLine: '330', amountCents: 100_000, euros: 1_000, hint: 'Non déductibles.', source: 'cgi39' },
      { id: 'taxable', kind: 'total', origin: 'total', label: 'Résultat fiscal (bénéfice imposable)', formLine: '370', amountCents: 15_000_000, euros: 150_000, hint: 'Base de l’impôt.', source: null },
    ],
    accountingResultCents: 14_850_000,
    resultBeforeDeficitsCents: 15_000_000,
    deficits: { known: true, openingCents: 0, capCents: 15_000_000, imputedCents: 0, createdCents: 0, closingCents: 0 },
    taxableProfitCents: 15_000_000,
    eligibility: { eligible: null, turnoverAnnualCents: 20_000_000, turnoverOk: true, capitalPaidUp: null, naturalPersons75: true },
    reducedRate: { applied: false, ceilingCents: 4_250_000, baseCents: 0, taxCents: 0 },
    normalRate: { baseCents: 15_000_000, taxCents: 3_750_000 },
    corporateTaxCents: 3_750_000,
    ifEligibleCents: 3_325_000,
    socialContribution: { exempt: false, allowanceCents: 76_300_000, baseCents: 0, cents: 0 },
    creditsCents: 0,
    totalCents: 3_750_000,
  },
  answers: { capitalPaidUp: { value: null, from: null }, naturalPersons75: { value: true, from: 'shareholders' }, shareholders: { naturalBp: 10_000, totalBp: 10_000, complete: true } },
  deficits: { openingTypedCents: null, history: [] },
  manualLines: [],
  facts: {},
  foreignExpenses: { rows: [], adjustments: [], statement: null },
  form2069Rci: null,
  form2069A: null,
  familyCredit: null,
  overseasCredits: [],
  nonProfessionalAssets: { facts: {}, tax: null },
  parentSubsidiary: [],
  checks: [
    { id: 'drafts', severity: 'blocking', title: '1 écriture en brouillon sur l’exercice', detail: 'Validez-la.', link: { label: 'Voir les brouillons', page: 'entries?statut=brouillon' }, items: ['BR-3'] },
    { id: 'reduced-rate', severity: 'warning', title: 'Conditions du taux réduit à confirmer', detail: 'Répondez.', items: ['Le capital est-il entièrement libéré ?'] },
  ],
  reliable: false,
  sumptuaryCents: 0,
  refundClaims: [],
  balance: { deadline: { date: '2027-05-18', legalDate: '2027-05-15', id: 'is-solde:2026-12-31' }, acomptesPaid: [], paidCents: 0, balanceCents: 3_750_000, acomptesBookedCents: 0, paidFrom: 'recorded', form: null, contributionsPaid: { socialCents: 0, rentalCents: 0, from: 'none' } },
  rentalIncome: null,
  acomptes: {
    referenceTaxCents: 3_750_000,
    exempt: false,
    totalCents: 3_750_000,
    form: { normalBaseCents: 15_000_000, reducedBaseCents: 0, a01Cents: 937_500, a02Cents: 0, a04Cents: 937_500 },
    socialContribution: { baseCents: 0, annualCents: 0, instalmentCents: 0, exempt: true },
    lastAcompteFloorPercent: null,
    items: [
      { number: 1, date: '2027-03-15', legalDate: '2027-03-15', deadlineId: 'is-acompte:2027-12-31:1', amountCents: 150_000, reference: 'previous', exempt: false, note: 'Un quart de l’impôt de l’exercice 2025.' },
      { number: 2, date: '2027-06-15', legalDate: '2027-06-15', deadlineId: 'is-acompte:2027-12-31:2', amountCents: 1_725_000, reference: 'current', exempt: false, note: 'Régularisation.' },
    ],
    exercice: { year: 2027, startDate: '2027-01-01', endDate: '2027-12-31', exists: true, id: 'fy27' },
    drafts: [
      { reference: 'IS-AC-2027-1', status: 'none', entryId: null, entryNumber: null },
      { reference: 'IS-AC-2027-2', status: 'validated', entryId: 'e9', entryNumber: 'BQ-4' },
    ],
  },
  liasse: { date: '2027-05-04', legalDate: '2027-05-04' },
  charge: { reference: 'IS-2026', status: 'none', entryId: null, entryNumber: null },
  filing: null,
  notFromTheBooks: ['Les opérations qui ne sont pas comptabilisées dans Kledg.'],
  sources: [{ label: 'CGI, art. 219, I (taux normal de 25 %, taux réduit de 15 % jusqu’à 42 500 €)', url: 'https://www.legifrance.gouv.fr/219' }],
}

let view: unknown
let fetchMock: ReturnType<typeof vi.fn>
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function renderAs(role: 'accountant' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role === 'viewer' ? 'Lecture seule' : 'Comptable' }}>
      <CorporateTaxPage companyId="c1" />
    </CompanyAccessProvider>,
  )
}

beforeEach(() => {
  view = VIEW
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return respond(201, { status: 'created', message: 'Écriture préparée en brouillon (BR-9, 37 500,00 €).', lines: [] })
    if (init?.method === 'PUT') return respond(200, { fiscalYearId: 'fy26', saved: ['capitalPaidUp'] })
    return respond(200, view)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('corporate tax page', () => {
  it('shows the tax, the worksheet with its form lines, the checks and the acomptes', async () => {
    renderAs('accountant')
    expect(await screen.findByText('Résultat fiscal')).toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/companies/c1/corporate-tax')
    const table = screen.getAllByRole('table')[0]
    const row = within(table).getByText(/Pénalités, amendes fiscales et pénales/).closest('tr') as HTMLElement
    expect(within(row).getByText('330')).toBeInTheDocument()
    expect(within(row).getByText('Comptes')).toBeInTheDocument()
    expect(screen.getByText('Impôt de l’exercice estimé')).toBeInTheDocument()
    expect(screen.getByText(/33\s?250,00\s?€ avec le taux réduit/)).toBeInTheDocument()
    expect(screen.getByText('1 écriture en brouillon sur l’exercice')).toBeInTheDocument()
    expect(screen.getByText('Acomptes de l’exercice 2027 (2571-SD)')).toBeInTheDocument()
    // The lines of the relevé 2571-SD, each rounded to the euro.
    // @kledg/law 0.7.0 holds no relevé 2571 of millésime 2027: the rates give way to a notice, the amounts stay
    expect(screen.getByText(/ligne A01/)).toHaveTextContent(/à taux non disponible = 9\s?375,00\s?€/)
    expect(screen.getByText(/ligne A01/)).toHaveTextContent(/Taux du relevé 2027\s?: règle non disponible/)
    expect(screen.getByRole('link', { name: /PDF/ })).toHaveAttribute('href', '/api/companies/c1/corporate-tax/export?fiscalYearId=fy26&format=pdf')
  })

  it('points the opening deficits to the total box of the last deficits table (casesDesDeficits of the 2033-D and 2058-B modules)', async () => {
    view = { ...VIEW, computation: { ...VIEW.computation!, deficits: { ...VIEW.computation!.deficits, known: false } } }
    renderAs('accountant')
    expect(await screen.findByText(/tableau 2033-D-SD, case 870/)).toBeInTheDocument()
    // Régime normal: box YK of the 2058-B-SD; a closing on 31 December files the next millésime, the nearest held otherwise
    expect(previousDeficitsBox('normal', '2026-01-01')).toEqual({ form: '2058-B-SD', box: 'YK' })
    expect(previousDeficitsBox('simplified', '2030-07-01')).toEqual({ form: '2033-D-SD', box: '870' })
  })

  it('prepares the IS charge and an acompte payment as drafts for a role that writes entries', async () => {
    renderAs('accountant')
    await userEvent.click(await screen.findByRole('button', { name: /Préparer l’écriture/ }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Écriture préparée en brouillon (BR-9, 37 500,00 €).'))
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST') as [string, RequestInit]
    expect(post[0]).toBe('/api/companies/c1/corporate-tax/entries')
    expect(JSON.parse(String(post[1].body))).toEqual({ kind: 'charge', fiscalYearId: 'fy26' })
    // The second acompte is validated: only the first can be prepared
    const buttons = screen.getAllByRole('button', { name: /Préparer le paiement/ })
    expect(buttons).toHaveLength(1)
    await userEvent.click(buttons[0])
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(2))
    const second = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')[1] as [string, RequestInit]
    expect(JSON.parse(String(second[1].body))).toEqual({ kind: 'acompte', fiscalYearId: 'fy26', number: 1 })
  })

  it('saves the answers of the reduced rate', async () => {
    renderAs('accountant')
    await screen.findByText('Taux réduit et déficits')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Informations enregistrées'))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT') as [string, RequestInit]
    expect(put[0]).toBe('/api/companies/c1/corporate-tax/inputs')
    expect(JSON.parse(String(put[1].body))).toEqual({ fiscalYearId: 'fy26', capitalPaidUp: null, naturalPersons75: true, deficitsOpeningCents: null })
  })

  it('saves the inputs of the limit on partners’ interest and shows the add-back', async () => {
    view = {
      ...VIEW,
      partnerInterest: { interestPaidCents: 600_000, averageLoansCents: null, averageFrom: null, rateBp: 448, rateFrom: 'law', lawRate: null, result: null, adjustments: [] },
    }
    renderAs('accountant')
    expect(await screen.findByText('Intérêts des comptes courants d’associés')).toBeInTheDocument()
    expect(screen.getByText(/Renseignez les sommes moyennes/)).toBeInTheDocument()
    // The limit rate of 2026 comes from the avis on usury of @kledg/law (partnerInterestLimitRate): nothing to type
    expect(screen.getByText(/Taux limite de l’exercice : 4,48 %/)).toBeInTheDocument()
    expect(screen.getByText(/2026, T3 4,63 % \(6 mois\)/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Taux limite de l’exercice/)).toBeNull()
    await userEvent.type(screen.getByLabelText(/Sommes moyennes laissées par les associés/), '100000')
    const card = screen.getByText('Intérêts des comptes courants d’associés').closest('[data-slot="card"]') as HTMLElement
    await userEvent.click(within(card).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Informations enregistrées'))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT') as [string, RequestInit]
    expect(JSON.parse(String(put[1].body))).toEqual({ fiscalYearId: 'fy26', partnerLoansAverageCents: 10_000_000, partnerRateBp: null })
  })

  it('shows the interest of a related enterprise above the rate of art. 212, I, on the line of the law', async () => {
    const limits = {
      nothingDisallowed: false, netChargesCents: 1_200_000, capCents: 300_000_000, taxEbitdaCents: null, addBackCents: 0, conditional: { chargesCents: 0, incomeCents: 0, accounts: [] }, legalPersonAssociate: true,
      relatedLoans: [{ loanId: 'l1', lenderName: 'Holding Lumen', lender: 'related', interestPaidCents: 1_200_000, averageSumsCents: 20_000_000, sumsFrom: 'books', covered: true, appliedRateBp: 448, interestAtAppliedRateCents: 896_000, deductibleCents: 896_000, nonDeductibleCents: 304_000 }],
      relatedNonDeductibleCents: 304_000, thinlyCapitalised: true, unansweredLenders: [{ loanId: 'l2', lenderName: 'Autre SAS' }], sources: [],
    }
    const adjustment = { id: 'related-interest', kind: 'reintegration', origin: 'books', label: 'Intérêts', amountCents: 304_000, form: { simplified: '330', normal: 'XZ' }, memo: { simplified: '247', normal: null, amountCents: 304_000, label: 'Dont' }, source: null }
    view = { ...VIEW, regime: 'normal', partnerInterest: { interestPaidCents: 0, averageLoansCents: null, averageFrom: null, rateBp: 448, rateFrom: 'law', lawRate: null, result: null, limits, adjustments: [adjustment] } }
    renderAs('accountant')
    const title = await screen.findByText('Intérêts versés aux entreprises liées ou associées')
    const card = title.closest('[data-slot="card"]') as HTMLElement
    expect(within(card).getByText('Holding Lumen')).toBeInTheDocument()
    expect(within(card).getByText('4,48 %')).toBeInTheDocument()
    expect(within(card).getByText(/2058-A-SD, ligne XZ/)).toBeInTheDocument()
    expect(within(card).getByText(/sous-capitalisée/)).toBeInTheDocument()
    expect(within(card).getByText(/non renseigné pour Autre SAS/)).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: /Registre des emprunts/ })).toHaveAttribute('href', expect.stringContaining('/emprunts'))
  })

  it('asks the limit rate of an exercice the law does not cover, and refuses one that is not a percentage', async () => {
    view = { ...VIEW, fiscalYear: { ...VIEW.fiscalYear, startDate: '2018-01-01', endDate: '2018-12-31' }, partnerInterest: { interestPaidCents: 600_000, averageLoansCents: null, averageFrom: null, rateBp: null, rateFrom: null, lawRate: null, result: null, adjustments: [] } }
    renderAs('accountant')
    await userEvent.type(await screen.findByLabelText(/Taux limite de l’exercice/), 'abc')
    const card = screen.getByText('Intérêts des comptes courants d’associés').closest('[data-slot="card"]') as HTMLElement
    await userEvent.click(within(card).getByRole('button', { name: 'Enregistrer' }))
    expect(toast.error).toHaveBeenCalledWith('Indiquez le taux limite en pourcentage, par exemple 4,77.')
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false)
  })

  it('shows the depreciation above the cap, the 2039-SD figures, the credits and the rental contribution', async () => {
    view = {
      ...VIEW,
      partnerInterest: { interestPaidCents: 600_000, averageLoansCents: 10_000_000, averageFrom: 'typed', rateBp: 477, rateFrom: 'typed', lawRate: null, result: { interestAtLimitRateCents: 477_000, deductibleCents: 477_000, nonDeductibleCents: 123_000, capitalAssumedPaidUp: true }, adjustments: [] },
      vehicles: { count: 1, depreciation: { rows: [{ registration: 'AB-123-CD', label: 'Berline', priceCents: 4_000_000, capCents: 1_830_000, depreciationCents: 800_000, nonDeductibleCents: 434_000 }], nonDeductibleCents: 434_000, adjustments: [], leased: [], notComputed: [] } },
      carryBackForm: {
        lines: [
          { id: 'deficit', label: 'Déficit de l’exercice', euros: 300_000 },
          { id: 'carried-back', label: 'Déficit reporté en arrière', euros: 120_000 },
          { id: 'receivable', label: 'Créance née du report en arrière', euros: 30_000 },
        ],
        rates: { normalBp: 2_500, reducedBp: 1_500 },
        columns: [
          { line: '2', label: 'Bénéfice déclaré de l’exercice N-1 imposé au taux de la colonne', normal: 157_500, reduced: 42_500 },
          { line: '13', label: 'Fraction du déficit reporté en arrière', normal: 85_000, reduced: 35_000 },
        ],
        boxes: [{ line: '19', label: 'Montant de la créance (total des lignes 14)', euros: 30_000 }],
        split: 'prorata',
        useFrom: '2027-01-01',
        refundAfter: '2031-12-31',
      },
      acomptes: {
        ...VIEW.acomptes,
        items: [{ ...VIEW.acomptes.items[0], credits: [{ line: 'A10', cents: 50_000 }], creditsCents: 50_000, payableCents: 100_000 }, { ...VIEW.acomptes.items[1], credits: [], creditsCents: 0, payableCents: 1_725_000 }],
        rentalContribution: { rentsCents: 2_400_000, grossCents: 60_000, payableCents: 60_000, number: 2 },
        creditsLeftCents: 0,
      },
    }
    renderAs('accountant')
    expect(await screen.findByText('Véhicules de tourisme')).toBeInTheDocument()
    const vehicleRow = screen.getByText('Berline (AB-123-CD)').closest('tr') as HTMLElement
    expect(vehicleRow).toHaveTextContent(/4\s?340,00/)
    expect(screen.getByRole('link', { name: /Registre des véhicules/ })).toHaveAttribute('href', '/c1/impot-societes/vehicules')
    expect(screen.getByText(/Intérêts au taux limite/)).toHaveTextContent(/réintégrés\s?:\s?1\s?230,00/)
    expect(screen.getByText(/comme si le capital était entièrement libéré/)).toBeInTheDocument()
    expect(screen.getByText('Report en arrière du déficit (formulaire 2039-SD)')).toBeInTheDocument()
    expect(screen.getByText('Déficit reporté en arrière').closest('tr')).toHaveTextContent(/120\s?000/)
    const boxes = screen.getByRole('table', { name: 'Cases du formulaire 2039-SD' })
    expect(within(boxes).getByText('Fraction du déficit reporté en arrière').closest('tr')).toHaveTextContent(/13.*85\s?000.*35\s?000/)
    expect(within(boxes).getByText('Montant de la créance (total des lignes 14)').closest('tr')).toHaveTextContent(/19.*30\s?000/)
    expect(screen.getByText(/répartis entre les colonnes au prorata/)).toBeInTheDocument()
    expect(screen.getByText(/Imputations \(ligne A17, A10\)/)).toHaveTextContent(/à payer \(ligne A18\)\s?:\s?1\s?000,00/)
    expect(screen.getByText(/Contribution sur les revenus locatifs \(ligne B01\)/)).toHaveTextContent(/un acompte unique/)
  })

  it('shows the contributions the acomptes paid and the rents of the premises let', async () => {
    view = {
      ...VIEW,
      balance: { ...VIEW.balance, paidCents: 31_000_000, contributionsPaid: { socialCents: 15_241_000, rentalCents: 200_000, from: 'schedule' } },
      rentalIncome: {
        from: 'premises',
        cents: 2_400_000,
        premises: {
          baseCents: 2_400_000,
          unknown: 1,
          lines: [
            { premisesId: 'a', label: 'Entrepôt de Lyon', rentCents: 2_400_000, from: 'books', scope: { buildingOfFifteenYears: true, thresholdPerPremisesCents: 183_000, exemption: null, liable: true } },
            { premisesId: 'b', label: 'Boutique', rentCents: 1_200_000, from: 'books', scope: { buildingOfFifteenYears: true, thresholdPerPremisesCents: 183_000, exemption: 'subject-to-vat', liable: false } },
            { premisesId: 'c', label: 'Bureaux', rentCents: null, from: null, scope: null },
          ],
        },
      },
    }
    renderAs('accountant')
    expect(await screen.findByText(/Dont versements de contribution sociale/)).toHaveTextContent(/152\s?410,00.*ligne III-A04.*2\s?000,00.*ligne IV-A03.*lignes B05 et B01/)
    const premises = screen.getByLabelText('Locaux donnés en location')
    expect(premises).toHaveTextContent(/Entrepôt de Lyon\s?\(soumis\)/)
    expect(premises).toHaveTextContent(/Boutique\s?\(non soumis\s?:\s?location soumise à la TVA\)/)
    expect(premises).toHaveTextContent(/Bureaux\s?\(loyer inconnu/)
    expect(premises).toHaveTextContent(/cadre E de la 2065-SD/)
    expect(screen.getByLabelText(/Dont contribution sociale \(B05\)/)).toBeInTheDocument()
  })

  it('shows the 2069-RCI-SD, the 2069-A-SD, the family and overseas credits, the expenses paid abroad and the taxe sur les actifs non professionnels', async () => {
    view = {
      ...VIEW,
      form2069Rci: {
        millesime: 2026,
        requestedMillesime: 2027,
        rows: [
          { line: 'Mecenat', label: 'Réduction d’impôt mécénat (CGI, art. 238 bis)', amount: 9_000, frame: 1, category: 'reportable', specialReturn: false },
          { line: 'OutreMerSecteurProductif', label: 'Crédit d’impôt investissements outre-mer (CGI, art. 244 quater W)', amount: 35_000, frame: 2, category: 'nonReportableRefundable', specialReturn: true },
        ],
        totals: { nonReportableNonRefundable: 0, reportable: 9_000, reportableNonRefundable: 0, nonReportableRefundable: 35_000 },
        total: 44_000,
        annexRequired: true,
        sources: [],
      },
      overseasCredits: [{ label: 'Machine à La Réunion', baseCents: 10_000_000, ratePercent: 35, creditCents: 3_500_000 }],
      form2069A: {
        millesime: 2026,
        requestedMillesime: 2027,
        rows: [
          { line: '3a', label: 'Dépenses de personnel des chercheurs et techniciens de recherche', amount: 30_000_000, computed: false },
          { line: '36', label: 'Crédit d’impôt recherche', amount: 12_300_000, computed: true },
        ],
        frameIIIB: false,
        totalCredit: 12_300_000,
        sources: [],
      },
      familyCredit: { childcareCents: 240_000, personalServicesCents: 0, trainingAndLeaveCents: 0, grantsCents: 0, childcareRatePercent: 50, personalServicesRatePercent: 25, trainingAndLeaveRatePercent: 10, ceilingCents: 50_000_000, creditBeforeCeilingCents: 120_000, creditCents: 120_000 },
      facts: { researchSize: 'small', foreignExpenses: [{ label: 'Redevances Offshore', kind: 'royalties', amountCents: 3_000_000_000, notTaxable: true }] },
      foreignExpenses: { rows: [{ label: 'Redevances Offshore', kind: 'royalties', amountCents: 3_000_000_000, privilegedRegime: true, covered: 'privileged-regime', deductible: false, onStatement: false }], adjustments: [], statement: { due: false, totalCents: 0 } },
      nonProfessionalAssets: {
        facts: { baseCents: 500_000_000 },
        tax: { asOf: '2026-12-31', assetsCents: 600_000_000, assetsFrom: 'books', sharePercent: 100, shareFrom: 'shareholders', passiveCents: 30_000_000, productsCents: 40_000_000, assetsConditionMet: true, holdingConditionMet: true, passiveIncomeConditionMet: true, due: true, ratePercent: 20, baseCents: 500_000_000, taxCents: 100_000_000, sources: [], filing: { annexToResultReturn: true, paymentDeadline: '2027-05-15' } },
      },
    }
    renderAs('accountant')
    expect(await screen.findByRole('heading', { name: /Réductions et crédits d’impôt \(formulaire 2069-RCI-SD/ })).toBeInTheDocument()
    expect(screen.getByText('Réduction d’impôt mécénat (CGI, art. 238 bis)')).toBeInTheDocument()
    expect(screen.getByText(/annexe III/)).toBeInTheDocument()
    expect(screen.getByText(/Machine à La Réunion/)).toHaveTextContent('taux de 35')
    expect(screen.getByRole('heading', { name: 'Taxe sur les actifs non professionnels' })).toBeInTheDocument()
    expect(screen.getByText(/Taxe due de/)).toHaveTextContent(/1\s000\s000.*15 mai 2027.*annexe à la déclaration de résultat/)
    // form2069ALines
    expect(screen.getByRole('heading', { name: /Crédit d’impôt recherche et innovation \(formulaire 2069-A-SD/ })).toBeInTheDocument()
    expect(screen.getByText('Crédit d’impôt recherche')).toBeInTheDocument()
    // familyTaxCredit
    expect(screen.getByText(/Crédit d’impôt famille \(CGI, art. 244 quater F\)/)).toHaveTextContent(/50\s%.*garde/)
    // foreignExpenseDeductibility
    expect(screen.getByRole('heading', { name: 'Informations de l’exercice' })).toBeInTheDocument()
    expect(screen.getByText(/Redevances Offshore/).closest('li')).toHaveTextContent(/Non déductible\s?: réintégrée/)

    // The facts card saves the facts
    const facts = screen.getByRole('heading', { name: 'Informations de l’exercice' }).closest('[data-slot="card"]') as HTMLElement
    await userEvent.click(within(facts).getByRole('button', { name: 'Enregistrer les informations' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT') as [string, RequestInit]
    expect(JSON.parse(String(put[1].body)).facts).toMatchObject({ researchSize: 'small', foreignExpenses: [{ label: 'Redevances Offshore' }] })

    fetchMock.mockClear()
    const base = screen.getByLabelText(/Base de la taxe/)
    await userEvent.clear(base)
    await userEvent.type(base, '4000000')
    await userEvent.type(screen.getByLabelText(/Part des droits/), '80')
    const card = screen.getByRole('heading', { name: 'Taxe sur les actifs non professionnels' }).closest('[data-slot="card"]') as HTMLElement
    await userEvent.click(within(card).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true))
    const saved = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT') as [string, RequestInit]
    expect(JSON.parse(String(saved[1].body))).toEqual({ fiscalYearId: 'fy26', nonProfessionalAssets: { baseCents: 400_000_000, naturalPersonSharePercent: 80 } })
  })

  it('offers no drafts, no inputs and no exports to a viewer', async () => {
    renderAs('viewer')
    expect(await screen.findByText('Résultat fiscal')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Préparer l’écriture/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Préparer le paiement/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /CSV/ })).not.toBeInTheDocument()
  })

  it('says there is nothing to compute for a company at the impôt sur le revenu', async () => {
    view = { ...VIEW, status: 'not-subject', computation: null, regime: null }
    renderAs('accountant')
    expect(await screen.findByText('Pas d’impôt sur les sociétés à calculer')).toBeInTheDocument()
    expect(screen.getByText(/relève de l’impôt sur le revenu/)).toBeInTheDocument()
  })

  it('shows the error of the API with a retry', async () => {
    fetchMock.mockImplementation(async () => respond(404, { error: 'Exercice introuvable' }))
    renderAs('accountant')
    expect(await screen.findByText('Exercice introuvable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
