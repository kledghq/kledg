/**
 * Axes analytiques (AnalyticAxesPage, #197): an axis whose tags already
 * split lines offers no deletion (the API refuses it, 409), like a tag.
 * fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { AnalyticAxesPage } from '../analytic-axes-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const tag = (id: string, axisId: string, name: string, lineCount: number) => ({ id, axisId, name, archived: false, lineCount })

describe('AnalyticAxesPage', () => {
  it('offers to delete an axis only while none of its tags has lines', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json([
        { id: 'ax1', name: 'Projet', archived: false, tags: [tag('t1', 'ax1', 'Chantier A', 2), tag('t2', 'ax1', 'Formation', 0)], keys: [] },
        { id: 'ax2', name: 'Activité', archived: false, tags: [tag('t3', 'ax2', 'Conseil', 0)], keys: [] },
      ]),
    )
    render(
      <CompanyAccessProvider value={{ granted: grantedPermissions(['accountant'], false), roleLabel: 'Comptable' }}>
        <AnalyticAxesPage companyId="c1" />
      </CompanyAccessProvider>,
    )
    expect(await screen.findByRole('button', { name: "Supprimer l'axe Activité" })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: "Supprimer l'axe Projet" })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Archiver l'axe Projet" })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Supprimer l'étiquette Formation" })).toBeInTheDocument()
    // Tags of existing entries can come from a file once axes exist
    expect(screen.getByRole('button', { name: 'Importer un fichier' })).toBeInTheDocument()
  })
})
