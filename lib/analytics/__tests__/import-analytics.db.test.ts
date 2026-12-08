/**
 * Import of analytic tags from a CSV file against PostgreSQL (#197,
 * docs/analytique.md#import-dun-fichier; skipped without the server): the
 * preview writes nothing, the import writes every row or none, each entry
 * changed gets its ANALYTIC_ALLOCATIONS_UPDATE audit row naming the file,
 * missing tags are created only on request (never an axis), an entry with
 * several lines on the account needs the line's label or amount, the rules
 * of the entry page apply (split adding up, archived tag), a closed fiscal
 * year is refused (PCG art. 1031-4) and another company's fiscal year, axes
 * and entries are out of reach.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('analytic_import')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let manage: typeof import('../manage-analytics.service')
let tagging: typeof import('../set-entry-analytics.service')
let importer: typeof import('../import-analytics.service')

const csv = (...rows: string[]) => new TextEncoder().encode(['Écriture;Compte;Axe;Étiquette;Pourcentage', ...rows].join('\n'))

describe.skipIf(!available)('analytic import (PostgreSQL)', () => {
  let books: Books
  let other: Books

  beforeAll(async () => {
    await prepareTestDatabase('analytic_import')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    manage = await import('../manage-analytics.service')
    tagging = await import('../set-entry-analytics.service')
    importer = await import('../import-analytics.service')
  })

  beforeEach(async () => {
    await prepareTestDatabase('analytic_import')
    books = await seedBooks(prisma, svc, { siren: '940000401', slug: 'import-analytic-a' })
    other = await seedBooks(prisma, svc, { siren: '940000402', slug: 'import-analytic-b' })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  async function purchase(b: Books, lines: Array<[code: string, amount: string, description?: string]>) {
    const total = lines.reduce((sum, [, amount]) => sum + Math.round(Number(amount) * 100), 0)
    return svc.createEntry({
      companyId: b.companyId,
      journalId: b.journals.AC,
      date: '2026-03-02',
      description: 'Achat',
      status: 'validated',
      lines: [
        ...lines.map(([code, amount, description]) => ({ accountId: b.accounts[code], debit: amount, credit: '0', description: description ?? null })),
        { accountId: b.accounts['401000'], debit: '0', credit: (total / 100).toFixed(2) },
      ],
    })
  }

  async function projectAxis(b: Books = books) {
    const axis = await manage.createAnalyticAxis(b.companyId, { name: 'Projet', tags: ['Nord', 'Sud'] })
    return { axis, north: axis.tags.find((t) => t.name === 'Nord')!, south: axis.tags.find((t) => t.name === 'Sud')! }
  }

  const input = (bytes: Uint8Array, options: { createMissingTags?: boolean; fiscalYearId?: string } = {}) => ({
    fiscalYearId: options.fiscalYearId ?? books.fiscalYearId,
    fileName: 'analytique.csv',
    bytes,
    createMissingTags: options.createMissingTags ?? false,
  })

  const allocations = () =>
    prisma.entryLineAllocation.findMany({ where: { companyId: books.companyId }, select: { tagId: true, amount: true }, orderBy: { amount: 'desc' } })

  it('previews without writing, then imports every row with one audit row per entry', async () => {
    const { north, south } = await projectAxis()
    const a = await purchase(books, [['6064', '100.00']])
    const b = await purchase(books, [['6241', '30.00']])
    const file = csv(`${a.entryNumber};6064;Projet;Nord;60`, `${a.entryNumber};6064;projet;sud;40`, `${b.entryNumber};6241;Projet;Nord;100`)

    const preview = await importer.previewAnalyticImport(books.companyId, input(file))
    expect(preview.applied).toBe(false)
    expect(preview.rows.map((r) => r.status)).toEqual(['ok', 'ok', 'ok'])
    expect(preview.totals).toEqual({ rows: 3, refused: 0, linesTagged: 2, entries: 2, unchanged: 0, tagsToCreate: 0 })
    expect(await prisma.entryLineAllocation.count()).toBe(0)

    const imported = await importer.importAnalytics(books.companyId, input(file))
    expect(imported.applied).toBe(true)
    expect((await allocations()).map((x) => [x.tagId, x.amount.toFixed(2)])).toEqual([
      [north.id, '60.00'],
      [south.id, '40.00'],
      [north.id, '30.00'],
    ])
    const logs = await prisma.auditLog.findMany({ where: { companyId: books.companyId, action: { in: ['ANALYTIC_ALLOCATIONS_UPDATE', 'ANALYTIC_IMPORT'] } }, orderBy: { action: 'asc' } })
    expect(logs.map((l) => l.action)).toEqual(['ANALYTIC_ALLOCATIONS_UPDATE', 'ANALYTIC_ALLOCATIONS_UPDATE', 'ANALYTIC_IMPORT'])
    expect(logs[2].metadata).toMatchObject({ fileName: 'analytique.csv', linesTagged: 2, entries: 2 })
    // The entry's history names the file
    const history = (await tagging.getEntryAnalytics(books.companyId, a.id)).history
    expect(history).toHaveLength(1)
    expect(history[0].source).toEqual({ kind: 'import', fileName: 'analytique.csv' })
    expect(history[0].changes[0].after.map((s) => [s.tagName, s.amountCents])).toEqual([
      ['Nord', 6_000],
      ['Sud', 4_000],
    ])

    // The same file again changes nothing
    const again = await importer.previewAnalyticImport(books.companyId, input(file))
    expect(again.totals).toMatchObject({ linesTagged: 0, unchanged: 2 })
    expect(again.rows.every((r) => r.unchanged)).toBe(true)
  })

  it('imports amounts in euros on a credit line, with the sign of the line', async () => {
    const { north, south } = await projectAxis()
    const sale = await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.VE,
      date: '2026-04-10',
      description: 'Vente',
      status: 'validated',
      lines: [
        { accountId: books.accounts['411000'], debit: '1500.00', credit: '0' },
        { accountId: books.accounts['706000'], debit: '0', credit: '1500.00' },
      ],
    })
    const file = new TextEncoder().encode(`Écriture;Compte;Axe;Étiquette;Montant\n${sale.entryNumber};706000;Projet;Nord;"1 000,00"\n${sale.entryNumber};706000;Projet;Sud;500\n`)
    await importer.importAnalytics(books.companyId, input(file))
    expect((await allocations()).map((x) => [x.tagId, x.amount.toFixed(2)])).toEqual([
      [south.id, '-500.00'],
      [north.id, '-1000.00'],
    ])
  })

  it('creates missing tags only on request, never an axis, and in the same transaction', async () => {
    await projectAxis()
    const a = await purchase(books, [['6064', '80.00']])
    const file = csv(`${a.entryNumber};6064;Projet;Ouest;100`)

    const refused = await importer.previewAnalyticImport(books.companyId, input(file))
    expect(refused.rows[0]).toMatchObject({ status: 'error', message: "Étiquette « Ouest » introuvable sur l'axe « Projet » : créez-la, ou cochez « Créer les étiquettes manquantes »." })

    const preview = await importer.previewAnalyticImport(books.companyId, input(file, { createMissingTags: true }))
    expect(preview.rows[0]).toMatchObject({ status: 'ok', createsTag: true })
    expect(preview.tagsToCreate).toEqual([{ axis: 'Projet', name: 'Ouest' }])
    expect(await prisma.analyticTag.count({ where: { name: 'Ouest' } })).toBe(0)

    await importer.importAnalytics(books.companyId, input(file, { createMissingTags: true }))
    const tag = await prisma.analyticTag.findFirstOrThrow({ where: { companyId: books.companyId, name: 'Ouest' } })
    expect((await allocations()).map((x) => x.tagId)).toEqual([tag.id])
    expect(await prisma.auditLog.count({ where: { companyId: books.companyId, action: 'ANALYTIC_TAG_CREATE' } })).toBe(1)

    const noAxis = await importer.previewAnalyticImport(books.companyId, input(csv(`${a.entryNumber};6064;Activité;Conseil;100`), { createMissingTags: true }))
    expect(noAxis.rows[0].message).toMatch(/^Axe « Activité » introuvable/)
  })

  it('writes nothing, not even the tags to create, when one row is refused', async () => {
    await projectAxis()
    const a = await purchase(books, [['6064', '80.00']])
    const file = csv(`${a.entryNumber};6064;Projet;Ouest;100`, `999;6064;Projet;Nord;100`)
    const preview = await importer.previewAnalyticImport(books.companyId, input(file, { createMissingTags: true }))
    expect(preview.rows.map((r) => [r.status, r.message])).toEqual([
      ['ok', undefined],
      ['error', "Écriture 999 introuvable dans l'exercice 2026."],
    ])
    await expect(importer.importAnalytics(books.companyId, input(file, { createMissingTags: true }))).rejects.toMatchObject({
      statusCode: 400,
      message: "1 ligne du fichier est refusée : rien n'a été importé. Corrigez le fichier puis relancez l'aperçu.",
    })
    expect(await prisma.entryLineAllocation.count()).toBe(0)
    expect(await prisma.analyticTag.count({ where: { name: 'Ouest' } })).toBe(0)
    expect(await prisma.auditLog.count({ where: { action: 'ANALYTIC_IMPORT' } })).toBe(0)
  })

  it('applies the rules of the entry page to each line and axis', async () => {
    const { north } = await projectAxis()
    await manage.updateAnalyticTag(books.companyId, north.id, { archived: true })
    const a = await purchase(books, [['6064', '100.00']])
    const b = await purchase(books, [['6241', '50.00']])
    const result = await importer.previewAnalyticImport(
      books.companyId,
      input(csv(`${a.entryNumber};6064;Projet;Sud;60`, `${a.entryNumber};6064;Projet;Sud;30`, `${b.entryNumber};6241;Projet;Nord;100`, `${b.entryNumber};401000;Projet;Sud;100`)),
    )
    const [first, second, third, fourth] = result.rows.map((r) => r.message ?? '')
    expect(first).toMatch(new RegExp(`^Écriture ${a.entryNumber}, ligne \\d \\(6064\\), axe « Projet »\u00a0: une étiquette apparaît deux fois\\.$`))
    expect(second).toBe(first)
    expect(third).toMatch(new RegExp(`^Écriture ${b.entryNumber}, ligne \\d \\(6241\\)\u00a0: l'étiquette « Nord » est archivée, elle ne reçoit plus de nouvelle ligne\\.$`))
    expect(fourth).toBe("Le compte 401000 n'est ni une charge (classe 6) ni un produit (classe 7)\u00a0: seules ces lignes reçoivent des étiquettes.")
    expect(result.totals.refused).toBe(4)
  })

  it('refuses a split that does not make 100 %, on every row of the split', async () => {
    await projectAxis()
    const a = await purchase(books, [['6064', '100.00']])
    const result = await importer.previewAnalyticImport(books.companyId, input(csv(`${a.entryNumber};6064;Projet;Nord;60`, `${a.entryNumber};6064;Projet;Sud;30`, `${a.entryNumber};6064;Projet;Ouest;10`)))
    expect(result.rows.map((r) => r.message)).toEqual([
      'Refusée avec la ligne 4 du fichier, qui répartit la même ligne d\'écriture sur le même axe.',
      'Refusée avec la ligne 4 du fichier, qui répartit la même ligne d\'écriture sur le même axe.',
      "Étiquette « Ouest » introuvable sur l'axe « Projet » : créez-la, ou cochez « Créer les étiquettes manquantes ».",
    ])
    const split = await importer.previewAnalyticImport(books.companyId, input(csv(`${a.entryNumber};6064;Projet;Nord;60`, `${a.entryNumber};6064;Projet;Sud;30`)))
    expect(split.rows[0].message).toMatch(/, axe « Projet »\u00a0: les pourcentages font 90\u00a0%, et non 100\u00a0%\.$/)
    expect(split.rows[1].message).toBe(split.rows[0].message)
  })

  it('needs the label or the amount of the line when the entry has several lines on the account', async () => {
    const { north, south } = await projectAxis()
    const a = await purchase(books, [
      ['6064', '100.00', 'Ramettes'],
      ['6064', '40.00', 'Stylos'],
    ])
    const ambiguous = await importer.previewAnalyticImport(books.companyId, input(csv(`${a.entryNumber};6064;Projet;Nord;100`)))
    expect(ambiguous.rows[0].message).toBe(`L'écriture ${a.entryNumber} a 2 lignes sur le compte 6064 : ajoutez la colonne « Libellé » ou « Montant ligne » pour choisir la ligne.`)

    const file = new TextEncoder().encode(
      ['Écriture;Compte;Libellé;Montant ligne;Axe;Étiquette;Pourcentage', `${a.entryNumber};6064;ramettes;;Projet;Nord;100`, `${a.entryNumber};6064;;40,00;Projet;Sud;100`].join('\n'),
    )
    await importer.importAnalytics(books.companyId, input(file))
    const rows = await prisma.entryLineAllocation.findMany({ where: { companyId: books.companyId }, select: { tagId: true, entryLine: { select: { description: true } } } })
    expect(rows.map((r) => [r.entryLine.description, r.tagId]).sort()).toEqual([
      ['Ramettes', north.id],
      ['Stylos', south.id],
    ])
    const wrongLabel = await importer.previewAnalyticImport(books.companyId, input(new TextEncoder().encode(`Écriture;Compte;Libellé;Axe;Étiquette;Pourcentage\n${a.entryNumber};6064;Agrafes;Projet;Nord;100`)))
    expect(wrongLabel.rows[0].message).toBe(`L'écriture ${a.entryNumber} n'a pas de ligne sur le compte 6064 avec le libellé « Agrafes ».`)
  })

  it('refuses a closed fiscal year, at the preview and at the import', async () => {
    await projectAxis()
    const a = await purchase(books, [['6064', '100.00']])
    const file = csv(`${a.entryNumber};6064;Projet;Nord;100`)
    await expect(importer.previewAnalyticImport(books.companyId, input(file, { fiscalYearId: books.closedFiscalYearId }))).rejects.toMatchObject({ statusCode: 409 })
    // Closed between the preview and the import
    expect((await importer.previewAnalyticImport(books.companyId, input(file))).totals.refused).toBe(0)
    await prisma.fiscalYear.update({ where: { id: books.fiscalYearId }, data: { isClosed: true, closedAt: new Date('2027-02-01T00:00:00Z') } })
    await expect(importer.importAnalytics(books.companyId, input(file))).rejects.toMatchObject({
      statusCode: 409,
      message: "L'exercice 2026 est clôturé : les étiquettes analytiques de ses écritures ne changent plus (PCG art. 1031-4).",
    })
    expect(await prisma.entryLineAllocation.count()).toBe(0)
  })

  it("never reaches another company's fiscal year, axes or entries", async () => {
    await projectAxis()
    await manage.createAnalyticAxis(other.companyId, { name: 'Activité', tags: ['Conseil'] })
    const mine = await purchase(books, [['6064', '100.00']])
    const theirs = await purchase(other, [['6064', '100.00'], ['6241', '10.00']])
    await expect(importer.previewAnalyticImport(books.companyId, input(csv(`${mine.entryNumber};6064;Projet;Nord;100`), { fiscalYearId: other.fiscalYearId }))).rejects.toMatchObject({ statusCode: 404 })

    const result = await importer.previewAnalyticImport(books.companyId, input(csv(`${mine.entryNumber};6064;Activité;Conseil;100`, `${mine.entryNumber};6241;Projet;Nord;100`)))
    expect(result.rows.map((r) => r.message)).toEqual([
      "Axe « Activité » introuvable : créez-le d'abord dans Axes analytiques, un import ne crée pas d'axe.",
      // The other company's entry of the same number has a 6241 line; ours has none
      `L'écriture ${mine.entryNumber} n'a pas de ligne sur le compte 6241 (charges et produits : 6064).`,
    ])
    expect(theirs.entryNumber).toBe(mine.entryNumber)
  })
})
