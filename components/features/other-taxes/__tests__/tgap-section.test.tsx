/**
 * The TGAP section of the other taxes page (lib/other-taxes/tgap.ts): a
 * single line without activity, the activity declared with PUT, « taux
 * indexé non fourni par la loi » on a line whose rate the text does not
 * give and the indexed rate typed by the user, the return and its day.
 * API mocked with views the law computed, fictitious data.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { tgapYear, type TgapYearFacts } from '@/lib/other-taxes/tgap'
import { TgapSection } from '../tgap-section'

const FACTS: TgapYearFacts = {
  year: 2025,
  components: [{ component: 'waste-reception' }, { component: 'extraction-materials' }],
  lines: [
    { id: 'storage', operation: 'storage-other', quantity: 1_000, on: '2025-06-30' },
    { id: 'gravel', operation: 'extraction-materials', quantity: 200_000_000 },
  ],
  waste: [],
}
const view = (facts: TgapYearFacts | null) => ({
  ...tgapYear({ year: 2025, facts, vatRegime: 'normal', returnDue: (_ret, y) => ({ legalDate: `${y + 1}-04-21`, estimated: false }) }),
  today: '2026-11-20',
  recordedYears: facts ? [2025] : [],
})

afterEach(() => vi.unstubAllGlobals())

describe('TgapSection', () => {
  it('a single line without activity, and the activity declared with PUT', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(view(null)), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<TgapSection companyId="acme" year={2025} canWrite />)
    expect(await screen.findByTestId('tgap-none')).toHaveTextContent('aucune')
    await userEvent.click(screen.getByRole('button', { name: 'Déclarer une activité' }))
    await userEvent.click(screen.getByLabelText('Matériaux d’extraction'))
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter une quantité' }))
    await userEvent.type(screen.getByLabelText(/Quantité/), '5000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer l’activité' }))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(put?.[0]).toBe('/api/companies/acme/other-taxes/tgap')
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ year: 2025, components: [{ component: 'extraction-materials' }], lines: [{ id: expect.any(String), operation: 'extraction-materials', quantity: 5000 }], waste: [], instalmentIndexationPercent: null })
  })

  it('says the indexed rate is not given by the law and saves the rate typed', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(view(FACTS)), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<TgapSection companyId="acme" year={2025} canWrite />)
    expect(await screen.findByRole('heading', { name: 'TGAP et taxes sur les déchets 2025' })).toBeInTheDocument()
    expect(screen.getByText('Taux indexé non fourni par la loi')).toBeInTheDocument()
    expect(screen.getByTestId('tgap-total')).toHaveTextContent(/Total partiel 2025\s:\s65\s000\s€/)
    expect(screen.getByText(/premier trimestre 2026/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(/Taux indexé de l’année/), '0,21')
    await userEvent.click(screen.getByRole('button', { name: 'Appliquer' }))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    const body = JSON.parse(String(put?.[1]?.body)) as TgapYearFacts
    expect(body.lines.find((l) => l.id === 'gravel')?.indexedRateCents).toBe(21)
  })

  it('the amount of the indexed rate, and no form for a viewer', async () => {
    const typed = { ...FACTS, lines: FACTS.lines.map((l) => (l.id === 'gravel' ? { ...l, indexedRateCents: 21 } : l)) }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view(typed)), { status: 200 })))
    render(<TgapSection companyId="acme" year={2025} canWrite={false} />)
    expect(await screen.findByTestId('tgap-total')).toHaveTextContent(/Total 2025\s:\s42\s065\s000\s€/)
    expect(screen.queryByRole('button', { name: 'Appliquer' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier l’activité' })).not.toBeInTheDocument()
  })

  it('the instalment of the year on the amounts of the year before, and the days of the taxes on waste', async () => {
    const returnDue = (_ret: unknown, y: number) => ({ legalDate: `${y + 1}-04-21`, estimated: false })
    const previous = tgapYear({ year: 2025, facts: FACTS, vatRegime: 'normal', returnDue })
    const facts: TgapYearFacts = { year: 2026, components: [{ component: 'waste-reception' }], lines: [], waste: [{ id: 'w', kind: 'storage', tonnes: 100, on: '2026-05-10' }], instalmentIndexationPercent: 1.5 }
    const v = { ...tgapYear({ year: 2026, facts, vatRegime: 'normal', returnDue, previous, instalmentDue: (y) => ({ legalDate: `${y}-10-21`, estimated: false }), wasteRegime: { regime: 'monthly', filingDay: 21 } }), today: '2026-11-20', recordedYears: [2026, 2025] }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(v), { status: 200 })))
    render(<TgapSection companyId="acme" year={2026} canWrite={false} />)
    // 65 000 € of storage in 2025 raised by 1,5 %
    expect(await screen.findByTestId('tgap-instalment')).toHaveTextContent(/Acompte 2026\s:\s65\s975\s€, au plus tard le 21\/10\/2026/)
    expect(screen.getByRole('list', { name: 'Déclarations des taxes sur les déchets' })).toHaveTextContent(/période close le 31\/05\/2026\s: avec la déclaration des taxes sur les biens et services, au plus tard le 21\/06\/2026/)
  })

  describe('reduction and cessation (décret n° 2020-442, art. 5 and 6)', () => {
    const returnDue = (_ret: unknown, y: number) => ({ legalDate: `${y + 1}-04-21`, estimated: false })
    const instalmentDue = (y: number) => ({ legalDate: `${y}-10-21`, estimated: false })
    const previous = tgapYear({ year: 2025, facts: { ...FACTS, lines: [{ id: 'g', operation: 'extraction-materials', quantity: 200_000_000, indexedRateCents: 21 }] }, vatRegime: 'normal', returnDue })
    const view2026 = (patch: Partial<TgapYearFacts>) => ({
      ...tgapYear({ year: 2026, facts: { year: 2026, components: [{ component: 'extraction-materials' }], lines: [], waste: [], ...patch }, vatRegime: 'normal', returnDue, previous, instalmentDue }),
      today: '2026-11-20',
      recordedYears: [2026, 2025],
    })

    it('shows the reduced instalment, its conditions and the penalties at stake', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view2026({ instalmentReductions: [{ component: 'extraction-materials', reducedToCents: 3_000_000_000 }] })), { status: 200 })))
      render(<TgapSection companyId="acme" year={2026} canWrite={false} />)
      expect(await screen.findByTestId('tgap-instalment')).toHaveTextContent(/Acompte 2026\s:\s30\s000\s000\s€ minoré \(42\s000\s000\s€ sans minoration\)/)
      const detail = screen.getByTestId('tgap-reduction')
      expect(detail).toHaveTextContent('À vérifier avec le montant de l’année')
      expect(detail).toHaveTextContent(/Risque si la minoration n’est pas admise\s: ils portent sur 12\s000\s000\s€, soit 144\s000\s€ d’intérêt de retard \(0,2\s% par mois\) et 600\s000\s€ de majoration \(5\s%\) si le solde est payé le 21\/04\/2027/)
    })

    it('declares a reduction and a cessation date with PUT', async () => {
      const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(view2026({})), { status: 200 }))
      vi.stubGlobal('fetch', fetchMock)
      render(<TgapSection companyId="acme" year={2026} canWrite />)
      await userEvent.click(await screen.findByRole('button', { name: 'Modifier l’activité' }))
      expect(screen.getByText(/ne dépasse pas de plus de 20\s% la valeur minorée/)).toBeInTheDocument()
      await userEvent.type(screen.getByLabelText(/Matériaux d’extraction \(valeur/), '30000000')
      await userEvent.type(screen.getByLabelText(/Date de cessation/), '30/06/2026')
      await userEvent.click(screen.getByRole('button', { name: 'Enregistrer l’activité' }))
      const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
      const body = JSON.parse(String(put?.[1]?.body)) as TgapYearFacts
      expect(body.instalmentReductions).toEqual([{ component: 'extraction-materials', reducedToCents: 3_000_000_000 }])
      expect(body.cessationOn).toBe('2026-06-30')
    })

    it('a cessation before the instalment: no instalment, the declaration at once', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view2026({ cessationOn: '2026-06-30' })), { status: 200 })))
      render(<TgapSection companyId="acme" year={2026} canWrite={false} />)
      expect(await screen.findByTestId('tgap-instalment')).toHaveTextContent('aucun, l’activité a cessé avant sa date')
      expect(screen.getByTestId('tgap-cessation')).toHaveTextContent(/Cessation le 30\/06\/2026\s: TGAP de 2026 établie immédiatement, avec la déclaration de TVA de la cessation, au plus tard le 30\/07\/2026/)
    })
  })
})
