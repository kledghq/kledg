/**
 * Analytic tags of an entry (EntryAnalyticsCard, #197): shares in percent or
 * in euros, the unit chosen for saved shares, the amounts sent as typed, and
 * a tag created from the sheet. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { EntryAnalyticsCard } from '../entry-analytics-card'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions, type GrantedPermissions } from '@/lib/rbac/granted-permissions'
import type { EntryAnalytics } from '@/lib/analytics/set-entry-analytics.service'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const tag = (id: string, name: string) => ({ id, axisId: 'ax1', name, archived: false, lineCount: 0 })

function analytics(allocations: EntryAnalytics['lines'][number]['allocations'] = []): EntryAnalytics {
  return {
    entryId: 'e1',
    entryNumber: 'AC-1',
    status: 'draft',
    editable: true,
    axes: [{ id: 'ax1', name: 'Projet', archived: false, tags: [tag('t1', 'Chantier A'), tag('t2', 'Chantier B')], keys: [] }] as unknown as EntryAnalytics['axes'],
    lines: [{ id: 'l1', accountCode: '604000', accountLabel: 'Achats', description: 'Sous-traitance', amountCents: 300_000, eligible: true, allocations }],
    history: [],
  }
}

/** GET answers `data`; PUT and POST are recorded and answered by `answer`. */
function serve(data: EntryAnalytics, answer: (url: string, init: RequestInit) => Response = () => Response.json(data)) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => (init?.method ? answer(url, init) : Response.json(data)))
}

function renderCard(granted: GrantedPermissions = grantedPermissions(['accountant'], false)) {
  return render(
    <CompanyAccessProvider value={{ granted, roleLabel: 'Comptable' }}>
      <EntryAnalyticsCard companyId="c1" entryId="e1" />
    </CompanyAccessProvider>,
  )
}

const LINE = '604000, Sous-traitance'
const bodyOf = (method: string) => JSON.parse(fetchMock.mock.calls.find(([, init]) => init?.method === method)![1].body as string)

async function pick(user: ReturnType<typeof userEvent.setup>, label: string, option: string | RegExp) {
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(await screen.findByRole('option', { name: option }))
}

describe('EntryAnalyticsCard', () => {
  it('splits a line in euros and sends the amounts as typed', async () => {
    const user = userEvent.setup()
    serve(analytics())
    renderCard()
    await user.click(await screen.findByRole('button', { name: 'Modifier les étiquettes' }))
    await user.click(screen.getByRole('button', { name: 'Ajouter une étiquette' }))
    // A share just added is not an error yet: a hint, and saving waits for the tag
    expect(screen.getByText('Choisissez une étiquette pour chaque part.')).not.toHaveAttribute('role', 'alert')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer les étiquettes' })).toBeDisabled()
    await pick(user, `Étiquette Projet, ${LINE}, part 1`, 'Chantier A')
    await user.click(screen.getByRole('button', { name: '€' }))
    expect(screen.getByRole('button', { name: '€' })).toHaveAttribute('aria-pressed', 'true')
    const first = screen.getByRole('textbox', { name: `Montant, Projet, ${LINE}, part 1` })
    expect(first).toHaveValue('3 000,00')

    await user.clear(first)
    await user.type(first, '1000')
    expect(screen.getByRole('alert')).toHaveTextContent('Les parts font 1 000,00 €, et non 3 000,00 € (reste 2 000,00 € à répartir).')
    expect(screen.getByRole('button', { name: 'Enregistrer les étiquettes' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Répartir sur une autre étiquette' }))
    expect(screen.getByRole('textbox', { name: `Montant, Projet, ${LINE}, part 2` })).toHaveValue('2 000,00')
    await pick(user, `Étiquette Projet, ${LINE}, part 2`, 'Chantier B')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enregistrer les étiquettes' }))
    await waitFor(() => expect(bodyOf('PUT')).toEqual({
      lines: [{ lineId: 'l1', axes: [{ axisId: 'ax1', shares: [{ tagId: 't1', amountCents: 100_000 }, { tagId: 't2', amountCents: 200_000 }] }] }],
    }))
  })

  it('opens shares saved as amounts in euros, and converts them to percent on request', async () => {
    const user = userEvent.setup()
    serve(analytics([
      { axisId: 'ax1', tagId: 't1', tagName: 'Chantier A', amountCents: 100_000 },
      { axisId: 'ax1', tagId: 't2', tagName: 'Chantier B', amountCents: 200_000 },
    ]))
    renderCard()
    // The card gives the amounts, the percentages only as a hint
    expect(await screen.findByText('Chantier A 1 000,00 € (33,33 %), Chantier B 2 000,00 € (66,67 %)')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Modifier les étiquettes' }))
    expect(screen.getByRole('textbox', { name: `Montant, Projet, ${LINE}, part 1` })).toHaveValue('1 000,00')

    await user.click(screen.getByRole('button', { name: '%' }))
    expect(screen.getByRole('textbox', { name: `Pourcentage, Projet, ${LINE}, part 1` })).toHaveValue('33,33')
    expect(screen.getByRole('textbox', { name: `Pourcentage, Projet, ${LINE}, part 2` })).toHaveValue('66,67')
    // A change of unit alone changes nothing: no request
    await user.click(screen.getByRole('button', { name: '€' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer les étiquettes' }))
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false)
  })

  it('gives the amounts of a split in the history, so a change of split shows', async () => {
    const data = analytics([
      { axisId: 'ax1', tagId: 't1', tagName: 'Chantier A', amountCents: 210_000 },
      { axisId: 'ax1', tagId: 't2', tagName: 'Chantier B', amountCents: 90_000 },
    ])
    data.history = [
      {
        at: '2026-03-02T10:00:00.000Z',
        by: 'Camille Martin',
        source: null,
        changes: [
          {
            lineId: 'l1',
            accountCode: '604000',
            axisId: 'ax1',
            axisName: 'Projet',
            keyName: null,
            before: [{ tagId: 't1', tagName: 'Chantier A', amountCents: 150_000 }, { tagId: 't2', tagName: 'Chantier B', amountCents: 150_000 }],
            after: [{ tagId: 't1', tagName: 'Chantier A', amountCents: 210_000 }, { tagId: 't2', tagName: 'Chantier B', amountCents: 90_000 }],
          },
        ],
      },
    ] as unknown as EntryAnalytics['history']
    serve(data)
    renderCard()
    expect(await screen.findByText(/Chantier A 1 500,00 € \+ Chantier B 1 500,00 € → Chantier A 2 100,00 € \+ Chantier B 900,00 €/)).toBeInTheDocument()
  })

  it('opens shares that round-trip in percent in percent', async () => {
    const user = userEvent.setup()
    serve(analytics([
      { axisId: 'ax1', tagId: 't1', tagName: 'Chantier A', amountCents: 75_000 },
      { axisId: 'ax1', tagId: 't2', tagName: 'Chantier B', amountCents: 225_000 },
    ]))
    renderCard()
    await user.click(await screen.findByRole('button', { name: 'Modifier les étiquettes' }))
    expect(screen.getByRole('textbox', { name: `Pourcentage, Projet, ${LINE}, part 1` })).toHaveValue('25')
    expect(screen.getByRole('button', { name: '%' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('creates a tag from the sheet and selects it', async () => {
    const user = userEvent.setup()
    serve(analytics(), (url) => (url.endsWith('/tags') ? Response.json(tag('t3', 'Chantier C'), { status: 201 }) : Response.json(analytics())))
    renderCard()
    await user.click(await screen.findByRole('button', { name: 'Modifier les étiquettes' }))
    await user.click(screen.getByRole('button', { name: 'Ajouter une étiquette' }))
    await pick(user, `Étiquette Projet, ${LINE}, part 1`, /Nouvelle étiquette/)
    await user.type(screen.getByRole('textbox', { name: `Nom de la nouvelle étiquette, Projet, ${LINE}, part 1` }), 'Chantier C')
    await user.click(screen.getByRole('button', { name: 'Créer' }))

    await waitFor(() => expect(screen.getByRole('combobox', { name: `Étiquette Projet, ${LINE}, part 1` })).toHaveTextContent('Chantier C'))
    expect(fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')![0]).toBe('/api/analytics/axes/ax1/tags')
    expect(bodyOf('POST')).toEqual({ name: 'Chantier C' })
    await user.click(screen.getByRole('button', { name: 'Enregistrer les étiquettes' }))
    await waitFor(() => expect(bodyOf('PUT').lines[0].axes[0].shares).toEqual([{ tagId: 't3', percent: 100 }]))
  })

  it('offers no new tag without the right to manage the ledger', async () => {
    const user = userEvent.setup()
    serve(analytics())
    renderCard({ entries: ['read', 'update'] })
    await user.click(await screen.findByRole('button', { name: 'Modifier les étiquettes' }))
    await user.click(screen.getByRole('button', { name: 'Ajouter une étiquette' }))
    await user.click(screen.getByRole('combobox', { name: `Étiquette Projet, ${LINE}, part 1` }))
    const listbox = await screen.findByRole('listbox')
    expect(within(listbox).getAllByRole('option').map((o) => o.textContent)).toEqual(['Chantier A', 'Chantier B'])
  })
})
