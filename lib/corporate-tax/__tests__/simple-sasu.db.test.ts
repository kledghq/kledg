/**
 * The corporate tax of a simple SASU against PostgreSQL (skipped without
 * the server): one associé, natural person, who is also the président;
 * régime simplifié; calendar years. 2025 is filed (30 000 € at 15 %), its
 * balance of 1 000 € is paid in May 2026 and the 2026 acomptes are booked
 * on 444 without being typed on the worksheet; the associé leaves sums on
 * his current account (455) and receives interest (6615); a sumptuary
 * expense is typed; a dividend voted on 2025 is paid in 2026.
 * Checks what the worksheet, the approval and the liasse read from the
 * books: the acomptes of the 2572-SD, the relevé 2571-SD of each acompte,
 * the average sums left, the amount of CGI art. 39, 4 approved (art. 223
 * quater), the dividends recalled (art. 243 bis), the cadre G of the
 * 2065 bis-SD. Fictitious data.
 * Sources: CGI art. 39, 1, 3° and 4, 158, 3, 2°, 223 quater, 243 bis, 1668;
 * forms 2065-SD, 2065 bis-SD, 2571-SD, 2572-SD.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('simple_sasu_is')
})

vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import { cellsOf } from '@/lib/liasse/cells'

const available = await testDatabaseAvailable()
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let load: typeof import('../load-corporate-tax.service')
let record: typeof import('../record-corporate-tax.service')
let approval: typeof import('@/lib/approval/get-approval.service')
let liasse: typeof import('@/lib/liasse/get-liasse.service')
let books: Books

const NOW = new Date('2027-02-10T09:00:00Z')
const k = (euros: number) => Math.round(euros * 100)

async function book(journal: string, date: string, description: string, lines: Array<[string, number, number]>) {
  await svc.createEntry({
    companyId: books.companyId,
    journalId: books.journals[journal],
    date,
    description,
    status: 'validated',
    lines: lines.map(([code, debit, credit]) => ({ accountId: books.accounts[code], debit: debit.toFixed(2), credit: credit.toFixed(2) })),
  })
}

describe.skipIf(!available)('corporate tax of a simple SASU (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('simple_sasu_is')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    load = await import('../load-corporate-tax.service')
    record = await import('../record-corporate-tax.service')
    approval = await import('@/lib/approval/get-approval.service')
    liasse = await import('@/lib/liasse/get-liasse.service')

    books = await seedBooks(prisma, svc, { siren: '960000301', slug: 'sis-sasu' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU', corporateTaxRegime: 'simplified', foundationDate: new Date('2025-01-01T00:00:00Z') } })
    books.journals.AN = (await prisma.journal.create({ data: { companyId: books.companyId, code: 'AN', label: 'À-nouveaux' } })).id
    for (const [code, label] of [
      ['444', 'État - Impôts sur les bénéfices'],
      ['455000', 'Associés - Comptes courants'],
      ['661500', 'Intérêts des comptes courants'],
      ['695', 'Impôts sur les bénéfices'],
      ['101300', 'Capital souscrit, appelé, versé'],
    ] as const) {
      books.accounts[code] = (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code, label } })).id
    }
    const person = await prisma.person.create({ data: { companyId: books.companyId, firstName: 'Paul', name: 'Durand' } })
    await prisma.shareholder.create({ data: { companyId: books.companyId, type: 'PHYSICAL', personId: person.id, sharePercentage: 100 } })
    await prisma.corporateTaxReturn.create({
      data: { companyId: books.companyId, fiscalYearId: books.closedFiscalYearId, deficitsOpening: 0, filedOn: new Date('2026-05-04T00:00:00Z'), resultBeforeDeficits: 30_000, deficitsImputed: 0, corporateTax: 4_500, reducedRate: true },
    })

    // Opening: the 2025 balance of IS still due (444 credit), the associé's current account (455 credit)
    await book('AN', '2026-01-01', 'À-nouveaux', [['512000', 11_000, 0], ['444', 0, 1_000], ['455000', 0, 10_000]])
    await book('BQ', '2026-02-10', 'Ventes', [['512000', 80_000, 0], ['706000', 0, 80_000]])
    await book('AC', '2026-02-20', 'Achats', [['6064', 20_000, 0], ['512000', 0, 20_000]])
    // The 2025 balance (relevé de solde) and the four acomptes of 2026, 1 125 € each (2025: 4 500 € of IS)
    await book('BQ', '2026-05-15', 'Solde IS 2025', [['444', 1_000, 0], ['512000', 0, 1_000]])
    for (const month of ['03', '06', '09', '12']) await book('BQ', `2026-${month}-15`, 'Acompte IS', [['444', 1_125, 0], ['512000', 0, 1_125]])
    // The associé leaves 20 000 € more from 1 July; interest of the year credited to his account
    await book('BQ', '2026-07-01', 'Apport en compte courant', [['512000', 20_000, 0], ['455000', 0, 20_000]])
    await book('OD', '2026-12-31', 'Intérêts du compte courant', [['661500', 900, 0], ['455000', 0, 900]])

    await record.saveCorporateTaxInputs(
      books.companyId,
      { fiscalYearId: books.fiscalYearId, capitalPaidUp: true, partnerRateBp: 300, manualLines: [{ id: 'yacht', kind: 'sumptuary', label: 'Location d’un yacht', amountCents: k(1_500) }] },
      { now: NOW },
    )

    // A dividend voted on 2025, paid in 2026 to the associé (natural person, resident)
    const beneficiaries = [{ id: 'b1', shareholderId: null, name: 'Paul Durand', kind: 'natural', resident: true, withholdingExempt: false, rateOverrideBp: null, grossCents: k(5_000) }]
    const distribution = await prisma.dividendDistribution.create({
      data: { companyId: books.companyId, fiscalYearId: books.closedFiscalYearId, decidedOn: new Date('2026-04-30T00:00:00Z'), beneficiaries, totalAmount: 5_000 },
    })
    await prisma.dividendPayment.create({
      data: { companyId: books.companyId, distributionId: distribution.id, beneficiaryId: 'b1', paidOn: new Date('2026-05-20T00:00:00Z'), regime: 'pfnl', incomeTaxRateBp: 1280, gross: 5_000, incomeTax: 640, csg: 460, crds: 25, solidarity: 375, net: 3_500, reference: 'DIV-2025-b1' },
    })
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('reads the acomptes of the 2572-SD from 444, leaving out the balance of 2025 paid in May', async () => {
    const { view } = await load.buildCorporateTax(books.companyId, { fiscalYearId: books.fiscalYearId }, { now: NOW })
    expect(view.balance).toMatchObject({ paidFrom: 'books', paidCents: k(4_500), acomptesBookedCents: k(4_500) })
    expect(view.balance?.form?.lines.find((l) => l.label === 'Acomptes versés')?.euros).toBe(4_500)
    expect(view.checks.some((c) => c.id === 'acomptes')).toBe(false)
  })

  it('gives each 2027 acompte its relevé 2571-SD: the first on 2025, regularised by the second', async () => {
    const { view } = await load.buildCorporateTax(books.companyId, { fiscalYearId: books.fiscalYearId }, { now: NOW })
    const items = view.acomptes!.items
    expect(items.map((i) => i.reference)).toEqual(['previous', 'current', 'current', 'current'])
    // 2025: 30 000 € x 3,75 % = 1 125 €
    expect(items[0].releve).toMatchObject({ reducedBaseCents: k(30_000), a04Cents: k(1_125), totalCents: k(1_125) })
    expect(items[1].releve?.a05Cents).toBe(items[1].releve!.a04Cents - k(1_125))
    expect(items.every((i) => i.releve !== null && i.releve.totalCents === i.payableCents)).toBe(true)
  })

  it('averages the sums left on 455 day by day and caps the interest at the limit rate of @kledg/law', async () => {
    const { view } = await load.buildCorporateTax(books.companyId, { fiscalYearId: books.fiscalYearId }, { now: NOW })
    // 10 000 € for 365 days, 20 000 € more for 184, 900 € on the last day
    const average = Math.round((k(10_000) * 365 + k(20_000) * 184 + k(900)) / 365)
    // 2026: 4,48 % (partnerInterestLimitRate), whatever rate was typed
    expect(view.partnerInterest).toMatchObject({ averageFrom: 'books', averageLoansCents: average, rateBp: 448, rateFrom: 'law' })
    expect(view.partnerInterest?.result?.interestAtLimitRateCents).toBe(Math.round((average * 448) / 10_000))
  })

  it('adds the sumptuary expense back on line 330 (divers à réintégrer of the 2033-B) and gives the amount the associés approve', async () => {
    const { view } = await load.buildCorporateTax(books.companyId, { fiscalYearId: books.fiscalYearId }, { now: NOW })
    expect(view.computation?.lines.find((l) => l.id === 'manual-yacht')).toMatchObject({ formLine: '330', amountCents: k(1_500) })
    expect(view.sumptuaryCents).toBe(k(1_500))
  })

  it('prefills the approval with the amount of art. 39, 4 and the dividends of the previous exercices', async () => {
    const result = await approval.getApproval(books.companyId, books.fiscalYearId, NOW, { annexe: false })
    expect(result.prefilled).toEqual({ priorDividends: true, nonDeductibleExpenses: true })
    expect(result.details.nonDeductibleExpensesCents).toBe(k(1_500))
    expect(result.details.priorDividends).toEqual([
      { year: 2025, amountCents: k(5_000), eligibleCents: k(5_000), byCategory: [] },
      { year: 2024, amountCents: 0, eligibleCents: null, byCategory: [] },
      { year: 2023, amountCents: 0, eligibleCents: null, byCategory: [] },
    ])
  })

  it('fills cadre G of the 2065 bis-SD with the dividends paid in 2026', async () => {
    const view = await liasse.getLiasse(books.companyId, books.fiscalYearId, null, NOW)
    const cover = view.forms.find((f) => f.id === '2065')!
    const byLabel = (label: string) => cellsOf(cover).find((x) => x.cell.label === label)?.cell
    expect(byLabel('Montant global brut des distributions')).toMatchObject({ source: 'record', value: { kind: 'amount', euros: 5_000 } })
    expect(byLabel('Prêts, avances ou acomptes consentis aux associés')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 0 } })
  })
})
