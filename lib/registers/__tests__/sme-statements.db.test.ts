/**
 * The états individuels IR-PME against PostgreSQL (session mocked, roles
 * from member rows; skipped without the server), on 5 October 2026 (clock
 * faked). Atelier Nova, SASU at the IS created on 1 March 2024 at 1 € a
 * share: Claire Martin subscribes the 1 000 shares of the capital initial,
 * half paid up, the other half called and paid on 10 February 2025; on
 * 4 May 2026 a capital increase of 500 shares at 1,20 € (0,20 € of premium)
 * is subscribed by Claire (already associé) for 300 and by Hugo Bernard
 * (newcomer) for 200, fully paid; a legal person subscribes nothing here.
 * Sources: CGI ann. III art. 46 AI bis; CGI art. 199 terdecies-0 A, I, A,
 * 1°, a and b. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('sme_statements')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import type { SmeStatementsView } from '../sme-statements.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: { list: Record<'GET', Handler>; file: Record<'GET', Handler> }

const USERS = {
  owner: { id: 'u-sme-owner', email: 'owner@sme.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-sme-viewer', email: 'viewer@sme.test', name: 'Lecteur', role: 'user' },
  outsider: { id: 'u-sme-outsider', email: 'other@sme.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS

const NOW = new Date('2026-10-05T09:00:00Z')
const ids = {} as Record<string, string>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

function call(who: Who, handler: Handler, path: string, params: Record<string, string> = {}) {
  state.user = { ...USERS[who] }
  return handler(new NextRequest(`http://localhost${path}`, { method: 'GET' }), { params: Promise.resolve({ id: ids.company, ...params }) })
}

async function seed() {
  for (const user of Object.values(USERS)) await prisma.user.create({ data: { id: user.id, email: user.email, name: user.name, role: user.role } })
  const company = await prisma.company.create({
    data: { name: 'Atelier Nova', slug: 'atelier-nova-sme', siren: '980000311', legalType: 'SASU', corporateTaxRegime: 'simplified', foundationDate: day('2024-03-01'), shareCapital: 1500, totalShares: 1500, shareNominalValue: 1 },
  })
  const seat = await prisma.address.create({ data: { companyId: company.id, street: '4 rue des Arts', postalCode: '69002', city: 'Lyon' } })
  await prisma.company.update({ where: { id: company.id }, data: { headquartersAddressId: seat.id, addressId: seat.id } })
  const other = await prisma.company.create({ data: { name: 'Autre', slug: 'autre-sme', siren: '980000312', legalType: 'SAS' } })
  await prisma.organization.create({ data: { id: 'org-sme-a', name: 'A', slug: 'org-sme-a', createdAt: new Date(), companyId: company.id } })
  await prisma.organization.create({ data: { id: 'org-sme-b', name: 'B', slug: 'org-sme-b', createdAt: new Date(), companyId: other.id } })
  const members: Array<[string, string, string]> = [
    [USERS.owner.id, 'org-sme-a', 'companyAdmin'],
    [USERS.viewer.id, 'org-sme-a', 'viewer'],
    [USERS.outsider.id, 'org-sme-b', 'companyAdmin'],
  ]
  for (const [userId, organizationId, role] of members) await prisma.member.create({ data: { id: `m-${userId}`, userId, organizationId, role, createdAt: new Date() } })
  const home = await prisma.address.create({ data: { companyId: company.id, street: '12 quai Saint-Antoine', postalCode: '69002', city: 'Lyon' } })
  const claireP = await prisma.person.create({ data: { companyId: company.id, firstName: 'Claire', name: 'Martin', birthDate: day('1980-04-02'), birthCity: 'Lyon', addressId: home.id } })
  const hugoP = await prisma.person.create({ data: { companyId: company.id, firstName: 'Hugo', name: 'Bernard' } })
  const claire = await prisma.shareholder.create({ data: { companyId: company.id, type: 'PHYSICAL', personId: claireP.id, sharePercentage: 86.67, numberOfShares: 1300 } })
  const hugo = await prisma.shareholder.create({ data: { companyId: company.id, type: 'PHYSICAL', personId: hugoP.id, sharePercentage: 13.33, numberOfShares: 200 } })
  // Capital initial: opening of the register on the creation day, half paid up then the call paid
  const opening = await prisma.shareMovement.create({ data: { companyId: company.id, number: 1, date: day('2024-03-01'), kind: 'opening', toShareholderId: claire.id, shares: 1000 } })
  const initial = await prisma.capitalSubscription.create({ data: { companyId: company.id, origin: 'incorporation', startsOn: day('2024-03-01'), nominal: 1000, paidAtSubscription: 500 } })
  await prisma.capitalCall.create({ data: { companyId: company.id, subscriptionId: initial.id, decidedOn: day('2025-01-10'), amount: 500, payBy: day('2025-02-28'), paidOn: day('2025-02-10') } })
  // Capital increase of 4 May 2026, fully paid: 300 shares for Claire, 200 for Hugo, at 1,20 €
  const decision = await prisma.companyDecision.create({ data: { companyId: company.id, number: 1, decidedOn: day('2026-05-04'), kind: 'capital-increase', title: 'Augmentation du capital' } })
  const change = await prisma.companyChange.create({ data: { companyId: company.id, kind: 'capital-increase', decidedOn: day('2026-05-04'), effectiveOn: day('2026-05-04'), decisionId: decision.id, appliedOn: day('2026-05-04') } })
  await prisma.capitalSubscription.create({ data: { companyId: company.id, origin: 'increase', changeId: change.id, startsOn: day('2026-05-04'), nominal: 500, paidAtSubscription: 500 } })
  const toClaire = await prisma.shareMovement.create({ data: { companyId: company.id, number: 2, date: day('2026-05-04'), kind: 'subscription', toShareholderId: claire.id, shares: 300, amount: 360, decisionId: decision.id } })
  const toHugo = await prisma.shareMovement.create({ data: { companyId: company.id, number: 3, date: day('2026-05-04'), kind: 'subscription', toShareholderId: hugo.id, shares: 200, amount: 240, decisionId: decision.id } })
  await prisma.companyChange.create({ data: { companyId: company.id, kind: 'purpose', decidedOn: day('2025-01-01'), effectiveOn: day('2025-01-01'), appliedOn: day('2025-01-01'), details: { newPurpose: 'Conception et vente de luminaires.' } } })
  Object.assign(ids, { company: company.id, other: other.id, opening: opening.id, toClaire: toClaire.id, toHugo: toHugo.id })
}

const base = () => `/api/companies/${ids.company}/registers`
const ALL = ['A1a', 'A1b', 'A1c', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10']

describe.skipIf(!available)('états individuels IR-PME (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('sme_statements')
    ;({ prisma } = await import('@/lib/prisma'))
    routes = {
      list: (await import('@/app/api/companies/[id]/registers/sme-statements/route')) as unknown as typeof routes.list,
      file: (await import('@/app/api/companies/[id]/registers/movements/[movementId]/sme-statement/route')) as unknown as typeof routes.file,
    }
    await seed()
  }, 60_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('lists the cash subscriptions of natural persons with their payments, conditions and proposed day', async () => {
    const response = await call('viewer', routes.list.GET, `${base()}/sme-statements`)
    expect(response.status).toBe(200)
    const view = (await response.json()) as SmeStatementsView
    expect(view.company).toMatchObject({ name: 'Atelier Nova', purpose: 'Conception et vente de luminaires.', address: '4 rue des Arts, 69002 Lyon' })
    expect(view.statements.map((s) => s.movementId)).toEqual([ids.opening, ids.toClaire, ids.toHugo])
    const [initial, claire, hugo] = view.statements
    expect(initial).toMatchObject({ origin: 'incorporation', amountCents: 100_000, unpaidCents: 0, deliverBy: '2025-04-15' })
    expect(initial.payments).toEqual([{ date: '2024-03-01', amountCents: 50_000 }, { date: '2025-02-10', amountCents: 50_000 }])
    expect(initial.subscriber).toMatchObject({ name: 'Claire Martin', address: '12 quai Saint-Antoine, 69002 Lyon', birthDate: '1980-04-02', birthPlace: 'Lyon' })
    expect(claire).toMatchObject({ origin: 'increase', sharesHeldBefore: 1000, amountCents: 36_000, payments: [{ date: '2026-05-04', amountCents: 36_000 }], deliverBy: '2027-04-15' })
    expect(claire.conditions.find((c) => c.id === 'A1b')).toMatchObject({ met: false })
    expect(claire.warnings[0]).toMatch(/Claire Martin était déjà associé avant cette augmentation de capital/)
    expect(hugo).toMatchObject({ sharesHeldBefore: 0, payments: [{ date: '2026-05-04', amountCents: 24_000 }] })
    expect(hugo.conditions.find((c) => c.id === 'A1b')).toMatchObject({ met: true })
    expect(hugo.warnings).toEqual([`L’adresse de Hugo Bernard n’est pas renseignée : l’état doit la mentionner (fiche de la personne).`])
    expect((await call('outsider', routes.list.GET, `${base()}/sme-statements`)).status).toBe(404)
  })

  it('generates the état as a PDF once every condition is answered, for the roles that export', async () => {
    const path = (movementId: string, yes: string[], no: string[]) => `${base()}/movements/${movementId}/sme-statement?yes=${yes.join(',')}&no=${no.join(',')}`
    const yes = ['A1a', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C10']
    const no = ['A1b', 'A1c', 'C9']
    const file = await call('owner', routes.file.GET, path(ids.opening, yes, no), { movementId: ids.opening })
    expect(file.status, file.status === 200 ? "" : await file.clone().text()).toBe(200)
    expect(file.headers.get('content-type')).toBe('application/pdf')
    const text = ((await pdfTextLines(new Uint8Array(await file.arrayBuffer()))) ?? []).join(' ').replace(/\s+/g, ' ')
    expect(text).toMatch(/ÉTAT INDIVIDUEL/i)
    expect(text).toMatch(/Claire Martin/)
    expect(text).toMatch(/Conception et vente de luminaires/)
    expect(text).toMatch(/10\/02\/2025/)
    expect(text).toMatch(/15\/04\/2025/)
    // A condition left unanswered: 400 naming it
    const missing = await call('owner', routes.file.GET, path(ids.opening, yes, ['A1b', 'A1c']), { movementId: ids.opening })
    expect(missing.status).toBe(400)
    expect(await missing.json()).toMatchObject({ error: expect.stringContaining('C9'), missing: ['C9'] })
    expect((await call('viewer', routes.file.GET, path(ids.opening, yes, no), { movementId: ids.opening })).status).toBe(403)
    // A movement that is no cash subscription of a natural person, or another company's: 404
    expect((await call('owner', routes.file.GET, path('nope', ALL, []), { movementId: 'nope' })).status).toBe(404)
  })
})
