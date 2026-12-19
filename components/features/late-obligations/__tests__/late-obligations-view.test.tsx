/**
 * Page Obligations en retard (LateObligationsPage): each late deadline with
 * its risk (amounts, stages and next increases from @kledg/law, a notice
 * where the law gives no rule), the projection, the next step of the administration, the actions
 * with where to file, the letter drafts to download, and the mise en
 * demeure recorded through the declarations tracker. The data comes from
 * the pure assessment (lib/late-obligations/assess.ts) served by a mocked
 * fetch.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('next/navigation', () => ({
  useParams: () => ({ companyId: 'c1' }),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/c1/obligations-en-retard',
}))

const access = vi.hoisted(() => ({ canWrite: true }))
vi.mock('@/components/features/companies/company-access', () => ({ useCompanyAccess: () => ({ can: () => access.canWrite, roleLabel: 'Administrateur' }) }))
// The corrective returns load on their own (corrective-returns-section.test.tsx)
vi.mock('../corrective-returns-section', () => ({ CorrectiveReturnsSection: () => null }))

import { LateObligationsPage } from '../late-obligations-view'
import { deriveStatus, type TrackerRecord } from '@/lib/declarations/status'
import { assessLateObligations } from '@/lib/late-obligations/assess'
import type { Deadline } from '@/lib/deadlines/types'

const TODAY = '2026-12-19'
const COMPANY = { name: 'Atelier Lumen', siren: '123456789', address: null }

const record = (over: Partial<TrackerRecord>): TrackerRecord => ({
  filedOn: null,
  paidOn: null,
  amountCents: null,
  notDue: false,
  attachmentId: null,
  attachmentName: null,
  attachmentReference: null,
  note: null,
  updatedAt: null,
  ...over,
})

const deadline = (over: Partial<Deadline>): Deadline => ({
  id: 'tva-ca3:2026-10',
  date: '2026-11-19',
  legalDate: '2026-11-19',
  label: 'Déclaration de TVA d’octobre 2026',
  form: 'CA3',
  category: 'tva',
  ruleId: 'tva-ca3',
  estimated: false,
  projected: false,
  ...over,
})

function viewOf(rows: Array<[Deadline, TrackerRecord | null]>) {
  const tracked = rows.map(([d, r]) => ({ ...d, status: deriveStatus(d, null, r, TODAY) }))
  return { today: TODAY, company: COMPANY, ...assessLateObligations(tracked, TODAY, COMPANY) }
}

const DECLOYER = deadline({ id: 'decloyer:2026', ruleId: 'decloyer', form: 'DECLOYER', label: 'Déclaration des loyers 2026', category: 'liasse', date: '2026-05-20', legalDate: '2026-05-20' })

let view: unknown
let fetchMock: ReturnType<typeof vi.fn>
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  access.canWrite = true
  view = viewOf([
    [deadline({}), record({ amountCents: 3_000_000_000 })],
    [DECLOYER, null],
  ])
  fetchMock = vi.fn(async () => respond(200, view))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const card = async (name: string) => (await screen.findByRole('heading', { level: 2, name })).closest('[data-slot="card"]') as HTMLElement

describe('late obligations page', () => {
  it('lists each late deadline with its risk: the figures, stages and next increase from the law, the exposure of the président', async () => {
    render(<LateObligationsPage companyId="c1" />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Obligations en retard' })).toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/companies/c1/late-obligations')

    const decloyer = await card('Déclaration des loyers 2026')
    expect(within(decloyer).getByText('Non déposée')).toBeInTheDocument()
    expect(within(decloyer).getByText('Amende pour document non déposé à temps')).toBeInTheDocument()
    expect(within(decloyer).getAllByText(/150,00\s€/).length).toBeGreaterThan(0)

    const vat = await card('Déclaration de TVA d’octobre 2026')
    expect(within(vat).getByText('Non déposée, Non payée')).toBeInTheDocument()
    expect(within(vat).getByText(/en retard de 30 jours/)).toBeInTheDocument()
    const surcharge = within(vat).getByText('Majoration pour dépôt tardif').closest('li') as HTMLElement
    expect(surcharge).toHaveTextContent(/3\s000\s000,00\s€/)
    expect(surcharge).toHaveTextContent(/10\s%, dépôt tardif/)
    expect(within(surcharge).getByRole('link', { name: 'CGI, art. 1728' })).toHaveAttribute('href', expect.stringContaining('legifrance'))
    const interest = within(vat).getByText('Intérêt de retard').closest('li') as HTMLElement
    expect(interest).toHaveTextContent(/60\s000,00\s€/)
    expect(interest).toHaveTextContent(/Passe à 120\s000,00\s€ le 01\/01\/2027 si rien n’est fait/)
    expect(within(vat).getByText('Si rien n’est fait')).toBeInTheDocument()
    expect(within(vat).getByText('Mise en demeure de déposer')).toBeInTheDocument()
    expect(within(vat).getByText('Taxation d’office possible')).toBeInTheDocument()
    expect(within(vat).getByText('Délai de reprise de l’administration').closest('li')).toHaveTextContent('31/12/2029')
    expect(within(vat).getByText('Prochaine étape')).toBeInTheDocument()
    expect(within(vat).getAllByRole('link', { name: /Espace professionnel impots\.gouv\.fr/ })[0]).toHaveAttribute('href', 'https://www.impots.gouv.fr/professionnel')
    expect(within(vat).getByText(/Payer 30\s000\s000,00\s€/)).toBeInTheDocument()
    // What can be asked, and by when.
    expect(within(vat).getByText('Contester une pénalité').closest('li')).toHaveTextContent('31/12/2028')
    expect(within(vat).getByText('Demander une remise des pénalités').closest('li')).toHaveTextContent('transaction')
    // The président's own exposure.
    expect(within(vat).getByRole('heading', { level: 3, name: 'Votre responsabilité personnelle' })).toBeInTheDocument()
    expect(within(vat).getByText('Fraude fiscale (pour information)')).toBeInTheDocument()
    // Every case has a rule: no notice at the top.
    expect(screen.queryByText('Cas que Kledg ne calcule pas')).toBeNull()
  })

  it('computes the CFE late payment (CGI 1731 B) and says the roll date is an estimate without the avis', async () => {
    view = viewOf([[deadline({ id: 'cfe:2026', ruleId: 'cfe', form: 'CFE', label: 'CFE 2026', category: 'cfe', date: '2026-12-15', legalDate: '2026-12-15' }), record({ amountCents: 50_000 })]])
    render(<LateObligationsPage companyId="c1" />)
    const cfe = await card('CFE 2026')
    const line = within(cfe).getByText('Majoration pour paiement tardif').closest('li') as HTMLElement
    expect(line).not.toHaveTextContent('Non chiffré')
    expect(line).toHaveTextContent(/25,00\s€/)
    expect(line).toHaveTextContent('date estimée, saisissez la date de l’avis sur la page Impôts locaux')
    expect(screen.queryByText('Cas que Kledg ne calcule pas')).not.toBeInTheDocument()
  })

  it('says Kledg does not compute a case the law holds no rule for, with the article, and shows no figure', async () => {
    // The 2777 of the withholding: LPF L66 does not name it and its reassessment limit is not held
    view = viewOf([[deadline({ id: 'dividendes-2777:2026-05', ruleId: 'dividendes-2777', form: '2777-SD', label: '2777 de mai 2026', category: 'dividendes', date: '2026-06-15', legalDate: '2026-06-15' }), record({ amountCents: 50_000 })]])
    render(<LateObligationsPage companyId="c1" />)
    const w = await card('2777 de mai 2026')
    expect(within(w).getByText('Pas de taxation d’office')).toBeInTheDocument()
    const notice = screen.getByText('Cas que Kledg ne calcule pas').closest('[data-slot="alert"]') as HTMLElement
    expect(within(notice).getByText('LPF, art. L66, L67 et L68')).toBeInTheDocument()
  })

  it('downloads a letter draft as a text file, never sends it', async () => {
    const created: Blob[] = []
    const createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob)
      return 'blob:letter'
    })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    render(<LateObligationsPage companyId="c1" />)
    const vat = await card('Déclaration de TVA d’octobre 2026')
    await userEvent.click(within(vat).getByRole('button', { name: /Télécharger le brouillon.*Demande de délai de paiement/ }))
    expect(click).toHaveBeenCalled()
    expect(created[0].type).toBe('text/plain;charset=utf-8')
    expect(await created[0].text()).toContain('Objet\u00a0: demande de délai de paiement, Déclaration de TVA d’octobre 2026')
    // Only the page load: nothing is posted.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    click.mockRestore()
  })

  it('records a mise en demeure received through the declarations tracker, then reloads', async () => {
    render(<LateObligationsPage companyId="c1" />)
    const vat = await card('Déclaration de TVA d’octobre 2026')
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return respond(200, {})
      return respond(200, viewOf([[deadline({}), record({ amountCents: 3_000_000_000, formalNoticeReceivedOn: '2026-12-10' })]]))
    })
    await userEvent.click(within(vat).getByRole('button', { name: 'Indiquer la date' }))
    const dialog = await screen.findByRole('dialog', { name: 'Mise en demeure reçue' })
    await userEvent.type(within(dialog).getByLabelText('Reçue le'), '10/12/2026')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')).toBe(true))
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')!
    expect(put[0]).toBe('/api/companies/c1/declarations/status')
    expect(JSON.parse(String((put[1] as RequestInit).body))).toEqual({ deadlineId: 'tva-ca3:2026-10', formalNoticeReceivedOn: '2026-12-10' })
    expect(await screen.findByText(/mise en demeure reçue le/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Modifier la date' })).toBeInTheDocument()
  })

  it('offers no notice button to a reader, and says when nothing is late', async () => {
    access.canWrite = false
    const { unmount } = render(<LateObligationsPage companyId="c1" />)
    const vat = await card('Déclaration de TVA d’octobre 2026')
    expect(within(vat).queryByRole('button', { name: 'Indiquer la date' })).toBeNull()
    unmount()
    view = viewOf([])
    render(<LateObligationsPage companyId="c1" />)
    expect(await screen.findByText('Aucune obligation en retard')).toBeInTheDocument()
  })

  it('shows the error with a retry', async () => {
    fetchMock.mockResolvedValueOnce(respond(500, { error: 'Le calcul a échoué.' }))
    render(<LateObligationsPage companyId="c1" />)
    expect(await screen.findByText('Le calcul a échoué.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('Déclaration des loyers 2026')).toBeInTheDocument()
  })
})
