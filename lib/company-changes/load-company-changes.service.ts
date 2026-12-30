/**
 * Reads the changes of the company and its cash capital not fully paid up
 * (docs/modifications-societe.md): each change with its decision, the step
 * reached, the legal notice to publish, the documents to file and the
 * deadline (lib/company-changes/rules.ts); each subscription not fully paid
 * with its calls, against the balances of 109 and 4562 in the books.
 */

import type { Prisma } from '@prisma/client'
import * as Ccom_r123_72 from '@kledg/law/Ccom_r123_72'
import { date, isoDate } from '@kledg/law/valeurs'
import { corporateActOf } from '@/lib/registration-duties/rules'
import { prisma } from '@/lib/prisma'
import { todayParis } from '@/lib/accounting/entry-date'
import { NotFoundError } from '@/lib/accounting/errors'
import { nominalCents } from '@/lib/registers/record-share-movement.service'
import { isSoleAssociate, loadRegisterData, type RegisterData } from '@/lib/registers/register-data'
import { holdingsAt, totalShares } from '@/lib/registers/share-ledger'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { CHANGE_LABELS, type ChangeKind, type ChangeStep } from './kinds'
import {
  addressLine,
  applyBlocker,
  filingChecklist,
  filingDeadlineOf,
  noticeText,
  stepOf,
  subscriptionStates,
  type CallRow,
  type ChangeContext,
  type NoticeCompany,
  type PreviousMentions,
  type StoredChange,
  type SubscriptionRow,
  type SubscriptionState,
} from './rules'
import type { ChangeBody } from './schemas'

type Db = Prisma.TransactionClient | typeof prisma

const day = (d: Date | null | undefined) => calendarDayOf(d) as string
const cents = (d: { toString(): string } | null | undefined) => (d === null || d === undefined ? null : parseCents(d.toString()))

export const MAX_CHANGES = 500

/** The président in office on `asOf`, from the register of decisions. */
export function presidentOn(data: RegisterData, asOf: string): string | null {
  const reps = data.boInput.representatives.filter((r) => r.from <= asOf && (r.to === null || r.to >= asOf))
  return reps[reps.length - 1]?.person.name ?? null
}

/** The company as a legal notice and a decision need it on `asOf`. */
export async function loadChangeContext(db: Db, companyId: string, asOf: string, today: string): Promise<ChangeContext & { data: RegisterData; soleAssociate: boolean; company: NoticeCompany & { headquartersAddressId: string | null } }> {
  const company = await db.company.findUnique({
    where: { id: companyId },
    select: { name: true, legalType: true, siren: true, shareCapital: true, totalShares: true, headquartersAddressId: true, headquartersAddress: { select: { street: true, street2: true, postalCode: true, city: true, country: true } } },
  })
  if (!company) throw new NotFoundError('Société non trouvée')
  const data = await loadRegisterData(db, companyId, today)
  const nominal = await nominalCents(db as Prisma.TransactionClient, companyId)
  const shares = data.movements.length > 0 ? totalShares(holdingsAt(data.movements, asOf)) : (company.totalShares ?? null)
  const capitalCents = shares !== null && nominal !== null ? shares * nominal : cents(company.shareCapital)
  const president = presidentOn(data, asOf)
  const rcsCity = await rcsCityOf(db, companyId)
  const previous: PreviousMentions = { name: company.name, address: addressLine(company.headquartersAddress), capitalCents, shares, president }
  return {
    nominalCents: nominal,
    previous,
    presidentName: president,
    data,
    soleAssociate: isSoleAssociate(data, asOf),
    company: { name: company.name, legalType: company.legalType ?? null, capitalCents, address: addressLine(company.headquartersAddress), siren: company.siren, rcsCity, headquartersAddressId: company.headquartersAddressId },
  }
}

/** The city of the greffe the approval of the accounts recorded last (Company has no field for it). */
async function rcsCityOf(db: Db, companyId: string): Promise<string | null> {
  const approvals = await db.accountsApproval.findMany({ where: { companyId }, orderBy: { updatedAt: 'desc' }, take: 5, select: { details: true } })
  for (const a of approvals) {
    const city = (a.details as Record<string, unknown> | null)?.rcsCity
    if (typeof city === 'string' && city.trim()) return city.trim()
  }
  return null
}

export const CHANGE_SELECT = {
  id: true,
  kind: true,
  decidedOn: true,
  effectiveOn: true,
  details: true,
  previous: true,
  appliedOn: true,
  noticePublishedOn: true,
  noticeMedium: true,
  filedOn: true,
  note: true,
  createdAt: true,
  decision: { select: { id: true, number: true, title: true } },
  subscription: { select: { id: true } },
} satisfies Prisma.CompanyChangeSelect

type ChangeRecord = Prisma.CompanyChangeGetPayload<{ select: typeof CHANGE_SELECT }>

export function storedChangeOf(r: ChangeRecord): StoredChange {
  return {
    id: r.id,
    kind: r.kind as ChangeKind,
    decidedOn: day(r.decidedOn),
    effectiveOn: day(r.effectiveOn),
    details: r.details as unknown as ChangeBody,
    previous: (r.previous ?? {}) as PreviousMentions,
    decisionNumber: r.decision?.number ?? null,
    appliedOn: r.appliedOn ? day(r.appliedOn) : null,
    noticePublishedOn: r.noticePublishedOn ? day(r.noticePublishedOn) : null,
    noticeMedium: r.noticeMedium,
    filedOn: r.filedOn ? day(r.filedOn) : null,
  }
}

function registrationOf(change: StoredChange): ChangeView['registration'] {
  const view = corporateActOf(change)
  return view ? { required: view.required, deadline: view.deadline, message: view.message } : null
}

export interface ChangeView extends StoredChange {
  title: string
  step: ChangeStep
  decisionId: string | null
  note: string | null
  /** Last day to file on the guichet unique (R123-66, R123-105); null for a decision before the versions @kledg/law holds. */
  filingDeadline: string | null
  /** Last day to ask the registration at the greffe of the new seat (R123-72), on a transfer to another greffe; null otherwise or before the versions held. */
  newRegistrationDeadline: string | null
  /** The notice to publish, one line each (R210-9). */
  notice: string[]
  /** The documents to file (R123-105, A123-45). */
  checklist: string[]
  /** Why the company data does not follow the change yet; null once applied or when it can be. */
  applyBlocker: string | null
  overdue: boolean
  /** Whether the act of the change must be registered, by when, and its duty (Cgi_635.enregistrement, Cgi_638_a.declarationDOperation, Cgi_810.apport of @kledg/law, CGI art. 635, 810 to 816); null for a change that is not such an act. */
  registration: { required: boolean; deadline: string | null; message: string } | null
}

export function changeViewOf(r: ChangeRecord, company: NoticeCompany, soleAssociate: boolean, today: string): ChangeView {
  const change = storedChangeOf(r)
  const filingDeadline = filingDeadlineOf(change)
  const d = change.details
  // A seat moved to the area of another greffe: a new registration within the month (C. com. R123-72, Ccom_r123_72.transfertDansUnAutreRessort)
  const registration = d.kind === 'seat' && d.otherGreffe ? Ccom_r123_72.transfertDansUnAutreRessort({ dateAppreciationIn: date(change.effectiveOn), dejaImmatriculeeDansLeRessortIn: false }) : null
  return {
    ...change,
    title: CHANGE_LABELS[change.kind],
    step: stepOf(change),
    decisionId: r.decision?.id ?? null,
    note: r.note,
    filingDeadline,
    newRegistrationDeadline: registration?.applicable && registration.nouvelleImmatriculation ? isoDate(registration.dateLimite) : null,
    notice: noticeText(change, { ...company, rcsCity: company.rcsCity ?? d.rcsCity ?? null }, soleAssociate),
    checklist: filingChecklist(change, today),
    applyBlocker: change.appliedOn ? null : applyBlocker(change, today),
    overdue: !change.filedOn && filingDeadline !== null && filingDeadline < today,
    registration: registrationOf(change),
  }
}

export interface CompanyChangesView {
  today: string
  company: NoticeCompany
  president: string | null
  soleAssociate: boolean
  nominalCents: number | null
  changes: ChangeView[]
}

/** The changes of the company, the latest decided first. */
export async function loadCompanyChanges(companyId: string, now?: Date): Promise<CompanyChangesView> {
  const today = todayParis(now)
  const ctx = await loadChangeContext(prisma, companyId, today, today)
  const rows = await prisma.companyChange.findMany({ where: { companyId }, orderBy: [{ decidedOn: 'desc' }, { createdAt: 'desc' }], take: MAX_CHANGES, select: CHANGE_SELECT })
  return {
    today,
    company: ctx.company,
    president: ctx.presidentName,
    soleAssociate: ctx.soleAssociate,
    nominalCents: ctx.nominalCents,
    changes: rows.map((r) => changeViewOf(r, ctx.company, ctx.soleAssociate, today)),
  }
}

/** One change, with its notice and checklist. */
export async function loadCompanyChange(companyId: string, changeId: string, now?: Date): Promise<ChangeView> {
  const today = todayParis(now)
  const row = await prisma.companyChange.findFirst({ where: { id: changeId, companyId }, select: CHANGE_SELECT })
  if (!row) throw new NotFoundError('Modification introuvable')
  const ctx = await loadChangeContext(prisma, companyId, today, today)
  return changeViewOf(row, ctx.company, ctx.soleAssociate, today)
}

// ------------------------------------------------------------------ capital paid up

export const SUBSCRIPTION_SELECT = { id: true, origin: true, changeId: true, startsOn: true, nominal: true, paidAtSubscription: true, note: true } satisfies Prisma.CapitalSubscriptionSelect
export const CALL_SELECT = { id: true, subscriptionId: true, decidedOn: true, amount: true, payBy: true, paidOn: true, decision: { select: { number: true } } } satisfies Prisma.CapitalCallSelect

export function subscriptionRowOf(r: Prisma.CapitalSubscriptionGetPayload<{ select: typeof SUBSCRIPTION_SELECT }>): SubscriptionRow {
  return {
    id: r.id,
    origin: r.origin === 'increase' ? 'increase' : 'incorporation',
    changeId: r.changeId,
    startsOn: day(r.startsOn),
    nominalCents: cents(r.nominal) ?? 0,
    paidAtSubscriptionCents: cents(r.paidAtSubscription) ?? 0,
    note: r.note,
  }
}

export function callRowOf(r: Prisma.CapitalCallGetPayload<{ select: typeof CALL_SELECT }>): CallRow {
  return { id: r.id, subscriptionId: r.subscriptionId, decidedOn: day(r.decidedOn), amountCents: cents(r.amount) ?? 0, payBy: day(r.payBy), paidOn: r.paidOn ? day(r.paidOn) : null, decisionNumber: r.decision?.number ?? null }
}

export async function loadSubscriptionStates(db: Db, companyId: string): Promise<SubscriptionState[]> {
  const [subs, calls] = await Promise.all([
    db.capitalSubscription.findMany({ where: { companyId }, orderBy: { startsOn: 'asc' }, take: 100, select: SUBSCRIPTION_SELECT }),
    db.capitalCall.findMany({ where: { companyId }, orderBy: { decidedOn: 'asc' }, take: 1_000, select: CALL_SELECT }),
  ])
  return subscriptionStates(subs.map(subscriptionRowOf), calls.map(callRowOf))
}

export interface CapitalPayUpView {
  today: string
  president: string | null
  subscriptions: SubscriptionState[]
  uncalledCents: number
  calledUnpaidCents: number
  /** The balances of 109 and 4562 in the validated and draft entries of the latest fiscal year, when one exists. */
  books: { fiscalYearId: string; endDate: string; uncalledCents: number; calledUnpaidCents: number } | null
  warnings: string[]
}

/** Debit balance of the accounts under a root, in cents, over a fiscal year. */
async function debitBalance(companyId: string, fiscalYearId: string, root: string): Promise<number> {
  const agg = await prisma.entryLine.aggregate({
    where: { accountFiscalYearId: fiscalYearId, account: { companyId, code: { startsWith: root } } },
    _sum: { debit: true, credit: true },
  })
  return (cents(agg._sum.debit) ?? 0) - (cents(agg._sum.credit) ?? 0)
}

export async function loadCapitalPayUp(companyId: string, now?: Date): Promise<CapitalPayUpView> {
  const today = todayParis(now)
  const [subscriptions, data, fy] = await Promise.all([
    loadSubscriptionStates(prisma, companyId),
    loadRegisterData(prisma, companyId, today),
    prisma.fiscalYear.findFirst({ where: { companyId, startDate: { lte: new Date(`${today}T00:00:00.000Z`) } }, orderBy: { startDate: 'desc' }, select: { id: true, endDate: true } }),
  ])
  const uncalledCents = subscriptions.reduce((s, x) => s + x.uncalledCents, 0)
  const calledUnpaidCents = subscriptions.reduce((s, x) => s + x.calledUnpaidCents, 0)
  const books = fy ? { fiscalYearId: fy.id, endDate: day(fy.endDate), uncalledCents: await debitBalance(companyId, fy.id, '109'), calledUnpaidCents: await debitBalance(companyId, fy.id, '4562') } : null
  const warnings: string[] = []
  for (const s of subscriptions) {
    if (s.unpaidCents > 0 && s.deadline < today) warnings.push(`Le délai de cinq ans pour libérer le capital souscrit le ${s.startsOn.split('-').reverse().join('/')} a expiré le ${s.deadline.split('-').reverse().join('/')} : tout intéressé peut demander en justice la libération (C. com., art. L225-3 et L225-144).`)
  }
  if (books && (books.uncalledCents !== uncalledCents || books.calledUnpaidCents !== calledUnpaidCents)) {
    warnings.push('Les comptes 109 et 4562 de l’exercice ne correspondent pas au capital non libéré suivi ici : préparez les écritures manquantes ou vérifiez les écritures saisies.')
  }
  return { today, president: presidentOn(data, today), subscriptions, uncalledCents, calledUnpaidCents, books, warnings }
}
