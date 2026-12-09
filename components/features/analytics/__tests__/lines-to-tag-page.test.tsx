/**
 * Lignes à étiqueter (LinesToTagPage, #197): the untagged lines of an axis,
 * a selection tagged in one request, the entries refused listed with their
 * reason, and no selection without the right to change entries. fetch is
 * mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
// The selector loads the fiscal years itself: a plain select of one year here
vi.mock('@/components/features/accounting/fiscal-year-selector', async () => {
  const React = await import('react')
  return {
    FiscalYearSelector: ({ onValueChange }: { onValueChange: (v: string) => void }) => {
      React.useEffect(() => onValueChange('fy1'), [onValueChange])
      return null
    },
  }
})

import { toast } from 'sonner'
import { LinesToTagPage } from '../lines-to-tag-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions, type GrantedPermissions } from '@/lib/rbac/granted-permissions'
import type { LinesToTag } from '@/lib/analytics/lines-to-tag.service'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const axes = [
  {
    id: 'ax1',
    name: 'Projet',
    archived: false,
    tags: [
      { id: 't1', axisId: 'ax1', name: 'Chantier A', archived: false, lineCount: 0 },
      { id: 't2', axisId: 'ax1', name: 'Ancien', archived: true, lineCount: 3 },
    ],
    keys: [{ id: 'k1', axisId: 'ax1', name: 'Moitié', archived: false, shares: [], ruleCount: 0 }],
  },
]

const line = (lineId: string, entryId: string, entryNumber: string, amountCents: number) => ({
  lineId,
  entryId,
  entryNumber,
  date: '2026-03-02',
  status: 'validated',
  journalCode: 'OD',
  accountCode: '6064',
  accountLabel: 'Fournitures',
  label: 'Papier',
  thirdParty: 'Papeterie Durand',
  amountCents,
  tags: [],
})

const list: LinesToTag = {
  axis: { id: 'ax1', name: 'Projet', archived: false },
  fiscalYear: { id: 'fy1', year: 2026, isClosed: false },
  lines: [line('l1', 'e1', 'OD-1', 10_000), line('l2', 'e2', 'OD-2', 5_000)],
  total: 2,
  totalCents: 15_000,
  page: 1,
  pageSize: 50,
}

function serve(post: () => Response = () => Response.json({ tagged: 2, entries: 2, failed: [] })) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return post()
    if (url.startsWith('/api/analytics/axes')) return Response.json(axes)
    return Response.json(list)
  })
}

function renderPage(granted: GrantedPermissions = grantedPermissions(['accountant'], false)) {
  return render(
    <CompanyAccessProvider value={{ granted, roleLabel: 'Comptable' }}>
      <LinesToTagPage companyId="c1" />
    </CompanyAccessProvider>,
  )
}

describe('LinesToTagPage', () => {
  it('lists the untagged lines of the axis and tags the selection in one request', async () => {
    const user = userEvent.setup()
    serve()
    renderPage()
    expect(await screen.findByText('2 lignes, 150,00 € en tout (débit moins crédit).')).toBeInTheDocument()
    const listUrl = fetchMock.mock.calls.map(([url]) => url as string).find((url) => url.startsWith('/api/analytics/lines?'))!
    expect(new URLSearchParams(listUrl.split('?')[1]).get('show')).toBe('untagged')

    await user.click(screen.getByRole('checkbox', { name: 'Sélectionner les lignes de la page' }))
    expect(screen.getByText('2 lignes sélectionnées')).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: "Étiquette ou clé de l'axe Projet" }))
    // An archived tag takes no new line
    expect(screen.queryByRole('option', { name: 'Ancien' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('option', { name: 'Chantier A' }))
    await user.click(screen.getByRole('button', { name: 'Étiqueter' }))

    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true))
    const [url, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')!
    expect(url).toBe('/api/analytics/lines/tag')
    expect(JSON.parse(init.body as string)).toEqual({ companyId: 'c1', axisId: 'ax1', lineIds: ['l1', 'l2'], tagId: 't1' })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 lignes étiquetées, dans 2 écritures.'))
  })

  it('lists the entries refused with their reason', async () => {
    const user = userEvent.setup()
    serve(() => Response.json({ tagged: 1, entries: 1, failed: [{ entryId: 'e2', entryNumber: 'OD-2', lines: 1, error: "L'exercice 2026 est clôturé." }] }))
    renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Sélectionner OD-2, 6064, 50,00 €' }))
    await user.click(screen.getByRole('combobox', { name: "Étiquette ou clé de l'axe Projet" }))
    await user.click(await screen.findByRole('option', { name: 'Moitié' }))
    await user.click(screen.getByRole('button', { name: 'Étiqueter' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("1 écriture n'a pas été étiquetée")
    expect(alert).toHaveTextContent("OD-2 : L'exercice 2026 est clôturé.")
    expect(JSON.parse(fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')![1].body as string)).toMatchObject({ lineIds: ['l2'], keyId: 'k1' })
  })

  it('offers no selection without the right to change entries', async () => {
    serve()
    renderPage({ entries: ['read'] })
    expect(await screen.findByText('OD-1')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })
})
