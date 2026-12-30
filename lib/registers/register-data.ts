/**
 * Reads what the registers are built from, for one company (the one the
 * route resolved): the movements of the share register, the holders, the
 * decisions, the controls and declarations of the beneficial owners. Every
 * query is scoped by the company and bounded. Used by the page, the
 * exports, the services that inscribe and the deadline calendar, so the
 * beneficial owners are derived the same way everywhere.
 */

import * as Ccom_l223_1 from '@kledg/law/Ccom_l223_1'
import * as Ccom_l227_1 from '@kledg/law/Ccom_l227_1'
import * as Monetaire_et_financier_r561_1 from '@kledg/law/Monetaire_et_financier_r561_1'
import { date, integer, UNIT } from '@kledg/law/valeurs'
import type { Db } from '@/lib/approved-state/targets'
import { addIsoDays, calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { ownerHistory, type BoControl, type BoHolder, type BoInput, type BoPerson, type BoRepresentative, type ControlCriterion, type OwnerPeriod } from './beneficial-owners'
import { holdingsAt, type LedgerMovement, type MovementKind } from './share-ledger'
import type { DecisionKind } from './schemas'
import { shareRegistrationFactsOf, type ShareRegistrationFacts } from '@/lib/registration-duties/schemas'

export const MAX_MOVEMENTS = 5_000
export const MAX_DECISIONS = 2_000
export const MAX_HOLDERS = 500
export const MAX_CONTROLS = 200

const day = (value: Date) => calendarDayOf(value) as string

export const MOVEMENT_SELECT = {
  id: true,
  number: true,
  date: true,
  kind: true,
  fromShareholderId: true,
  toShareholderId: true,
  shares: true,
  shareCategory: true,
  firstShareNumber: true,
  lastShareNumber: true,
  amount: true,
  orderDate: true,
  pledgee: true,
  releasesId: true,
  decisionId: true,
  registrationFacts: true,
  note: true,
  createdAt: true,
} as const

export interface MovementRow extends LedgerMovement {
  shareCategory: string
  firstShareNumber: number | null
  lastShareNumber: number | null
  amountCents: number | null
  orderDate: string | null
  pledgee: string | null
  decisionId: string | null
  /** For a transfer: the case of CGI art. 726, II and a real-estate company recorded with it; null: not said. */
  registration: ShareRegistrationFacts | null
  note: string | null
}

type MovementRecord = {
  id: string
  number: number
  date: Date
  kind: string
  fromShareholderId: string | null
  toShareholderId: string | null
  shares: number
  shareCategory: string
  firstShareNumber: number | null
  lastShareNumber: number | null
  amount: { toString(): string } | null
  orderDate: Date | null
  pledgee: string | null
  releasesId: string | null
  decisionId: string | null
  registrationFacts?: unknown
  note: string | null
}

export function movementOf(r: MovementRecord): MovementRow {
  return {
    id: r.id,
    number: r.number,
    date: day(r.date),
    kind: r.kind as MovementKind,
    fromId: r.fromShareholderId,
    toId: r.toShareholderId,
    shares: r.shares,
    releasesId: r.releasesId,
    shareCategory: r.shareCategory,
    firstShareNumber: r.firstShareNumber,
    lastShareNumber: r.lastShareNumber,
    amountCents: r.amount === null ? null : parseCents(r.amount.toString()),
    orderDate: r.orderDate ? day(r.orderDate) : null,
    pledgee: r.pledgee,
    decisionId: r.decisionId,
    registration: shareRegistrationFactsOf(r.registrationFacts),
    note: r.note,
  }
}

export async function loadMovements(db: Db, companyId: string): Promise<MovementRow[]> {
  const rows = await db.shareMovement.findMany({ where: { companyId }, orderBy: { number: 'asc' }, take: MAX_MOVEMENTS, select: MOVEMENT_SELECT })
  return rows.map(movementOf)
}

export interface HolderRow {
  id: string
  name: string
  kind: 'natural' | 'legal'
  personId: string | null
  companyShareholderId: string | null
  siret: string | null
  /** As the capital table holds it. */
  numberOfShares: number | null
  sharePercentHundredths: number
  person: { firstName: string; name: string; usualName: string | null; birthDate: string | null; birthCity: string | null; birthDepartment: string | null; birthCountry: string | null; address: string | null } | null
  companySiren: string | null
}

type AddressRow = { street: string; street2: string | null; postalCode: string; city: string; country: string } | null
export const addressText = (a: AddressRow) => (a ? [a.street, a.street2, `${a.postalCode} ${a.city}`, a.country === 'FR' ? null : a.country].filter(Boolean).join(', ') : null)
const ADDRESS = { select: { street: true, street2: true, postalCode: true, city: true, country: true } } as const

/** The person as one key across rows: same names and birth day are the same person. */
export function personKey(p: { firstName: string; name: string; birthDate?: string | null }): string {
  return `${p.firstName} ${p.name}`.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim() + (p.birthDate ? `|${p.birthDate}` : '')
}

export async function loadHolders(db: Db, companyId: string): Promise<HolderRow[]> {
  const rows = await db.shareholder.findMany({
    where: { companyId },
    orderBy: { createdAt: 'asc' },
    take: MAX_HOLDERS,
    select: {
      id: true,
      type: true,
      name: true,
      siret: true,
      personId: true,
      companyShareholderId: true,
      numberOfShares: true,
      sharePercentage: true,
      person: { select: { firstName: true, name: true, usualName: true, birthDate: true, birthCity: true, birthDepartment: true, birthCountry: true, address: ADDRESS } },
      companyShareholder: { select: { name: true, siren: true } },
    },
  })
  return rows.map((r) => {
    const person = r.person
      ? {
          firstName: r.person.firstName,
          name: r.person.name,
          usualName: r.person.usualName,
          birthDate: calendarDayOf(r.person.birthDate),
          birthCity: r.person.birthCity,
          birthDepartment: r.person.birthDepartment,
          birthCountry: r.person.birthCountry,
          address: addressText(r.person.address),
        }
      : null
    return {
      id: r.id,
      name: person ? `${person.firstName} ${person.usualName || person.name}`.trim() : (r.companyShareholder?.name ?? r.name ?? 'Personne morale'),
      kind: r.type === 'PHYSICAL' ? 'natural' : 'legal',
      personId: r.personId,
      companyShareholderId: r.companyShareholderId,
      siret: r.siret,
      numberOfShares: r.numberOfShares,
      sharePercentHundredths: parseCents(r.sharePercentage.toString()) ?? 0,
      person,
      companySiren: r.companyShareholder?.siren ?? null,
    }
  })
}

export interface DecisionRow {
  id: string
  number: number
  decidedOn: string
  kind: DecisionKind
  title: string
  blocks: unknown
  details: Record<string, unknown>
  fiscalYearId: string | null
  distributionId: string | null
  createdAt: string
}

export async function loadDecisions(db: Db, companyId: string): Promise<DecisionRow[]> {
  const rows = await db.companyDecision.findMany({
    where: { companyId },
    orderBy: { number: 'asc' },
    take: MAX_DECISIONS,
    select: { id: true, number: true, decidedOn: true, kind: true, title: true, blocks: true, details: true, fiscalYearId: true, distributionId: true, createdAt: true },
  })
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    decidedOn: day(r.decidedOn),
    kind: r.kind as DecisionKind,
    title: r.title,
    blocks: r.blocks,
    details: r.details && typeof r.details === 'object' && !Array.isArray(r.details) ? (r.details as Record<string, unknown>) : {},
    fiscalYearId: r.fiscalYearId,
    distributionId: r.distributionId,
    createdAt: r.createdAt.toISOString(),
  }))
}

export interface ControlRow extends BoControl {
  personId: string | null
}

export async function loadControls(db: Db, companyId: string): Promise<ControlRow[]> {
  const rows = await db.beneficialOwnerControl.findMany({
    where: { companyId },
    orderBy: [{ startedOn: 'asc' }, { createdAt: 'asc' }],
    take: MAX_CONTROLS,
    select: { id: true, personId: true, name: true, criterion: true, percentBp: true, description: true, nationality: true, startedOn: true, endedOn: true, person: { select: { firstName: true, name: true, birthDate: true } } },
  })
  return rows.map((r) => ({
    id: r.id,
    personId: r.personId,
    person: { key: r.person ? personKey({ firstName: r.person.firstName, name: r.person.name, birthDate: calendarDayOf(r.person.birthDate) }) : personKey({ firstName: '', name: r.name }), personId: r.personId, name: r.name },
    criterion: r.criterion as ControlCriterion,
    percentBp: r.percentBp,
    description: r.description,
    nationality: r.nationality,
    startedOn: day(r.startedOn),
    endedOn: r.endedOn ? day(r.endedOn) : null,
  }))
}

/** The présidents of the register of decisions, from their appointment to the end of their functions. */
export function representativesOf(decisions: readonly DecisionRow[], persons: ReadonlyMap<string, { firstName: string; name: string; birthDate: string | null }>, title: string): BoRepresentative[] {
  const out: BoRepresentative[] = []
  for (const d of decisions) {
    const det = d.details
    const name = typeof det.name === 'string' ? det.name : ''
    const personId = typeof det.personId === 'string' ? det.personId : null
    const known = personId ? persons.get(personId) : undefined
    const key = known ? personKey(known) : personKey({ firstName: '', name })
    if (d.kind === 'president-appointment') {
      const from = typeof det.startsOn === 'string' ? det.startsOn : d.decidedOn
      // A SAS has one président (C. com. L227-6): an appointment ends the functions of the one in office the day before
      if (title === 'président') for (const r of out) if (r.to === null && r.from < from) r.to = addIsoDays(from, -1)
      out.push({ person: { key, personId, name }, title, legalPerson: det.legalPerson === true, from, to: null })
    } else if (d.kind === 'president-revocation') {
      const open = [...out].reverse().find((r) => r.to === null && r.person.key === key)
      if (open) open.to = typeof det.endsOn === 'string' ? det.endsOn : d.decidedOn
    }
  }
  return out
}

export interface RegisterData {
  legalType: string | null
  movements: MovementRow[]
  holders: HolderRow[]
  decisions: DecisionRow[]
  controls: ControlRow[]
  declarations: Array<{ effectiveOn: string; declaredOn: string; note: string | null; owners: unknown }>
  boInput: BoInput
}

export async function loadRegisterData(db: Db, companyId: string, today: string): Promise<RegisterData> {
  const [company, movements, holders, decisions, controls, declarations] = await Promise.all([
    db.company.findUnique({ where: { id: companyId }, select: { legalType: true } }),
    loadMovements(db, companyId),
    loadHolders(db, companyId),
    loadDecisions(db, companyId),
    loadControls(db, companyId),
    db.beneficialOwnerDeclaration.findMany({ where: { companyId }, orderBy: { effectiveOn: 'asc' }, take: 1_000, select: { effectiveOn: true, declaredOn: true, note: true, owners: true } }),
  ])
  const legalType = company?.legalType ?? null
  const personIds = [...new Set(decisions.flatMap((d) => (typeof d.details.personId === 'string' ? [d.details.personId] : [])))]
  const persons = personIds.length
    ? await db.person.findMany({ where: { id: { in: personIds }, companyId }, take: personIds.length, select: { id: true, firstName: true, name: true, birthDate: true } })
    : []
  const personMap = new Map(persons.map((p) => [p.id, { firstName: p.firstName, name: p.name, birthDate: calendarDayOf(p.birthDate) }]))
  const boHolders: BoHolder[] = holders.map((h) => ({
    shareholderId: h.id,
    name: h.name,
    kind: h.kind,
    person: h.person ? ({ key: personKey({ firstName: h.person.firstName, name: h.person.name, birthDate: h.person.birthDate }), personId: h.personId, name: h.name } satisfies BoPerson) : null,
  }))
  const title = fallbackTitle(legalType, today)
  return {
    legalType,
    movements,
    holders,
    decisions,
    controls,
    declarations: declarations.map((d) => ({ effectiveOn: day(d.effectiveOn), declaredOn: day(d.declaredOn), note: d.note, owners: d.owners })),
    boInput: { movements, holders: boHolders, controls, representatives: representativesOf(decisions, personMap, title), lawAsOf: today },
  }
}

/** Kledg's legal types by the forms of CMF R561-1, al. 2 (SASU and SELAS: an SAS; EURL and SELARL: a SARL; SCI: a société civile). */
const BO_FORMS: Record<string, Monetaire_et_financier_r561_1.FormeDeSociete> = {
  SNC: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteEnNomCollectif(UNIT),
  SCS: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteEnCommanditeSimple(UNIT),
  SARL: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteAResponsabiliteLimitee(UNIT),
  EURL: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteAResponsabiliteLimitee(UNIT),
  SELARL: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteAResponsabiliteLimitee(UNIT),
  SCA: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteEnCommanditeParActions(UNIT),
  SC: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteCivile(UNIT),
  SCI: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteCivile(UNIT),
  SA: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteAnonymeAConseilDAdministration(UNIT),
  SAS: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteParActionsSimplifiee(UNIT),
  SASU: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteParActionsSimplifiee(UNIT),
  SELAS: Monetaire_et_financier_r561_1.FormeDeSociete.SocieteParActionsSimplifiee(UNIT),
}

const TITLES: Record<Monetaire_et_financier_r561_1.Qualite['tag'], string> = {
  Gerant: 'gérant',
  DirecteurGeneral: 'directeur général',
  DirecteurGeneralUnique: 'directeur général unique',
  PresidentDuDirectoire: 'président du directoire',
  President: 'président',
}

/**
 * The title of the legal representative declared when no one passes the
 * threshold (Monetaire_et_financier_r561_1.representantsLegaux of @kledg/law, CMF R561-1, al. 2): the
 * président of an SAS, the gérant of a SARL; Kledg follows the président
 * the register appoints (no directeur général in the simple case).
 */
export function fallbackTitle(legalType: string | null, asOf: string): string {
  const form = legalType && Object.hasOwn(BO_FORMS, legalType) ? BO_FORMS[legalType] : Monetaire_et_financier_r561_1.FormeDeSociete.AutreForme(UNIT)
  const law = Monetaire_et_financier_r561_1.representantsLegaux({ dateAppreciationIn: date(asOf), formeIn: form })
  const first = law.applicable ? law.qualites[0] : undefined
  return first ? TITLES[first.tag] : 'représentant légal'
}

/** The periods of the beneficial owners with the declaration recorded for each change (lib/deadlines reads them). */
export function ownerPeriods(data: RegisterData, today: string): Array<OwnerPeriod & { declaredOn: string | null; declarationNote: string | null }> {
  const declared = new Map(data.declarations.map((d) => [d.effectiveOn, d]))
  return ownerHistory(data.boInput, today).map((p) => ({ ...p, declaredOn: declared.get(p.effectiveOn)?.declaredOn ?? null, declarationNote: declared.get(p.effectiveOn)?.note ?? null }))
}

/** Whether the company has a single associé on `asOf` (Ccom_l223_1.associeUnique or Ccom_l227_1.associeUnique of @kledg/law), from the register, else the capital table. */
export function isSoleAssociate(data: Pick<RegisterData, 'legalType' | 'movements' | 'holders'>, asOf: string): boolean {
  const holdings = holdingsAt(data.movements, asOf)
  const associates = data.movements.length > 0 ? [...holdings.values()].filter((h) => h.shares > 0).length : data.holders.filter((h) => h.sharePercentHundredths > 0 || (h.numberOfShares ?? 0) > 0).length
  const args = { dateAppreciationIn: date(asOf), nombreDAssociesIn: integer(Math.max(associates, 1)) }
  const law = ['SARL', 'EURL', 'SELARL'].includes(data.legalType ?? '') ? Ccom_l223_1.associeUnique(args) : Ccom_l227_1.associeUnique(args)
  if (law.applicable) return law.associeUnique
  return data.legalType === 'SASU' || data.legalType === 'EURL'
}
