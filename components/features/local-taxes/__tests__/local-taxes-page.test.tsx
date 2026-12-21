/**
 * Impôts locaux page (LocalTaxesPage): the CFE from the avis (acompte of
 * 50 % of last year, balance, charge on 63511), the CVAE from the books at
 * the rate of 2026, the deadlines with their status, the inputs by role,
 * the cotisation minimum of the commune (floor of the plafonnement), the
 * boxes of the CVAE forms (M0 / J0, D0, G, H), an abolished year (2030)
 * and the errors. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const replace = vi.fn()
let search = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useParams: () => ({ companyId: 'c1' }),
  useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn() }),
  usePathname: () => '/c1/impots-locaux',
  useSearchParams: () => search,
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { toast } from 'sonner'
import { LocalTaxesPage } from '../local-taxes-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import { deriveStatus } from '@/lib/declarations/status'
import type { Deadline } from '@/lib/deadlines/types'

const cfeDeadline: Deadline = { id: 'cfe:2026', date: '2026-12-15', legalDate: '2026-12-15', label: 'Solde de la CFE 2026', form: 'CFE', category: 'cfe', ruleId: 'cfe', estimated: false, projected: false }

const VIEW = {
  today: '2026-10-05',
  year: 2026,
  years: [2027, 2026, 2025],
  foundationYear: 2020,
  settings: { cfeAcompte: false, cfeChanges: false, cvae: false, cvaeDue: false, cvaeAcomptes: false },
  cfe: {
    situation: 'normal',
    avis: { totalCents: 400_000, acompteCents: null, baseCents: null, noticeOn: '2026-09-20', note: null },
    previous: { year: 2025, totalCents: 350_000 },
    schedule: { acompteCents: 175_000, acompteFrom: 'previous-year', balanceCents: 225_000 },
    expected: { year: 2026, cents: 400_000, source: 'avis', account: { code: '63511', label: 'Contribution économique territoriale' }, months: [{ month: '2026-06', cents: 175_000 }, { month: '2026-12', cents: 225_000 }] },
    minimum: { referenceYear: 2024, turnoverCents: 3_000_000, turnoverTwelveMonthsCents: 6_000_000, exempt: false, band: 3, baseFloorCents: 25_000, baseCeilingCents: 250_900, cotisationCents: null },
    drafts: { acompte: { reference: 'CFE-2026-AC', status: 'none', entryId: null, entryNumber: null }, solde: { reference: 'CFE-2026-SOLDE', status: 'none', entryId: null, entryNumber: null } },
    establishments: [],
    premisesRecorded: false,
    check: { basis: 'unknown', baseRange: null, previousRatePercent: null, amountRange: null, ratePercent: null, checks: [] },
    declarations: [],
    payment: { instalment: { legalDate: '2026-06-15', dueOn: '2026-06-15' }, balance: { legalDate: '2026-12-15', dueOn: '2026-12-15', payableFrom: '2026-12-01' }, sources: [] },
  },
  cvae: {
    year: 2026,
    status: 'in-force',
    maxRate: '0,28 %',
    period: { fiscalYears: [{ id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false, inProgress: true }], months: 12, days: 365, estimate: true },
    books: { turnoverCents: 270_000_000, sigValueAddedCents: 120_000_000, subsidiesCents: 0, otherProductsCents: 0, chargeTransfersCents: 0, otherChargesCents: 0, valueAddedCents: 120_000_000 },
    adjustments: [],
    adjustmentsCents: 0,
    boxes: { additionalTaxExempt: false, noValueAddedCap: false, exemptionsCents: null, reductionCents: null, acompteExemptionsCents: null, acompteReductionCents: null },
    turnoverAnnualCents: 270_000_000,
    annualizedByDays: false,
    computation: {
      year: 2026,
      status: 'in-force',
      declarationRequired: true,
      taxable: true,
      valueAdded: { beforeCapCents: 120_000_000, capCents: 216_000_000, capped: false, cents: 120_000_000 },
      ratePercent: 0.08,
      rateLabel: '0,08 %',
      grossCents: 96_000,
      degrevementCents: 0,
      exemptionsCents: 0,
      reductionCents: 0,
      cvaeCents: 96_000,
      franchise: false,
      minimumApplied: false,
      complementaryCents: 0,
      totalCents: 96_000,
      additionalTaxCents: 8_900,
      additionalTaxExempt: false,
      additionalTaxRateLabel: '9,23 %',
      totalWithAdditionalTaxCents: 104_900,
      settlement: {
        cvae: { dueCents: 96_000, paidCents: 0, balanceCents: 96_000, excessCents: 0 },
        additionalTax: { dueCents: 8_900, paidCents: 0, balanceCents: 8_900, excessCents: 0 },
        complementary: { dueCents: 0, paidCents: 0, balanceCents: 0, excessCents: 0 },
        instalmentsPaidCents: 0,
        totalBalanceCents: 104_900,
        totalExcessCents: 0,
        toPayCents: 104_900,
        refundCents: 0,
        fromForm: false,
      },
    },
    previous: { year: 2025, cvaeCents: 0 },
    acomptes: { due: false, eachCents: null, additionalTaxCents: null, totalCents: null, dispensed: false, dispenseNotChecked: false, complementaryCents: null, complementaryDueOn: null, form1329Ac: null, second: null },
    instalmentReferences: { june: 2025, september: 2025, currentDeclarationDueOn: null },
    instalmentsPaid: null,
    hints: ['Votre chiffre d’affaires dépasse 152 500 € : la déclaration 1330-CVAE est due. Activez-la dans les paramètres des échéances.'],
    obligation: { declaration: 'required', cvaeDue: true, text: 'Chiffre d’affaires de 2 700 000 € : déclaration 1330-CVAE due.' },
  },
  plafonnement: { rate: 1531, ceilingCents: 1_837_200, excessCents: 0, minimumCfeCents: null },
  deadlines: [{ ...cfeDeadline, status: deriveStatus(cfeDeadline, null, null, '2026-10-05') }],
  sources: [{ label: 'CGI, art. 1586 quater', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048860944' }],
}

let view: unknown
let fetchMock: ReturnType<typeof vi.fn>
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function renderAs(role: 'accountant' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role === 'viewer' ? 'Lecture seule' : 'Comptable' }}>
      <LocalTaxesPage companyId="c1" />
    </CompanyAccessProvider>,
  )
}

beforeEach(() => {
  view = VIEW
  search = new URLSearchParams()
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'PUT' ? respond(200, { year: 2026, saved: ['cfeTotal'] }) : respond(200, view)))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('local taxes page', () => {
  it('shows the CFE from the avis, the CVAE of 2026 and the deadlines with their status', async () => {
    renderAs('viewer')
    expect(await screen.findByRole('heading', { level: 2, name: 'Cotisation foncière des entreprises 2026' })).toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/companies/c1/local-taxes')
    expect(screen.getByText('Acompte du 15 juin').closest('div')?.parentElement).toHaveTextContent(/1\s750,00\s€/)
    expect(screen.getByText(/50\s% de la CFE de l’année précédente/)).toBeInTheDocument()
    expect(screen.getByText('Charge prévue au compte 63511')).toBeInTheDocument()
    expect(screen.getByText('0,08 %')).toBeInTheDocument()
    expect(screen.getByText(/Taux maximal de 0,28 % en 2026/)).toBeInTheDocument()
    // Taxe additionnelle of CGI art. 1600, III and the total of the 1329-DEF, in whole euros
    expect(screen.getByText(/Taxe additionnelle pour frais de chambres de commerce et d’industrie \(9,23 % de la CVAE\)/).closest('div')?.parentElement).toHaveTextContent(/89,00\s€/)
    expect(screen.getByText('Total de la déclaration 1329-DEF, avant acomptes versés').closest('div')?.parentElement).toHaveTextContent(/1\s049,00\s€/)
    // Cotisation minimum: turnover brought to twelve months, band of the table
    expect(screen.getByText(/soit 60\s000\s€ ramené à douze mois/)).toHaveTextContent(/entre 250\s€ et 2\s509\s€/)
    expect(screen.getByText(/Exigible à partir du 1er décembre/)).toBeInTheDocument()
    expect(screen.getByText(/la déclaration 1330-CVAE est due/)).toBeInTheDocument()
    const deadlines = screen.getByRole('list', { name: 'Échéances des impôts locaux' })
    expect(within(deadlines).getByText('Solde de la CFE 2026')).toBeInTheDocument()
    expect(within(deadlines).getByText(/dans 71 jours/)).toBeInTheDocument()
    // Read-only: no inputs, no drafts, no marks
    expect(screen.queryByRole('button', { name: 'Enregistrer l’avis' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enregistrer la cotisation minimum' })).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Cases des déclarations de CVAE' })).not.toBeInTheDocument()
    // The estimate of the plafonnement says its floor is missing
    expect(screen.getByText(/saisissez-la dans la carte de la CFE, l’estimation l’ignore tant qu’elle manque/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Préparer le solde/ })).not.toBeInTheDocument()
    // The liquidation of the CVAE: nothing paid, the whole of it with the 1329-DEF (line 27)
    expect(screen.getByText('Solde à payer avec la déclaration (1329-DEF, ligne 27, case Y)').closest('div')?.parentElement).toHaveTextContent(/1\s049,00\s€/)
    expect(within(deadlines).queryByRole('button', { name: /Enregistrer/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'PDF' })).not.toBeInTheDocument()
  })

  it('shows the September relevé adjusting the first instalment, the liquidation, and prepares the CVAE entries', async () => {
    const base = VIEW as unknown as { cvae: { computation: Record<string, unknown> } & Record<string, unknown> }
    view = {
      ...VIEW,
      cvae: {
        ...base.cvae,
        previous: { year: 2025, cvaeCents: 2_000_000 },
        acomptes: {
          due: true, eachCents: 1_400_000, additionalTaxCents: 129_200, totalCents: 1_529_200, dispensed: false, dispenseNotChecked: false, complementaryCents: null, complementaryDueOn: null, form1329Ac: null,
          second: { adjusted: true, dueCents: 2_800_000, increaseCents: 1_400_000, decreaseCents: 0, eachCents: 4_200_000, additionalTaxCents: 387_700, totalCents: 4_587_700, dispensed: false, dispenseNotChecked: false, form1329Ac: null },
        },
        instalmentReferences: { june: 2025, september: 2026, currentDeclarationDueOn: '2026-06-30' },
        instalmentsPaid: { totalCents: 6_116_900, from: 'books', cvaeCents: 5_600_000, additionalTaxCents: 516_900, complementaryCents: 0 },
        computation: {
          ...base.cvae.computation,
          settlement: {
            cvae: { dueCents: 96_000, paidCents: 5_600_000, balanceCents: 0, excessCents: 5_504_000 },
            additionalTax: { dueCents: 8_900, paidCents: 516_900, balanceCents: 0, excessCents: 508_000 },
            complementary: { dueCents: 0, paidCents: 0, balanceCents: 0, excessCents: 0 },
            instalmentsPaidCents: 6_116_900, totalBalanceCents: 0, totalExcessCents: 6_012_000, toPayCents: 0, refundCents: 6_012_000, fromForm: false,
          },
        },
      },
    }
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === 'POST' ? respond(201, { status: 'created', reference: 'CVAE-2026-AC2', entryId: 'e1', entryNumber: 'BQ-12', lines: [], message: 'Écriture préparée en brouillon (BQ-12, 45 877,00 €).' }) : respond(200, view),
    )
    const user = userEvent.setup()
    renderAs('accountant')
    expect(await screen.findByText(/le second acompte est calculé sur sa valeur ajoutée/)).toHaveTextContent(/case J, augmentation de 14\s000,00\s€/)
    expect(screen.getByText(/le second acompte est calculé sur sa valeur ajoutée/)).toHaveTextContent(/Relevé de septembre\s: 45\s877,00\s€/)
    expect(screen.getByText('Acomptes versés (1329-DEF, ligne 24, case M)').closest('div')?.parentElement).toHaveTextContent(/61\s169,00\s€/)
    expect(screen.getByText('Excédent de versement (1329-DEF, ligne 28, case Z)').closest('div')?.parentElement).toHaveTextContent(/60\s120,00\s€/)
    expect(screen.queryByText(/Solde à payer avec la 1329-DEF/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Préparer le second acompte' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Écriture préparée en brouillon (BQ-12, 45 877,00 €).'))
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
    expect(String(post?.[0])).toBe('/api/companies/c1/local-taxes/cvae-entries')
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({ year: 2026, kind: 'acompte-2' })
    expect(screen.getByRole('button', { name: 'Préparer l’excédent à restituer' })).toBeInTheDocument()
  })

  it('saves the avis for an accountant and reloads', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    const total = await screen.findByLabelText('Montant de l’avis')
    // GAPS 230: the date asked is the date the roll goes into collection, printed on the avis (CGI art. 1731 B)
    expect(screen.getByLabelText(/Date de l’avis/)).toHaveAccessibleDescription('Date de mise en recouvrement du rôle, imprimée sur l’avis\u00a0: Kledg en part pour la majoration d’un paiement en retard (CGI, art. 1731 B).')
    await user.clear(total)
    await user.type(total, '4200')
    await user.click(screen.getByRole('button', { name: 'Enregistrer l’avis' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Avis de CFE enregistré'))
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    expect(JSON.parse(String((put?.[1] as RequestInit).body))).toEqual({ year: 2026, cfe: { totalCents: 420_000, acompteCents: null, baseCents: null, noticeOn: '2026-09-20' } })
    expect(screen.getByRole('link', { name: 'PDF' })).toHaveAttribute('href', '/api/companies/c1/local-taxes/export?year=2026&format=pdf')
  })

  it('shows the base expected for a domiciliation, the checks of the avis, the 1447-C of a new office with its worksheet, and the 1330 not due', async () => {
    const base = VIEW as unknown as { cfe: Record<string, unknown>; cvae: Record<string, unknown> }
    view = {
      ...VIEW,
      cfe: {
        ...base.cfe,
        avis: { totalCents: 42_000, acompteCents: null, baseCents: 300_000, noticeOn: '2026-11-20', note: null },
        establishments: [{ commune: '75002 paris', label: '75002 Paris', minimumBaseOnly: true, premises: [{ id: 'p1', label: 'Domiciliation', occupancy: 'domiciliation', occupancyLabel: 'Domiciliation', surfaceM2: null, localId: null, startOn: '2025-01-01', endOn: null }] }],
        premisesRecorded: true,
        check: {
          basis: 'minimum-base',
          baseRange: { floorCents: 25_000, ceilingCents: 250_900 },
          previousRatePercent: 35,
          amountRange: { lowCents: 8_750, highCents: 87_815 },
          ratePercent: 14,
          checks: [{ level: 'warning', message: 'La base de l’avis (3 000 €) dépasse le plafond de la base minimum de la tranche 3 (2 509 €, CGI, art. 1647 D) : vérifiez-la.' }],
        },
        declarations: [{ form: 'C', year: 2026, kind: 'new-establishment', key: '2026:p2', dueOn: '2026-12-31', premisesId: 'p2', establishment: '69002 Lyon', reason: 'Local Bureau de Lyon pris le 01/09/2026 à 69002 Lyon.' }],
        payment: { instalment: null, balance: { legalDate: '2029-12-15', dueOn: '2029-12-17', payableFrom: '2029-12-01' }, sources: [] },
      },
      cvae: { ...base.cvae, obligation: { declaration: 'not-required', cvaeDue: false, text: 'Chiffre d’affaires de 60 000 €, pas au-delà de 152 500 € : rien à déposer.' } },
    }
    renderAs('viewer')
    expect(await screen.findByText('Base de la CFE')).toBeInTheDocument()
    expect(screen.getByText(/250 à 2\s509\s€/)).toBeInTheDocument()
    expect(screen.getByText(/Domiciliation ou local prêté : la CFE porte sur la base minimum/)).toBeInTheDocument()
    expect(screen.getByText('Montant attendu').closest('div')?.parentElement).toHaveTextContent(/87,5 à 878,15\s€/)
    expect(screen.getByText('Avis à vérifier')).toBeInTheDocument()
    expect(screen.getByText(/dépasse le plafond de la base minimum/)).toBeInTheDocument()
    expect(screen.getByText('75002 Paris')).toBeInTheDocument()
    expect(screen.getByText(/Déclaration initiale 1447-C-SD/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Fiche de préparation/ })).toHaveAttribute('href', '/api/companies/c1/local-taxes/cfe-declaration?year=2026&form=C')
    expect(screen.getByText(/Reporté au 17 décembre 2029/)).toBeInTheDocument()
    expect(screen.getByText('Rien à déclarer')).toBeInTheDocument()
    expect(screen.getByText(/rien à déposer/)).toBeInTheDocument()
  })

  it('saves the cotisation minimum of the commune, and drops the warning of the plafonnement once it is known', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    const minimum = await screen.findByLabelText(/Cotisation minimum de la commune/)
    expect(minimum).toHaveAccessibleDescription(/CGI, art\. 1647 B sexies, IV/)
    await user.type(minimum, '3900')
    await user.click(screen.getByRole('button', { name: 'Enregistrer la cotisation minimum' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Cotisation minimum enregistrée'))
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    expect(JSON.parse(String((put?.[1] as RequestInit).body))).toEqual({ year: 2026, cfeMinimumCents: 390_000 })
  })

  it('shows the floor of the plafonnement when the cotisation minimum is entered, read-only for a viewer', async () => {
    view = { ...VIEW, cfe: { ...VIEW.cfe, minimum: { ...VIEW.cfe.minimum, cotisationCents: 390_000 } }, plafonnement: { rate: 1531, ceilingCents: 306_200, excessCents: 26_000, minimumCfeCents: 390_000 } }
    renderAs('viewer')
    expect(await screen.findByText(/Sans ramener la contribution sous la cotisation minimum de la commune \(3\s900\s€\)/)).toBeInTheDocument()
    expect(screen.queryByText(/l’estimation l’ignore/)).not.toBeInTheDocument()
    expect(screen.getByText('Cotisation minimum de la commune').closest('div')?.parentElement).toHaveTextContent(/3\s900,00\s€/)
    expect(screen.queryByLabelText(/Cotisation minimum de la commune/)).not.toBeInTheDocument()
  })

  it('saves the boxes of the CVAE forms: exemption from the taxe additionnelle, D0, G and H', async () => {
    const user = userEvent.setup()
    renderAs('accountant')
    const form = await screen.findByRole('form', { name: 'Cases des déclarations de CVAE' })
    const exempt = within(form).getByRole('checkbox', { name: 'Société exonérée de la taxe additionnelle (1329-AC, case M0\u00a0; 1329-DEF, case J0)' })
    expect(exempt).not.toBeChecked()
    // Who is exempt, from the notice of the 1329-DEF
    expect(exempt).toHaveAccessibleDescription(/activité exclusivement non commerciale/)
    expect(exempt).toHaveAccessibleDescription(/artisans inscrits au répertoire des métiers/)
    await user.click(exempt)
    await user.click(within(form).getByRole('checkbox', { name: 'Valeur ajoutée non plafonnée (1329-DEF, case D0)' }))
    await user.type(within(form).getByLabelText(/Exonérations \(1329-DEF, ligne 09, case G\)/), '520')
    await user.type(within(form).getByLabelText(/Réduction supplémentaire \(1329-DEF, ligne 10, case H\)/), '100,50')
    await user.type(within(form).getByLabelText(/Exonérations de chaque acompte \(1329-AC, ligne 09, case G\)/), '260')
    await user.click(within(form).getByRole('button', { name: 'Enregistrer les cases' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Cases des déclarations de CVAE enregistrées'))
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    expect(JSON.parse(String((put?.[1] as RequestInit).body))).toEqual({
      year: 2026,
      cvaeBoxes: { additionalTaxExempt: true, noValueAddedCap: true, exemptionsCents: 52_000, reductionCents: 10_050, acompteExemptionsCents: 26_000, acompteReductionCents: null },
    })
  })

  it('shows an exempt company, boxes G and H, and the value added without cap', async () => {
    view = {
      ...VIEW,
      cvae: {
        ...VIEW.cvae,
        boxes: { ...VIEW.cvae.boxes, additionalTaxExempt: true, noValueAddedCap: true, exemptionsCents: 52_000, reductionCents: 10_000 },
        computation: { ...VIEW.cvae.computation, valueAdded: { beforeCapCents: 120_000_000, capCents: 0, capped: false, cents: 120_000_000 }, exemptionsCents: 52_000, reductionCents: 10_000, cvaeCents: 34_000, totalCents: 34_000, additionalTaxCents: 0, additionalTaxExempt: true, totalWithAdditionalTaxCents: 34_000 },
      },
    }
    renderAs('accountant')
    expect(await screen.findByText(/Société exonérée \(case J0 de la déclaration 1329-DEF, M0 des relevés 1329-AC\)/)).toBeInTheDocument()
    expect(screen.getByText('Exonérations (case G)').closest('div')?.parentElement).toHaveTextContent(/-520,00\s€/)
    expect(screen.getByText('Réduction supplémentaire (case H)').closest('div')?.parentElement).toHaveTextContent(/-100,00\s€/)
    expect(screen.getByText(/Sans plafonnement \(case D0\)/)).toBeInTheDocument()
    expect(screen.getByText(/Après 620\s€ d’exonérations et de réduction \(cases G et H\)/)).toBeInTheDocument()
    expect(screen.getByText('Total de la déclaration 1329-DEF, avant acomptes versés').closest('div')?.parentElement).toHaveTextContent(/340,00\s€/)
    // The form opens on what is saved
    const form = screen.getByRole('form', { name: 'Cases des déclarations de CVAE' })
    expect(within(form).getByRole('checkbox', { name: /Société exonérée de la taxe additionnelle/ })).toBeChecked()
    expect(within(form).getByRole('checkbox', { name: /Valeur ajoutée non plafonnée/ })).toBeChecked()
    expect(within(form).getByLabelText(/Exonérations \(1329-DEF, ligne 09, case G\)/)).toHaveValue('520,00')
  })

  it('says the dispense of 750 € of the relevé of 2025, the single instalment of 2025 and the cotisation minimum of 2023', async () => {
    search = new URLSearchParams({ annee: '2025' })
    view = {
      ...VIEW,
      year: 2025,
      cvae: {
        ...VIEW.cvae,
        year: 2025,
        computation: { ...VIEW.cvae.computation, year: 2025, additionalTaxRateLabel: '13,84 %' },
        previous: { year: 2024, cvaeCents: 160_000 },
        acomptes: { due: true, eachCents: 26_600, additionalTaxCents: 3_700, totalCents: 30_300, dispensed: true, dispenseNotChecked: false, complementaryCents: 25_200, complementaryDueOn: '2025-09-15', form1329Ac: null, second: null },
      },
    }
    const first = renderAs('viewer')
    expect(await screen.findByText(/vous êtes dispensé du paiement de l’acompte \(relevé 1329-AC, ligne 19\)/)).toBeInTheDocument()
    expect(screen.queryByText(/Kledg n’a pas le relevé de 2025/)).not.toBeInTheDocument()
    expect(screen.getByText(/Acompte unique de contribution complémentaire, à verser au plus tard le 15 septembre 2025/)).toHaveTextContent(/252,00\s€/)
    first.unmount()

    search = new URLSearchParams({ annee: '2023' })
    view = { ...VIEW, year: 2023, cvae: { ...VIEW.cvae, year: 2023, computation: { ...VIEW.cvae.computation, year: 2023, cvaeCents: 6_300, minimumApplied: true, additionalTaxRateLabel: '6,92 %', additionalTaxCents: 400 } } }
    renderAs('viewer')
    expect(await screen.findByText(/la CVAE de 2023 est portée à ce montant/)).toBeInTheDocument()
    expect(screen.getByText('Cotisation minimum (CGI, art. 1586 septies)')).toBeInTheDocument()
  })

  it('says the CVAE is abolished from 2030', async () => {
    search = new URLSearchParams({ annee: '2030' })
    view = { ...VIEW, year: 2030, years: [2030, 2029], cvae: { ...VIEW.cvae, year: 2030, status: 'abolished', maxRate: null, computation: null, hints: [] }, plafonnement: null, deadlines: [] }
    renderAs('viewer')
    expect(await screen.findByText(/La CVAE est supprimée à partir de 2030/)).toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/companies/c1/local-taxes?year=2030')
    expect(screen.getByText('Supprimée')).toBeInTheDocument()
  })

  it('shows the error of the API', async () => {
    fetchMock.mockResolvedValueOnce(respond(500, { error: 'Les impôts locaux ne se sont pas calculés.' }))
    renderAs('viewer')
    expect(await screen.findByText('Les impôts locaux ne se sont pas calculés.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
