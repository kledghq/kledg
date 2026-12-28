/**
 * The changes of a SASU and the paying up of its cash capital against
 * PostgreSQL (session mocked, roles from member rows; skipped without the
 * server), on 5 October 2026 (clock faked). Atelier Nova, SASU at 1 € a
 * share, 1 000 shares held by Claire Martin, registered on 1 March 2024
 * with half of its cash capital paid up:
 * - the rights of each role on the routes;
 * - the unpaid capital of the incorporation (half at least), a cash
 *   increase refused while it is unpaid, Claire appointed président, her
 *   call of the 500 € left and its payment, their draft entries;
 * - then a cash increase of 500 shares paid up of a quarter with a premium:
 *   the share register opened and the subscription inscribed, the capital
 *   of 1 500 €, the unpaid 375 € tracked with its five years, its entry;
 * - a transfer of the seat effective later, applied on its day (the
 *   address of the company and of the main establishment); a change of
 *   name applied at once, its legal notice with the old mention, its
 *   filing recorded after the notice;
 * - the deadlines of the calendar and the tracker, the PDF dossier, the
 *   cancellations (last decision only, never from the registers page).
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('company_changes')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import type { CapitalPayUpView, CompanyChangesView } from '../load-company-changes.service'
import { corporateActRegistrationOf } from '@/lib/registration-duties/law'
import { loadRegistrationDeadlines } from '@/lib/registration-duties/load-registration-deadlines.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: {
  changes: Record<'GET' | 'POST', Handler>
  change: Record<'GET' | 'PATCH' | 'DELETE', Handler>
  apply: Record<'POST', Handler>
  exportFile: Record<'GET', Handler>
  capital: Record<'GET' | 'POST', Handler>
  subscription: Record<'DELETE', Handler>
  calls: Record<'POST', Handler>
  call: Record<'PATCH' | 'DELETE', Handler>
  entries: Record<'POST', Handler>
  decision: Record<'DELETE', Handler>
  statutes: Record<'GET' | 'PUT', Handler>
  statutesExport: Record<'GET', Handler>
}

const USERS = {
  owner: { id: 'u-chg-owner', email: 'owner@chg.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-chg-accountant', email: 'compta@chg.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-chg-viewer', email: 'viewer@chg.test', name: 'Lecteur', role: 'user' },
  outsider: { id: 'u-chg-outsider', email: 'other@chg.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-10-05T09:00:00Z')
const ids = {} as Record<string, string>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const flat = (s: string) => s.replace(/\s/g, ' ')

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: 'http://localhost' } } : {}),
    }),
    { params: Promise.resolve({ id: ids.company, ...params }) },
  )
}

const base = () => `/api/companies/${ids.company}`

async function changes(who: Who = 'viewer'): Promise<CompanyChangesView> {
  const response = await call(who, routes.changes.GET, 'GET', `${base()}/company-changes`)
  expect(response.status).toBe(200)
  return (await response.json()) as CompanyChangesView
}

async function capital(): Promise<CapitalPayUpView> {
  const response = await call('viewer', routes.capital.GET, 'GET', `${base()}/capital-payup`)
  expect(response.status).toBe(200)
  return (await response.json()) as CapitalPayUpView
}

async function record(body: Record<string, unknown>, who: Who = 'owner') {
  const response = await call(who, routes.changes.POST, 'POST', `${base()}/company-changes`, body)
  return { status: response.status, body: (await response.json()) as { id: string; decisionId: string; decisionNumber: number; applied: boolean; warnings: string[]; error?: string } }
}

async function entryLines(reference: string) {
  const entry = await prisma.accountingEntry.findFirstOrThrow({ where: { companyId: ids.company, reference }, select: { status: true, lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } } })
  return { status: entry.status, lines: entry.lines.map((l) => [l.account.code, Number(l.debit), Number(l.credit)]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))) }
}

async function seed() {
  for (const user of Object.values(USERS)) await prisma.user.create({ data: { id: user.id, email: user.email, name: user.name, role: user.role } })
  const company = await prisma.company.create({
    data: { name: 'Atelier Nova', slug: 'atelier-nova-chg', siren: '980000401', legalType: 'SASU', corporateTaxRegime: 'simplified', shareCapital: 1000, totalShares: 1000, shareNominalValue: 1 },
  })
  const address = await prisma.address.create({ data: { companyId: company.id, street: '4 rue des Arts', postalCode: '69002', city: 'Lyon' } })
  await prisma.company.update({ where: { id: company.id }, data: { headquartersAddressId: address.id, addressId: address.id } })
  const main = await prisma.establishment.create({ data: { companyId: company.id, siret: '98000040100011', name: 'Siège', addressId: address.id, isMain: true } })
  const other = await prisma.company.create({ data: { name: 'Autre', slug: 'autre-chg', siren: '980000402', legalType: 'SAS' } })
  await prisma.organization.create({ data: { id: 'org-chg-a', name: 'A', slug: 'org-chg-a', createdAt: new Date(), companyId: company.id } })
  await prisma.organization.create({ data: { id: 'org-chg-b', name: 'B', slug: 'org-chg-b', createdAt: new Date(), companyId: other.id } })
  const members: Array<[string, string, string]> = [
    [USERS.owner.id, 'org-chg-a', 'companyAdmin'],
    [USERS.accountant.id, 'org-chg-a', 'accountant'],
    [USERS.viewer.id, 'org-chg-a', 'viewer'],
    [USERS.outsider.id, 'org-chg-b', 'companyAdmin'],
  ]
  for (const [userId, organizationId, role] of members) await prisma.member.create({ data: { id: `m-${userId}`, userId, organizationId, role, createdAt: new Date() } })
  const claire = await prisma.person.create({ data: { companyId: company.id, firstName: 'Claire', name: 'Martin' } })
  const holder = await prisma.shareholder.create({ data: { companyId: company.id, type: 'PHYSICAL', personId: claire.id, sharePercentage: 100, numberOfShares: 1000 } })
  await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: day('2026-01-01'), endDate: day('2026-12-31') } })
  // The city of the greffe, as the approval page records it
  const fy2025 = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') } })
  await prisma.accountsApproval.create({ data: { companyId: company.id, fiscalYearId: fy2025.id, details: { rcsCity: 'Lyon' } } })
  Object.assign(ids, { company: company.id, other: other.id, claire: claire.id, holder: holder.id, main: main.id, oldAddress: address.id })
}

describe.skipIf(!available)('changes of a SASU and its capital paid up (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('company_changes')
    ;({ prisma } = await import('@/lib/prisma'))
    routes = {
      changes: (await import('@/app/api/companies/[id]/company-changes/route')) as unknown as typeof routes.changes,
      change: (await import('@/app/api/companies/[id]/company-changes/[changeId]/route')) as unknown as typeof routes.change,
      apply: (await import('@/app/api/companies/[id]/company-changes/[changeId]/apply/route')) as unknown as typeof routes.apply,
      exportFile: (await import('@/app/api/companies/[id]/company-changes/[changeId]/export/route')) as unknown as typeof routes.exportFile,
      capital: (await import('@/app/api/companies/[id]/capital-payup/route')) as unknown as typeof routes.capital,
      subscription: (await import('@/app/api/companies/[id]/capital-payup/subscriptions/[subscriptionId]/route')) as unknown as typeof routes.subscription,
      calls: (await import('@/app/api/companies/[id]/capital-payup/calls/route')) as unknown as typeof routes.calls,
      call: (await import('@/app/api/companies/[id]/capital-payup/calls/[callId]/route')) as unknown as typeof routes.call,
      entries: (await import('@/app/api/companies/[id]/capital-payup/entries/route')) as unknown as typeof routes.entries,
      decision: (await import('@/app/api/companies/[id]/registers/decisions/[decisionId]/route')) as unknown as typeof routes.decision,
      statutes: (await import('@/app/api/companies/[id]/statutes/route')) as unknown as typeof routes.statutes,
      statutesExport: (await import('@/app/api/companies/[id]/statutes/export/route')) as unknown as typeof routes.statutesExport,
    }
    await seed()
  }, 60_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads for every member, writes for the company administrator only', async () => {
    expect((await call('anonymous', routes.changes.GET, 'GET', `${base()}/company-changes`)).status).toBe(401)
    expect((await call('outsider', routes.changes.GET, 'GET', `${base()}/company-changes`)).status).toBe(404)
    const v = await changes('accountant')
    expect(v).toMatchObject({ soleAssociate: true, president: null, nominalCents: 100, changes: [] })
    expect(v.company).toMatchObject({ name: 'Atelier Nova', capitalCents: 100_000, address: '4 rue des Arts, 69002 Lyon', rcsCity: 'Lyon' })
    const body = { kind: 'statutes', decidedOn: '2026-09-01', articles: 'Article 12', description: 'Durée.' }
    expect((await record(body, 'accountant')).status).toBe(403)
    expect((await record(body, 'viewer')).status).toBe(403)
    expect((await call('accountant', routes.capital.POST, 'POST', `${base()}/capital-payup`, { startsOn: '2024-03-01', nominalCents: 100_000, paidAtSubscriptionCents: 50_000 })).status).toBe(403)
  })

  it('tracks the unpaid capital of the incorporation, half at least paid up, and refuses a cash increase meanwhile', async () => {
    const post = (paid: number) => call('owner', routes.capital.POST, 'POST', `${base()}/capital-payup`, { startsOn: '2024-03-01', nominalCents: 100_000, paidAtSubscriptionCents: paid })
    const low = await post(40_000)
    expect(low.status).toBe(400)
    expect(flat((await low.json()).error)).toContain('L225-3')
    expect((await post(50_000)).status).toBe(201)
    expect((await post(50_000)).status).toBe(409)
    const c = await capital()
    expect(c.subscriptions.map((s) => [s.origin, s.uncalledCents, s.calledUnpaidCents, s.deadline])).toEqual([['incorporation', 50_000, 0, '2029-03-01']])
    expect(c.books).toMatchObject({ uncalledCents: 0, calledUnpaidCents: 0 })
    expect(c.warnings.join(' ')).toContain('109 et 4562')
    const refused = await record({ kind: 'capital-increase', decidedOn: '2026-09-01', newShares: 100 })
    expect(refused.status).toBe(400)
    expect(flat(refused.body.error as string)).toContain('L225-131')
  })

  it('appoints Claire président, who calls the rest; the call and its payment get their entries', async () => {
    const appointed = await record({ kind: 'president', decidedOn: '2026-09-01', personId: ids.claire, name: 'Claire Martin' })
    expect(appointed.status).toBe(201)
    expect(appointed.body).toMatchObject({ decisionNumber: 1, applied: true })
    expect((await changes()).president).toBe('Claire Martin')

    const sub = (await capital()).subscriptions[0]
    const tooMuch = await call('owner', routes.calls.POST, 'POST', `${base()}/capital-payup/calls`, { subscriptionId: sub.id, decidedOn: '2026-09-10', amountCents: 50_001, payBy: '2026-10-01' })
    expect(tooMuch.status).toBe(400)
    const called = await call('owner', routes.calls.POST, 'POST', `${base()}/capital-payup/calls`, { subscriptionId: sub.id, decidedOn: '2026-09-10', amountCents: 50_000, payBy: '2026-10-01' })
    expect(called.status).toBe(201)
    const callBody = (await called.json()) as { id: string; decisionNumber: number }
    expect(callBody.decisionNumber).toBe(2)
    const decision = await prisma.companyDecision.findFirstOrThrow({ where: { companyId: ids.company, number: 2 }, select: { kind: true, blocks: true } })
    expect(decision.kind).toBe('capital-call')
    expect(flat(JSON.stringify(decision.blocks))).toContain('le président, Claire Martin, décide')

    // The decision of a call is not cancelled from the registers page
    const fromRegisters = await call('owner', routes.decision.DELETE, 'DELETE', `${base()}/registers/decisions/x`, undefined, { decisionId: (await prisma.capitalCall.findUniqueOrThrow({ where: { id: callBody.id } })).decisionId as string })
    expect(fromRegisters.status).toBe(409)

    expect((await call('owner', routes.entries.POST, 'POST', `${base()}/capital-payup/entries`, { kind: 'call', callId: callBody.id })).status).toBe(200)
    expect(await entryLines(`APPEL-${callBody.id}`)).toEqual({
      status: 'draft',
      lines: [
        ['1011', 500, 0],
        ['1012', 0, 500],
        ['109', 0, 500],
        ['4562', 500, 0],
      ],
    })
    const early = await call('owner', routes.entries.POST, 'POST', `${base()}/capital-payup/entries`, { kind: 'payment', callId: callBody.id })
    expect(early.status).toBe(400)
    expect((await call('owner', routes.call.PATCH, 'PATCH', `${base()}/capital-payup/calls/${callBody.id}`, { paidOn: '2026-10-06' }, { callId: callBody.id })).status).toBe(400)
    expect((await call('owner', routes.call.PATCH, 'PATCH', `${base()}/capital-payup/calls/${callBody.id}`, { paidOn: '2026-09-30' }, { callId: callBody.id })).status).toBe(200)
    expect((await call('owner', routes.call.DELETE, 'DELETE', `${base()}/capital-payup/calls/${callBody.id}`, undefined, { callId: callBody.id })).status).toBe(409)
    expect((await call('owner', routes.entries.POST, 'POST', `${base()}/capital-payup/entries`, { kind: 'payment', callId: callBody.id })).status).toBe(200)
    expect((await entryLines(`LIBER-${callBody.id}`)).lines).toEqual([
      ['1012', 500, 0],
      ['1013', 0, 500],
      ['4562', 0, 500],
      ['512', 500, 0],
    ])
    const c = await capital()
    expect(c.subscriptions[0]).toMatchObject({ uncalledCents: 0, calledUnpaidCents: 0, unpaidCents: 0 })
    expect(c.president).toBe('Claire Martin')
  })

  it('records a cash increase paid up of a quarter: register, capital, unpaid part and entry', async () => {
    const low = await record({ kind: 'capital-increase', decidedOn: '2026-10-01', newShares: 500, premiumCents: 20, paidPerShareCents: 20 })
    expect(low.status).toBe(400)
    const increase = await record({ kind: 'capital-increase', decidedOn: '2026-10-01', newShares: 500, premiumCents: 20, paidPerShareCents: 25 })
    expect(increase.status).toBe(201)
    expect(increase.body).toMatchObject({ decisionNumber: 3, applied: true })
    expect(increase.body.warnings.join(' ')).toContain('registre des mouvements de titres est ouvert')
    // A cash increase is not an act to register, and is registered free when presented (corporateActRegistrationOf: CGI art. 635, 810)
    expect(increase.body.warnings.some((w) => w.includes('n’est pas soumis à l’enregistrement obligatoire') && w.includes('gratuitement') && w.includes('art. 810'))).toBe(true)
    const shown = (await changes()).changes.find((x) => x.id === increase.body.id)
    expect(shown?.registration).toMatchObject({ required: false, deadline: null })
    expect((await changes()).changes.find((x) => x.kind === 'president')?.registration ?? null).toBeNull()
    const movements = await prisma.shareMovement.findMany({ where: { companyId: ids.company }, orderBy: { number: 'asc' }, select: { kind: true, shares: true, decisionId: true, amount: true } })
    expect(movements.map((m) => [m.kind, m.shares, m.decisionId, Number(m.amount ?? 0)])).toEqual([
      ['opening', 1000, null, 0],
      ['subscription', 500, increase.body.decisionId, 600],
    ])
    const company = await prisma.company.findUniqueOrThrow({ where: { id: ids.company }, select: { shareCapital: true, totalShares: true } })
    expect([Number(company.shareCapital), company.totalShares]).toEqual([1500, 1500])
    const c = await capital()
    const sub = c.subscriptions.find((s) => s.origin === 'increase')
    expect(sub).toMatchObject({ nominalCents: 50_000, paidAtSubscriptionCents: 12_500, uncalledCents: 37_500, startsOn: '2026-10-01', deadline: '2031-10-01', changeId: increase.body.id })

    expect((await call('owner', routes.entries.POST, 'POST', `${base()}/capital-payup/entries`, { kind: 'change', changeId: increase.body.id })).status).toBe(200)
    expect((await entryLines(`MODIF-${increase.body.id}`)).lines).toEqual([
      ['1011', 0, 375],
      ['1013', 0, 125],
      ['1041', 0, 100],
      ['109', 375, 0],
      ['512', 225, 0],
    ])
    // Prepared again: unchanged
    const again = await call('owner', routes.entries.POST, 'POST', `${base()}/capital-payup/entries`, { kind: 'change', changeId: increase.body.id })
    expect(((await again.json()) as { status: string }).status).toBe('unchanged')
  })

  it('transfers the seat on its effective day, to the company and its main establishment', async () => {
    const seat = await record({ kind: 'seat', decidedOn: '2026-10-02', effectiveOn: '2026-11-01', address: { street: '10 quai Rambaud', postalCode: '69002', city: 'Lyon' } })
    expect(seat.status).toBe(201)
    expect(seat.body.applied).toBe(false)
    const early = await call('owner', routes.apply.POST, 'POST', `${base()}/company-changes/${seat.body.id}/apply`, undefined, { changeId: seat.body.id })
    expect(early.status).toBe(409)
    const v = (await changes()).changes.find((c) => c.id === seat.body.id)
    expect(v).toMatchObject({ step: 'decided', filingDeadline: '2026-11-02', overdue: false })
    expect(v?.applyBlocker).toContain('01/11/2026')
    vi.setSystemTime(new Date('2026-11-01T09:00:00Z'))
    try {
      const applied = await call('owner', routes.apply.POST, 'POST', `${base()}/company-changes/${seat.body.id}/apply`, undefined, { changeId: seat.body.id })
      expect(applied.status).toBe(200)
    } finally {
      vi.setSystemTime(NOW)
    }
    const company = await prisma.company.findUniqueOrThrow({ where: { id: ids.company }, select: { headquartersAddress: { select: { street: true } }, address: { select: { street: true } } } })
    expect([company.headquartersAddress?.street, company.address?.street]).toEqual(['10 quai Rambaud', '10 quai Rambaud'])
    const main = await prisma.establishment.findUniqueOrThrow({ where: { id: ids.main }, select: { address: { select: { street: true } } } })
    expect(main.address?.street).toBe('10 quai Rambaud')
    const after = await prisma.companyChange.findUniqueOrThrow({ where: { id: seat.body.id }, select: { appliedOn: true, previous: true } })
    expect(after.appliedOn?.toISOString().slice(0, 10)).toBe('2026-11-01')
    expect((after.previous as { address: string }).address).toBe('4 rue des Arts, 69002 Lyon')
  })

  it('changes the name at once, with its legal notice, documents and formalities', async () => {
    const renamed = await record({ kind: 'name', decidedOn: '2026-10-05', newName: 'Nova Studio' })
    expect(renamed.status).toBe(201)
    expect(renamed.body.applied).toBe(true)
    expect((await prisma.company.findUniqueOrThrow({ where: { id: ids.company }, select: { name: true } })).name).toBe('Nova Studio')
    const one = await call('viewer', routes.change.GET, 'GET', `${base()}/company-changes/${renamed.body.id}`, undefined, { changeId: renamed.body.id })
    const view = (await one.json()) as CompanyChangesView['changes'][number]
    expect(view.notice.map(flat)).toContain('Dénomination : ancienne mention : Atelier Nova ; nouvelle mention : Nova Studio.')
    expect(flat(view.notice[0])).toBe('Nova Studio')
    expect(view.notice.map(flat)).toContain('980 000 401 RCS Lyon')
    expect(view.checklist).toContain('Statuts mis à jour, certifiés conformes par le représentant légal')
    expect(view.filingDeadline).toBe('2026-11-05')

    const patch = (body: unknown) => call('owner', routes.change.PATCH, 'PATCH', `${base()}/company-changes/${renamed.body.id}`, body, { changeId: renamed.body.id })
    expect((await call('accountant', routes.change.PATCH, 'PATCH', `${base()}/company-changes/${renamed.body.id}`, { filedOn: null }, { changeId: renamed.body.id })).status).toBe(403)
    expect((await patch({ noticePublishedOn: '2026-10-06' })).status).toBe(400)
    expect((await patch({ noticePublishedOn: '2026-10-05', noticeMedium: 'Le Progrès' })).status).toBe(200)
    expect((await patch({ filedOn: '2026-10-04' })).status).toBe(400)
    expect((await patch({ filedOn: '2026-10-05' })).status).toBe(200)
    const filed = (await changes()).changes.find((c) => c.id === renamed.body.id)
    expect(filed).toMatchObject({ step: 'filed', noticeMedium: 'Le Progrès', filedOn: '2026-10-05' })

    const pdf = await call('accountant', routes.exportFile.GET, 'GET', `${base()}/company-changes/${renamed.body.id}/export`, undefined, { changeId: renamed.body.id })
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toBe('application/pdf')
    const text = flat(((await pdfTextLines(new Uint8Array(await pdf.arrayBuffer()))) ?? []).join(' '))
    expect(text).toContain('Annonce légale à publier')
    expect(text).toContain('Nova Studio')
    expect((await call('viewer', routes.exportFile.GET, 'GET', `${base()}/company-changes/${renamed.body.id}/export`, undefined, { changeId: renamed.body.id })).status).toBe(403)
  })

  it('updates the statuts on file with the changes decided since, for the président to certify', async () => {
    const path = `${base()}/statutes`
    expect(((await (await call('viewer', routes.statutes.GET, 'GET', path)).json()) as { statutes: unknown }).statutes).toBeNull()
    expect((await call('viewer', routes.statutesExport.GET, 'GET', `${path}/export`)).status).toBe(403)
    expect((await call('accountant', routes.statutesExport.GET, 'GET', `${path}/export`)).status).toBe(404)
    const text = {
      asOf: '2024-03-01',
      articles: [
        { number: '1', title: 'Forme', text: 'La société est une société par actions simplifiée.', clause: 'form' },
        { number: '3', title: 'Dénomination', text: 'La société a pour dénomination : Atelier Nova.', clause: 'name' },
        { number: '4', title: 'Siège social', text: 'Le siège social est fixé : 4 rue des Arts, 69002 Lyon.', clause: 'seat' },
        { number: '6', title: 'Apports', text: 'L’associé unique a apporté la somme de 1 000 € en numéraire.', clause: 'contributions' },
        { number: '7', title: 'Capital social', text: 'Le capital social est fixé à 1 000 €.', clause: 'capital' },
        { number: '20', title: 'Exercice social', text: 'L’exercice social commence le 1er janvier.', clause: null },
      ],
    }
    expect((await call('accountant', routes.statutes.PUT, 'PUT', path, text)).status).toBe(403)
    expect((await call('owner', routes.statutes.PUT, 'PUT', path, { ...text, articles: [...text.articles, text.articles[0]] })).status).toBe(400)
    const saved = await call('owner', routes.statutes.PUT, 'PUT', path, text)
    expect(saved.status).toBe(200)
    const view = (await saved.json()) as { updated: { asOf: string; articles: Array<{ number: string; text: string; changedBy: string[] }>; gaps: string[]; changes: Array<{ title: string; articles: string[] }> } }
    const article = (n: string) => view.updated.articles.find((a) => a.number === n)!
    expect(flat(article('3').text)).toBe('La société a pour dénomination : Nova Studio.')
    expect(flat(article('4').text)).toBe('Le siège social est fixé : 10 quai Rambaud, 69002 Lyon.')
    expect(flat(article('7').text)).toBe('Le capital social est fixé à la somme de 1 500,00 €. Il est divisé en 1500 actions de 1,00 € de valeur nominale chacune, les actions nouvelles étant libérées de 0,25 € chacune à la souscription.')
    expect(flat(article('6').text)).toMatch(/augmenté d’une somme de 500,00 €, pour être porté de 1 000,00 € à 1 500,00 €/)
    expect(article('20').changedBy).toEqual([])
    // The président is named nowhere in these statuts: the change leaves them as they are
    expect(view.updated.changes.map((c) => [c.title, c.articles])).toEqual([
      ['Changement de président', []],
      ['Augmentation du capital en numéraire', ['6', '7']],
      ['Changement de dénomination', ['3']],
      ['Transfert du siège social', ['4']],
    ])
    expect(view.updated).toMatchObject({ asOf: '2026-11-01', gaps: [] })
    const pdf = await call('accountant', routes.statutesExport.GET, 'GET', `${path}/export`)
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toContain('application/pdf')
    const pdfText = flat(((await pdfTextLines(new Uint8Array(await pdf.arrayBuffer()))) ?? []).join(' '))
    expect(pdfText).toMatch(/STATUTS MIS À JOUR/i)
    expect(pdfText).toMatch(/certifiés conformes par le président/)
    expect(pdfText).toMatch(/Claire Martin/)
    const md = await (await call('owner', routes.statutesExport.GET, 'GET', `${path}/export?format=md`)).text()
    // The headings carry a no-break space before the colon (French spacing): compare on flattened spaces
    expect(flat(md)).toMatch(/Article 3 : Dénomination/)
  })

  it('puts each filing and the paying up in the calendar and the tracker', async () => {
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const { computeDeadlines } = await import('@/lib/deadlines/engine')
    const { trackDeadlines } = await import('@/lib/declarations/load-declaration-statuses.service')
    const context = await loadDeadlineContext(ids.company)
    const filings = computeDeadlines({ ...context, from: '2026-01-01', to: '2031-12-31' }).filter((d) => d.ruleId === 'modification-societe')
    expect(filings.map((d) => [d.date, d.category])).toEqual([
      ['2026-10-01', 'juridique'],
      ['2026-11-01', 'juridique'],
      ['2026-11-02', 'juridique'],
      ['2026-11-05', 'juridique'],
    ])
    const tracked = await trackDeadlines(ids.company, context, filings, '2026-10-05')
    expect(tracked.map((d) => d.status.status)).toEqual(['overdue', 'todo', 'todo', 'filed'])
    expect(tracked[3].status).toMatchObject({ filedOn: '2026-10-05', filedFrom: 'company-changes' })
    const payUp = computeDeadlines({ ...context, from: '2026-01-01', to: '2031-12-31' }).filter((d) => d.ruleId === 'liberation-capital')
    // The incorporation capital is paid up: only the increase is left
    expect(payUp.map((d) => d.date)).toEqual(['2031-10-01'])
    expect(payUp[0].note).toMatch(/375,00.€ restent à libérer/)
  })

  it('cancels only the last decision, never a change the company data already follows', async () => {
    const view = await changes()
    const renamed = view.changes.find((c) => c.kind === 'name')!
    const cancelApplied = await call('owner', routes.change.DELETE, 'DELETE', `${base()}/company-changes/${renamed.id}`, undefined, { changeId: renamed.id })
    expect(cancelApplied.status).toBe(409)
    // A transformation recorded with the statutes: its registration (corporateActRegistrationOf) on the change and in the calendar
    const statutes = await record({ kind: 'statutes', decidedOn: '2026-10-05', articles: 'Article 1', description: 'Transformation en société anonyme.', registrableAct: 'transformation' })
    expect(statutes.status).toBe(201)
    const law = corporateActRegistrationOf({ asOf: '2026-10-05', act: 'transformation', byAct: true })
    if (!law) throw new Error('not held')
    expect((await changes()).changes.find((c) => c.id === statutes.body.id)?.registration).toMatchObject({ required: law.filing.required, deadline: law.filing.required ? law.filing.deadline : null })
    if (law.filing.required) expect((await loadRegistrationDeadlines(ids.company)).find((d) => d.key === statutes.body.id)?.legalDate).toBe(law.filing.deadline)
    expect((await record({ kind: 'statutes', decidedOn: '2026-10-05', articles: 'Article 1', description: 'x', registrableAct: 'merger' })).status).toBe(400)
    const president = view.changes.find((c) => c.kind === 'president')!
    expect((await call('owner', routes.change.DELETE, 'DELETE', `${base()}/company-changes/${president.id}`, undefined, { changeId: president.id })).status).toBe(409)
    expect((await call('accountant', routes.change.DELETE, 'DELETE', `${base()}/company-changes/${statutes.body.id}`, undefined, { changeId: statutes.body.id })).status).toBe(403)
    const cancelled = await call('owner', routes.change.DELETE, 'DELETE', `${base()}/company-changes/${statutes.body.id}`, undefined, { changeId: statutes.body.id })
    expect(cancelled.status).toBe(200)
    expect(await prisma.companyDecision.count({ where: { id: statutes.body.decisionId } })).toBe(0)
    expect(await prisma.companyChange.count({ where: { id: statutes.body.id } })).toBe(0)
    const incorporation = (await capital()).subscriptions.find((s) => s.origin === 'incorporation')!
    expect((await call('owner', routes.subscription.DELETE, 'DELETE', `${base()}/capital-payup/subscriptions/${incorporation.id}`, undefined, { subscriptionId: incorporation.id })).status).toBe(409)
    // Another company's change is not found
    expect((await call('outsider', routes.change.DELETE, 'DELETE', `${base()}/company-changes/${renamed.id}`, undefined, { changeId: renamed.id })).status).toBe(404)
  })

  it('keeps the rows consistent in the database', async () => {
    await expect(prisma.companyChange.create({ data: { companyId: ids.company, kind: 'name', decidedOn: day('2026-10-05'), effectiveOn: day('2026-10-01') } })).rejects.toThrow()
    await expect(prisma.companyChange.create({ data: { companyId: ids.company, kind: 'merger', decidedOn: day('2026-10-05'), effectiveOn: day('2026-10-05') } })).rejects.toThrow()
    await expect(prisma.capitalSubscription.create({ data: { companyId: ids.company, origin: 'increase', startsOn: day('2026-10-05'), nominal: 100, paidAtSubscription: 25 } })).rejects.toThrow()
    await expect(prisma.capitalSubscription.create({ data: { companyId: ids.company, origin: 'incorporation', startsOn: day('2026-10-05'), nominal: 100, paidAtSubscription: 150 } })).rejects.toThrow()
  })
})
