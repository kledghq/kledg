/**
 * Foreign currencies and goodwill at the closing against PostgreSQL
 * (skipped without the server): the open positions read from the entry
 * lines carrying a foreign amount, the two draft entries prepared from the
 * closing rate (never validated by Kledg), the preparation idempotent, a
 * draft replaced when the rate changes, a validated entry left alone; the
 * next year: the conversion differences to reverse, the provision taken
 * back; and the yearly impairment test of goodwill. Fictitious data.
 *
 * Sources: PCG art. 420-5, 420-7, 214-15 al. 2, 1031-3 (règlement ANC n°
 * 2014-03, consolidation of 1 January 2026, pages 25 and 39).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('year_end_currency')
})

vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let provisions: typeof import('@/lib/provisions/manage-provisions.service')
let inventory: typeof import('../get-year-end-inventory.service')
let prepare: typeof import('../prepare-year-end-entries.service')
let loader: typeof import('../load-foreign-currency.service')
let closure: typeof import('@/lib/accounting/fiscal-year-closure/validate-fiscal-year-closure.service')

describe.skipIf(!available)('foreign currencies and goodwill at the closing (PostgreSQL)', () => {
  let books: Books
  let other: Books

  beforeAll(async () => {
    await prepareTestDatabase('year_end_currency')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    provisions = await import('@/lib/provisions/manage-provisions.service')
    inventory = await import('../get-year-end-inventory.service')
    prepare = await import('../prepare-year-end-entries.service')
    loader = await import('../load-foreign-currency.service')
    closure = await import('@/lib/accounting/fiscal-year-closure/validate-fiscal-year-closure.service')
  })

  beforeEach(async () => {
    await prepareTestDatabase('year_end_currency')
    books = await seedBooks(prisma, svc, { siren: '940000511', slug: 'currency-a' })
    other = await seedBooks(prisma, svc, { siren: '940000512', slug: 'currency-b' })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const account = async (code: string, label: string, fiscalYearId = books.fiscalYearId) =>
    (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId, code, label } })).id

  async function linesOf(entryId: string) {
    const lines = await prisma.entryLine.findMany({
      where: { accountingEntryId: entryId },
      select: { debit: true, credit: true, auxiliaryAccountNumber: true, account: { select: { code: true } } },
    })
    return lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString(), l.auxiliaryAccountNumber]).sort()
  }

  /** A sale of 1 000 USD booked 950 €, a purchase of 2 000 USD booked 1 800 €, 1 000 USD in the bank booked 900 €. */
  async function foreignOperations() {
    const usdBank = await account('512400', 'Banque en dollars')
    const entry = (journal: string, date: string, description: string, lines: Parameters<typeof svc.createEntry>[0]['lines']) =>
      svc.createEntry({ companyId: books.companyId, journalId: books.journals[journal], date, description, status: 'validated', lines })
    await entry('VE', '2026-11-10', 'Facture Acme Inc.', [
      { accountId: books.accounts['411000'], debit: '950', credit: '0', auxiliaryAccountNumber: 'C00001', auxiliaryAccountLabel: 'Martin SA', currencyAmount: '1000', currencyCode: 'USD' },
      { accountId: books.accounts['706000'], debit: '0', credit: '950', currencyAmount: '1000', currencyCode: 'USD' },
    ])
    await entry('AC', '2026-11-20', 'Facture Paper Inc.', [
      { accountId: books.accounts['6064'], debit: '1800', credit: '0', currencyAmount: '2000', currencyCode: 'USD' },
      { accountId: books.accounts['401000'], debit: '0', credit: '1800', auxiliaryAccountNumber: 'F00001', auxiliaryAccountLabel: 'Papeterie Durand', currencyAmount: '2000', currencyCode: 'usd' },
    ])
    await entry('BQ', '2026-12-01', 'Achat de dollars', [
      { accountId: usdBank, debit: '900', credit: '0', currencyAmount: '1000', currencyCode: 'USD' },
      { accountId: books.accounts['512000'], debit: '0', credit: '900' },
    ])
    // A euro invoice and a foreign one already lettered: not converted
    await entry('VE', '2026-12-05', 'Facture en euros', [
      { accountId: books.accounts['411000'], debit: '300', credit: '0', auxiliaryAccountNumber: 'C00001' },
      { accountId: books.accounts['706000'], debit: '0', credit: '300' },
    ])
    await entry('VE', '2026-10-01', 'Facture en livres réglée', [
      { accountId: books.accounts['411000'], debit: '600', credit: '0', auxiliaryAccountNumber: 'C00001', currencyAmount: '500', currencyCode: 'GBP', letteringCode: 'AA', letteringDate: '2026-10-20' },
      { accountId: books.accounts['706000'], debit: '0', credit: '600' },
    ])
  }

  it('converts receivables, debts and cash at the closing rate into two drafts, once', async () => {
    await foreignOperations()
    let view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies).toHaveLength(1)
    expect(view.currencies[0]).toMatchObject({ currency: 'USD', status: 'to_assess', bookedProvisionCents: 0, conversionEntry: null, resultEntry: null, warnings: [] })
    expect(view.currencies[0].positions.map((p) => [p.kind, p.accountCode, p.auxiliaryAccountNumber, p.foreignCents, p.bookedCents])).toEqual([
      ['debt', '401000', 'F00001', 2_000_00, 1_800_00],
      ['receivable', '411000', 'C00001', 1_000_00, 950_00],
      ['cash', '512400', null, 1_000_00, 900_00],
    ])
    expect(view.totals.currenciesToConvert).toBe(1)
    expect((await inventory.getYearEndInventory(other.companyId, other.fiscalYearId)).currencies).toEqual([])
    const checks = await closure.validateFiscalYearClosure(books.companyId, books.fiscalYearId)
    expect(checks.warnings.some((w) => /devises \(USD\) à convertir au cours de clôture \(PCG art\. 420-5 et 420-7\)/.test(w))).toBe(true)

    // Without the rate nothing is prepared; a rate that is not a number is refused
    expect((await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId)).created).toEqual([])
    await expect(prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId, { closingRates: { USD: 'abc' } })).rejects.toThrow(/Cours de clôture USD invalide/)

    // 0,925 € for 1 USD: receivable 925 (loss 25), debt 1 850 (loss 50), cash 925 (gain 25)
    const first = await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId, { closingRates: { usd: '0,925' } })
    expect(first.created.map((c) => [c.kind, c.itemId, c.cents])).toEqual([
      ['currency', 'USD', 75_00],
      ['currency', 'USD', 50_00],
    ])
    const [conversionId, resultId] = first.created.map((c) => c.entryId)
    const conversion = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: conversionId }, include: { journal: true } })
    expect(conversion).toMatchObject({ status: 'draft', reference: 'ECART-2026-USD', description: 'Écarts de conversion USD au 31/12/2026, cours 0,925' })
    expect(conversion.journal.code).toBe('OD')
    expect(conversion.date.toISOString().slice(0, 10)).toBe('2026-12-31')
    expect(await linesOf(conversionId)).toEqual([
      ['401000', '0', '50', 'F00001'],
      ['411000', '0', '25', 'C00001'],
      ['4761', '25', '0', null],
      ['4762', '50', '0', null],
    ])
    expect((await prisma.accountingEntry.findUniqueOrThrow({ where: { id: resultId } })).reference).toBe('CHANGE-2026-USD')
    expect(await linesOf(resultId)).toEqual([
      ['1515', '0', '75', null],
      ['512400', '25', '0', null],
      ['6865', '75', '0', null],
      ['766', '0', '25', null],
    ])

    // The loader gives the preparation the lines of the two entries of the closing
    const loaded = await loader.loadForeignCurrencyClosing(books.companyId, view.fiscalYear, view.years)
    expect(loaded.entries.get('USD')?.conversion?.lines.map((l) => [l.code, l.debitCents, l.creditCents]).sort()).toEqual([
      ['401000', 0, 50_00],
      ['411000', 0, 25_00],
      ['4761', 25_00, 0],
      ['4762', 50_00, 0],
    ])
    expect(loaded.reversalsDue).toEqual([])

    // Idempotent, with or without the rate
    expect((await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId, { closingRates: { USD: '0.925' } })).created).toEqual([])
    expect((await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId)).created).toEqual([])
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0]).toMatchObject({ status: 'draft', conversionEntry: { id: conversionId, cents: 75_00 }, resultEntry: { id: resultId, cents: 50_00 } })
    expect(view.totals.currenciesToConvert).toBe(0)

    // Another rate: the drafts are replaced. 0,95: receivable 950 (nothing), debt 1 900 (loss 100), cash 950 (gain 50)
    const second = await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId, { closingRates: { USD: '0.95' } })
    expect(second.created).toHaveLength(2)
    expect(await prisma.accountingEntry.count({ where: { id: { in: [conversionId, resultId] } } })).toBe(0)
    expect(await linesOf(second.created[0].entryId)).toEqual([
      ['401000', '0', '100', 'F00001'],
      ['4762', '100', '0', null],
    ])
    expect(await linesOf(second.created[1].entryId)).toEqual([
      ['1515', '0', '100', null],
      ['512400', '50', '0', null],
      ['6865', '100', '0', null],
      ['766', '0', '50', null],
    ])

    // Validated by the user: another rate no longer replaces them
    const ids = second.created.map((c) => c.entryId)
    expect((await svc.validateEntries(books.companyId, ids)).errors).toEqual([])
    const third = await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId, { closingRates: { USD: '0.925' } })
    expect(third.created).toEqual([])
    expect(third.skipped.map((s) => [s.kind, s.itemId])).toEqual([
      ['currency', 'USD'],
      ['currency', 'USD'],
    ])
    expect(third.skipped[0].reason).toMatch(/est validée et ne correspond plus au cours indiqué/)
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0].status).toBe('validated')
  })

  it('asks the next year to reverse the conversion differences and takes the provision back', async () => {
    await foreignOperations()
    const created = (await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId, { closingRates: { USD: '0.95' } })).created
    expect((await svc.validateEntries(books.companyId, created.map((c) => c.entryId))).errors).toEqual([])
    const next = await prisma.fiscalYear.create({
      data: { companyId: books.companyId, year: 2027, startDate: new Date('2027-01-01T00:00:00Z'), endDate: new Date('2027-12-31T00:00:00Z') },
    })
    for (const [code, label] of [['401000', 'Fournisseurs'], ['4762', 'Augmentation des dettes'], ['512400', 'Banque en dollars']]) await account(code, label, next.id)

    let view = await inventory.getYearEndInventory(books.companyId, next.id)
    expect(view.conversionReversals).toEqual([{ entryId: created[0].entryId, entryNumber: expect.any(String), currency: 'USD', year: 2026 }])
    // The dollars are still in the bank: 900 € booked and the 50 € of the 2026 closing; the provision of 2026 stands at 100 €
    expect(view.currencies).toHaveLength(1)
    expect(view.currencies[0]).toMatchObject({ currency: 'USD', status: 'to_assess', bookedProvisionCents: 100_00 })
    expect(view.currencies[0].positions.map((p) => [p.kind, p.accountCode, p.foreignCents, p.bookedCents])).toEqual([['cash', '512400', 1_000_00, 950_00]])
    const checks = await closure.validateFiscalYearClosure(books.companyId, next.id)
    expect(checks.warnings.some((w) => /Écarts de conversion de l'exercice précédent non contre-passés \(USD, écriture n° /.test(w))).toBe(true)

    // Reversed on the first day of 2027: nothing more to reverse, and 2026 still reads as booked
    await svc.reverseEntry(books.companyId, created[0].entryId, { date: '2027-01-01' })
    view = await inventory.getYearEndInventory(books.companyId, next.id)
    expect(view.conversionReversals).toEqual([])
    expect((await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)).currencies[0]).toMatchObject({ status: 'validated', conversionEntry: { id: created[0].entryId } })

    // Closing of 2027 at 0,90: cash 900 (loss 50); no receivable or debt left in the year, the provision is reversed
    const closing = await prepare.prepareYearEndEntries(books.companyId, next.id, { closingRates: { USD: '0.90' } })
    expect(closing.created.map((c) => [c.kind, c.itemId, c.cents])).toEqual([['currency', 'USD', -50_00]])
    expect(await linesOf(closing.created[0].entryId)).toEqual([
      ['1515', '100', '0', null],
      ['512400', '0', '50', null],
      ['666', '50', '0', null],
      ['7865', '0', '100', null],
    ])
    expect((await prepare.prepareYearEndEntries(books.companyId, next.id, { closingRates: { USD: '0.90' } })).created).toEqual([])
  })

  it('reminds the yearly impairment test of goodwill that is not depreciated until its result is recorded', async () => {
    const goodwill = await prisma.fixedAsset.create({
      data: {
        companyId: books.companyId,
        label: 'Fonds de commerce de la boutique',
        acquisitionDate: new Date('2026-02-01T00:00:00Z'),
        acquisitionValue: 80_000,
        depreciationMethod: 'none',
        depreciationStartDate: new Date('2026-02-01T00:00:00Z'),
        assetAccountId: await account('207', 'Fonds commercial'),
        depreciationAccountId: await account('2807', 'Fonds commercial'),
        expenseAccountId: await account('6811', 'Dotations aux amortissements'),
      },
    })
    let view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.goodwillTests).toEqual([{ assetId: goodwill.id, label: 'Fonds de commerce de la boutique', accountCode: '207', netBookValueCents: 80_000_00, tested: false }])
    expect(view.totals.goodwillToTest).toBe(1)
    let checks = await closure.validateFiscalYearClosure(books.companyId, books.fiscalYearId)
    expect(checks.warnings.some((w) => /Fonds commercial non amorti \(Fonds de commerce de la boutique\).*test de dépréciation annuel.*PCG art\. 214-15/.test(w))).toBe(true)

    // The test found no loss: an impairment assessed at zero records it
    const impairment = await provisions.createProvision(books.companyId, {
      category: 'FIXED_ASSET',
      label: 'Dépréciation du fonds de commerce',
      justification: 'Test annuel, valeur actuelle estimée par le chiffre d’affaires.',
      accountCode: '2907',
      openedOn: '2026-12-31',
      fixedAssetId: goodwill.id,
    })
    await provisions.saveAssessment(books.companyId, impairment.id, { fiscalYearId: books.fiscalYearId, amountCents: 0, basis: 'Valeur actuelle supérieure à la valeur nette comptable' })
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.goodwillTests[0].tested).toBe(true)
    expect(view.totals.goodwillToTest).toBe(0)
    checks = await closure.validateFiscalYearClosure(books.companyId, books.fiscalYearId)
    expect(checks.warnings.some((w) => /Fonds commercial non amorti/.test(w))).toBe(false)
  })
})
