/**
 * Local taxes against PostgreSQL (session mocked, roles from member rows;
 * skipped without the server; also run with KLEDG_RLS=enforce). A SAS on
 * 5 October 2026 (clock faked), calendar years, 2026 in progress:
 * - sales 2 700 000 €, purchases 1 500 000 €: value added 1 200 000 €, CVAE
 *   2026 at 0,08 % (BOFiP example rate) = 960 €, then 1 200 € with an
 *   adjustment of 300 000 € (rents of crédit-bail, CGI art. 1586 sexies);
 * - CFE 2025 of 3 500 €, avis 2026 of 4 000 €: acompte of 1 750 € on
 *   15 June (CGI art. 1679 quinquies), balance 2 250 €, the charge on 63511;
 * - idempotent drafts 63511 / 512 and 63511 / 447, dated from the tracker;
 * - a company created in 2026: no CFE, the 1447-C-SD; 2030: no CVAE;
 *   2023: computed (no fiscal year here), 2013: not covered;
 * - the instalments of CVAE paid, from the bank payments naming the CVAE
 *   (63511 or 447), else from the deadlines, for the 1329-DEF;
 * - the boxes of the CVAE forms the books do not give (D0, G, H, M0 / J0)
 *   and the cotisation minimum of the commune, floor of the plafonnement;
 * - routes for every role, exports (rows of the CSV, text of the PDF), the
 *   database constraints.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('local_taxes')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { LocalTaxesView } from '../load-local-taxes.service'
import type { CfeEntryResult } from '../prepare-cfe-entry.service'
import type { CvaeEntryResult } from '../prepare-cvae-entry.service'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let routes: {
  view: Record<'GET' | 'PUT', Handler>
  exportFile: Record<'GET', Handler>
  entries: Record<'POST', Handler>
  cvaeEntries: Record<'POST', Handler>
  status: Record<'PUT', Handler>
}

const USERS = {
  owner: { id: 'u-lt-owner', email: 'owner@lt.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-lt-accountant', email: 'compta@lt.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-lt-viewer', email: 'viewer@lt.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-lt-outsider', email: 'other@lt.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-10-05T09:00:00Z')
const e = (euros: number) => Math.round(euros * 100)

let books: Books
let created: Books

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, companyId = books.companyId) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    { params: Promise.resolve({ id: companyId }) },
  )
}

const base = (companyId = books.companyId) => `/api/companies/${companyId}/local-taxes`

async function view(year?: number, who: Who = 'viewer', companyId = books.companyId): Promise<LocalTaxesView> {
  const response = await call(who, routes.view.GET, 'GET', `${base(companyId)}${year ? `?year=${year}` : ''}`, undefined, companyId)
  expect(response.status).toBe(200)
  return (await response.json()) as LocalTaxesView
}

/** The text of a PDF on one line, spaces of every kind as plain ones. */
async function pdfText(bytes: Buffer): Promise<string> {
  const lines = await pdfTextLines(new Uint8Array(bytes))
  return (lines ?? []).join(' ').replace(/\s+/g, ' ')
}

async function prepare(body: Record<string, unknown>, who: Who = 'accountant') {
  const response = await call(who, routes.entries.POST, 'POST', `${base()}/entries`, body)
  return { status: response.status, result: (await response.json()) as CfeEntryResult & { error?: string } }
}

describe.skipIf(!available)('local taxes (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('local_taxes')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      view: (await import('@/app/api/companies/[id]/local-taxes/route')) as unknown as typeof routes.view,
      exportFile: (await import('@/app/api/companies/[id]/local-taxes/export/route')) as unknown as typeof routes.exportFile,
      entries: (await import('@/app/api/companies/[id]/local-taxes/entries/route')) as unknown as typeof routes.entries,
      cvaeEntries: (await import('@/app/api/companies/[id]/local-taxes/cvae-entries/route')) as unknown as typeof routes.cvaeEntries,
      status: (await import('@/app/api/companies/[id]/declarations/status/route')) as unknown as typeof routes.status,
    }

    books = await seedBooks(prisma, svc, { siren: '980000101', slug: 'lt-a' })
    created = await seedBooks(prisma, svc, { siren: '980000102', slug: 'lt-new' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SAS', vatRegime: 'normal', corporateTaxRegime: 'simplified', foundationDate: new Date('2020-01-01T00:00:00Z') } })
    await prisma.company.update({ where: { id: created.companyId }, data: { legalType: 'SAS', vatRegime: 'normal', corporateTaxRegime: 'simplified', foundationDate: new Date('2026-02-01T00:00:00Z') } })
    for (const [who, role] of [['owner', 'companyAdmin'], ['accountant', 'accountant'], ['viewer', 'viewer']] as const) {
      await seedMembership(prisma, USERS[who].id, books.companyId, role)
    }
    await seedMembership(prisma, USERS.owner.id, created.companyId, 'companyAdmin')
    await seedMembership(prisma, USERS.outsider.id, created.companyId, 'companyAdmin')

    // 2026 so far: sales 2 700 000 €, purchases 1 500 000 €
    const accounts = books.accounts
    const sale = await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.VE,
      date: '2026-03-31',
      description: 'Ventes du trimestre',
      status: 'validated',
      lines: [
        { accountId: accounts['512000'], debit: '2700000.00', credit: '0' },
        { accountId: accounts['706000'], debit: '0', credit: '2700000.00' },
      ],
    })
    expect(sale.id).toBeTruthy()
    await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.AC,
      date: '2026-04-30',
      description: 'Achats',
      status: 'validated',
      lines: [
        { accountId: accounts['6064'], debit: '1500000.00', credit: '0' },
        { accountId: accounts['512000'], debit: '0', credit: '1500000.00' },
      ],
    })
    // The CFE of 2025, from its avis
    await prisma.localTaxYear.create({ data: { companyId: books.companyId, year: 2025, cfeTotal: 3_500 } })
  }, 120_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('computes the CVAE of 2026 from the books at the rate of the year, as an estimate while the year runs', async () => {
    const v = await view(2026)
    expect(v.cvae).toMatchObject({ status: 'in-force', maxRate: '0,28 %', turnoverAnnualCents: e(2_700_000) })
    expect(v.cvae.period?.estimate).toBe(true)
    expect(v.cvae.books).toMatchObject({ turnoverCents: e(2_700_000), sigValueAddedCents: e(1_200_000), valueAddedCents: e(1_200_000) })
    expect(v.cvae.computation).toMatchObject({ declarationRequired: true, taxable: true, rateLabel: '0,08 %', cvaeCents: e(960), totalCents: e(960), additionalTaxCents: e(89), additionalTaxRateLabel: '9,23 %', totalWithAdditionalTaxCents: e(1_049) }) // 960 x 9,23 % = 88,61 €
    // The 1330 follows the setting (a single establishment files the CVAE frame of its liasse instead): the page says so.
    // The 1329-DEF comes from the books: 2 700 000 € already exceed the threshold, the CVAE is due, the calendar shows it
    expect(v.cvae.hints.join(' ')).toMatch(/1330-CVAE/)
    expect(v.cvae.hints.join(' ')).not.toMatch(/1329-DEF/)
    expect(v.deadlines.map((d) => d.id)).toContain('cvae-solde:2026')
    expect(v.deadlines.map((d) => d.id)).not.toContain('cvae-acompte:2026:1')
    // The liquidation: no instalment, the whole of it to pay with the 1329-DEF (line 27)
    expect(v.cvae.computation?.settlement).toMatchObject({ instalmentsPaidCents: 0, toPayCents: e(1_049), refundCents: 0, fromForm: false })
    // CVAE of 2025: no turnover in the closed year, no acompte in 2026
    expect(v.cvae.acomptes).toEqual({ due: false, eachCents: null, additionalTaxCents: null, totalCents: null, dispensed: false, dispenseNotChecked: false, complementaryCents: null, complementaryDueOn: null, form1329Ac: null, second: null })
    expect(v.cvae.boxes).toEqual({ additionalTaxExempt: false, noValueAddedCap: false, exemptionsCents: null, reductionCents: null, acompteExemptionsCents: null, acompteReductionCents: null })
    expect(v.sources.some((s) => /2025-127/.test(s.label))).toBe(true)
  })

  it('reads the CFE from the avis, its acompte from the CFE of 2025 (3 000 € or more) and plans the charge', async () => {
    let v = await view(2026)
    expect(v.cfe).toMatchObject({ situation: 'normal', avis: null, previous: { year: 2025, totalCents: e(3_500) } })
    expect(v.cfe.schedule).toEqual({ acompteCents: e(1_750), acompteFrom: 'previous-year', balanceCents: null })
    expect(v.cfe.expected).toMatchObject({ cents: e(3_500), source: 'previous-year', account: { code: '63511' } })
    expect(v.deadlines.map((d) => d.id)).toEqual(expect.arrayContaining(['cfe-acompte:2026', 'cfe:2026']))
    expect(v.deadlines.find((d) => d.id === 'cfe-acompte:2026')?.status.status).toBe('overdue')

    expect((await call('viewer', routes.view.PUT, 'PUT', base(), { year: 2026, cfe: { totalCents: e(4_000) } })).status).toBe(403)
    const saved = await call('accountant', routes.view.PUT, 'PUT', base(), { year: 2026, cfe: { totalCents: e(4_000), noticeOn: '2026-09-20' }, cvaeAdjustments: [{ id: 'cb', label: 'Loyers de crédit-bail', amountCents: e(300_000) }] })
    expect(saved.status).toBe(200)
    v = await view(2026)
    expect(v.cfe.avis).toMatchObject({ totalCents: e(4_000), acompteCents: null, noticeOn: '2026-09-20' })
    expect(v.cfe.schedule).toEqual({ acompteCents: e(1_750), acompteFrom: 'previous-year', balanceCents: e(2_250) })
    expect(v.cfe.expected.months).toEqual([
      { month: '2026-06', cents: e(1_750) },
      { month: '2026-12', cents: e(2_250) },
    ])
    expect(v.cvae.computation).toMatchObject({ valueAdded: { cents: e(1_500_000) }, cvaeCents: e(1_200) })
    // Plafonnement: 1,531 % of 1 500 000 € = 22 965 €, above the CET
    expect(v.plafonnement).toEqual({ rate: 1531, ceilingCents: e(22_965), excessCents: 0, minimumCfeCents: null })
  })

  it('refuses inconsistent avis with French messages', async () => {
    const put = (body: unknown) => call('owner', routes.view.PUT, 'PUT', base(), body)
    const tooHigh = await put({ year: 2026, cfe: { totalCents: e(1_000), acompteCents: e(2_000) } })
    expect(tooHigh.status).toBe(400)
    expect(((await tooHigh.json()) as { error: string }).error).toMatch(/acompte ne peut pas dépasser/)
    expect((await put({ year: 2026, cfe: { totalCents: -5 } })).status).toBe(400)
    expect((await put({ year: 1990, cfe: { totalCents: 5 } })).status).toBe(400)
    expect((await put({ year: 2026, cfe: { totalCents: 5, noticeOn: '2027-01-01' } })).status).toBe(400)
  })

  it('prepares the CFE payments as idempotent drafts, dated from the tracker', async () => {
    let { status, result } = await prepare({ year: 2026, kind: 'acompte' })
    expect(status).toBe(201)
    expect(result).toMatchObject({ status: 'created', reference: 'CFE-2026-AC' })
    expect(result.lines).toEqual([
      { code: '63511', label: 'Contribution économique territoriale', debitCents: e(1_750), creditCents: 0 },
      { code: '512000', label: 'Banques', debitCents: 0, creditCents: e(1_750) },
    ])
    const entry = await prisma.accountingEntry.findFirstOrThrow({ where: { companyId: books.companyId, reference: 'CFE-2026-AC' }, select: { status: true, date: true } })
    expect(entry.status).toBe('draft')
    expect(entry.date.toISOString().slice(0, 10)).toBe('2026-06-15')
    ;({ status, result } = await prepare({ year: 2026, kind: 'acompte' }))
    expect([status, result.status]).toEqual([200, 'unchanged'])

    // Paid on 12 June according to the tracker: the draft moves to that day
    expect((await call('accountant', routes.status.PUT, 'PUT', `/api/companies/${books.companyId}/declarations/status`, { deadlineId: 'cfe-acompte:2026', paidOn: '2026-06-12' })).status).toBe(200)
    ;({ status, result } = await prepare({ year: 2026, kind: 'acompte' }))
    expect([status, result.status]).toEqual([201, 'replaced'])
    expect(await prisma.accountingEntry.count({ where: { companyId: books.companyId, reference: 'CFE-2026-AC' } })).toBe(1)

    // The balance as a charge to pay: 63511 / 447
    ;({ status, result } = await prepare({ year: 2026, kind: 'solde', counterpart: 'payable' }))
    expect(status).toBe(201)
    expect(result.lines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['63511', e(2_250), 0],
      ['447', 0, e(2_250)],
    ])
    expect((await prepare({ year: 2026, kind: 'solde' }, 'viewer')).status).toBe(403)
    const v = await view(2026)
    expect(v.cfe.drafts.acompte).toMatchObject({ reference: 'CFE-2026-AC', status: 'draft' })
    expect(v.cfe.drafts.solde).toMatchObject({ reference: 'CFE-2026-SOLDE', status: 'draft' })

    // No avis for 2027: no balance to prepare
    const missing = await prepare({ year: 2027, kind: 'solde' })
    expect(missing.status).toBe(409)
    expect(missing.result.error).toMatch(/avis d’imposition de la CFE 2027/)
  })

  it('has no CFE the year of creation and asks for the 1447-C-SD', async () => {
    const v = await view(2026, 'owner', created.companyId)
    expect(v.cfe.situation).toBe('creation-year')
    expect(v.cfe.expected).toMatchObject({ cents: 0, source: 'creation-year' })
    expect(v.deadlines.find((d) => d.id === 'cfe-1447c:2026')).toMatchObject({ date: '2026-12-31', status: { status: 'todo', kind: 'file' } })
    expect(v.deadlines.find((d) => d.id === 'cfe:2026')).toBeUndefined()
    const response = await call('owner', routes.entries.POST, 'POST', `${base(created.companyId)}/entries`, { year: 2026, kind: 'solde' }, created.companyId)
    expect(response.status).toBe(200)
    expect(((await response.json()) as CfeEntryResult).status).toBe('nothing')
  })

  it('says the CVAE is abolished from 2030 and does not compute years before 2014', async () => {
    const abolished = await view(2030)
    expect(abolished.cvae).toMatchObject({ status: 'abolished', computation: null, maxRate: null })
    expect(abolished.cvae.hints.join(' ')).toMatch(/supprimée à partir de 2030/)
    expect(abolished.plafonnement).toBeNull()
    expect((await view(2023)).cvae).toMatchObject({ status: 'in-force', maxRate: '0,375 %', computation: null })
    expect((await view(2013)).cvae).toMatchObject({ status: 'not-covered', computation: null })
  })

  it('ranks the turnover of N-2 in the table of the cotisation minimum (CGI art. 1647 D, I, 1)', async () => {
    // No books for 2024: nothing to say for the CFE of 2026
    expect((await view(2026)).cfe.minimum).toEqual({ referenceYear: 2024, turnoverCents: null, turnoverTwelveMonthsCents: null, exempt: null, band: null, baseFloorCents: null, baseCeilingCents: null, cotisationCents: null })
    // CFE of 2028: the 2 700 000 € of 2026, last band, base between 250 € and 7 769 € (latest table published)
    expect((await view(2028)).cfe.minimum).toEqual({ referenceYear: 2026, turnoverCents: e(2_700_000), turnoverTwelveMonthsCents: e(2_700_000), exempt: false, band: 6, baseFloorCents: e(250), baseCeilingCents: e(7_769), cotisationCents: null })
  })

  it('reads for every member, 404 outside the company, 401 without a session', async () => {
    expect((await call('outsider', routes.view.GET, 'GET', base())).status).toBe(404)
    expect((await call('anonymous', routes.view.GET, 'GET', base())).status).toBe(401)
    expect((await call('viewer', routes.view.GET, 'GET', `${base()}?year=abc`)).status).toBe(400)
  })

  it('exports the year as CSV and PDF (reports:export)', async () => {
    const csv = await call('accountant', routes.exportFile.GET, 'GET', `${base()}/export?year=2026&format=csv`)
    expect(csv.status).toBe(200)
    expect(csv.headers.get('content-disposition')).toContain('Impots_locaux_2026_lt_a.csv')
    const bytes = Buffer.from(await csv.arrayBuffer())
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = bytes.toString('utf8')
    expect(text).toContain('Taux effectif;0,08 %')
    expect(text).toContain('Ajustement : Loyers de crédit-bail;300000,00')
    expect(text).toContain('Acompte du 15 juin;1750,00')
    // CVAE 1 200 €; taxe additionnelle 1 200 x 9,23 % = 110,76 €, 111 €; total of the 1329-DEF 1 311 €
    expect(text).toMatch(/CVAE brute;1200,00/)
    expect(text).toMatch(/\nCVAE;1200,00/)
    expect(text).toMatch(/Taxe additionnelle \(CGI, art\. 1600, III\), 9,23\s% de la CVAE;111,00;Sauf exonération/)
    expect(text).toMatch(/Total avec la taxe additionnelle;1311,00/)
    expect(text).toMatch(/Plafonnement en fonction de la valeur ajoutée, estimation;0,00;Sans le plancher de la cotisation minimum/)
    const pdf = await call('owner', routes.exportFile.GET, 'GET', `${base()}/export?year=2026&format=pdf`)
    expect(pdf.status).toBe(200)
    const pdfBytes = Buffer.from(await pdf.arrayBuffer())
    expect(pdfBytes.subarray(0, 4).toString()).toBe('%PDF')
    const printed = await pdfText(pdfBytes)
    expect(printed).toMatch(/CVAE brute 1 200,00/)
    expect(printed).toMatch(/Taxe additionnelle, 9,23 % de la CVAE \(CGI, art\. 1600, III\), sauf exonération 111,00/)
    expect(printed).toMatch(/Total avec la taxe additionnelle 1 311,00/)
    expect(printed).toMatch(/Plafonnement en fonction de la valeur ajoutée \(estimation, sans le plancher de la cotisation minimum\) 0,00/)
    expect((await call('viewer', routes.exportFile.GET, 'GET', `${base()}/export?format=csv`)).status).toBe(403)
  })

  it('takes the cotisation minimum of the commune as the floor of the plafonnement (CGI art. 1647 B sexies, IV)', async () => {
    const put = (who: Who, body: unknown) => call(who, routes.view.PUT, 'PUT', base(), body)
    expect((await put('viewer', { year: 2026, cfeMinimumCents: e(3_900) })).status).toBe(403)
    expect((await put('accountant', { year: 2026, cfeMinimumCents: -1 })).status).toBe(400)
    // Value added 200 000 €: ceiling 1,531 % = 3 062 €; CET 4 000 + 160 = 4 160 €, excess 1 098 €
    expect((await put('accountant', { year: 2026, cvaeAdjustments: [{ id: 'rp', label: 'Régime particulier', amountCents: e(-1_000_000) }] })).status).toBe(200)
    let v = await view(2026)
    expect(v.cvae.computation).toMatchObject({ valueAdded: { cents: e(200_000) }, cvaeCents: e(160) })
    expect(v.plafonnement).toEqual({ rate: 1531, ceilingCents: e(3_062), excessCents: e(1_098), minimumCfeCents: null })
    // A cotisation minimum of 3 900 €: the dégrèvement stops at 4 160 - 3 900 = 260 €
    expect((await put('accountant', { year: 2026, cfeMinimumCents: e(3_900) })).status).toBe(200)
    v = await view(2026)
    expect(v.cfe.minimum.cotisationCents).toBe(e(3_900))
    expect(v.plafonnement).toEqual({ rate: 1531, ceilingCents: e(3_062), excessCents: e(260), minimumCfeCents: e(3_900) })
    // The avis is untouched by a save of the minimum alone
    expect(v.cfe.avis).toMatchObject({ totalCents: e(4_000), noticeOn: '2026-09-20' })
    // A row holding the minimum alone stays; emptied, it goes
    expect((await put('accountant', { year: 2028, cfeMinimumCents: 0 })).status).toBe(200)
    expect(await prisma.localTaxYear.count({ where: { companyId: books.companyId, year: 2028 } })).toBe(1)
    expect((await view(2028)).cfe.minimum.cotisationCents).toBe(0)
    expect((await put('accountant', { year: 2028, cfeMinimumCents: null })).status).toBe(200)
    expect(await prisma.localTaxYear.count({ where: { companyId: books.companyId, year: 2028 } })).toBe(0)
  })

  it('reads boxes D0, G, H and M0 / J0 of the CVAE forms from what the user entered', async () => {
    const put = (who: Who, body: unknown) => call(who, routes.view.PUT, 'PUT', base(), body)
    expect((await put('viewer', { year: 2026, cvaeBoxes: { additionalTaxExempt: true } })).status).toBe(403)
    expect((await put('accountant', { year: 2026, cvaeBoxes: { exemptionsCents: -100 } })).status).toBe(400)
    expect((await put('accountant', { year: 2026, cvaeBoxes: { additionalTaxExempt: 'oui' } })).status).toBe(400)
    // Without boxes: CVAE 160 €, taxe additionnelle 160 x 9,23 % = 14,77 €, 15 €
    expect((await view(2026)).cvae.computation).toMatchObject({ cvaeCents: e(160), additionalTaxCents: e(15), additionalTaxExempt: false })
    // G 50 € and H 10,40 € (10 €): I1 = 160 - 50 - 10 = 100 €; exempt from the taxe additionnelle
    expect((await put('accountant', { year: 2026, cvaeBoxes: { additionalTaxExempt: true, exemptionsCents: e(50), reductionCents: e(10.4), acompteExemptionsCents: e(20) } })).status).toBe(200)
    let v = await view(2026)
    expect(v.cvae.boxes).toEqual({ additionalTaxExempt: true, noValueAddedCap: false, exemptionsCents: e(50), reductionCents: e(10.4), acompteExemptionsCents: e(20), acompteReductionCents: null })
    expect(v.cvae.computation).toMatchObject({ exemptionsCents: e(50), reductionCents: e(10), cvaeCents: e(100), additionalTaxCents: 0, additionalTaxExempt: true, totalWithAdditionalTaxCents: e(100) })
    // The CVAE of the plafonnement is the one after the reductions (II of the article): CET 4 100 €, floor 3 900 €
    expect(v.plafonnement?.excessCents).toBe(e(200))
    // Only the keys sent change; D0 lifts the cap of the value added
    expect((await put('accountant', { year: 2026, cvaeBoxes: { noValueAddedCap: true } })).status).toBe(200)
    v = await view(2026)
    expect(v.cvae.boxes).toMatchObject({ additionalTaxExempt: true, noValueAddedCap: true, exemptionsCents: e(50) })
    expect(v.cvae.computation?.valueAdded).toMatchObject({ capCents: 0, capped: false, cents: e(200_000) })

    const csv = Buffer.from(await (await call('accountant', routes.exportFile.GET, 'GET', `${base()}/export?year=2026&format=csv`)).arrayBuffer()).toString('utf8')
    expect(csv).toMatch(/Cotisation minimum de la commune;3900,00/)
    expect(csv).toMatch(/Valeur ajoutée retenue;200000,00;Sans plafonnement \(case D0\)/)
    expect(csv).toMatch(/Exonérations \(case G\);50,00/)
    expect(csv).toMatch(/Réduction supplémentaire \(case H\);10,00/)
    expect(csv).toMatch(/\nCVAE;100,00/)
    expect(csv).toMatch(/9,23\s% de la CVAE;0,00;Exonérée \(case J0\)/)
    expect(csv).toMatch(/Total avec la taxe additionnelle;100,00/)
    expect(csv).toMatch(/estimation;200,00;Sans ramener la contribution sous la cotisation minimum de la commune/)
    const printed = await pdfText(Buffer.from(await (await call('owner', routes.exportFile.GET, 'GET', `${base()}/export?year=2026&format=pdf`)).arrayBuffer()))
    expect(printed).toMatch(/Cotisation minimum de la commune 3 900,00/)
    expect(printed).toMatch(/Exonérations \(case G\) 50,00/)
    expect(printed).toMatch(/Réduction supplémentaire \(case H\) 10,00/)
    expect(printed).toMatch(/exonérée \(case J0\) 0,00/)
    expect(printed).toMatch(/Plafonnement en fonction de la valeur ajoutée \(estimation\) 200,00/)

    // Boxes cleared: back to the CVAE of the books; a zero amount is no amount
    expect((await put('accountant', { year: 2026, cvaeBoxes: { additionalTaxExempt: false, noValueAddedCap: false, exemptionsCents: 0, reductionCents: null, acompteExemptionsCents: null } })).status).toBe(200)
    v = await view(2026)
    expect(v.cvae.boxes).toEqual({ additionalTaxExempt: false, noValueAddedCap: false, exemptionsCents: null, reductionCents: null, acompteExemptionsCents: null, acompteReductionCents: null })
    expect(v.cvae.computation).toMatchObject({ cvaeCents: e(160), additionalTaxCents: e(15) })
    // A row holding a box alone stays; emptied, it goes
    expect((await put('accountant', { year: 2029, cvaeBoxes: { additionalTaxExempt: true } })).status).toBe(200)
    expect(await prisma.localTaxYear.count({ where: { companyId: books.companyId, year: 2029 } })).toBe(1)
    expect((await put('accountant', { year: 2029, cvaeBoxes: { additionalTaxExempt: false } })).status).toBe(200)
    expect(await prisma.localTaxYear.count({ where: { companyId: books.companyId, year: 2029 } })).toBe(0)
  })

  it('reads the instalments of CVAE paid from the bank payments that name the CVAE, else from the deadlines (1329-DEF I2, J2, L2)', async () => {
    const paid = await seedBooks(prisma, svc, { siren: '980000103', slug: 'lt-paid' })
    await seedMembership(prisma, USERS.viewer.id, paid.companyId, 'viewer')
    const account = async (code: string, label: string) => (await prisma.account.create({ data: { companyId: paid.companyId, fiscalYearId: paid.fiscalYearId, code, label } })).id
    const cet = await account('635110', 'Contribution économique territoriale')
    const other = await account('447000', 'Autres impôts, taxes et versements assimilés')
    const entry = (date: string, description: string, debitId: string, creditId: string, amount: string) =>
      svc.createEntry({ companyId: paid.companyId, journalId: paid.journals.BQ, date, description, status: 'validated', lines: [{ accountId: debitId, debit: amount, credit: '0' }, { accountId: creditId, debit: '0', credit: amount }] })
    // Paid: the relevé of June on 63511, the one of September settling 447
    await entry('2026-06-15', 'Acompte CVAE juin (1329-AC)', cet, paid.accounts['512000'], '1000.00')
    await entry('2026-09-15', 'Prélèvement DGFIP CVAE', other, paid.accounts['512000'], '1000.00')
    // Not instalments: the CFE on the same account, the charge set against 447, the liquidation of 2025
    await entry('2026-12-15', 'CFE solde 2026', cet, paid.accounts['512000'], '500.00')
    await entry('2026-12-31', 'CVAE 2026 à payer', cet, other, '2500.00')
    await entry('2026-06-02', 'CVAE solde 1329-DEF 2025', other, paid.accounts['512000'], '300.00')
    const { cvaeInstalmentsPaidOf } = await import('../load-local-taxes.service')
    expect(await cvaeInstalmentsPaidOf(paid.companyId, 2026)).toEqual({ totalCents: e(2_000), from: 'books' })
    const v = await view(2026, 'viewer', paid.companyId)
    // No relevé computed (no CVAE in 2025): all on the CVAE
    expect(v.cvae.instalmentsPaid).toEqual({ totalCents: e(2_000), from: 'books', cvaeCents: e(2_000), additionalTaxCents: 0, complementaryCents: 0 })
    // Nothing booked for 2025: the amounts recorded as paid on the deadlines of the instalments
    await prisma.declarationStatus.createMany({
      data: [
        { companyId: paid.companyId, deadlineId: 'cvae-acompte:2025:1', paidOn: new Date('2025-06-16T00:00:00Z'), amount: 750 },
        { companyId: paid.companyId, deadlineId: 'cvae-acompte:2025:2', filedOn: new Date('2025-09-15T00:00:00Z'), amount: 750 },
      ],
    })
    expect(await cvaeInstalmentsPaidOf(paid.companyId, 2025)).toEqual({ totalCents: e(750), from: 'deadlines' })
    expect(await cvaeInstalmentsPaidOf(paid.companyId, 2024)).toBeNull()
  })

  it('prepares the liquidation of the CVAE as a draft, in the fiscal year of its deadline (1329-DEF, line 27)', async () => {
    const liable = await seedBooks(prisma, svc, { siren: '980000111', slug: 'lt-cvae-def' })
    await seedMembership(prisma, USERS.accountant.id, liable.companyId, 'accountant')
    await seedMembership(prisma, USERS.viewer.id, liable.companyId, 'viewer')
    const sale = (date: string, amount: string, debit: string, credit: string, journal: string) =>
      svc.createEntry({ companyId: liable.companyId, journalId: liable.journals[journal], date, description: 'Mouvement', status: 'validated', lines: [{ accountId: liable.accounts[debit], debit: amount, credit: '0' }, { accountId: liable.accounts[credit], debit: '0', credit: amount }] })
    await sale('2026-03-31', '2700000.00', '512000', '706000', 'VE')
    await sale('2026-04-30', '1500000.00', '6064', '512000', 'AC')
    const post = (who: Who, body: unknown) => call(who, routes.cvaeEntries.POST, 'POST', `${base(liable.companyId)}/cvae-entries`, body, liable.companyId)
    // The CVAE of 2025 was nil: no instalment in 2026
    let response = await post('accountant', { year: 2026, kind: 'acompte-1' })
    expect(response.status).toBe(200)
    expect(((await response.json()) as CvaeEntryResult).status).toBe('nothing')
    // The 1329-DEF of 2026 is due in May 2027: no fiscal year holds that day yet
    response = await post('accountant', { year: 2026, kind: 'liquidation' })
    expect(response.status).toBe(404)
    expect(((await response.json()) as { error: string }).error).toMatch(/Aucun exercice ne contient le \d\d\/05\/2027/)
    await prisma.fiscalYear.create({ data: { companyId: liable.companyId, year: 2027, startDate: new Date('2027-01-01T00:00:00Z'), endDate: new Date('2027-12-31T00:00:00Z') } })
    expect((await post('viewer', { year: 2026, kind: 'liquidation' })).status).toBe(403)
    response = await post('accountant', { year: 2026, kind: 'liquidation' })
    expect(response.status).toBe(201)
    const result = (await response.json()) as CvaeEntryResult
    // 960 € of CVAE to 63511 and 89 € of taxe additionnelle to 63513, paid through the bank
    expect(result).toMatchObject({ status: 'created', reference: 'CVAE-2026-DEF' })
    expect(result.lines.map((l) => [l.code.slice(0, 5), l.debitCents, l.creditCents])).toEqual([
      ['63511', e(960), 0],
      ['63513', e(89), 0],
      ['512', 0, e(1_049)],
    ])
    const entry = await prisma.accountingEntry.findFirstOrThrow({ where: { companyId: liable.companyId, reference: 'CVAE-2026-DEF' }, select: { status: true, date: true, journal: { select: { code: true } } } })
    expect(entry.status).toBe('draft')
    expect(entry.journal.code).toBe('BQ')
    expect(entry.date.toISOString().slice(0, 7)).toBe('2027-05')
    // Idempotent
    const again = (await (await post('accountant', { year: 2026, kind: 'liquidation' })).json()) as CvaeEntryResult
    expect(again.status).toBe('unchanged')
    const { writeAuditLog } = await import('@/lib/audit')
    expect(vi.mocked(writeAuditLog).mock.calls.filter(([, , meta]) => (meta as { action?: string; companyId?: string })?.action === 'PREPARE_CVAE_ENTRY' && (meta as { companyId?: string }).companyId === liable.companyId)).toHaveLength(1)
    expect((await post('accountant', { year: 2026, kind: 'solde' })).status).toBe(400)
  })

  it('refuses rows the database forbids, whatever the code path', async () => {
    const companyId = books.companyId
    await expect(prisma.localTaxYear.create({ data: { companyId, year: 2031, cfeTotal: 100, cfeAcompte: 200 } })).rejects.toThrow()
    await expect(prisma.localTaxYear.create({ data: { companyId, year: 2031, cfeAcompte: 200 } })).rejects.toThrow()
    await expect(prisma.localTaxYear.create({ data: { companyId, year: 2031, cfeTotal: -1 } })).rejects.toThrow()
    await expect(prisma.localTaxYear.create({ data: { companyId, year: 1999, cfeTotal: 1 } })).rejects.toThrow()
    await expect(prisma.localTaxYear.create({ data: { companyId, year: 2025, cfeTotal: 1 } })).rejects.toThrow()
    await expect(prisma.localTaxYear.create({ data: { companyId, year: 2031, cfeMinimum: -1 } })).rejects.toThrow()
    await expect(prisma.localTaxYear.create({ data: { companyId, year: 2031, cvaeExemptions: -1 } })).rejects.toThrow()
    await expect(prisma.localTaxYear.create({ data: { companyId, year: 2031, cvaeAcompteReduction: -0.01 } })).rejects.toThrow()
  })
})
