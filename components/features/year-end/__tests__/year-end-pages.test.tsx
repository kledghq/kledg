/**
 * Pages of the year-end work: the provisions for risks and charges and the
 * impairments, each on its own page, with the movement of the closing, the assessment sent in cents for the fiscal year
 * shown, no action for a read-only member; the Travaux de clôture page and
 * its preparation of draft entries; the capital composition with its checks.
 * Data built by the real pure modules (lib/year-end/inventory.ts,
 * lib/reports/capital-composition/compute.ts).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { toast } from 'sonner'
import { ProvisionsPage } from '../provisions-page'
import { YearEndPage } from '../year-end-page'
import { CapitalCompositionPage } from '../capital-composition-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import { grantYear, provisionYear, type YearRef } from '@/lib/year-end/inventory'
import { buildCapitalComposition } from '@/lib/reports/capital-composition/compute'
import type { GrantView, ProvisionView, YearEndInventory } from '@/lib/year-end/get-year-end-inventory.service'
import type { CurrencyClosingView } from '@/lib/year-end/load-foreign-currency.service'

const plain = (text: string | null) => (text ?? '').replace(/[\s  ]+/g, ' ').trim()

const YEAR: YearRef = { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }
const FISCAL_YEARS = [{ id: 'fy26', year: 2026, startDate: '2026-01-01T00:00:00.000Z', endDate: '2026-12-31T00:00:00.000Z', isClosed: false }]

const provision: ProvisionView = {
  ...provisionYear(
    {
      id: 'p1', category: 'RISK_CHARGE', label: 'Litige fournisseur', accountCode: '1511', nature: 'OPERATING', reversible: true,
      openedOn: '2026-02-01', closedOn: null, carriedCents: 0,
      assessments: [{ fiscalYearId: 'fy26', amountCents: 1_234_567, currentValueCents: null, basis: null, entry: null }],
    },
    YEAR,
    [YEAR],
  ),
  id: 'p1', category: 'RISK_CHARGE', label: 'Litige fournisseur', justification: 'Assignation', accountCode: '1511', accountLabel: 'Provisions pour litiges',
  nature: 'OPERATING', taxDeductible: true, taxNature: 'PROBABLE_LOSS_OR_CHARGE', reversible: true, fixedAsset: null, tiersCode: null, openedOn: '2026-02-01', closedOn: null, carriedCents: 0,
}
const grant: GrantView = {
  ...grantYear({ id: 'g1', label: 'Aide régionale', amountCents: 500_000, spreading: 'TENTHS', grantedOn: '2026-04-01', durationYears: null, transferAccountCode: '139', carriedCents: 0, transfers: [] }, YEAR, [YEAR], null),
  id: 'g1', label: 'Aide régionale', grantor: 'Région', amountCents: 500_000, grantedOn: '2026-04-01', spreading: 'TENTHS', durationYears: null,
  fixedAsset: null, accountCode: '131', transferAccountCode: '139', incomeAccountCode: '747', carriedCents: 0, notes: null,
}
const impairment: ProvisionView = {
  ...provision,
  id: 'p2', category: 'RECEIVABLE', label: 'Créance Dupont', justification: 'Retard de paiement', accountCode: '491', accountLabel: 'Dépréciations des comptes clients',
  tiersCode: 'C001', status: 'to_assess', requiredCents: null, proposedCents: 0, bookedCents: 0, entry: null,
}
const INVENTORY: YearEndInventory = {
  fiscalYear: YEAR,
  years: [YEAR],
  provisions: [provision],
  grants: [grant],
  goodwillTests: [],
  currencies: [],
  conversionReversals: [],
  accruals: { items: [], skipped: [], sides: [], reversalsDue: [], sources: [] },
  record: null,
  totals: { dotationsCents: 1_234_567, reprisesCents: 0, transfersCents: 50_000, toAssess: 0, toCorrect: 0, goodwillToTest: 0, currenciesToConvert: 0, accrualsToPost: 0 },
}

describe('year-end pages', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/companies/acme/fiscal-years')) return new Response(JSON.stringify(FISCAL_YEARS), { status: 200 })
      if (init?.method === 'PUT') return new Response(JSON.stringify({ amountCents: 900_000 }), { status: 200 })
      if (init?.method === 'POST' && url === '/api/year-end/entries') {
        return new Response(JSON.stringify({ created: [{ kind: 'provision', itemId: 'p1', label: 'Litige fournisseur', entryId: 'e1', cents: 1_234_567 }], skipped: [] }), { status: 201 })
      }
      if (url.startsWith('/api/provisions/doubtful-receivables')) return new Response(JSON.stringify({ asOf: '2026-12-31', minDaysOverdue: 90, items: [] }), { status: 200 })
      if (url.startsWith('/api/provisions')) return new Response(JSON.stringify({ fiscalYear: YEAR, provisions: [provision, impairment] }), { status: 200 })
      if (url.startsWith('/api/year-end')) return new Response(JSON.stringify(INVENTORY), { status: 200 })
      if (url.startsWith('/api/reports/capital-composition')) {
        const composition = buildCapitalComposition({ legalType: 'SAS', shareCapitalCents: 1_000_000, totalShares: 1_000, nominalCents: 1_000 }, [
          { id: 's1', kind: 'PHYSICAL', name: 'Camille Martin', siren: null, shares: 900, percentHundredths: 9_000, capitalCents: null },
          { id: 's2', kind: 'LEGAL', name: 'Holding Exemple', siren: '123456789', shares: 50, percentHundredths: 500, capitalCents: null },
        ], 2026)
        return new Response(JSON.stringify({ ...composition, company: { name: 'Atelier', siren: '111111111', legalType: 'SAS' }, fiscalYear: { id: 'fy26', year: 2026, endDate: '2026-12-31' }, bookedCapitalCents: 1_000_000 }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'inattendu' }), { status: 500 })
    })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('lists the provisions of the closing and sends an assessment in cents', async () => {
    const user = userEvent.setup()
    render(<ProvisionsPage companyId="acme" group="risks" />)
    const table = await screen.findByRole('table')
    expect(fetchMock).toHaveBeenCalledWith('/api/provisions?companyId=acme&fiscalYearId=fy26')
    const row = plain(within(table).getAllByRole('row')[1].textContent)
    expect(row).toContain('Litige fournisseur')
    expect(row).toContain('Dotation 12 345,67 €')
    expect(row).toContain('À comptabiliser')

    await user.click(within(table).getByRole('button', { name: 'Actions sur Litige fournisseur' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Évaluer à la clôture' }))
    const amount = await screen.findByLabelText(/Montant requis à la clôture/)
    await user.clear(amount)
    await user.type(amount, '9000')
    await user.click(screen.getByRole('button', { name: "Enregistrer l'évaluation" }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Évaluation enregistrée'))
    const [url, init] = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === 'PUT') as [string, RequestInit]
    expect(url).toBe('/api/provisions/p1/assessment')
    expect(JSON.parse(init.body as string)).toEqual({ fiscalYearId: 'fy26', amountCents: 900_000, basis: null })
  })

  it('shows the provisions for risks and charges on their own page, without tabs or overdue customers', async () => {
    render(<ProvisionsPage companyId="acme" group="risks" />)
    const table = await screen.findByRole('table')
    expect(screen.getByRole('heading', { level: 1, name: 'Risques et charges' })).toBeInTheDocument()
    expect(within(table).getByText('Litige fournisseur')).toBeInTheDocument()
    expect(within(table).queryByText('Créance Dupont')).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByText('Créances en retard à la clôture')).toBeNull()
    expect(screen.getByRole('button', { name: 'Nouvelle provision' })).toBeInTheDocument()
  })

  it('shows the impairments and the overdue customers on the Dépréciations page', async () => {
    render(<ProvisionsPage companyId="acme" group="impairments" />)
    const table = await screen.findByRole('table')
    expect(screen.getByRole('heading', { level: 1, name: 'Dépréciations' })).toBeInTheDocument()
    expect(within(table).getByText('Créance Dupont')).toBeInTheDocument()
    expect(within(table).queryByText('Litige fournisseur')).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(await screen.findByText('Créances en retard à la clôture')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nouvelle dépréciation' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/provisions/doubtful-receivables?companyId=acme&fiscalYearId=fy26&minDaysOverdue=90')
  })

  it('links the provisions to assess to their page', async () => {
    const inventory = (provisions: ProvisionView[]): YearEndInventory => ({ ...INVENTORY, provisions, totals: { ...INVENTORY.totals, toAssess: provisions.filter((p) => p.status === 'to_assess').length } })
    const yearEnd = (value: YearEndInventory) =>
      fetchMock.mockImplementation(async (url: string) => {
        if (url.startsWith('/api/companies/acme/fiscal-years')) return new Response(JSON.stringify(FISCAL_YEARS), { status: 200 })
        return new Response(JSON.stringify(value), { status: 200 })
      })

    yearEnd(inventory([provision, impairment]))
    const { unmount } = render(<YearEndPage companyId="acme" />)
    expect(await screen.findByRole('link', { name: 'évaluez-les' })).toHaveAttribute('href', '/acme/provisions/impairments')
    unmount()

    yearEnd(inventory([{ ...provision, status: 'to_assess', requiredCents: null }, impairment]))
    render(<YearEndPage companyId="acme" />)
    expect(await screen.findByRole('link', { name: 'évaluez-les' })).toHaveAttribute('href', '/acme/provisions')
  })

  it('offers both provision pages when nothing is to book for the year', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/companies/acme/fiscal-years')) return new Response(JSON.stringify(FISCAL_YEARS), { status: 200 })
      return new Response(JSON.stringify({ ...INVENTORY, provisions: [], grants: [] }), { status: 200 })
    })
    render(<YearEndPage companyId="acme" />)
    expect(await screen.findByRole('link', { name: 'Risques et charges' })).toHaveAttribute('href', '/acme/provisions')
    expect(screen.getByRole('link', { name: 'Dépréciations' })).toHaveAttribute('href', '/acme/provisions/impairments')
  })

  it('shows no action to a read-only member', async () => {
    render(
      <CompanyAccessProvider value={{ granted: grantedPermissions(['viewer'], false), roleLabel: 'Lecture seule' }}>
        <ProvisionsPage companyId="acme" group="risks" />
      </CompanyAccessProvider>,
    )
    const table = await screen.findByRole('table')
    expect(within(table).getByText('Litige fournisseur')).toBeInTheDocument()
    expect(within(table).queryByRole('button', { name: /Actions sur/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Nouvelle provision' })).toBeNull()
  })

  it('prepares the year-end entries as drafts', async () => {
    const user = userEvent.setup()
    render(<YearEndPage companyId="acme" />)
    const table = await screen.findByRole('table')
    expect(plain(table.textContent)).toContain('Aide régionale139Quote-part 500,00 €')
    expect(plain(document.body.textContent)).toMatch(/Dotations à comptabiliser ?12 345,67 €/)
    await user.click(screen.getByRole('button', { name: 'Préparer les écritures' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('1 écriture préparée en brouillon'))
    const [, init] = fetchMock.mock.calls.find(([u]) => u === '/api/year-end/entries') as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toEqual({ companyId: 'acme', fiscalYearId: 'fy26' })
  })

  // PCG art. 420-5, 420-7 (closing rate of foreign currencies) and 214-15 al. 2 (yearly test of goodwill)
  describe('foreign currencies of the closing', () => {
    const usd = (over: Partial<CurrencyClosingView> = {}): CurrencyClosingView => ({
      currency: 'USD',
      status: 'to_assess',
      rate: null,
      globalPosition: false,
      conversion: null,
      bookedProvisionCents: 0,
      conversionEntry: null,
      resultEntry: null,
      warnings: [],
      positions: [
        { currency: 'USD', kind: 'receivable', accountCode: '411000', accountLabel: 'Clients', auxiliaryAccountNumber: 'C001', auxiliaryAccountLabel: 'Acme', foreignCents: 100_000, bookedCents: 95_000, owed: false },
      ],
      ...over,
    })
    const inventoryWith = (currencies: CurrencyClosingView[], over: Partial<YearEndInventory> = {}): YearEndInventory => ({ ...INVENTORY, provisions: [], grants: [], currencies, ...over })
    const RECORDED = usd({ status: 'to_post', rate: '0.925', conversion: { unrealisedLossCents: 2_500, unrealisedGainCents: 0, requiredProvisionCents: 2_500, exchangeLossCents: 0, exchangeGainCents: 0 } })

    /** Serves `first`, then `afterSave` once a rate was saved. */
    function serve(first: YearEndInventory, afterSave: YearEndInventory = first) {
      let saved = false
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.startsWith('/api/companies/acme/fiscal-years')) return new Response(JSON.stringify(FISCAL_YEARS), { status: 200 })
        if (init?.method === 'PUT' && url === '/api/year-end/closing-rates') {
          saved = true
          return new Response(JSON.stringify({ currency: 'USD', rate: '0.925', globalPosition: false }), { status: 200 })
        }
        if (init?.method === 'POST') return new Response(JSON.stringify({ created: [{ kind: 'currency', itemId: 'USD', label: 'Devise USD', entryId: 'e1', cents: 2_500 }], skipped: [] }), { status: 201 })
        return new Response(JSON.stringify(saved ? afterSave : first), { status: 200 })
      })
    }
    const putBody = () => {
      const call = fetchMock.mock.calls.find(([u, i]) => u === '/api/year-end/closing-rates' && (i as RequestInit | undefined)?.method === 'PUT') as [string, RequestInit] | undefined
      return call ? JSON.parse(call[1].body as string) : null
    }

    it('records the closing rate of a currency, then prepares the entries without sending it again', async () => {
      const user = userEvent.setup()
      serve(
        inventoryWith([usd()], {
          goodwillTests: [{ assetId: 'a1', label: 'Fonds de commerce', accountCode: '207', netBookValueCents: 8_000_000, tested: false }],
          conversionReversals: [{ entryId: 'e9', entryNumber: 'OD-2025-0042', currency: 'USD', year: 2025 }],
        }),
        inventoryWith([RECORDED]),
      )
      render(<YearEndPage companyId="acme" />)
      const list = await screen.findByRole('list', { name: 'Devises à convertir' })
      expect(plain(list.textContent)).toContain('Créance 411000 C001 : 1 000,00 USD, comptabilisé pour 950,00 €')
      expect(within(list).getByText('À évaluer')).toBeInTheDocument()
      expect(plain(document.body.textContent)).toMatch(/Fonds commercial non amorti \(Fonds de commerce\) : un test de dépréciation est à réaliser à chaque clôture.*PCG art\. 214-15/)
      expect(screen.getByRole('link', { name: 'OD-2025-0042' })).toHaveAttribute('href', '/acme/entries/e9')
      // Nothing to prepare, and nothing to save, until a rate is typed
      const prepare = screen.getByRole('button', { name: 'Préparer les écritures' })
      const save = screen.getByRole('button', { name: 'Enregistrer le cours USD' })
      expect(prepare).toBeDisabled()
      expect(save).toBeDisabled()
      await user.type(screen.getByLabelText('Cours de clôture, euros pour 1 USD'), '0,925')
      expect(prepare).toBeDisabled()
      await user.click(save)
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Cours de clôture USD enregistré'))
      expect(putBody()).toEqual({ companyId: 'acme', fiscalYearId: 'fy26', currency: 'USD', rate: '0,925', globalPosition: false })

      // Recorded: the rate is shown with what it gives, and the entries can be prepared
      await waitFor(() => expect(within(screen.getByRole('list', { name: 'Devises à convertir' })).getByText('À comptabiliser')).toBeInTheDocument())
      expect(plain(screen.getByTestId('conversion-USD').textContent)).toBe('Au cours de 0,925 : pertes latentes 25,00 €, gains latents 0,00 €, provision pour pertes de change requise 25,00 €.')
      expect(screen.getByLabelText('Cours de clôture, euros pour 1 USD')).toHaveValue('0,925')
      expect(screen.getByRole('button', { name: 'Enregistrer le cours USD' })).toBeDisabled()
      await waitFor(() => expect(screen.getByRole('button', { name: 'Préparer les écritures' })).toBeEnabled())
      await user.click(screen.getByRole('button', { name: 'Préparer les écritures' }))
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('1 écriture préparée en brouillon'))
      const [, init] = fetchMock.mock.calls.find(([u]) => u === '/api/year-end/entries') as [string, RequestInit]
      expect(JSON.parse(init.body as string)).toEqual({ companyId: 'acme', fiscalYearId: 'fy26' })
    })

    it('refuses a rate that is not a positive number without calling the server', async () => {
      const user = userEvent.setup()
      serve(inventoryWith([usd()]))
      render(<YearEndPage companyId="acme" />)
      const field = await screen.findByLabelText('Cours de clôture, euros pour 1 USD')
      for (const typed of ['abc', '0', '-1']) {
        await user.clear(field)
        await user.type(field, typed)
        await user.click(screen.getByRole('button', { name: 'Enregistrer le cours USD' }))
        expect(await screen.findByText("Indiquez le nombre d'euros pour une unité de la devise, par exemple 0,925.")).toBeInTheDocument()
        expect(field).toHaveAttribute('aria-invalid', 'true')
      }
      expect(putBody()).toBeNull()
    })

    it('reads a currency converted without any difference as evaluated', async () => {
      serve(
        inventoryWith([
          usd({ currency: 'GBP', status: 'up_to_date', rate: '1.2', conversion: { unrealisedLossCents: 0, unrealisedGainCents: 0, requiredProvisionCents: 0, exchangeLossCents: 0, exchangeGainCents: 0 } }),
        ]),
      )
      render(<YearEndPage companyId="acme" />)
      const list = await screen.findByRole('list', { name: 'Devises à convertir' })
      expect(within(list).getByText('À jour')).toBeInTheDocument()
      expect(within(list).queryByText('À évaluer')).toBeNull()
      expect(plain(screen.getByTestId('conversion-GBP').textContent)).toBe('Au cours de 1,2 : aucun écart à comptabiliser.')
      expect(screen.getByLabelText('Cours de clôture, euros pour 1 GBP')).toHaveValue('1,2')
      expect(screen.getByRole('button', { name: 'Préparer les écritures' })).toBeDisabled()
    })

    // PCG art. 420-6, 3°: an option the user ticks, per currency
    it('sends the overall exchange position with the rate recorded, and says what it does', async () => {
      const user = userEvent.setup()
      serve(inventoryWith([RECORDED]))
      render(<YearEndPage companyId="acme" />)
      const option = await screen.findByRole('checkbox', { name: 'Position globale de change en USD' })
      expect(option).not.toBeChecked()
      expect(option).toHaveAccessibleDescription(/limitée à l'excédent des pertes latentes sur les gains latents de la devise \(PCG art\. 420-6\).*termes voisins, échoient dans le même exercice/)
      const save = screen.getByRole('button', { name: 'Enregistrer le cours USD' })
      expect(save).toBeDisabled()
      await user.click(option)
      expect(save).toBeEnabled()
      await user.click(save)
      await waitFor(() => expect(putBody()).toEqual({ companyId: 'acme', fiscalYearId: 'fy26', currency: 'USD', rate: '0,925', globalPosition: true }))
    })

    it('shows a ticked position in the provision, the cash difference, and entries to correct', async () => {
      serve(
        inventoryWith([
          usd({
            status: 'to_correct',
            rate: '0.89',
            globalPosition: true,
            conversion: { unrealisedLossCents: 6_000, unrealisedGainCents: 2_000, requiredProvisionCents: 4_000, exchangeLossCents: 1_000, exchangeGainCents: 0 },
            conversionEntry: { id: 'e1', entryNumber: 'OD-BR-1', status: 'draft', cents: 4_000 },
          }),
        ]),
      )
      render(<YearEndPage companyId="acme" />)
      expect(await screen.findByRole('checkbox', { name: 'Position globale de change en USD' })).toBeChecked()
      expect(plain(screen.getByTestId('conversion-USD').textContent)).toBe(
        'Au cours de 0,89 : pertes latentes 60,00 €, gains latents 20,00 €, provision pour pertes de change requise 40,00 € (position globale de change), écart sur les liquidités perte de 10,00 €.',
      )
      expect(screen.getByText(/Les écritures préparées ne correspondent plus au cours enregistré/)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'OD-BR-1' })).toHaveAttribute('href', '/acme/entries/e1')
      expect(screen.getByRole('button', { name: 'Préparer les écritures' })).toBeEnabled()
    })

    it('offers the position for receivables and debts only, and no field to a read-only member', async () => {
      const cash = usd({ positions: [{ currency: 'USD', kind: 'cash', accountCode: '512400', accountLabel: 'Banque USD', auxiliaryAccountNumber: null, auxiliaryAccountLabel: null, foreignCents: 100_000, bookedCents: 90_000, owed: false }] })
      serve(inventoryWith([cash]))
      const { unmount } = render(<YearEndPage companyId="acme" />)
      expect(await screen.findByLabelText('Cours de clôture, euros pour 1 USD')).toBeInTheDocument()
      expect(screen.queryByRole('checkbox', { name: 'Position globale de change en USD' })).toBeNull()
      unmount()

      serve(inventoryWith([RECORDED]))
      render(
        <CompanyAccessProvider value={{ granted: grantedPermissions(['viewer'], false), roleLabel: 'Lecture seule' }}>
          <YearEndPage companyId="acme" />
        </CompanyAccessProvider>,
      )
      expect(await screen.findByTestId('conversion-USD')).toBeInTheDocument()
      expect(screen.queryByLabelText('Cours de clôture, euros pour 1 USD')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Enregistrer le cours USD' })).toBeNull()
      expect(screen.queryByRole('checkbox')).toBeNull()
    })
  })

  it('shows the capital composition with its checks', async () => {
    render(<CapitalCompositionPage companyId="acme" />)
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row').map((r) => plain(r.textContent))
    expect(rows[1]).toContain('Camille Martin')
    expect(rows[1]).toContain('90 %')
    expect(rows[1]).toContain('9 000,00 €')
    expect(screen.getByText(/Les actionnaires détiennent 950 actions sur 1 000/)).toBeInTheDocument()
  })
})
