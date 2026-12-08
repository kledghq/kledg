/**
 * POST /api/analytics/import (#197) with a mocked session and Prisma: the
 * permission of the route (entries:update), the right to manage the ledger
 * when the file may create tags, the rate limit of imports, French 400s for
 * the form and the file size, and the dispatch to the preview or the import.
 * What the preview and the import do is tested against PostgreSQL
 * (lib/analytics/__tests__/import-analytics.db.test.ts).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/session', () => ({
  getCurrentUser: vi.fn().mockResolvedValue({ id: 'user-1', email: 'test@example.com', name: null, role: null }),
}))
vi.mock('@/lib/prisma', async () => (await import('@/lib/__tests__/helpers/prisma-mock')).prismaModuleMock())
vi.mock('@/lib/companies/archive-company.service', () => ({ assertCompanyWritable: async () => undefined }))
vi.mock('@/lib/companies/slug', () => ({ resolveCompanyRef: vi.fn(async (ref: string) => ref) }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(undefined) }))

// "tagger": a custom role of an instance that may tag entries without managing the ledger
vi.mock('@/lib/rbac/authorize', async () => {
  const actual = await vi.importActual<typeof import('@/lib/rbac/authorize')>('@/lib/rbac/authorize')
  return {
    ...actual,
    getUserRolesForCompany: vi.fn().mockResolvedValue(['accountant']),
    rolesGrant: (roleNames: string[], permission: Record<string, string[]>) =>
      roleNames.includes('tagger') ? Object.keys(permission).every((k) => k === 'entries') : actual.rolesGrant(roleNames, permission),
  }
})

vi.mock('@/lib/analytics/import-analytics.service', async () => {
  const actual = await vi.importActual<typeof import('@/lib/analytics/import-analytics.service')>('@/lib/analytics/import-analytics.service')
  return { ...actual, previewAnalyticImport: vi.fn(async () => ({ applied: false })), importAnalytics: vi.fn(async () => ({ applied: true })) }
})

import { POST } from '../analytics/import/route'
import { getUserRolesForCompany } from '@/lib/rbac/authorize'
import { enforceRateLimit } from '@/lib/rate-limit'
import { importAnalytics, previewAnalyticImport } from '@/lib/analytics/import-analytics.service'

const CSV = 'Écriture;Compte;Axe;Étiquette;Pourcentage\n1;6064;Projet;Nord;100\n'

function upload(fields: Record<string, string | File>): NextRequest {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return new NextRequest('http://localhost/api/analytics/import', { method: 'POST', body: form })
}

const call = (fields: Record<string, string | File>) => POST(upload(fields), { params: Promise.resolve({}) })
const file = (content = CSV) => new File([content], 'analytique.csv', { type: 'text/csv' })
const errorOf = async (response: Response) => ((await response.json()) as { error: string }).error

describe('POST /api/analytics/import', () => {
  beforeEach(() => {
    vi.mocked(getUserRolesForCompany).mockResolvedValue(['accountant'])
    vi.mocked(previewAnalyticImport).mockClear()
    vi.mocked(importAnalytics).mockClear()
    vi.mocked(enforceRateLimit).mockClear()
  })

  it('previews by default and imports on request, after the rate limit of imports', async () => {
    const previewed = await call({ companyId: 'c1', fiscalYearId: 'fy1', file: file() })
    expect(previewed.status).toBe(200)
    expect(await previewed.json()).toEqual({ applied: false })
    expect(previewAnalyticImport).toHaveBeenCalledWith('c1', expect.objectContaining({ fiscalYearId: 'fy1', fileName: 'analytique.csv', createMissingTags: false }))
    expect(enforceRateLimit).toHaveBeenCalledWith('import', 'user-1')

    const imported = await call({ companyId: 'c1', fiscalYearId: 'fy1', file: file(), mode: 'import', createMissingTags: 'true' })
    expect(imported.status).toBe(200)
    const input = vi.mocked(importAnalytics).mock.calls[0][1]
    expect(input.createMissingTags).toBe(true)
    expect(new TextDecoder().decode(input.bytes)).toBe(CSV)
  })

  it('refuses a read-only member (403) before reading the file', async () => {
    vi.mocked(getUserRolesForCompany).mockResolvedValue(['viewer'])
    expect((await call({ companyId: 'c1', fiscalYearId: 'fy1', file: file() })).status).toBe(403)
    expect(enforceRateLimit).not.toHaveBeenCalled()
  })

  it('creates tags only with the right to manage the ledger', async () => {
    vi.mocked(getUserRolesForCompany).mockResolvedValue(['tagger'])
    expect((await call({ companyId: 'c1', fiscalYearId: 'fy1', file: file() })).status).toBe(200)
    const refused = await call({ companyId: 'c1', fiscalYearId: 'fy1', file: file(), createMissingTags: 'true' })
    expect(refused.status).toBe(403)
    expect(importAnalytics).not.toHaveBeenCalled()
  })

  it('answers French 400s for a missing file or fiscal year and a file too large', async () => {
    const noFile = await call({ companyId: 'c1', fiscalYearId: 'fy1' })
    expect(noFile.status).toBe(400)
    expect(await errorOf(noFile)).toBe('Aucun fichier reçu.')
    const noYear = await call({ companyId: 'c1', file: file() })
    expect(await errorOf(noYear)).toBe("Choisissez l'exercice des écritures du fichier.")
    const large = await call({ companyId: 'c1', fiscalYearId: 'fy1', file: file('x'.repeat(2 * 1024 * 1024 + 1)) })
    expect(large.status).toBe(400)
    expect(await errorOf(large)).toMatch(/^Fichier trop volumineux \(maximum 2 Mo\)/)
    expect(previewAnalyticImport).not.toHaveBeenCalled()
  })
})
