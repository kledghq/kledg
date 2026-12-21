/**
 * Signalements d'évènement of the DSN (docs/paie.md): the work stoppages of
 * the employees, the signalement of each (nature 04) and of an early return
 * (05), and the signalement of the end of a contract (fin du contrat de
 * travail unique, 07) from the pay of its last month. A signalement exported
 * again replaces the last one sent (annule et remplace intégral, no time
 * limit: cahier technique §1.4.3.4); the one of an end of contract can also
 * be cancelled. Every file stays in dsn_files.
 */

import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, isoDateToUtc, parisIsoDay } from '@/lib/utils/date'
import { contractKindOf } from '../officer'
import { parseCents } from '@/lib/utils/money'
import { stoppageSickPay, type StoppageFacts, type StoppageSickPay } from '../compute-payslip'
import { ExportSignalQuerySchema, UpdateWorkStoppageBodySchema, WorkStoppageBodySchema, type ExportSignalQuery, type UpdateWorkStoppageBody, type WorkStoppageBody } from '../schemas'
import { DECLARATION_TYPE, STOPPAGE_REASONS } from './codes'
import { earlyReturnDeadlineOf, endOfContractDeadlineOf, workStoppageDeadlineOf, type EventDeadlineView, type EventEmployer } from './deadline'
import { CONTRACT_SELECT, declarationOf, DSN_CONTENT_TYPE, employeeOf, employerOf, latin1Bytes, monthlyInputOf, nextOrderNumber, REAL, type DsnExport } from './dsn.service'
import { writeEndOfContractSignal, writeWorkStoppageSignal, type WorkStoppageFacts } from './write-signal'

export type SignalKind = 'work_stoppage' | 'work_return' | 'end_of_contract'

/** The last real signalement of an event: what a new one replaces, and when it was made. */
export interface SignalSent {
  orderNumber: number
  createdOn: string
  type: 'normal' | 'replace' | 'cancel'
}

export interface WorkStoppageView {
  id: string
  contractId: string
  employeeName: string
  reason: string
  reasonLabel: string
  lastWorkedDay: string
  expectedEndDate: string
  knownOn: string
  accidentDate: string | null
  subrogation: boolean
  subrogationStartDate: string | null
  subrogationEndDate: string | null
  returnDate: string | null
  returnReason: string | null
  /** The return comes before the expected end: a signalement of the return is due. */
  earlyReturn: boolean
  stoppageSignal: SignalSent | null
  returnSignal: SignalSent | null
  /** Last day to send each signalement (CSS art. R133-14, II, @kledg/law); null without a deadline to show. */
  stoppageDeadline: EventDeadlineView | null
  returnDeadline: EventDeadlineView | null
  /** The medical certificate reached the employer within 48 hours (C. trav. art. L1226-1). */
  certifiedWithin48Hours: boolean
  /** The employer's sick pay over the whole stoppage (C. trav. art. L1226-1, D1226-1 to D1226-4); null for another motif. */
  sickPay: StoppageSickPay | null
}

export interface ContractEndView {
  contractId: string
  employeeName: string
  endDate: string
  endReason: string | null
  noticeType: string | null
  /** The pay of the month of the end is computed in Kledg: the signalement can be made. */
  payComputed: boolean
  signal: SignalSent | null
  /** Last day to send the signalement of the end (CSS art. R133-14, II, @kledg/law). */
  deadline: EventDeadlineView | null
}

const MAX_ROWS = 500

const STOPPAGE_SELECT = {
  id: true,
  contractId: true,
  reason: true,
  lastWorkedDay: true,
  expectedEndDate: true,
  knownOn: true,
  accidentDate: true,
  subrogation: true,
  subrogationStartDate: true,
  subrogationEndDate: true,
  returnDate: true,
  returnReason: true,
  certifiedWithin48Hours: true,
  contract: { select: { kind: true, startDate: true, monthlyGross: true, employee: { select: { firstName: true, lastName: true } } } },
} as const

const TYPES: Record<string, SignalSent['type']> = { [DECLARATION_TYPE.normal]: 'normal', [DECLARATION_TYPE.replace]: 'replace', [DECLARATION_TYPE.cancel]: 'cancel' }

async function lastSignals(companyId: string, where: { workStoppageId?: { in: string[] }; contractId?: { in: string[] } }) {
  const files = await prisma.dsnFile.findMany({
    where: { companyId, ...REAL, kind: { in: ['work_stoppage', 'work_return', 'end_of_contract'] }, ...where },
    select: { id: true, kind: true, workStoppageId: true, contractId: true, declarationType: true, orderNumber: true, createdOn: true, content: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: MAX_ROWS * 4,
  })
  const last = new Map<string, (typeof files)[number]>()
  for (const f of files) {
    const key = `${f.kind}:${f.workStoppageId ?? f.contractId}`
    if (!last.has(key)) last.set(key, f)
  }
  return last
}

const sentOf = (file: { declarationType: string; orderNumber: number | null; createdOn: Date | null; content: string } | undefined): SignalSent | null =>
  file ? { ...declarationOf(file), type: TYPES[file.declarationType] ?? 'normal' } : null

const day = (value: Date | null) => calendarDayOf(value)

/**
 * The employer's facts of the month of an event, which its deadline depends on: the headcount recorded on that
 * month's pay, else on the last month computed before it, else the number of contracts; paid in the same month
 * unless that month's payment date falls in the next one.
 */
async function employerOfMonths(companyId: string): Promise<(day: string) => EventEmployer> {
  const [periods, contracts] = await Promise.all([
    prisma.payrollPeriod.findMany({ where: { companyId }, select: { month: true, headcount: true, paymentDate: true }, orderBy: { month: 'desc' }, take: 120 }),
    prisma.employmentContract.count({ where: { companyId } }),
  ])
  const rows = periods.map((p) => ({ month: (calendarDayOf(p.month) as string).slice(0, 7), headcount: p.headcount, paymentDate: calendarDayOf(p.paymentDate) }))
  return (eventDay) => {
    const month = eventDay.slice(0, 7)
    const own = rows.find((p) => p.month === month)
    const before = own ?? rows.find((p) => p.month < month)
    return { headcount: before?.headcount ?? contracts, paidInSameMonth: !own?.paymentDate || own.paymentDate.startsWith(month) }
  }
}

export async function listDsnEvents(companyId: string): Promise<{ stoppages: WorkStoppageView[]; contractEnds: ContractEndView[] }> {
  const [stoppages, ended] = await Promise.all([
    prisma.workStoppage.findMany({ where: { companyId }, select: STOPPAGE_SELECT, orderBy: { lastWorkedDay: 'desc' }, take: MAX_ROWS }),
    prisma.employmentContract.findMany({
      where: { companyId, endDate: { not: null }, kind: { not: 'corporate_officer' } },
      select: { id: true, endDate: true, endReason: true, noticeType: true, employee: { select: { firstName: true, lastName: true } } },
      orderBy: { endDate: 'desc' },
      take: MAX_ROWS,
    }),
  ])
  const [signals, employerOn] = await Promise.all([lastSignals(companyId, {}), employerOfMonths(companyId)])
  const months = [...new Set(ended.map((c) => (calendarDayOf(c.endDate) as string).slice(0, 7)))]
  const computed = await prisma.payslip.findMany({
    where: { companyId, contractId: { in: ended.map((c) => c.id) }, payrollPeriod: { source: 'kledg', month: { in: months.map((m) => isoDateToUtc(`${m}-01`)) } } },
    select: { contractId: true, payrollPeriod: { select: { month: true } } },
  })
  const paid = new Set(computed.map((p) => `${p.contractId}:${(calendarDayOf(p.payrollPeriod.month) as string).slice(0, 7)}`))
  return {
    stoppages: stoppages.map((s) => toStoppageView(s, signals, employerOn, stoppages)),
    contractEnds: ended.map((c) => {
      const endDate = calendarDayOf(c.endDate) as string
      return {
        contractId: c.id,
        employeeName: `${c.employee.firstName} ${c.employee.lastName}`,
        endDate,
        endReason: c.endReason,
        noticeType: c.noticeType,
        payComputed: paid.has(`${c.id}:${endDate.slice(0, 7)}`),
        signal: sentOf(signals.get(`end_of_contract:${c.id}`)),
        deadline: endOfContractDeadlineOf(endDate, employerOn(endDate)),
      }
    }),
  }
}

type StoppageRow = Awaited<ReturnType<typeof prisma.workStoppage.findFirstOrThrow<{ where: { id: string }; select: typeof STOPPAGE_SELECT }>>>

const factsOf = (s: StoppageRow): StoppageFacts => ({ id: s.id, reason: s.reason, lastWorkedDay: day(s.lastWorkedDay) as string, expectedEndDate: day(s.expectedEndDate) as string, returnDate: day(s.returnDate), certifiedWithin48Hours: s.certifiedWithin48Hours, allowancesBeforeCents: 0 })

function toStoppageView(s: StoppageRow, signals: Awaited<ReturnType<typeof lastSignals>>, employerOn: ((day: string) => EventEmployer) | null, all: readonly StoppageRow[] = [s]): WorkStoppageView {
  const returnDate = day(s.returnDate)
  const expectedEndDate = day(s.expectedEndDate) as string
  const knownOn = day(s.knownOn) as string
  // The employer's sick pay, for an employee (a corporate officer has no employment contract).
  const sickPay =
    contractKindOf(s.contract.kind) === 'corporate_officer'
      ? null
      : stoppageSickPay({ startDate: day(s.contract.startDate) as string, monthlyGrossCents: parseCents(s.contract.monthlyGross) ?? 0 }, factsOf(s), all.filter((o) => o.contractId === s.contractId).map(factsOf))
  return {
    id: s.id,
    contractId: s.contractId,
    employeeName: `${s.contract.employee.firstName} ${s.contract.employee.lastName}`,
    reason: s.reason,
    reasonLabel: STOPPAGE_REASONS[s.reason] ?? s.reason,
    lastWorkedDay: day(s.lastWorkedDay) as string,
    expectedEndDate,
    knownOn,
    accidentDate: day(s.accidentDate),
    subrogation: s.subrogation,
    subrogationStartDate: day(s.subrogationStartDate),
    subrogationEndDate: day(s.subrogationEndDate),
    returnDate,
    returnReason: s.returnReason,
    earlyReturn: returnDate !== null && returnDate <= expectedEndDate,
    stoppageSignal: sentOf(signals.get(`work_stoppage:${s.id}`)),
    returnSignal: sentOf(signals.get(`work_return:${s.id}`)),
    stoppageDeadline: employerOn ? workStoppageDeadlineOf({ knownOn, subrogation: s.subrogation }, employerOn(knownOn)) : null,
    returnDeadline: employerOn && returnDate ? earlyReturnDeadlineOf({ returnDate, expectedEndDate, subrogation: s.subrogation }, employerOn(returnDate)) : null,
    certifiedWithin48Hours: s.certifiedWithin48Hours,
    sickPay,
  }
}

function checkStoppage(s: { lastWorkedDay: string; expectedEndDate: string; returnDate: string | null; subrogation: boolean; subrogationStartDate: string | null; subrogationEndDate: string | null }, contract: { startDate: Date; endDate: Date | null }) {
  if (s.expectedEndDate < s.lastWorkedDay) throw new ValidationError('La fin prévisionnelle de l’arrêt précède le dernier jour travaillé.')
  if (s.returnDate && s.returnDate <= s.lastWorkedDay) throw new ValidationError('La reprise suit le dernier jour travaillé.')
  if (s.subrogationStartDate && s.subrogationEndDate && s.subrogationEndDate < s.subrogationStartDate) throw new ValidationError('La fin de la subrogation précède son début.')
  if (s.lastWorkedDay < (calendarDayOf(contract.startDate) as string) || (contract.endDate && s.lastWorkedDay > (calendarDayOf(contract.endDate) as string))) {
    throw new ValidationError('Le dernier jour travaillé est hors du contrat.')
  }
}

const dateOrNull = (value: string | null | undefined) => (value ? isoDateToUtc(value) : null)

export async function createWorkStoppage(companyId: string, input: WorkStoppageBody): Promise<WorkStoppageView> {
  const body = WorkStoppageBodySchema.parse(input)
  const contract = await prisma.employmentContract.findFirst({ where: { id: body.contractId, companyId }, select: { kind: true, startDate: true, endDate: true } })
  if (!contract) throw new NotFoundError('Contrat introuvable')
  if (contractKindOf(contract.kind) === 'corporate_officer') throw new ValidationError('Un mandataire social n’a pas de contrat de travail : son arrêt se déclare à l’assurance maladie, pas par un signalement DSN.')
  const facts = { ...body, accidentDate: body.accidentDate ?? null, subrogationStartDate: body.subrogationStartDate ?? null, subrogationEndDate: body.subrogationEndDate ?? null, returnDate: body.returnDate ?? null, returnReason: body.returnReason ?? null }
  checkStoppage(facts, contract)
  const row = await prisma.workStoppage.create({
    data: {
      companyId,
      contractId: body.contractId,
      reason: body.reason,
      lastWorkedDay: isoDateToUtc(body.lastWorkedDay),
      expectedEndDate: isoDateToUtc(body.expectedEndDate),
      knownOn: isoDateToUtc(body.knownOn),
      accidentDate: dateOrNull(facts.accidentDate),
      subrogation: body.subrogation,
      subrogationStartDate: dateOrNull(facts.subrogationStartDate),
      subrogationEndDate: dateOrNull(facts.subrogationEndDate),
      returnDate: dateOrNull(facts.returnDate),
      returnReason: facts.returnReason,
      certifiedWithin48Hours: body.certifiedWithin48Hours,
    },
    select: STOPPAGE_SELECT,
  })
  await writeAuditLog('info', 'Work stoppage recorded', { action: 'CREATE_WORK_STOPPAGE', companyId, metadata: { stoppageId: row.id, contractId: body.contractId } })
  return toStoppageView(row, new Map(), await employerOfMonths(companyId))
}

export async function updateWorkStoppage(companyId: string, input: UpdateWorkStoppageBody): Promise<WorkStoppageView> {
  const { stoppageId, ...body } = UpdateWorkStoppageBodySchema.parse(input)
  const current = await prisma.workStoppage.findFirst({ where: { id: stoppageId, companyId }, select: { ...STOPPAGE_SELECT, contract: { select: { startDate: true, endDate: true } } } })
  if (!current) throw new NotFoundError('Arrêt introuvable')
  const pick = <T>(value: T | undefined, fallback: T) => (value === undefined ? fallback : value)
  const facts = {
    lastWorkedDay: pick(body.lastWorkedDay, day(current.lastWorkedDay) as string),
    expectedEndDate: pick(body.expectedEndDate, day(current.expectedEndDate) as string),
    returnDate: pick(body.returnDate, day(current.returnDate)),
    subrogation: pick(body.subrogation, current.subrogation),
    subrogationStartDate: pick(body.subrogationStartDate, day(current.subrogationStartDate)),
    subrogationEndDate: pick(body.subrogationEndDate, day(current.subrogationEndDate)),
  }
  checkStoppage(facts, current.contract)
  const asDate = (value: string | null | undefined) => (value === undefined ? undefined : dateOrNull(value))
  await prisma.workStoppage.update({
    where: { id: stoppageId },
    data: {
      reason: body.reason,
      lastWorkedDay: asDate(body.lastWorkedDay) ?? undefined,
      expectedEndDate: asDate(body.expectedEndDate) ?? undefined,
      knownOn: asDate(body.knownOn) ?? undefined,
      accidentDate: asDate(body.accidentDate),
      subrogation: body.subrogation,
      subrogationStartDate: asDate(body.subrogationStartDate),
      subrogationEndDate: asDate(body.subrogationEndDate),
      returnDate: asDate(body.returnDate),
      returnReason: body.returnReason,
      certifiedWithin48Hours: body.certifiedWithin48Hours,
    },
    select: { id: true },
  })
  await writeAuditLog('info', 'Work stoppage updated', { action: 'UPDATE_WORK_STOPPAGE', companyId, metadata: { stoppageId } })
  const row = await prisma.workStoppage.findUniqueOrThrow({ where: { id: stoppageId }, select: STOPPAGE_SELECT })
  return toStoppageView(row, await lastSignals(companyId, { workStoppageId: { in: [stoppageId] } }), await employerOfMonths(companyId))
}

/** Deletes a work stoppage entered by mistake; one already signalled stays (a signalement of a stoppage is replaced, never cancelled). */
export async function deleteWorkStoppage(companyId: string, stoppageId: string): Promise<{ deleted: true }> {
  const current = await prisma.workStoppage.findFirst({ where: { id: stoppageId, companyId }, select: { id: true } })
  if (!current) throw new NotFoundError('Arrêt introuvable')
  if (await prisma.dsnFile.count({ where: { companyId, workStoppageId: stoppageId, ...REAL } })) {
    throw new ConflictError('Cet arrêt a été signalé : un signalement d’arrêt ne s’annule pas, corrigez-le et exportez un signalement qui le remplace.')
  }
  await prisma.workStoppage.delete({ where: { id: stoppageId } })
  await writeAuditLog('info', 'Work stoppage deleted', { action: 'DELETE_WORK_STOPPAGE', companyId, metadata: { stoppageId } })
  return { deleted: true }
}

/** A signalement d'évènement, written from Kledg's data; exported again, it replaces the last one sent. */
export async function exportSignal(companyId: string, query: Omit<ExportSignalQuery, 'test' | 'cancel'> & { test?: boolean | string; cancel?: boolean | string }, options: { now?: Date } = {}): Promise<DsnExport> {
  const { kind, id, test, cancel } = ExportSignalQuerySchema.parse({ ...query, test: String(query.test ?? 'false'), cancel: String(query.cancel ?? 'false') })
  const today = parisIsoDay(options.now ?? new Date())
  const orderNumber = await nextOrderNumber(companyId)
  let output: { content: string; fileName: string; warnings: string[] }
  let month: string
  let link: { workStoppageId: string | null; contractId: string }
  let replacedFile: Awaited<ReturnType<typeof lastSignals>> extends Map<string, infer F> ? F | undefined : never

  if (kind === 'end_of_contract') {
    const contract = await prisma.employmentContract.findFirst({ where: { id, companyId }, select: CONTRACT_SELECT })
    if (!contract) throw new NotFoundError('Contrat introuvable')
    const endDate = calendarDayOf(contract.endDate)
    if (!endDate) throw new ValidationError('Le contrat n’a pas de date de fin : saisissez-la avant de signaler la fin du contrat.')
    month = endDate.slice(0, 7)
    replacedFile = (await lastSignals(companyId, { contractId: { in: [id] } })).get(`end_of_contract:${id}`)
    if (replacedFile?.declarationType === DECLARATION_TYPE.cancel && cancel) throw new ConflictError('Le signalement de fin de ce contrat est déjà annulé.')
    const { input, employer } = await monthlyInputOf(companyId, month, id).catch((error: unknown) => {
      if (error instanceof ConflictError && /n’a pas été calculée|jamais/.test(error.message)) throw new ConflictError(`Calculez la paie de ${month} : le signalement de fin de contrat reprend le solde de tout compte du mois de la fin.`)
      throw error
    })
    if (!input.payslips.length) throw new ConflictError(`Aucun bulletin de ce contrat en ${month} : calculez la paie du mois de la fin du contrat.`)
    // A cancelled signalement is no longer the one to replace: a new one is normal again.
    const replaces = replacedFile && replacedFile.declarationType !== DECLARATION_TYPE.cancel ? declarationOf(replacedFile) : null
    output = writeEndOfContractSignal({
      test,
      orderNumber,
      createdOn: today,
      replaces,
      cancel,
      employer,
      monthly: input,
      end: { noticeType: contract.noticeType, noticeStartDate: calendarDayOf(contract.noticeStartDate), noticeEndDate: calendarDayOf(contract.noticeEndDate), notifiedOn: calendarDayOf(contract.endNotifiedOn), lastPaidDay: calendarDayOf(contract.lastPaidDay) },
    })
    link = { workStoppageId: null, contractId: id }
  } else {
    const stoppage = await prisma.workStoppage.findFirst({ where: { id, companyId }, select: { ...STOPPAGE_SELECT, contract: { select: CONTRACT_SELECT } } })
    if (!stoppage) throw new NotFoundError('Arrêt introuvable')
    replacedFile = (await lastSignals(companyId, { workStoppageId: { in: [id] } })).get(`${kind}:${id}`)
    const facts: WorkStoppageFacts = {
      reason: stoppage.reason,
      lastWorkedDay: day(stoppage.lastWorkedDay) as string,
      expectedEndDate: day(stoppage.expectedEndDate) as string,
      accidentDate: day(stoppage.accidentDate),
      subrogation: stoppage.subrogation,
      subrogationStartDate: day(stoppage.subrogationStartDate),
      subrogationEndDate: day(stoppage.subrogationEndDate),
      returnDate: day(stoppage.returnDate),
      returnReason: stoppage.returnReason,
    }
    const c = stoppage.contract
    output = writeWorkStoppageSignal({
      nature: kind,
      test,
      orderNumber,
      createdOn: today,
      replaces: replacedFile ? declarationOf(replacedFile) : null,
      cancel,
      employer: await employerOf(companyId, null),
      employee: employeeOf(c),
      contract: { id: c.id, contractNumber: c.contractNumber, startDate: calendarDayOf(c.startDate) as string, covered: c.executive || (c.kind === 'corporate_officer' && c.officerDeathCover) },
      stoppage: facts,
    })
    month = facts.lastWorkedDay.slice(0, 7)
    link = { workStoppageId: id, contractId: c.id }
  }

  const replaced = replacedFile && !(kind === 'end_of_contract' && replacedFile.declarationType === DECLARATION_TYPE.cancel) ? declarationOf(replacedFile) : null
  const declarationType = cancel ? DECLARATION_TYPE.cancel : replaced ? DECLARATION_TYPE.replace : DECLARATION_TYPE.normal
  const suffix = cancel ? `_annule_${replaced?.orderNumber}` : replaced ? `_remplace_${replaced.orderNumber}` : ''
  const fileName = output.fileName.replace(/\.dsn$/, `${suffix}.dsn`)
  await prisma.dsnFile.create({
    data: { companyId, month: isoDateToUtc(`${month}-01`), direction: 'export', kind, declarationType, orderNumber, createdOn: isoDateToUtc(today), test, replacesId: replaced ? (replacedFile?.id ?? null) : null, ...link, fileName, content: output.content },
    select: { id: true },
  })
  await writeAuditLog('info', `DSN signalement ${kind} exported`, { action: 'EXPORT_DSN_SIGNAL', companyId, metadata: { kind, id, test, declarationType, replaces: replaced?.orderNumber ?? null } })
  const warnings = replaced && !cancel ? [`Annule et remplace intégral du signalement n° ${replaced.orderNumber} : vérifiez qu’il a bien reçu son certificat de conformité.`, ...output.warnings] : output.warnings
  return { file: { content: latin1Bytes(output.content), fileName, contentType: DSN_CONTENT_TYPE }, warnings }
}
