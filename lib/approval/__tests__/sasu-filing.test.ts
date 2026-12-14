/**
 * The simple SASU at the approval of its accounts: the filing pack in one
 * file (checklist and deadline, decision with the allocation, declaration of
 * confidentiality; C. com. L232-22, L232-25), the legal notice of the
 * continuation when the equity falls below half the capital (L225-248 by
 * L227-1, R225-166), and at the close of the restoration delay the capital
 * reduction it then takes (equityRestoration). Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { buildApprovalPack } from '../pack'
import { buildDocument } from '../documents/build'
import { renderMarkdown } from '../documents/markdown'
import { equityRestoration } from '../equity'
import { complete, contextFor } from './fixtures'

const sole = (patch = {}) => complete({ approvedOn: '2026-06-15', attendance: [], votes: {}, allocation: { dividendsCents: 0 }, ...patch })

describe('filing pack of a SASU', () => {
  it('puts the checklist, the decision and the confidentiality declaration in one file', () => {
    const ctx = contextFor('SASU')
    const d = sole()
    const pack = buildApprovalPack(ctx, d)
    const entry = pack.documents.find((doc) => doc.id === 'filing-pack')
    expect(entry).toMatchObject({ required: false, missing: [] })
    expect(pack.deadlines.filing).toBe('2026-07-15')
    const md = renderMarkdown(buildDocument('filing-pack', { context: ctx, details: d, pack }))
    expect(md).toMatch(/Dossier de dépôt des comptes annuels/)
    expect(md).toMatch(/Date limite de dépôt/)
    expect(md).toMatch(/associé unique/i)
    expect(md).toMatch(/affectation/i)
    expect(md).toMatch(/L\. 232-25/)
  })

  it('leaves out the declaration when no confidentiality is asked', () => {
    const ctx = contextFor('SASU')
    const d = sole({ confidentiality: 'none' })
    const md = renderMarkdown(buildDocument('filing-pack', { context: ctx, details: d, pack: buildApprovalPack(ctx, d) }))
    expect(md).not.toMatch(/L\. 232-25/)
  })
})

describe('equity below half the capital of a SASU', () => {
  it('drafts the legal notice of the continuation once the decision is dated', () => {
    const ctx = contextFor('SASU', { equityCents: 300_000 })
    const undated = buildApprovalPack(ctx, sole({ approvedOn: null }))
    expect(undated.documents.find((doc) => doc.id === 'equity-notice')?.missing).toContain('Date de la décision')
    const d = sole()
    const pack = buildApprovalPack(ctx, d)
    const entry = pack.documents.find((doc) => doc.id === 'equity-notice')
    expect(entry?.missing).toEqual([])
    expect(entry?.sources.map((s) => s.label).join(' ')).toMatch(/R225-166/)
    const md = renderMarkdown(buildDocument('equity-notice', { context: ctx, details: d, pack }))
    expect(md).toMatch(/Atelier Lumen/)
    expect(md).toMatch(/décision de l'associé unique du 15 juin 2026/)
    expect(md).toMatch(/L\. 225-248/)
    expect(md).toMatch(/ne pas prononcer la dissolution anticipée/)
    expect(md).toMatch(/sociétés de Lyon/)
  })

  it('has no notice when the equity is above half the capital', () => {
    const pack = buildApprovalPack(contextFor('SASU'), sole())
    expect(pack.documents.map((doc) => doc.id)).not.toContain('equity-notice')
  })

  it('says by how much to reduce the capital when the equity is still not restored', () => {
    const base = { form: 'SASU' as const, notedYear: 2025, restoreBy: '2027-12-31', capitalCents: 1_000_000, reductionVersion: true }
    expect(equityRestoration({ ...base, equityCents: 600_000 })).toMatchObject({ restored: true, minimumReductionCents: 0 })
    const short = equityRestoration({ ...base, equityCents: 300_000 })
    // The capital may be at most twice the equity: 10 000 € down to 6 000 €
    expect(short).toMatchObject({ restored: false, halfCapitalCents: 500_000, minimumReductionCents: 400_000 })
    expect(short.message).toMatch(/réduction du capital motivée par des pertes/)
    expect(short.sources.map((s) => s.label).join(' ')).toMatch(/L225-248/)
    expect(equityRestoration({ ...base, equityCents: -100 })).toMatchObject({ restored: false, minimumReductionCents: null })
  })
})
