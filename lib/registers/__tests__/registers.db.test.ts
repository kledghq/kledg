/**
 * The legal registers of a SASU against PostgreSQL (session mocked, roles
 * from member rows; skipped without the server), on 5 October 2026 (clock
 * faked). Atelier Nova, SASU at 1 € a share, 1 000 shares held by Claire
 * Martin since its incorporation on 1 March 2024:
 * - the register is opened from the capital table; the capital table no
 *   longer takes shares by hand, a holder with an account is kept;
 * - Claire sells 300 shares to Bob Smith on 10 April 2026 (ordre de
 *   mouvement of 8 April), pledges 200 on 2 May: the capital table follows,
 *   a transfer of pledged shares and a movement before the last are refused;
 * - the beneficial owners: Claire alone since 2024, then Claire and Bob
 *   from 10 April 2026, a change to declare by 10 May 2026 (late on the
 *   day of the test) in the deadline calendar and the tracker, then
 *   recorded as filed; the control by other means entered for Dan Petit;
 * - the register of decisions: the appointment of the président, a capital
 *   increase and its subscription (the capital becomes 1 500 €), the
 *   approval of the accounts 2025 from the approval page (then frozen
 *   there), a distribution (then frozen on the dividends page), the
 *   cancellation of the last entry only;
 * - the exports (text of the PDFs), the rights of each role, the database
 *   constraints.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('registers')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import type { RegistersView } from '../load-registers.service'
import { loadRegistrationDeadlines } from '@/lib/registration-duties/load-registration-deadlines.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: {
  view: Record<'GET', Handler>
  movements: Record<'POST', Handler>
  movement: Record<'DELETE' | 'PATCH', Handler>
  open: Record<'POST', Handler>
  decisions: Record<'POST', Handler>
  decision: Record<'DELETE', Handler>
  controls: Record<'PUT', Handler>
  declarations: Record<'PUT', Handler>
  exportFile: Record<'GET', Handler>
}

const USERS = {
  owner: { id: 'u-reg-owner', email: 'owner@reg.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-reg-accountant', email: 'compta@reg.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-reg-viewer', email: 'viewer@reg.test', name: 'Lecteur', role: 'user' },
  outsider: { id: 'u-reg-outsider', email: 'other@reg.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-10-05T09:00:00Z')
const ids = {} as Record<string, string>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}, companyId = ids.company) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: 'http://localhost' } } : {}),
    }),
    { params: Promise.resolve({ id: companyId, ...params }) },
  )
}

const base = () => `/api/companies/${ids.company}/registers`

async function view(who: Who = 'viewer'): Promise<RegistersView> {
  const response = await call(who, routes.view.GET, 'GET', base())
  expect(response.status).toBe(200)
  return (await response.json()) as RegistersView
}

async function pdfText(response: Response): Promise<string> {
  const lines = await pdfTextLines(new Uint8Array(await response.arrayBuffer()))
  return (lines ?? []).join(' ').replace(/\s+/g, ' ')
}

async function move(body: Record<string, unknown>, who: Who = 'owner') {
  const response = await call(who, routes.movements.POST, 'POST', `${base()}/movements`, body)
  return { status: response.status, body: (await response.json()) as { id: string; number: number; warnings: string[]; error?: string } }
}

async function decide(body: Record<string, unknown>, who: Who = 'owner') {
  const response = await call(who, routes.decisions.POST, 'POST', `${base()}/decisions`, body)
  return { status: response.status, body: (await response.json()) as { id: string; number: number; error?: string; missing?: string[] } }
}

async function capitalTable() {
  const rows = await prisma.shareholder.findMany({ where: { companyId: ids.company }, orderBy: { createdAt: 'asc' }, select: { id: true, numberOfShares: true, sharePercentage: true, capitalAmount: true } })
  const company = await prisma.company.findUniqueOrThrow({ where: { id: ids.company }, select: { totalShares: true, shareCapital: true } })
  return { rows: rows.map((r) => [r.id, r.numberOfShares, Number(r.sharePercentage), Number(r.capitalAmount)]), totalShares: company.totalShares, shareCapital: Number(company.shareCapital) }
}

async function seed() {
  for (const user of Object.values(USERS)) await prisma.user.create({ data: { id: user.id, email: user.email, name: user.name, role: user.role } })
  const company = await prisma.company.create({
    data: { name: 'Atelier Nova', slug: 'atelier-nova', siren: '980000301', legalType: 'SASU', corporateTaxRegime: 'simplified', shareCapital: 1000, totalShares: 1000, shareNominalValue: 1 },
  })
  const address = await prisma.address.create({ data: { companyId: company.id, street: '4 rue des Arts', postalCode: '69002', city: 'Lyon' } })
  await prisma.company.update({ where: { id: company.id }, data: { headquartersAddressId: address.id, addressId: address.id } })
  const other = await prisma.company.create({ data: { name: 'Autre', slug: 'autre-reg', siren: '980000302', legalType: 'SAS' } })
  await prisma.organization.create({ data: { id: 'org-reg-a', name: 'A', slug: 'org-reg-a', createdAt: new Date(), companyId: company.id } })
  await prisma.organization.create({ data: { id: 'org-reg-b', name: 'B', slug: 'org-reg-b', createdAt: new Date(), companyId: other.id } })
  const members: Array<[string, string, string]> = [
    [USERS.owner.id, 'org-reg-a', 'companyAdmin'],
    [USERS.accountant.id, 'org-reg-a', 'accountant'],
    [USERS.viewer.id, 'org-reg-a', 'viewer'],
    [USERS.outsider.id, 'org-reg-b', 'companyAdmin'],
  ]
  for (const [userId, organizationId, role] of members) await prisma.member.create({ data: { id: `m-${userId}`, userId, organizationId, role, createdAt: new Date() } })
  const claire = await prisma.person.create({ data: { companyId: company.id, firstName: 'Claire', name: 'Martin', birthDate: day('1980-04-02'), birthCity: 'Lyon' } })
  const bob = await prisma.person.create({ data: { companyId: company.id, firstName: 'Bob', name: 'Smith' } })
  const dan = await prisma.person.create({ data: { companyId: company.id, firstName: 'Dan', name: 'Petit' } })
  const h1 = await prisma.shareholder.create({ data: { companyId: company.id, type: 'PHYSICAL', personId: claire.id, sharePercentage: 100, numberOfShares: 1000 } })
  const h2 = await prisma.shareholder.create({ data: { companyId: company.id, type: 'PHYSICAL', personId: bob.id, sharePercentage: 0 } })
  const fy2025 = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') } })
  await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: day('2026-01-01'), endDate: day('2026-12-31') } })
  // Books of 2025: capital 1 000 €, sales 50 000 €, charges 20 000 €: profit 30 000 €
  const journal = await prisma.journal.create({ data: { companyId: company.id, code: 'OD', label: 'Opérations diverses' } })
  const account = async (code: string, label: string) => (await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy2025.id, code, label } })).id
  const bank = await account('512000', 'Banque')
  const capital = await account('101000', 'Capital')
  const sales = await account('706000', 'Prestations de services')
  const charges = await account('622600', 'Honoraires')
  let n = 0
  const entry = async (date: string, lines: Array<[string, number, number]>) => {
    n++
    const e = await prisma.accountingEntry.create({ data: { companyId: company.id, fiscalYearId: fy2025.id, journalId: journal.id, entryNumber: String(n), date: day(date), description: `Écriture ${n}`, status: 'draft' } })
    await prisma.entryLine.createMany({ data: lines.map(([accountId, debit, credit]) => ({ accountingEntryId: e.id, accountId, accountFiscalYearId: fy2025.id, accountingEntryNumber: String(n), debit, credit })) })
    await prisma.accountingEntry.update({ where: { id: e.id }, data: { status: 'validated' } })
  }
  await entry('2025-01-02', [[bank, 1000, 0], [capital, 0, 1000]])
  await entry('2025-06-30', [[bank, 50000, 0], [sales, 0, 50000]])
  await entry('2025-09-30', [[charges, 20000, 0], [bank, 0, 20000]])
  Object.assign(ids, { company: company.id, other: other.id, claire: h1.id, bob: h2.id, claireP: claire.id, danP: dan.id, fy2025: fy2025.id })
}

describe.skipIf(!available)('legal registers of a SASU (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('registers')
    ;({ prisma } = await import('@/lib/prisma'))
    routes = {
      view: (await import('@/app/api/companies/[id]/registers/route')) as unknown as typeof routes.view,
      movements: (await import('@/app/api/companies/[id]/registers/movements/route')) as unknown as typeof routes.movements,
      movement: (await import('@/app/api/companies/[id]/registers/movements/[movementId]/route')) as unknown as typeof routes.movement,
      open: (await import('@/app/api/companies/[id]/registers/open/route')) as unknown as typeof routes.open,
      decisions: (await import('@/app/api/companies/[id]/registers/decisions/route')) as unknown as typeof routes.decisions,
      decision: (await import('@/app/api/companies/[id]/registers/decisions/[decisionId]/route')) as unknown as typeof routes.decision,
      controls: (await import('@/app/api/companies/[id]/registers/beneficial-owners/controls/route')) as unknown as typeof routes.controls,
      declarations: (await import('@/app/api/companies/[id]/registers/beneficial-owners/declarations/route')) as unknown as typeof routes.declarations,
      exportFile: (await import('@/app/api/companies/[id]/registers/export/route')) as unknown as typeof routes.exportFile,
    }
    await seed()
  }, 60_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads the registers for every member, never for another company or anonymously', async () => {
    expect((await call('anonymous', routes.view.GET, 'GET', base())).status).toBe(401)
    expect((await call('outsider', routes.view.GET, 'GET', base())).status).toBe(404)
    const v = await view('accountant')
    expect(v).toMatchObject({ opened: false, soleAssociate: true, shareRegisterRequired: true, movements: [], decisions: [] })
    expect(v.beneficialOwners.thresholdBp).toBe(2500)
    expect(v.beneficialOwners.delayDays).toBe(30)
    // From @kledg/law: the share register kept by the company (L211-3, R228-8), the register of decisions (R227-1-1), the agreements (L227-10)
    expect(v.register).toEqual({
      numberedAndInitialledRequired: false,
      electronicRequiresAdvancedSignature: true,
      electronicRequiresTimestamp: true,
      agreementsInRegister: true,
      shareRegisterKeptByCompany: true,
      shareRegisterChronologicalAllowed: true,
      shareRegisterDurableMediumAllowed: true,
    })
    // The declaration of CMF R561-56 in its version of 2026-04-26, with the pseudonym
    expect(v.beneficialOwners.contents.owner.map((f) => f.id)).toEqual(['surname', 'usageName', 'pseudonym', 'firstNames', 'birth', 'nationality', 'address', 'control', 'since'])
    expect(v.beneficialOwners.contents.company.map((f) => f.id)).toEqual(['name', 'legalForm', 'seat', 'registration'])
    expect(v.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CMF, art. L211-3', 'C. com., art. R228-8', 'CMF, art. R561-1', 'C. com., art. R227-1-1', 'C. com., art. L227-10', 'CMF, art. R561-56', 'CMF, art. R561-55']))
  })

  it('opens the register from the capital table, for the company administrator only', async () => {
    const body = { date: '2024-03-01', note: 'Souscriptions à la constitution' }
    expect((await call('viewer', routes.open.POST, 'POST', `${base()}/open`, body)).status).toBe(403)
    expect((await call('accountant', routes.open.POST, 'POST', `${base()}/open`, body)).status).toBe(403)
    const opened = await call('owner', routes.open.POST, 'POST', `${base()}/open`, body)
    expect(opened.status).toBe(201)
    expect(await opened.json()).toEqual({ created: 1, totalShares: 1000 })
    expect((await call('owner', routes.open.POST, 'POST', `${base()}/open`, body)).status).toBe(409)
    const v = await view()
    expect(v.movements.map((m) => [m.number, m.date, m.kind, m.toName, m.shares])).toEqual([[1, '2024-03-01', 'opening', 'Claire Martin', 1000]])
    expect(v.beneficialOwners.history.map((p) => [p.effectiveOn, p.state, p.owners.map((o) => o.name)])).toEqual([['2024-03-01', 'initial', ['Claire Martin']]])
  })

  it('takes the shares of the capital table from the register once it is opened', async () => {
    const { updateShareholder, deleteShareholder, REGISTER_OWNS_SHARES_MESSAGE } = await import('@/lib/companies/manage-shareholders.service')
    const actor = { id: USERS.owner.id, role: 'user' }
    await expect(updateShareholder(ids.company, ids.bob, { sharePercentage: 30 }, actor)).rejects.toThrow(REGISTER_OWNS_SHARES_MESSAGE)
    // Sending back the same figures is fine
    await expect(updateShareholder(ids.company, ids.claire, { sharePercentage: 100, numberOfShares: 1000, notes: 'Fondatrice' }, actor)).resolves.toBeTruthy()
    await expect(deleteShareholder(ids.company, ids.claire)).rejects.toThrow(/compte au registre/)
  })

  it('inscribes a transfer and a pledge, and the capital table follows the register', async () => {
    expect((await move({ kind: 'transfer', date: '2026-04-10', fromShareholderId: ids.claire, toShareholderId: ids.bob, shares: 300 }, 'accountant')).status).toBe(403)
    // The case of CGI art. 726, II belongs to a transfer only
    expect((await move({ kind: 'pledge', date: '2026-04-10', fromShareholderId: ids.claire, shares: 1, pledgee: 'Banque', registration: { case: 'taxable', realEstateCompany: true } })).status).toBe(400)
    const sold = await move({ kind: 'transfer', date: '2026-04-10', orderDate: '2026-04-08', fromShareholderId: ids.claire, toShareholderId: ids.bob, shares: 300, firstShareNumber: 701, lastShareNumber: 1000, amountCents: 900_000, registration: { case: 'taxable', realEstateCompany: true } })
    expect(sold.status).toBe(201)
    expect(sold.body.number).toBe(2)
    ids.transfer = sold.body.id
    // The registration duty of the transfer (shareTransferDuty of a real-estate company: 5 % of 9 000 €, the 2759 a month after the order)
    expect(sold.body.warnings.some((w: string) => /5\s% de 9\s000\s€, soit 450\s€/.test(w) && w.includes('2759 au plus tard le 08/05/2026') && w.includes('prépondérance immobilière'))).toBe(true)
    expect((await prisma.shareMovement.findUniqueOrThrow({ where: { id: ids.transfer }, select: { registrationFacts: true } })).registrationFacts).toEqual({ case: 'taxable', realEstateCompany: true })
    const registrations = await loadRegistrationDeadlines(ids.company)
    expect(registrations.filter((d) => d.ruleId === 'enregistrement-cession-titres').map((d) => [d.key, d.legalDate, d.form])).toEqual([[ids.transfer, '2026-05-08', '2759']])
    expect(registrations.find((d) => d.key === ids.transfer)?.note).toMatch(/5\s% de 9\s000\s€/)
    // The facts of the transfer are corrected without a new inscription (GAPS 234), then set back
    const facts = (registration: unknown, who: Who = 'owner', movementId = ids.transfer) => call(who, routes.movement.PATCH, 'PATCH', `${base()}/movements/${movementId}`, { registration }, { movementId })
    expect((await facts({ case: 'same-group' }, 'accountant')).status).toBe(403)
    expect((await facts({ case: 'unknown' })).status).toBe(400)
    expect((await facts({ case: 'same-group' }, 'owner', 'mv-unknown')).status).toBe(404)
    const corrected = await facts({ case: 'same-group', realEstateCompany: false })
    expect(corrected.status).toBe(200)
    expect(((await corrected.json()) as { number: number; warnings: string[] }).number).toBe(2)
    expect((await prisma.shareMovement.findUniqueOrThrow({ where: { id: ids.transfer }, select: { registrationFacts: true } })).registrationFacts).toEqual({ case: 'same-group', realEstateCompany: false })
    expect((await loadRegistrationDeadlines(ids.company)).find((d) => d.key === ids.transfer)?.note ?? '').not.toMatch(/5\s% de 9\s000\s€/)
    expect((await facts({ case: 'taxable', realEstateCompany: true })).status).toBe(200)
    expect((await loadRegistrationDeadlines(ids.company)).find((d) => d.key === ids.transfer)?.note).toMatch(/5\s% de 9\s000\s€/)
    expect(await capitalTable()).toEqual({
      rows: [
        [ids.claire, 700, 70, 700],
        [ids.bob, 300, 30, 300],
      ],
      totalShares: 1000,
      shareCapital: 1000,
    })
    // Before the last inscription: refused
    const early = await move({ kind: 'transfer', date: '2026-01-01', fromShareholderId: ids.claire, toShareholderId: ids.bob, shares: 10 })
    expect(early.status).toBe(400)
    expect(early.body.error).toMatch(/chronologique/)
    const pledge = await move({ kind: 'pledge', date: '2026-05-02', fromShareholderId: ids.claire, shares: 200, pledgee: 'Banque Exemple' })
    expect(pledge.status).toBe(201)
    expect((await call('owner', routes.movement.PATCH, 'PATCH', `${base()}/movements/${pledge.body.id}`, { registration: null }, { movementId: pledge.body.id })).status).toBe(400)
    const tooMany = await move({ kind: 'transfer', date: '2026-06-01', fromShareholderId: ids.claire, toShareholderId: ids.bob, shares: 600 })
    expect(tooMany.status).toBe(400)
    expect(tooMany.body.error).toMatch(/500 action\(s\) libre\(s\)/)
    // A holder of another company is unknown here
    expect((await move({ kind: 'transfer', date: '2026-06-01', fromShareholderId: ids.claire, toShareholderId: 'sh-unknown', shares: 1 })).status).toBe(404)
    const v = await view()
    expect(v.accounts.find((a) => a.shareholderId === ids.claire)).toMatchObject({ shares: 700, pledged: 200, percentHundredths: 7000 })
    expect(v.accounts.find((a) => a.shareholderId === ids.claire)?.lines.map((l) => [l.number, l.delta, l.balance])).toEqual([
      [1, 1000, 1000],
      [2, -300, 700],
      [3, 0, 700],
    ])
    expect(v.openPledges).toMatchObject([{ number: 3, shares: 200, pledgee: 'Banque Exemple' }])
    expect(v.soleAssociate).toBe(false)
    expect(v.warnings.join(' ')).toMatch(/SASU mais le registre compte 2 associés/)
  })

  it('derives the change of the beneficial owners with its 30 days, in the calendar and the tracker, until the filing is recorded', async () => {
    let v = await view()
    expect(v.beneficialOwners.history.map((p) => [p.effectiveOn, p.dueDate, p.state, p.owners.map((o) => `${o.name} ${o.since}`)])).toEqual([
      ['2024-03-01', null, 'initial', ['Claire Martin 2024-03-01']],
      ['2026-04-10', '2026-05-10', 'late', ['Bob Smith 2026-04-10', 'Claire Martin 2024-03-01']],
    ])
    expect(v.beneficialOwners.current?.owners.find((o) => o.name === 'Bob Smith')?.criteria.map((c) => c.text)).toEqual(['Détient 30 % du capital (30 % directement)', 'Détient 30 % des droits de vote'])
    expect(v.warnings.join(' ')).toMatch(/bénéficiaires effectifs en retard\s:\schangement du 10\/04\/2026/)

    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const { computeDeadlines } = await import('@/lib/deadlines/engine')
    const { trackDeadlines } = await import('@/lib/declarations/load-declaration-statuses.service')
    const context = await loadDeadlineContext(ids.company)
    const deadlines = computeDeadlines({ ...context, from: '2026-01-01', to: '2026-12-31' }).filter((d) => d.ruleId === 'beneficiaires-effectifs')
    expect(deadlines.map((d) => [d.id, d.date, d.category])).toEqual([['beneficiaires-effectifs:2026-04-10', '2026-05-10', 'juridique']])
    expect((await trackDeadlines(ids.company, context, deadlines, '2026-10-05'))[0].status).toMatchObject({ status: 'overdue', filedFrom: null })

    const path = `${base()}/beneficial-owners/declarations`
    expect((await call('accountant', routes.declarations.PUT, 'PUT', path, { effectiveOn: '2026-04-10', declaredOn: '2026-05-06' })).status).toBe(403)
    expect((await call('owner', routes.declarations.PUT, 'PUT', path, { effectiveOn: '2026-04-11', declaredOn: '2026-05-06' })).status).toBe(404)
    expect((await call('owner', routes.declarations.PUT, 'PUT', path, { effectiveOn: '2026-04-10', declaredOn: '2026-11-01' })).status).toBe(400)
    expect((await call('owner', routes.declarations.PUT, 'PUT', path, { effectiveOn: '2026-04-10', declaredOn: '2026-05-06', note: 'Guichet unique' })).status).toBe(200)
    v = await view()
    expect(v.beneficialOwners.history[1]).toMatchObject({ state: 'declared', declaredOn: '2026-05-06' })
    const stored = await prisma.beneficialOwnerDeclaration.findFirstOrThrow({ where: { companyId: ids.company }, select: { owners: true } })
    expect((stored.owners as Array<{ name: string }>).map((o) => o.name)).toEqual(['Bob Smith', 'Claire Martin'])
    expect((await trackDeadlines(ids.company, context, deadlines, '2026-10-05'))[0].status).toMatchObject({ filedOn: '2026-05-06', filedFrom: 'registers' })
  })

  it('adds the controls the register cannot tell, dated', async () => {
    const path = `${base()}/beneficial-owners/controls`
    const controls = [
      { personId: ids.danP, name: 'Dan Petit', criterion: 'de-facto-control', description: 'pacte d’associés', startedOn: '2026-06-01' },
      { personId: ids.claireP, name: 'Claire Martin', criterion: 'identity', nationality: 'française', startedOn: '2024-03-01' },
    ]
    expect((await call('viewer', routes.controls.PUT, 'PUT', path, { controls })).status).toBe(403)
    expect((await call('owner', routes.controls.PUT, 'PUT', path, { controls: [{ ...controls[0], criterion: 'votes' }] })).status).toBe(400)
    expect((await call('owner', routes.controls.PUT, 'PUT', path, { controls: [{ ...controls[0], personId: 'p-elsewhere' }] })).status).toBe(404)
    expect((await call('owner', routes.controls.PUT, 'PUT', path, { controls })).status).toBe(200)
    const v = await view()
    const last = v.beneficialOwners.history[v.beneficialOwners.history.length - 1]
    expect(last).toMatchObject({ effectiveOn: '2026-06-01', dueDate: '2026-07-01', state: 'late' })
    expect(last.owners.map((o) => [o.name, o.nationality])).toEqual([
      ['Bob Smith', null],
      ['Claire Martin', 'française'],
      ['Dan Petit', null],
    ])
  })

  it('inscribes numbered decisions of the associé, never in the future', async () => {
    expect((await decide({ kind: 'president-appointment', decidedOn: '2024-03-01', personId: ids.claireP, name: 'Claire Martin', startsOn: '2024-03-01' }, 'accountant')).status).toBe(403)
    const president = await decide({ kind: 'president-appointment', decidedOn: '2024-03-01', personId: ids.claireP, name: 'Claire Martin', startsOn: '2024-03-01' })
    expect(president.status).toBe(201)
    expect(president.body.number).toBe(1)
    ids.president = president.body.id
    expect((await decide({ kind: 'other', decidedOn: '2026-12-01', title: 'Plus tard', text: 'Texte.' })).status).toBe(400)
    const increase = await decide({ kind: 'capital-increase', decidedOn: '2026-09-01', newShares: 500, nominalCents: 100, premiumCents: 0 })
    expect(increase.status).toBe(201)
    ids.increase = increase.body.id
    const v = await view()
    expect(v.decisions.map((d) => [d.number, d.kind, d.title])).toEqual([
      [1, 'president-appointment', 'Nomination du président'],
      [2, 'capital-increase', 'Augmentation du capital'],
    ])
    // Several associés on 1 September 2026: a collective decision
    expect(JSON.stringify(v.decisions[1].blocks)).toMatch(/les associés décident collectivement/)
    expect(v.warnings.join(' ')).toMatch(/décision n° 2 \(augmentation du capital\) n’a pas encore son mouvement/)
  })

  it('inscribes the subscription of the capital increase: the share capital follows', async () => {
    const sub = await move({ kind: 'subscription', date: '2026-09-01', toShareholderId: ids.bob, shares: 500, amountCents: 50_000, decisionId: ids.increase })
    expect(sub.status).toBe(201)
    expect(sub.body.warnings).toEqual([])
    expect(await capitalTable()).toMatchObject({ totalShares: 1500, shareCapital: 1500 })
    // The decision a movement refers to cannot be cancelled
    const cancel = await call('owner', routes.decision.DELETE, 'DELETE', `${base()}/decisions/${ids.increase}`, undefined, { decisionId: ids.increase })
    expect(cancel.status).toBe(409)
  })

  it('inscribes the approval of the accounts as the approval page writes it, then freezes its date there', async () => {
    const { saveApproval } = await import('@/lib/approval/save-approval.service')
    const { ApprovalDetailsSchema } = await import('@/lib/approval/schemas')
    const notApproved = await decide({ kind: 'accounts-approval', fiscalYearId: ids.fy2025 })
    expect(notApproved.status).toBe(400)
    expect(notApproved.body.error).toMatch(/pas encore approuvés/)
    const details = {
      rcsCity: 'Lyon',
      signatureCity: 'Lyon',
      meeting: { date: '2026-06-15' },
      chair: { name: 'Claire Martin' },
      officers: [{ name: 'Claire Martin' }],
      allocation: { dividendsCents: 1_000_000 },
      priorDividends: [
        { year: 2024, amountCents: 0 },
        { year: 2023, amountCents: 0 },
        { year: 2022, amountCents: 0 },
      ],
      nonDeductibleExpensesCents: 0,
      regulatedAgreements: 'none',
      hasAuditor: false,
      size: { category: 'micro', employees: 0 },
      groupMember: false,
      confidentiality: 'full',
      approvedOn: '2026-06-15',
    }
    await saveApproval(ids.company, ids.fy2025, ApprovalDetailsSchema.parse(details), USERS.owner.id)
    const approval = await decide({ kind: 'accounts-approval', fiscalYearId: ids.fy2025 })
    expect(approval.body.missing ?? []).toEqual([])
    expect(approval.status).toBe(201)
    expect(approval.body.number).toBe(3)
    expect((await decide({ kind: 'accounts-approval', fiscalYearId: ids.fy2025 })).status).toBe(409)
    const v = await view()
    expect(v.decisions[2]).toMatchObject({ kind: 'accounts-approval', decidedOn: '2026-06-15', fiscalYearId: ids.fy2025 })
    expect(v.toInscribe.approvals).toEqual([])
    // Clearing the approval day would reopen the minutes: refused once inscribed
    await expect(saveApproval(ids.company, ids.fy2025, ApprovalDetailsSchema.parse({ ...details, approvedOn: null }), USERS.owner.id)).rejects.toThrow(/inscrite au registre des décisions \(n° 3\)/)
    // The filing day still changes
    await expect(saveApproval(ids.company, ids.fy2025, ApprovalDetailsSchema.parse({ ...details, filedOn: '2026-07-01' }), USERS.owner.id)).resolves.toBeTruthy()
  })

  it('inscribes a distribution of dividends, then the dividends page no longer changes it', async () => {
    const beneficiaries = [{ id: 'claire', shareholderId: ids.claire, name: 'Claire Martin', kind: 'natural', resident: true, withholdingExempt: false, rateOverrideBp: null, grossCents: 1_000_000 }]
    const distribution = await prisma.dividendDistribution.create({ data: { companyId: ids.company, fiscalYearId: ids.fy2025, decidedOn: day('2026-06-15'), beneficiaries, totalAmount: 10_000 } })
    expect((await view()).toInscribe.distributions.map((d) => d.id)).toEqual([distribution.id])
    const inscribed = await decide({ kind: 'dividend-distribution', distributionId: distribution.id })
    expect(inscribed.status).toBe(201)
    expect(inscribed.body.number).toBe(4)
    const { deleteDistribution } = await import('@/lib/dividends/save-distribution.service')
    await expect(deleteDistribution(ids.company, distribution.id)).rejects.toThrow(/inscrite au registre des décisions \(n° 4\)/)
    // Only the last entry is cancelled; the distribution is free again
    const first = await call('owner', routes.decision.DELETE, 'DELETE', `${base()}/decisions/${ids.president}`, undefined, { decisionId: ids.president })
    expect(first.status).toBe(409)
    const last = await call('owner', routes.decision.DELETE, 'DELETE', `${base()}/decisions/${inscribed.body.id}`, undefined, { decisionId: inscribed.body.id })
    expect(last.status).toBe(200)
    await deleteDistribution(ids.company, distribution.id)
  })

  it('exports the registers as PDF for the roles that export', async () => {
    const file = (who: Who, query: string) => call(who, routes.exportFile.GET, 'GET', `${base()}/export?${query}`)
    expect((await file('viewer', 'document=movements')).status).toBe(403)
    const movements = await file('accountant', 'document=movements')
    expect(movements.status).toBe(200)
    expect(movements.headers.get('content-type')).toBe('application/pdf')
    const text = await pdfText(movements)
    expect(text).toMatch(/REGISTRE DES MOUVEMENTS DE TITRES/i)
    expect(text).toMatch(/Cession/)
    expect(text).toMatch(/Banque Exemple/)
    expect(await pdfText(await file('owner', 'document=accounts'))).toMatch(/Compte de Claire Martin/)
    const order = await pdfText(await file('owner', `document=transfer-order&movementId=${ids.transfer}`))
    expect(order).toMatch(/ORDRE DE MOUVEMENT DE TITRES/i)
    expect(order).toMatch(/701 à 1000/)
    expect(order).toMatch(/2759/)
    expect(order).toMatch(/cessionnaire/)
    expect((await file('owner', `document=transfer-order&movementId=${ids.president}`)).status).toBe(404)
    expect((await file('owner', 'document=transfer-order')).status).toBe(400)
    const owners = await pdfText(await file('owner', 'document=beneficial-owners'))
    expect(owners).toMatch(/Kledg ne dépose rien/)
    expect(owners).toMatch(/Dan Petit/)
    // Laid out as the declaration: the company, then each owner with identity and modalities of control
    expect(owners).toMatch(/Société déclarante/)
    expect(owners).toMatch(/Bénéficiaire effectif n° 1/)
    expect(owners).toMatch(/Contrôle par d’autres moyens/)
    expect(owners).toMatch(/Pseudonyme/)
    expect(owners).toMatch(/Nature, modalités et étendue du contrôle exercé sur la société/)
    expect(owners).toMatch(/Numéro unique d'identification complété par la mention RCS/)
    expect(owners).toMatch(/02\/04\/1980/)
    expect(owners).toMatch(/Lyon/)
    const decisions = await pdfText(await file('owner', 'document=decisions'))
    expect(decisions).toMatch(/Décision n° 1 du 01\/03\/2024 : Nomination du président/)
    expect(decisions).toMatch(/Décision n° 3 du 15\/06\/2026/)
    expect(decisions).toMatch(/signature électronique avancée et un horodatage électronique/)
    expect(decisions).toMatch(/Kledg ne les appose pas/)
  })

  it('cancels the last movement only, and the capital table follows', async () => {
    const v = await view()
    const last = v.movements[v.movements.length - 1]
    const first = v.movements[0]
    expect((await call('owner', routes.movement.DELETE, 'DELETE', `${base()}/movements/${first.id}`, undefined, { movementId: first.id })).status).toBe(409)
    expect((await call('accountant', routes.movement.DELETE, 'DELETE', `${base()}/movements/${last.id}`, undefined, { movementId: last.id })).status).toBe(403)
    expect((await call('owner', routes.movement.DELETE, 'DELETE', `${base()}/movements/${last.id}`, undefined, { movementId: last.id })).status).toBe(200)
    expect(await capitalTable()).toMatchObject({ totalShares: 1000, shareCapital: 1000 })
  })

  it('keeps the registers consistent in the database itself', async () => {
    const row = { companyId: ids.company, date: day('2026-10-01'), shares: 10 }
    await expect(prisma.shareMovement.create({ data: { ...row, number: 90, kind: 'transfer', toShareholderId: ids.bob } })).rejects.toThrow()
    await expect(prisma.shareMovement.create({ data: { ...row, number: 0, kind: 'subscription', toShareholderId: ids.bob } })).rejects.toThrow()
    await expect(prisma.shareMovement.create({ data: { ...row, number: 91, kind: 'pledge', fromShareholderId: ids.bob } })).rejects.toThrow()
    await expect(prisma.shareMovement.create({ data: { ...row, number: 92, kind: 'subscription', toShareholderId: ids.bob, firstShareNumber: 1, lastShareNumber: 5 } })).rejects.toThrow()
    await expect(prisma.companyDecision.create({ data: { companyId: ids.company, number: 90, decidedOn: day('2026-10-01'), kind: 'accounts-approval', title: 'x', blocks: [] } })).rejects.toThrow()
    await expect(prisma.beneficialOwnerControl.create({ data: { companyId: ids.company, name: 'x', criterion: 'votes', percentBp: 10_001, startedOn: day('2026-01-01') } })).rejects.toThrow()
    // A movement of a holder of another company
    const foreign = await prisma.shareholder.create({ data: { companyId: ids.other, type: 'LEGAL', name: 'Ailleurs', sharePercentage: 0 } })
    await expect(prisma.shareMovement.create({ data: { ...row, number: 93, kind: 'subscription', toShareholderId: foreign.id } })).rejects.toThrow()
  })
})
