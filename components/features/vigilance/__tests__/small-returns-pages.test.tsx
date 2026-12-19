/**
 * The pages of the 2062 (Emprunts), the DECLOYER (Locaux) and the vigilance
 * of suppliers: each reads its API, shows the status and the due day, the
 * rows to act on, and the PDF link for the roles that export. API mocked.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/components/features/companies/company-access', () => ({
  useCompanyAccess: () => ({ can: () => true, denied: () => '' }),
}))

import { LoansPage } from '@/components/features/loans/loans-page'
import { PremisesPage } from '@/components/features/premises/premises-page'
import { VigilancePage } from '../vigilance-page'

function serve(prefix: string, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url.startsWith(prefix) ? new Response(JSON.stringify(body), { status: 200 }) : new Response(JSON.stringify({ error: 'inattendu' }), { status: 500 }))),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('LoansPage', () => {
  it('shows the contracts of the year to declare and the sums the register lacks', async () => {
    serve('/api/companies/acme/loans', {
      year: 2026,
      years: [2027, 2026],
      corporateTax: true,
      status: 'required',
      thresholdCents: 500_000,
      totalCents: 2_000_000,
      due: { date: '2027-05-04', exerciceEnd: '2026-12-31' },
      company: { name: 'Atelier', siren: null, address: null },
      loans: [{ id: 'l1', kind: 'associate-current-account', kindLabel: 'Compte courant d’associé', lenderName: 'Camille Martin', lenderAddress: null, intermediaryName: null, accountCode: '455100', concludedOn: '2026-03-01', principalCents: 2_000_000, rateBp: 0, durationMonths: null, repayment: 'on-demand', repaymentLabel: 'À vue', firstRepaymentOn: null, conditions: null, note: null, declaration: 'to-declare', exemptReason: null, schedule: [], missing: ['Adresse du prêteur'] }],
      movements: [{ accountCode: '168800', accountLabel: 'Autres emprunts', auxiliary: null, creditCents: 900_000, debitCents: 0, firstCreditOn: '2026-06-01', kind: 'other-loan', coveredByLoanId: null }],
      fields: [],
      kinds: [{ kind: 'associate-current-account', label: 'Compte courant d’associé' }],
      repayments: [{ repayment: 'on-demand', label: 'À vue' }],
      truncated: false,
      warnings: [],
      sources: [],
    })
    render(<LoansPage companyId="acme" />)
    expect(await screen.findByRole('heading', { name: 'Contrats conclus en 2026' })).toBeInTheDocument()
    expect(screen.getByText('Camille Martin')).toBeInTheDocument()
    expect(screen.getByText('À déclarer')).toBeInTheDocument()
    expect(screen.getByText(/Adresse du prêteur/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Prêts dans les écritures, absents du registre' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /PDF/ })).toHaveAttribute('href', '/api/companies/acme/loans/export?year=2026')
  })

  it('shows the link of a related lender and the market rate it justifies (CGI art. 212, I)', async () => {
    serve('/api/companies/acme/loans', {
      year: 2026, years: [2026], corporateTax: true, status: 'required', thresholdCents: 500_000, totalCents: 20_000_000, due: { date: '2027-05-04', exerciceEnd: '2026-12-31' }, company: { name: 'Atelier', siren: null, address: null },
      loans: [{ id: 'l1', kind: 'associate-current-account', kindLabel: 'Compte courant d’associé', lenderName: 'Holding Lumen', lenderAddress: null, intermediaryName: null, accountCode: '455100', concludedOn: '2026-01-01', principalCents: 20_000_000, rateBp: 600, durationMonths: null, repayment: 'on-demand', repaymentLabel: 'À vue', firstRepaymentOn: null, conditions: null, note: null, declaration: 'to-declare', exemptReason: null, schedule: [], missing: [], lenderLink: 'related', lenderLinkLabel: 'Entreprise liée', marketRateBp: 520 }],
      movements: [], fields: [], kinds: [{ kind: 'associate-current-account', label: 'Compte courant d’associé' }], repayments: [{ repayment: 'on-demand', label: 'À vue' }], lenderLinks: [{ link: 'related', label: 'Entreprise liée' }], truncated: false, warnings: [], sources: [],
    })
    render(<LoansPage companyId="acme" />)
    expect(await screen.findByText(/Entreprise liée · taux du marché justifié 5,2/)).toBeInTheDocument()
    expect(screen.getByText(/article 212, I du CGI/)).toBeInTheDocument()
  })
})

describe('PremisesPage', () => {
  it('shows the premises to declare with their rent and the reminder', async () => {
    serve('/api/companies/acme/premises', {
      year: 2027,
      years: [2028, 2027],
      corporateTax: true,
      status: 'required',
      unchanged: true,
      due: { date: '2027-05-04', extendedDate: '2027-05-19', exerciceEnd: '2026-12-31' },
      company: { name: 'Atelier', siren: null },
      premises: [{ id: 'p1', label: 'Bureau de Lyon', street: '8 quai Saint-Antoine', postalCode: '69002', city: 'Lyon', occupancy: 'lease', occupancyLabel: 'Bail', lessorName: null, localId: null, surfaceM2: 40, startOn: '2025-06-01', endOn: null, annualRentCents: null, rentAccountCode: null, note: null }],
      declared: [{ id: 'p1', label: 'Bureau de Lyon', street: '8 quai Saint-Antoine', postalCode: '69002', city: 'Lyon', occupancy: 'lease', occupancyLabel: 'Bail', lessorName: null, localId: null, surfaceM2: 40, startOn: '2025-06-01', endOn: null, annualRentCents: null, rentAccountCode: null, note: null, rent: { cents: 1_200_000, origin: 'books' }, missing: ['Nom du bailleur'] }],
      toCheck: [],
      booksRent: { account: '6132', label: 'Locations immobilières', amountCents: 1_200_000, year: 2026 },
      occupancies: [{ occupancy: 'lease', label: 'Bail' }],
      fields: [],
      warnings: ['Rien n’a changé depuis le 1er janvier 2026.'],
      sources: [],
      rights: ['owner'],
      realEstate: {
        year: 2027,
        propertyTax: [{ premisesId: 'p2', label: 'Entrepôt de Vénissieux', forItsShare: false, chargeAccount: { number: '63512', label: 'Taxes foncières' }, creditAccount: { number: '447', label: 'Autres impôts' }, payment: { tax: 'propertyTax', amountCents: null, assessedOn: '2027-08-31', estimated: true, lastDayWithoutSurcharge: '2027-10-15', paidOn: null, ratePercent: 10, surchargeCents: 0 } }],
        housingTax: [],
        vacancyTax: [],
        occupancy: null,
        changes: [],
        idfOfficeTax: [],
        tascom: [],
        wastelandTax: [],
        developmentTax: [],
        tax3Percent: null,
        deadlines: [],
        penalties: [{ title: 'Déclaration des travaux en retard', message: 'Amende de 150,00 € (CGI, art. 1729 C).', cents: 15_000, sources: [] }],
        notices: ['La taxe sur les logements vacants n’est calculée que pour 2023 à 2026.'],
        sources: [],
      },
    })
    render(<PremisesPage companyId="acme" />)
    expect(await screen.findByRole('heading', { name: 'Déclaration de 2027' })).toBeInTheDocument()
    expect(screen.getByText('Bureau de Lyon')).toBeInTheDocument()
    expect(screen.getByText(/comptabilisé l’an dernier/)).toBeInTheDocument()
    expect(screen.getByText(/Rien n’a changé/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /PDF/ })).toHaveAttribute('href', '/api/companies/acme/premises/export?year=2027')
    // The real-estate taxes of the year: the taxe foncière of owned premises, the fines, what Kledg does not compute
    expect(screen.getByRole('heading', { name: 'Impôts immobiliers 2027' })).toBeInTheDocument()
    expect(screen.getByText('Taxe foncière, Entrepôt de Vénissieux')).toBeInTheDocument()
    expect(screen.getByText(/date estimée en attendant l’avis/)).toBeInTheDocument()
    expect(screen.getByText(/Amende de 150,00/)).toBeInTheDocument()
    expect(screen.getByText(/2023 à 2026/)).toBeInTheDocument()
  })
})

describe('VigilancePage', () => {
  it('lists the suppliers whose attestation is missing, with the upload form', async () => {
    serve('/api/companies/acme/vigilance', {
      today: '2026-12-14',
      window: { from: '2025-12-15', to: '2026-12-14' },
      thresholdCents: 500_000,
      validityMonths: 6,
      certificateMaxAgeMonths: 6,
      suppliers: [{ tiersId: 't1', name: 'Papeterie Durand', auxiliary: 'F00001', siret: null, billedCents: 700_000, firstBilledOn: '2026-09-01', lastBilledOn: '2026-09-01', notConcerned: false, registrationNotRequired: false, note: null, state: 'missing', documents: [{ kind: 'urssaf', state: 'missing', issuedOn: null, validUntil: null }, { kind: 'registration', state: 'missing', issuedOn: null, validUntil: null }], dueOn: '2026-09-01', history: [] }],
      toActCount: 1,
      kinds: [{ kind: 'urssaf', label: 'Attestation de vigilance URSSAF' }],
      truncated: false,
      warnings: [],
      sources: [],
    })
    render(<VigilancePage companyId="acme" />)
    expect(await screen.findByText('Papeterie Durand')).toBeInTheDocument()
    expect(screen.getByText('Attestation manquante')).toBeInTheDocument()
    expect(screen.getByText(/1 fournisseur sans attestation valable/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ajouter' })).toBeInTheDocument()
    expect(screen.getByLabelText('Non concerné (fournitures sans prestation, particulier...)')).toBeInTheDocument()
    // The proofs of registration D8222-5 accepts on the day, from @kledg/law (2023 version: the registry's acknowledgement)
    expect(screen.getByText(/un extrait K ou K bis/)).toBeInTheDocument()
    expect(screen.getByText(/accusé de réception de la demande d’immatriculation/)).toBeInTheDocument()
  })
})
