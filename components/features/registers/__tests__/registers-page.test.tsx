/**
 * Registers page (RegistersPage): the registration facts of an inscribed
 * transfer are corrected from its row (GAPS 234), with the PATCH of the
 * movement route; a viewer has no such action. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('next/navigation', () => ({
  useParams: () => ({ companyId: 'c1' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/c1/registres',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

import { toast } from 'sonner'
import { RegistersPage } from '../registers-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import type { RegistersView } from '@/lib/registers/load-registers.service'

const movement = (over: Record<string, unknown>) => ({
  fromShareholderId: null,
  toShareholderId: null,
  shareCategory: 'ordinaires',
  firstShareNumber: null,
  lastShareNumber: null,
  amountCents: null,
  orderDate: null,
  pledgee: null,
  releasesId: null,
  decisionId: null,
  registration: null,
  note: null,
  fromName: null,
  toName: null,
  released: false,
  last: false,
  ...over,
})

const VIEW = {
  company: { id: 'c1', name: 'Atelier Martin', siren: '123456789', legalType: 'SAS', address: null, shareCapitalCents: 100_000, nominalCents: 100, totalShares: 1000, rcsCity: null },
  today: '2026-10-05',
  soleAssociate: false,
  shareRegisterRequired: true,
  opened: true,
  holders: [],
  persons: [],
  movements: [
    movement({ id: 'm1', number: 1, date: '2026-01-05', kind: 'subscription', label: 'Souscription', shares: 1000, toName: 'Claire Martin', toShareholderId: 'a' }),
    movement({ id: 'm2', number: 2, date: '2026-04-10', kind: 'transfer', label: 'Cession', shares: 300, fromName: 'Claire Martin', toName: 'Bob Petit', amountCents: 900_000, registration: { case: 'taxable', realEstateCompany: true }, last: true }),
  ],
  accounts: [],
  openPledges: [],
  beneficialOwners: { thresholdBp: 2500, delayDays: 30, current: null, history: [], identities: {}, controls: [], contents: { company: [], owner: [] } },
  decisions: [],
  toInscribe: { approvals: [], distributions: [] },
  register: { numberedAndInitialledRequired: false, electronicRequiresAdvancedSignature: true, electronicRequiresTimestamp: true, agreementsInRegister: false, shareRegisterKeptByCompany: true, shareRegisterChronologicalAllowed: true, shareRegisterDurableMediumAllowed: true },
  warnings: [],
  sources: [],
} as unknown as RegistersView

const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn>

function renderAs(role: 'companyAdmin' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role === 'viewer' ? 'Lecture seule' : 'Administrateur' }}>
      <RegistersPage companyId="c1" />
    </CompanyAccessProvider>,
  )
}

beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'PATCH' ? respond(200, { id: 'm2', number: 2, warnings: ['Aucun droit d’enregistrement'] }) : respond(200, VIEW)))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('registers page, registration facts of a transfer', () => {
  it('corrects the case of an inscribed transfer without a new inscription', async () => {
    const user = userEvent.setup()
    renderAs('companyAdmin')
    expect(await screen.findByRole('button', { name: 'Corriger le droit d’enregistrement du mouvement n° 2' })).toBeInTheDocument()
    // Only a transfer has registration facts
    expect(screen.queryByRole('button', { name: 'Corriger le droit d’enregistrement du mouvement n° 1' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Corriger le droit d’enregistrement du mouvement n° 2' }))
    const realEstate = screen.getByRole('checkbox', { name: /Société à prépondérance immobilière/ })
    expect(realEstate).toBeChecked()
    await user.click(realEstate)
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    const patch = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')
    expect(patch?.[0]).toBe('/api/companies/c1/registers/movements/m2')
    // Taxable and not a real-estate company: no facts
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toEqual({ registration: null })
    expect(toast.success).toHaveBeenCalledWith('Droit d’enregistrement du mouvement n° 2 corrigé')
    expect(toast.warning).toHaveBeenCalledWith('Aucun droit d’enregistrement')
  })

  it('gives a viewer no correction', async () => {
    renderAs('viewer')
    const table = await screen.findByRole('table')
    expect(within(table).queryByRole('button', { name: /Corriger le droit d’enregistrement/ })).toBeNull()
  })
})
