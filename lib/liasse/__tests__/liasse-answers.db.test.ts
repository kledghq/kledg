/**
 * Liasse fiscale against PostgreSQL, what the user types and what the
 * worksheet of the impôt sur les sociétés carries (GAPS 80, 85, 104, 105):
 * - GET /api/reports/liasse, régime simplifié: the deficits carried back and
 *   transferred to the company, typed on the worksheet, reach 2033-D (982
 *   bis, 860, 984, 870), and the turnover of the two years before raises
 *   the warning of the régime simplifié, worded by the main activity typed
 *   with the regime (CGI art. 302 septies A bis, III);
 * - GET and PUT /api/reports/liasse/answers: reports:read to read,
 *   closing:execute to save, each grid given replacing the saved one and
 *   the others kept, the rows and columns of the forms only, 404 for a
 *   fiscal year of another company; the annexe answers on the same row are
 *   left alone;
 * - the answers reach the régime réel normal tables (2055 cadre B by line
 *   with its check, 2054 bis, 2059-B, 2059-D) and the fixed assets page
 *   (2054 column 4, 2059-A lines 13 to 20).
 *
 * Runs under KLEDG_RLS=enforce too (the whole suite does in CI).
 * Skipped when the test database server is unreachable.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import * as Cibs_l162_6 from '@kledg/law/Cibs_l162_6'
import { cents, date, integer, money } from '@kledg/law/valeurs'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('liasse_answers')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => state.user,
}))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import type { LiasseView } from '../build-liasse'
import { cellByBox, eurosOf, type LiasseForm } from '../cells'
import type { FixedAssetReport } from '@/lib/annexe/fixed-asset-report'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
const route = {} as Record<string, Record<string, Handler>>

const USERS = {
  owner: { id: 'u-owner', email: 'owner@test.local', name: 'Gérante', role: 'user' },
  viewer: { id: 'u-viewer', email: 'viewer@test.local', name: 'Associé', role: 'user' },
  outsider: { id: 'u-outsider', email: 'b@test.local', name: 'Autre société', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const ids = {} as Record<string, string>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: 'http://localhost' } } : {}),
    }),
    { params: Promise.resolve({}) },
  )
}

async function seed() {
  for (const user of Object.values(USERS)) {
    await prisma.user.create({ data: { id: user.id, email: user.email, name: user.name, role: user.role } })
  }
  const company = await prisma.company.create({
    data: { name: 'Forge Nova', slug: 'forge-nova', siren: '333333333', legalType: 'SAS', corporateTaxRegime: 'simplified', vatRegime: 'normal', foundationDate: day('2024-01-01'), shareCapital: 10000, totalShares: 1000, shareNominalValue: 10 },
  })
  const other = await prisma.company.create({ data: { name: 'Bureau Beta', slug: 'bureau-beta', siren: '222222222', legalType: 'SAS', corporateTaxRegime: 'normal' } })
  await prisma.organization.create({ data: { id: 'org-a', name: 'A', slug: 'org-a', createdAt: new Date(), companyId: company.id } })
  await prisma.organization.create({ data: { id: 'org-b', name: 'B', slug: 'org-b', createdAt: new Date(), companyId: other.id } })
  for (const [userId, organizationId, role] of [
    ['u-owner', 'org-a', 'companyAdmin'],
    ['u-viewer', 'org-a', 'viewer'],
    ['u-outsider', 'org-b', 'companyAdmin'],
  ] as const) {
    await prisma.member.create({ data: { id: `m-${userId}`, userId, organizationId, role, createdAt: new Date() } })
  }
  // The regime with no main activity typed yet
  const regime = await prisma.taxRegimeHistory.create({ data: { companyId: company.id, regimeType: 'corporateTax', regime: 'simplified', startDate: day('2024-01-01') } })

  const od = await prisma.journal.create({ data: { companyId: company.id, code: 'OD', label: 'Opérations diverses' } })
  let n = 0
  const year = async (y: number, lines: Array<[string, string, number, number]>) => {
    const fy = await prisma.fiscalYear.create({ data: { companyId: company.id, year: y, startDate: day(`${y}-01-01`), endDate: day(`${y}-12-31`) } })
    const accounts: Record<string, string> = {}
    for (const [code, label] of lines.map(([c]) => [c, `Compte ${c}`])) {
      accounts[code] ??= (await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code, label } })).id
    }
    n++
    const e = await prisma.accountingEntry.create({ data: { companyId: company.id, fiscalYearId: fy.id, journalId: od.id, entryNumber: String(n), date: day(`${y}-06-30`), description: `Écriture ${n}`, status: 'draft' } })
    await prisma.entryLine.createMany({
      data: lines.map(([code, , debit, credit]) => ({ accountingEntryId: e.id, accountId: accounts[code], accountFiscalYearId: fy.id, accountingEntryNumber: String(n), debit, credit })),
    })
    await prisma.accountingEntry.update({ where: { id: e.id }, data: { status: 'validated' } })
    return fy
  }
  // 2024 and 2025: 300 000 € of services each, between the two ceilings of 2026 (945 000 € and 286 000 €)
  await year(2024, [['411000', '', 300_000, 0], ['706000', '', 0, 300_000]])
  const fy2025 = await year(2025, [['411000', '', 300_000, 0], ['706000', '', 0, 300_000]])
  // 2026: a loss of 50 000 €
  const fy = await year(2026, [['606000', '', 50_000, 0], ['512000', '', 0, 50_000]])
  const otherFy = await prisma.fiscalYear.create({ data: { companyId: other.id, year: 2026, startDate: day('2026-01-01'), endDate: day('2026-12-31') } })

  // 2025 filed with a profit of 100 000 €; 2026: 1 000 € of deficits at the opening, 20 000 € carried back, 5 000 € transferred
  await prisma.corporateTaxReturn.create({
    data: { companyId: company.id, fiscalYearId: fy2025.id, filedOn: day('2026-05-05'), resultBeforeDeficits: 100_000, deficitsImputed: 0, corporateTax: 25_000, reducedRate: false },
  })
  await prisma.corporateTaxReturn.create({
    data: {
      companyId: company.id,
      fiscalYearId: fy.id,
      deficitsOpening: 1_000,
      manualLines: [
        { id: 'cb', kind: 'carry-back', label: 'Report en arrière sur 2025', amountCents: 2_000_000 },
        { id: 'tr', kind: 'transferred-deficits', label: 'Fusion Atelier', amountCents: 500_000 },
      ],
    },
  })
  Object.assign(ids, { company: company.id, fy: fy.id, otherFy: otherFy.id, regime: regime.id })
}

describe.skipIf(!available)('liasse fiscale: worksheet and typed answers', () => {
  beforeAll(async () => {
    await prepareTestDatabase('liasse_answers')
    ;({ prisma } = await import('@/lib/prisma'))
    route.liasse = (await import('@/app/api/reports/liasse/route')) as never
    route.answers = (await import('@/app/api/reports/liasse/answers/route')) as never
    route.movements = (await import('@/app/api/reports/fixed-asset-movements/route')) as never
    await seed()
  }, 60_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const q = () => new URLSearchParams({ companyId: ids.company, fiscalYearId: ids.fy }).toString()
  const liasse = async () => {
    const response = await call('viewer', route.liasse.GET, 'GET', `/api/reports/liasse?${q()}`)
    expect(response.status).toBe(200)
    return (await response.json()) as LiasseView
  }
  const form = (view: LiasseView, id: string) => view.forms.find((f) => f.id === id) as LiasseForm
  const euros = (view: LiasseView, formId: string, box: string) => eurosOf(cellByBox(form(view, formId), box))
  const put = (who: Who, answers: unknown, fiscalYearId = ids.fy) => call(who, route.answers.PUT, 'PUT', '/api/reports/liasse/answers', { companyId: ids.company, fiscalYearId, answers })

  it('2033-D takes the deficits carried back and transferred from the worksheet (GAPS 85)', async () => {
    const view = await liasse()
    expect(view.regime).toBe('simplified')
    const d = form(view, '2033-D')
    // 982 opening, 982 bis transferred, 983 imputed (a loss: none), 984 = 982 + 982 bis - 983
    expect([euros(view, '2033-D', '982'), euros(view, '2033-D', '982 bis'), euros(view, '2033-D', '983'), euros(view, '2033-D', '984')]).toEqual([1_000, 5_000, 0, 6_000])
    expect(cellByBox(d, '982 bis')?.source).toBe('worksheet')
    // 860: the loss of 50 000 € less the 20 000 € carried back to 2025; 870 = 984 + 860
    expect([euros(view, '2033-D', '860'), euros(view, '2033-D', '870')]).toEqual([30_000, 36_000])
    expect(cellByBox(d, '860')?.note).toContain('diminué de la part reportée en arrière')
  })

  it('warns that the régime simplifié may be closed, worded by the main activity typed with the regime (GAPS 80)', async () => {
    // Not typed: both ceilings are read
    let view = await liasse()
    expect(view.warnings.join(' ')).toContain("Indiquez l'activité principale")
    try {
      await prisma.taxRegimeHistory.update({ where: { id: ids.regime }, data: { mainActivity: 'other' } })
      view = await liasse()
      const warning = view.warnings.find((w) => w.includes('régime simplifié'))
      expect(warning).toContain('activité principale de la société')
      expect(warning).toContain('régime réel normal')
      await prisma.taxRegimeHistory.update({ where: { id: ids.regime }, data: { mainActivity: 'sales_lodging' } })
      view = await liasse()
      expect(view.warnings.some((w) => w.includes('régime simplifié'))).toBe(false)
    } finally {
      await prisma.taxRegimeHistory.update({ where: { id: ids.regime }, data: { mainActivity: null } })
    }
  })

  it('prorates the ceiling of the calendar year the activity started, not the turnover (CIBS L162-6; Cibs_l162_6.seuilCorrige)', async () => {
    // Created on 1 October 2025: the ceiling of 2025 for sales is 945 000 € x 92 / 365 = 238 191,78 €; 300 000 € exceed it,
    // 2024 (no proration) does not: the regime is kept this year, the first after the excess.
    const company = await prisma.company.findUniqueOrThrow({ where: { id: ids.company }, select: { foundationDate: true } })
    const prorated = Cibs_l162_6.seuilCorrige({ dateAppreciationIn: date('2026-12-31'), anneeIn: integer(2025), debutExploitationIn: date('2025-10-01'), finExploitationIn: date('2025-12-31'), seuilIn: money(94_500_000) })
    expect(cents(prorated.seuilCorrige)).toBe(23_819_178)
    try {
      await prisma.company.update({ where: { id: ids.company }, data: { foundationDate: day('2025-10-01') } })
      await prisma.taxRegimeHistory.update({ where: { id: ids.regime }, data: { mainActivity: 'sales_lodging' } })
      const warning = (await liasse()).warnings.find((w) => w.includes('régime simplifié'))
      expect(warning).toContain('conservé cette année')
      expect(warning).toContain('238\u00a0191,78')
    } finally {
      await prisma.company.update({ where: { id: ids.company }, data: { foundationDate: company.foundationDate } })
      await prisma.taxRegimeHistory.update({ where: { id: ids.regime }, data: { mainActivity: null } })
    }
  })

  it('saves the answers with closing:execute, grid by grid, and reads them with reports:read', async () => {
    const answers = {
      derogatory2055: { land: { c1: 300_000_000_050 } },
      specialReserve2059D: { '1': { '15': 100_050 } },
    }
    expect((await put('viewer', answers)).status).toBe(403)
    expect((await put('anonymous', answers)).status).toBe(401)
    const saved = await put('owner', answers)
    expect(saved.status).toBe(200)
    expect((await saved.json()).answers).toEqual(answers)

    // Another grid: the saved ones stay; an empty grid clears its own
    expect((await put('owner', { origin2054: { land: { origin: 1_000_050 } }, specialReserve2059D: {} })).status).toBe(200)
    const read = await call('viewer', route.answers.GET, 'GET', `/api/reports/liasse/answers?${q()}`)
    expect(read.status).toBe(200)
    const body = await read.json()
    expect(body.answers).toEqual({ origin2054: { land: { origin: 1_000_050 } }, derogatory2055: { land: { c1: 300_000_000_050 } } })
    expect(body.updatedAt).not.toBeNull()

    // A row or a column the form does not print, a negative amount
    expect((await put('owner', { derogatory2055: { nowhere: { c1: 1 } } })).status).toBe(400)
    expect((await put('owner', { derogatory2055: { acquisitionCosts: { c2: 1 } } })).status).toBe(400)
    expect((await put('owner', { origin2054: { land: { origin: -1 } } })).status).toBe(400)

    // The annexe answers on the same row are untouched
    const row = await prisma.annexeNote.findUniqueOrThrow({ where: { fiscalYearId_companyId: { fiscalYearId: ids.fy, companyId: ids.company } } })
    expect(row.details).toBeTruthy()
  })

  it('never reads or writes another company: 404 for a fiscal year of another company or its member', async () => {
    expect((await put('owner', { origin2054: {} }, ids.otherFy)).status).toBe(404)
    expect((await call('outsider', route.answers.GET, 'GET', `/api/reports/liasse/answers?${q()}`)).status).toBe(404)
    const foreign = new URLSearchParams({ companyId: ids.company, fiscalYearId: ids.otherFy }).toString()
    expect((await call('owner', route.answers.GET, 'GET', `/api/reports/liasse/answers?${foreign}`)).status).toBe(404)
  })

  it('the answers reach the tables of the régime réel normal and the fixed assets page (GAPS 104, 105)', async () => {
    await put('owner', {
      revaluation2054bis: { '4': { grossIncrease: 1_000_000, depreciationIncrease: 200_000, extraDepreciation: 50_000 } },
      yearGains2059B: { other: { netGain: 300_000, reintegrated: 100_000 } },
      specialReserve2059D: { '1': { '19': 500_000 }, '5': { '19': 100_000 } },
      otherItems2059A: { '14': { shortTerm: 50_050 } },
      components2058B: { components: { opening: 1_200_000, imputations: 400_000 } },
    })
    await prisma.taxRegimeHistory.update({ where: { id: ids.regime }, data: { regime: 'normal' } })
    try {
      const view = await liasse()
      expect(view.regime).toBe('normal')
      expect(view.forms.map((f) => f.id)).toEqual(expect.arrayContaining(['2054-bis', '2055-BC', '2059-B', '2059-D']))
      // 2055 cadre B: 3 000 000 001 € typed on Terrains, nothing in account 145: the check says so
      expect(euros(view, '2055-BC', 'Q2')).toBe(3_000_000_001)
      expect(form(view, '2055-BC').checks.find((c) => c.id === '2055-dotations')).toMatchObject({ ok: false })
      const revaluation = form(view, '2054-bis').sections[0].rows.find((r) => r.id === 'revaluation-4')!
      expect(revaluation.cells.map((c) => eurosOf(c))).toEqual([10_000, 2_000, 500, 0, 500, 7_500])
      expect(form(view, '2059-B').sections[0].rows.find((r) => r.id === 'yearGains2059B-other')!.cells.map((c) => eurosOf(c))).toEqual([3_000, 0, 1_000, 2_000])
      expect(form(view, '2059-D').sections[0].rows.find((r) => r.id === 'reserve-7')!.cells.map((c) => eurosOf(c))).toEqual([0, 0, 0, 4_000, 0])
      // 2058-B: L1 and the net amount of the components table from the opening and imputations typed (cadreIIEtComposants of the 2058-B module)
      expect(euros(view, '2058-B', 'L1')).toBe(12_000)
      expect(form(view, '2058-B').sections.find((x) => x.id === 'components')!.rows.flatMap((r) => r.cells).map((c) => eurosOf(c))).toEqual([12_000, 4_000, 8_000])
    } finally {
      await prisma.taxRegimeHistory.update({ where: { id: ids.regime }, data: { regime: 'simplified' } })
    }

    const movements = await call('viewer', route.movements.GET, 'GET', `/api/reports/fixed-asset-movements?${q()}`)
    expect(movements.status).toBe(200)
    const report = (await movements.json()) as FixedAssetReport
    expect(report.form2054.find((r) => r.id === 'land')?.boxes.origin).toBe(10_001)
    expect(report.disposals.form2059a.otherItems.find((i) => i.line === '14')?.shortTerm).toBe(501)
  })
})
