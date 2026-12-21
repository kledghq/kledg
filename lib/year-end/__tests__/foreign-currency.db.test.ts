/**
 * Foreign currencies and goodwill at the closing against PostgreSQL
 * (skipped without the server): the open positions read from the entry
 * lines carrying a foreign amount, the two draft entries prepared from the
 * closing rate (never validated by Kledg), the preparation idempotent, a
 * draft replaced when the rate changes, a validated entry left alone; the
 * closing rate recorded per currency and fiscal year, a currency converted
 * without difference read as evaluated, the overall exchange position of
 * art. 420-6; the next year: the conversion differences to reverse, the
 * provision taken back, the receivables and debts still open brought
 * forward with their foreign amount by the closing; and the yearly
 * impairment test of goodwill. Fictitious data.
 *
 * Sources: PCG art. 420-5, 420-6, 420-7, 214-15 al. 2, 1031-3 (règlement ANC
 * n° 2014-03, consolidation of 1 January 2026, pages 25 and 39).
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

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
let rates: typeof import('../set-closing-rate.service')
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
    rates = await import('../set-closing-rate.service')
    closure = await import('@/lib/accounting/fiscal-year-closure/validate-fiscal-year-closure.service')
  })

  beforeEach(async () => {
    await prepareTestDatabase('year_end_currency')
    books = await seedBooks(prisma, svc, { siren: '940000511', slug: 'currency-a' })
    other = await seedBooks(prisma, svc, { siren: '940000512', slug: 'currency-b' })
  })

  afterEach(() => {
    vi.useRealTimers()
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
    // The rate recorded is now 0,925 and the validated entries hold 0,95: to correct, and the closing says so
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0]).toMatchObject({ status: 'to_correct', rate: '0.925' })
    expect(view.totals.currenciesToConvert).toBe(1)
    await rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'USD', rate: '0,95' })
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0]).toMatchObject({ status: 'validated', rate: '0.95' })
    expect(view.totals.currenciesToConvert).toBe(0)
  })

  it('keeps the closing rate of a currency for the fiscal year and prepares from it', async () => {
    await foreignOperations()
    // Refused: the euro, a code or a rate that is not one, the fiscal year of another company, a closed year
    await expect(rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'EUR', rate: '1' })).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("L'euro n'a pas de cours de clôture") })
    await expect(rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'DOLLAR', rate: '1' })).rejects.toMatchObject({ statusCode: 400 })
    await expect(rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'USD', rate: '0' })).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('Cours de clôture USD invalide') })
    await expect(rates.setClosingRate(other.companyId, books.fiscalYearId, { currency: 'USD', rate: '0.9' })).rejects.toMatchObject({ statusCode: 404 })
    await expect(rates.setClosingRate(books.companyId, books.closedFiscalYearId, { currency: 'USD', rate: '0.9' })).rejects.toMatchObject({ statusCode: 409 })
    expect(await prisma.closingExchangeRate.count()).toBe(0)

    expect(await rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'usd', rate: ' 0,925 ' })).toEqual({ currency: 'USD', rate: '0.925', globalPosition: false })
    let view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    // Recorded, nothing booked yet: receivable loss 25, debt loss 50, cash gain 25
    expect(view.currencies[0]).toMatchObject({
      currency: 'USD',
      status: 'to_post',
      rate: '0.925',
      globalPosition: false,
      conversion: { unrealisedLossCents: 75_00, unrealisedGainCents: 0, requiredProvisionCents: 75_00, exchangeLossCents: 0, exchangeGainCents: 25_00 },
    })
    expect(view.totals.currenciesToConvert).toBe(1)
    expect((await inventory.getYearEndInventory(other.companyId, other.fiscalYearId)).currencies).toEqual([])

    // The preparation reads the rate recorded: nothing is sent with the request
    const first = await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId)
    expect(first.created.map((c) => [c.kind, c.itemId, c.cents])).toEqual([
      ['currency', 'USD', 75_00],
      ['currency', 'USD', 50_00],
    ])
    expect((await prisma.accountingEntry.findUniqueOrThrow({ where: { id: first.created[0].entryId } })).description).toBe('Écarts de conversion USD au 31/12/2026, cours 0,925')
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0].status).toBe('draft')

    // The rate changes: the drafts read as to correct until they are prepared again
    expect(await rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'USD', rate: '0.95' })).toMatchObject({ rate: '0.95' })
    expect(await prisma.closingExchangeRate.count({ where: { companyId: books.companyId } })).toBe(1)
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0]).toMatchObject({ status: 'to_correct', rate: '0.95' })
    const checks = await closure.validateFiscalYearClosure(books.companyId, books.fiscalYearId)
    expect(checks.warnings.some((w) => /devises \(USD\) à convertir au cours de clôture/.test(w))).toBe(true)
    const second = await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId)
    expect(second.created).toHaveLength(2)
    expect(await prisma.accountingEntry.count({ where: { id: { in: first.created.map((c) => c.entryId) } } })).toBe(0)
    expect((await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)).currencies[0].status).toBe('draft')

    // Removed: the drafts stand as prepared, like the entries of a closing prepared before rates were kept
    expect(await rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'USD', rate: null })).toEqual({ currency: 'USD', rate: null, globalPosition: false })
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0]).toMatchObject({ status: 'draft', rate: null, conversion: null })
    expect((await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId)).created).toEqual([])
  })

  it('reads a currency converted without any difference as evaluated, not as to assess', async () => {
    // 500 GBP booked 600 €, still open; closing rate 1,20: 600 €, no difference
    await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.VE,
      date: '2026-10-01',
      description: 'Facture en livres',
      status: 'validated',
      lines: [
        { accountId: books.accounts['411000'], debit: '600', credit: '0', auxiliaryAccountNumber: 'C00001', currencyAmount: '500', currencyCode: 'GBP' },
        { accountId: books.accounts['706000'], debit: '0', credit: '600' },
      ],
    })
    let view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0]).toMatchObject({ currency: 'GBP', status: 'to_assess', rate: null, conversion: null })
    expect(view.totals.currenciesToConvert).toBe(1)

    await rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'GBP', rate: '1.2' })
    expect((await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId)).created).toEqual([])
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies).toHaveLength(1)
    expect(view.currencies[0]).toMatchObject({
      currency: 'GBP',
      status: 'up_to_date',
      rate: '1.2',
      conversionEntry: null,
      resultEntry: null,
      conversion: { unrealisedLossCents: 0, unrealisedGainCents: 0, requiredProvisionCents: 0, exchangeLossCents: 0, exchangeGainCents: 0 },
    })
    expect(view.totals.currenciesToConvert).toBe(0)
    const checks = await closure.validateFiscalYearClosure(books.companyId, books.fiscalYearId)
    expect(checks.warnings.some((w) => /devises/.test(w))).toBe(false)
  })

  // PCG art. 420-6, 3°: the provision may be limited to the excess of the unrealised losses over the gains
  it('limits the provision to the excess of the losses over the gains once the overall position is ticked', async () => {
    await foreignOperations()
    // 0,89: receivable 890 (loss 60), debt 1 780 (gain 20), cash 890 (loss 10)
    await rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'USD', rate: '0.89' })
    let view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0].conversion).toEqual({ unrealisedLossCents: 60_00, unrealisedGainCents: 20_00, requiredProvisionCents: 60_00, exchangeLossCents: 10_00, exchangeGainCents: 0 })
    const full = await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId)
    expect(await linesOf(full.created[1].entryId)).toEqual([
      ['1515', '0', '60', null],
      ['512400', '0', '10', null],
      ['666', '10', '0', null],
      ['6865', '60', '0', null],
    ])

    // Ticked without the rate being typed again: the rate stays, the provision is 60 - 20 = 40
    expect(await rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'USD', rate: '0.89', globalPosition: true })).toEqual({ currency: 'USD', rate: '0.89', globalPosition: true })
    view = await inventory.getYearEndInventory(books.companyId, books.fiscalYearId)
    expect(view.currencies[0]).toMatchObject({ status: 'to_correct', globalPosition: true, conversion: { unrealisedLossCents: 60_00, unrealisedGainCents: 20_00, requiredProvisionCents: 40_00 } })
    const netted = await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId)
    // The conversion differences are the same entry, kept; only the provision entry is replaced
    expect(netted.created.map((c) => [c.kind, c.itemId, c.cents])).toEqual([['currency', 'USD', 50_00]])
    expect(await prisma.accountingEntry.count({ where: { id: full.created[0].entryId } })).toBe(1)
    expect(await linesOf(full.created[0].entryId)).toEqual([
      ['401000', '20', '0', 'F00001'],
      ['411000', '0', '60', 'C00001'],
      ['4761', '60', '0', null],
      ['4772', '0', '20', null],
    ])
    expect(await linesOf(netted.created[0].entryId)).toEqual([
      ['1515', '0', '40', null],
      ['512400', '0', '10', null],
      ['666', '10', '0', null],
      ['6865', '40', '0', null],
    ])
    // A new rate keeps the option
    expect(await rates.setClosingRate(books.companyId, books.fiscalYearId, { currency: 'USD', rate: '0.9' })).toEqual({ currency: 'USD', rate: '0.9', globalPosition: true })
  })

  it('brings the receivables and debts still open forward with their foreign amount, so the next closing converts them', async () => {
    await foreignOperations()
    // A second invoice of the same customer, and a payment in dollars not lettered
    const entry = (journal: string, date: string, description: string, lines: Parameters<typeof svc.createEntry>[0]['lines']) =>
      svc.createEntry({ companyId: books.companyId, journalId: books.journals[journal], date, description, status: 'validated', lines })
    await entry('VE', '2026-12-10', 'Facture Acme Inc. 2', [
      { accountId: books.accounts['411000'], debit: '460', credit: '0', auxiliaryAccountNumber: 'C00001', auxiliaryAccountLabel: 'Martin SA', currencyAmount: '500', currencyCode: 'USD' },
      { accountId: books.accounts['706000'], debit: '0', credit: '460' },
    ])
    const created = (await prepare.prepareYearEndEntries(books.companyId, books.fiscalYearId, { closingRates: { USD: '0.95' } })).created
    expect((await svc.validateEntries(books.companyId, created.map((c) => c.entryId))).errors).toEqual([])

    // A fiscal year closes once it is over
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-01T10:00:00Z'))
    const { closeFiscalYear } = await import('@/lib/accounting/fiscal-year-closure/close-fiscal-year.service')
    const closed = await closeFiscalYear(books.companyId, books.fiscalYearId)
    expect(closed.errors ?? []).toEqual([])
    expect(closed.success).toBe(true)
    const opening = await prisma.entryLine.findMany({
      where: { accountingEntryId: closed.openingEntryId as string, account: { code: { in: ['401000', '411000', '512400'] } } },
      select: { debit: true, credit: true, auxiliaryAccountNumber: true, currencyAmount: true, currencyCode: true, account: { select: { code: true } } },
    })
    const flat = opening.map((l) => [l.account.code, l.auxiliaryAccountNumber, l.debit.toString(), l.credit.toString(), l.currencyCode, l.currencyAmount?.toString() ?? null]).sort()
    // 0,95: debt 1 900 (difference 100 in the rest), receivables 950 and 475 (difference 15, with the 300 € invoice and the
    // 600 € one lettered: rest 915); the bank account in dollars keeps one line (its foreign balance is read from its lines)
    expect(flat).toEqual([
      ['401000', 'F00001', '0', '100', null, null],
      ['401000', 'F00001', '0', '1800', 'USD', '2000'],
      ['411000', 'C00001', '460', '0', 'USD', '500'],
      ['411000', 'C00001', '915', '0', null, null],
      ['411000', 'C00001', '950', '0', 'USD', '1000'],
      ['512400', null, '950', '0', null, null],
    ])

    // 2027: the items of 2026 are seen with the euros they were booked for; the differences of 2026 are to reverse
    const next = closed.nextFiscalYearId as string
    let view = await inventory.getYearEndInventory(books.companyId, next)
    expect(view.currencies).toHaveLength(1)
    expect(view.currencies[0]).toMatchObject({ currency: 'USD', status: 'to_assess', bookedProvisionCents: 100_00 })
    expect(view.currencies[0].positions.map((p) => [p.kind, p.accountCode, p.auxiliaryAccountNumber, p.foreignCents, p.bookedCents])).toEqual([
      ['debt', '401000', 'F00001', 2_000_00, 1_800_00],
      ['receivable', '411000', 'C00001', 1_500_00, 1_410_00],
      ['cash', '512400', null, 1_000_00, 950_00],
    ])
    expect(view.conversionReversals).toHaveLength(1)
    await svc.reverseEntry(books.companyId, created[0].entryId, { date: '2027-01-01' })

    // The first invoice is paid in 2027 and lettered with its à-nouveau: only the second one and the debt stay open
    const openingLine = await prisma.entryLine.findFirstOrThrow({ where: { accountingEntryId: closed.openingEntryId as string, currencyAmount: 1000 }, select: { id: true } })
    const nextAccounts = Object.fromEntries((await prisma.account.findMany({ where: { companyId: books.companyId, fiscalYearId: next }, select: { id: true, code: true } })).map((a) => [a.code, a.id]))
    const payment = await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.BQ,
      date: '2027-02-01',
      description: 'Règlement Acme Inc.',
      status: 'validated',
      lines: [
        { accountId: nextAccounts['512000'], debit: '950', credit: '0' },
        { accountId: nextAccounts['411000'], debit: '0', credit: '950', auxiliaryAccountNumber: 'C00001', currencyAmount: '1000', currencyCode: 'USD' },
      ],
    })
    const paymentLine = payment.lines.find((l) => l.account.code === '411000')!
    await prisma.entryLine.updateMany({ where: { id: { in: [openingLine.id, paymentLine.id] } }, data: { letteringCode: 'AA', letteringDate: new Date('2027-02-01T00:00:00Z') } })

    // Closing of 2027 at 0,90: debt 1 800 (nothing), receivable 500 USD worth 450 (loss 10), cash 900 (loss 50);
    // the provision of 100 comes down to 10
    await rates.setClosingRate(books.companyId, next, { currency: 'USD', rate: '0.9' })
    view = await inventory.getYearEndInventory(books.companyId, next)
    expect(view.currencies[0].positions.map((p) => [p.kind, p.accountCode, p.foreignCents, p.bookedCents])).toEqual([
      ['debt', '401000', 2_000_00, 1_800_00],
      ['receivable', '411000', 500_00, 460_00],
      ['cash', '512400', 1_000_00, 950_00],
    ])
    expect(view.currencies[0]).toMatchObject({ status: 'to_post', conversion: { unrealisedLossCents: 10_00, unrealisedGainCents: 0, requiredProvisionCents: 10_00, exchangeLossCents: 50_00 } })
    const closing = await prepare.prepareYearEndEntries(books.companyId, next)
    expect(await linesOf(closing.created[0].entryId)).toEqual([
      ['411000', '0', '10', 'C00001'],
      ['4761', '10', '0', null],
    ])
    expect(await linesOf(closing.created[1].entryId)).toEqual([
      ['1515', '90', '0', null],
      ['512400', '0', '50', null],
      ['666', '50', '0', null],
      ['7865', '0', '90', null],
    ])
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
