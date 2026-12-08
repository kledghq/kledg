/**
 * Import of analytic tags from a file (AnalyticImportDialog, #197): the
 * preview lists refused rows first and keeps the import disabled while one
 * is refused (all or nothing); a clean preview imports the same file with
 * the same options; creating tags is offered only with the right to manage
 * the ledger. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { toast } from 'sonner'
import { AnalyticImportDialog } from '../analytic-import-dialog'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const FISCAL_YEARS = [{ id: 'fy1', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }]

const result = (refused: boolean) => ({
  fileName: 'tags.csv',
  fiscalYear: { id: 'fy1', year: 2026 },
  applied: false,
  rows: [
    { line: 2, entryNumber: '12', accountCode: '606400', axis: 'Projet', tag: 'Nord', percent: 60, status: 'ok' },
    { line: 3, entryNumber: '12', accountCode: '606400', axis: 'Projet', tag: 'Ouest', percent: 40, status: 'ok', createsTag: true },
    ...(refused ? [{ line: 4, entryNumber: '99', accountCode: '606400', axis: 'Projet', tag: 'Nord', amountCents: 12_050, status: 'error', message: "Écriture 99 introuvable dans l'exercice 2026." }] : []),
  ],
  totals: { rows: refused ? 3 : 2, refused: refused ? 1 : 0, linesTagged: 1, entries: 1, unchanged: 0, tagsToCreate: 1 },
  tagsToCreate: [{ axis: 'Projet', name: 'Ouest' }],
})

function serve(previews: Array<ReturnType<typeof result>>) {
  const posts: FormData[] = []
  let last = previews[0]
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.includes('/fiscal-years')) return Response.json(FISCAL_YEARS)
    const form = init!.body as FormData
    posts.push(form)
    if (form.get('mode') === 'import') return Response.json({ ...last, applied: true })
    last = previews.shift() ?? last
    return Response.json(last)
  })
  return posts
}

async function choose(user: ReturnType<typeof userEvent.setup>, canCreateTags = true) {
  const onImported = vi.fn()
  const onClose = vi.fn()
  render(<AnalyticImportDialog companyId="c1" canCreateTags={canCreateTags} onClose={onClose} onImported={onImported} />)
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  await user.upload(input, new File(['Écriture;Compte;Axe;Étiquette;Pourcentage\n'], 'tags.csv', { type: 'text/csv' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Analyser le fichier' })).toBeEnabled())
  return { onImported, onClose }
}

describe('AnalyticImportDialog', () => {
  it('shows refused rows first and does not import while one is refused', async () => {
    const user = userEvent.setup()
    serve([result(true)])
    await choose(user)
    await user.click(screen.getByRole('button', { name: 'Analyser le fichier' }))

    expect(await screen.findByText("Écriture 99 introuvable dans l'exercice 2026.")).toBeInTheDocument()
    const rows = screen.getAllByRole('row')
    // Header, then the refused row
    expect(rows[1]).toHaveTextContent('99')
    expect(screen.getByText(/1 ligne refusée/)).toBeInTheDocument()
    expect(screen.getByText(/Étiquettes créées/)).toHaveTextContent('Ouest (Projet)')
    expect(screen.getByRole('button', { name: 'Importer les étiquettes' })).toBeDisabled()
  })

  it('imports the same file with the same options after a clean preview', async () => {
    const user = userEvent.setup()
    const posts = serve([result(false)])
    const { onImported, onClose } = await choose(user)
    await user.click(screen.getByRole('checkbox', { name: 'Créer les étiquettes manquantes' }))
    await user.click(screen.getByRole('button', { name: 'Analyser le fichier' }))
    expect(await screen.findByText(/1 ligne à étiqueter dans 1 écriture, 1 étiquette à créer/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Importer les étiquettes' }))
    await waitFor(() => expect(onImported).toHaveBeenCalled())
    expect(onClose).toHaveBeenCalled()
    expect(posts.map((f) => [f.get('mode'), f.get('fiscalYearId'), f.get('createMissingTags'), (f.get('file') as File).name])).toEqual([
      ['preview', 'fy1', 'true', 'tags.csv'],
      ['import', 'fy1', 'true', 'tags.csv'],
    ])
    expect(toast.success).toHaveBeenCalledWith('1 ligne étiquetée, 1 étiquette créée')
  })

  it('does not offer to create tags without the right to manage the ledger', async () => {
    const user = userEvent.setup()
    serve([])
    await choose(user, false)
    expect(screen.getByRole('checkbox', { name: 'Créer les étiquettes manquantes' })).toBeDisabled()
    expect(screen.getByText(/Votre rôle ne permet pas de créer des étiquettes/)).toBeInTheDocument()
  })
})
