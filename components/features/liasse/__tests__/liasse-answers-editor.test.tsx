/**
 * Typed answers of the liasse (lib/liasse/answers.ts) in LiasseAnswersEditor:
 * one collapsible grid per table, opened when it holds something; an amount
 * field per row and column the form prints (none where it prints no box);
 * the rows of the assets that left in the year for the 2059-A columns; a
 * save sends every grid shown, in cents, an emptied grid as {} so the save
 * clears it; a refused save shows the server's message.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { LiasseAnswersEditor } from '../liasse-answers-editor'
import type { LiasseAnswers } from '@/lib/liasse/answers'

type Call = { url: string; method: string; body: unknown }

function serve(answers: LiasseAnswers, put: (body: unknown) => Response = (body) => new Response(JSON.stringify({ fiscalYear: { id: 'fy', year: 2026 }, answers: (body as { answers: LiasseAnswers }).answers, updatedAt: null }), { status: 200 })) {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(init.body as string) : undefined
      calls.push({ url, method, body })
      if (method === 'PUT') return put(body)
      return new Response(JSON.stringify({ fiscalYear: { id: 'fy', year: 2026 }, answers, updatedAt: null }), { status: 200 })
    }),
  )
  return calls
}

const type = (label: string, text: string) => {
  const input = screen.getByRole('textbox', { name: label })
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: text } })
  fireEvent.blur(input)
}

describe('LiasseAnswersEditor', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('opens the grids that hold something, and prints no field where the form prints no box', async () => {
    serve({ derogatory2055: { land: { c1: 100_050 } } })
    render(<LiasseAnswersEditor companyId="acme" fiscalYearId="fy" grids={['derogatory2055', 'specialReserve2059D']} onSaved={vi.fn()} />)
    const field = await screen.findByRole('textbox', { name: 'Terrains, Dotations\u00a0: différentiel de durée et autres (col. 1)' })
    expect(field).toHaveValue('1 000,50')
    expect(screen.getByText('Saisi')).toBeInTheDocument()
    // Total III takes columns 1 and 4 only (NL, NM)
    const label = "Frais d'acquisition de titres de participations (total III)"
    expect(screen.getByRole('textbox', { name: `${label}, Dotations\u00a0: différentiel de durée et autres (col. 1)` })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: `${label}, Dotations\u00a0: mode dégressif (col. 2)` })).toBeNull()
    // 2059-D is closed until opened
    expect(screen.queryByRole('table', { name: /2059-D-SD/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /2059-D-SD/ }))
    expect(await screen.findByRole('table', { name: /2059-D-SD/ })).toBeInTheDocument()
  })

  it('saves every grid shown in cents, an emptied one as {}, then reloads the tables', async () => {
    const calls = serve({ derogatory2055: { land: { c1: 100_050 } } })
    const onSaved = vi.fn()
    render(<LiasseAnswersEditor companyId="acme" fiscalYearId="fy" grids={['derogatory2055', 'specialReserve2059D']} onSaved={onSaved} />)
    await screen.findByRole('textbox', { name: 'Terrains, Dotations\u00a0: différentiel de durée et autres (col. 1)' })
    type('Terrains, Dotations\u00a0: différentiel de durée et autres (col. 1)', '')
    fireEvent.click(screen.getByRole('button', { name: /2059-D-SD/ }))
    await screen.findByRole('table', { name: /2059-D-SD/ })
    type("Montant de la réserve spéciale à la clôture de l'exercice précédent (ligne 1), Taxées à 15 %", '3 000 000 000,50')
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer les saisies' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const put = calls.find((c) => c.method === 'PUT')!
    expect(put.url).toBe('/api/reports/liasse/answers')
    expect(put.body).toEqual({ companyId: 'acme', fiscalYearId: 'fy', answers: { derogatory2055: {}, specialReserve2059D: { '1': { '15': 300_000_000_050 } } } })
  })

  it('takes a loss as a negative amount on the lines 13 to 20 of the 2059-A, and one row per asset sold for columns 3 and 5', async () => {
    const calls = serve({})
    render(
      <LiasseAnswersEditor
        companyId="acme"
        fiscalYearId="fy"
        grids={['otherItems2059A', 'disposals2059A']}
        dynamicRows={{ disposals2059A: [{ id: 'asset-1', label: 'Fourgon' }] }}
        onSaved={vi.fn()}
      />,
    )
    fireEvent.click(await screen.findByRole('button', { name: /II\. Autres éléments/ }))
    type('Divers (détail à donner sur une note annexe), Long terme à 15 % ou 12,80 % (col. 10)', '-400,00')
    fireEvent.click(screen.getByRole('button', { name: /colonnes 3 et 5/ }))
    const grid = await screen.findByRole('table', { name: /colonnes 3 et 5/ })
    expect(within(grid).getByText('Fourgon')).toBeInTheDocument()
    type('Fourgon, Valeur nette réévaluée (col. 3)', '12 000')
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer les saisies' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({
      answers: { otherItems2059A: { '20': { longTerm15: -40_000 } }, disposals2059A: { 'asset-1': { revaluedNetValue: 1_200_000 } } },
    })
  })

  it("shows the server's message when the save is refused", async () => {
    serve({}, () => new Response(JSON.stringify({ error: 'Ligne inconnue du tableau n° 2055-SD' }), { status: 400 }))
    const onSaved = vi.fn()
    render(<LiasseAnswersEditor companyId="acme" fiscalYearId="fy" grids={['derogatory2055']} onSaved={onSaved} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer les saisies' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ligne inconnue du tableau n° 2055-SD')
    expect(onSaved).not.toHaveBeenCalled()
  })
})
