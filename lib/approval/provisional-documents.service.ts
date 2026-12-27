/**
 * The deadlines of the documents de gestion prévisionnelle
 * (provisional-documents.ts) for the calendar: for the last two exercices
 * ended, the net turnover of the books (validated entries, closing entry
 * excluded) and the employees at the closing (payroll contracts), then
 * Ccom_r232_2.assujettissement, Ccom_l232_2.documents, Ccom_r232_3.delais of @kledg/law. A deadline is listed only when the
 * documents are due; when Kledg cannot tell (no payroll), none is listed:
 * the approval page says what it misses. Every query is scoped by the
 * company.
 */

import { prisma } from '@/lib/prisma'
import { loadYearBalances } from '@/lib/accounting/fiscal-year-closure/ledger'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { employeesOn, salariesBookedIn } from '@/lib/annexe/headcount'
import { calendarDayOf } from '@/lib/utils/date'
import { ValidationError } from '@/lib/accounting/errors'
import { isTurnoverAccount } from './get-approval.service'
import { provisionalDocumentsOf, type ProvisionalDocumentRuleId } from './provisional-documents'

/** A deadline dated by @kledg/law, as the calendar engine takes it. */
export interface ProvisionalDocumentDeadline {
  key: string
  ruleId: ProvisionalDocumentRuleId
  legalDate: string
  label: string
  form: string
  note: string
}

const day = (d: Date) => calendarDayOf(d) as string
const fr = (iso: string) => iso.split('-').reverse().join('/')

export async function loadProvisionalDocumentDeadlines(companyId: string, today: string): Promise<ProvisionalDocumentDeadline[]> {
  const years = await prisma.fiscalYear.findMany({ where: { companyId }, select: { id: true, startDate: true, endDate: true }, orderBy: { endDate: 'desc' }, take: 6 })
  const ended = years.filter((y) => day(y.endDate) < today)
  if (ended.length === 0) return []
  const contracts = await prisma.employmentContract.findMany({ where: { companyId }, select: { kind: true, startDate: true, endDate: true, workingTimeShare: true }, take: 500 })
  const spans = contracts.map((c) => ({ kind: c.kind, startDate: day(c.startDate), endDate: c.endDate ? day(c.endDate) : null, workingTimeShare: Number(c.workingTimeShare.toString()) }))
  const figuresOf = async (fy: (typeof years)[number]) => {
    const rows = await loadYearBalances(prisma, companyId, fy.id, { excludeJournalCodes: [CLOSING_JOURNAL.code] })
    const end = day(fy.endDate)
    // A closing before the income statement model the law package holds (PCG art. 821-2): no turnover, so no deadline from it
    let turnoverCents: number
    try {
      turnoverCents = rows.filter((r) => isTurnoverAccount(r.code, end)).reduce((s, r) => s + r.creditCents - r.debitCents, 0)
    } catch (error) {
      if (error instanceof ValidationError) return null
      throw error
    }
    return { turnoverCents, employees: employeesOn(end, { startDate: day(fy.startDate), endDate: end }, spans, salariesBookedIn(rows, end)) }
  }
  const out: ProvisionalDocumentDeadline[] = []
  for (const [i, fy] of ended.slice(0, 2).entries()) {
    const before = ended[i + 1]
    const [current, previous] = await Promise.all([figuresOf(fy), before ? figuresOf(before) : Promise.resolve(null)])
    if (!current) continue
    const next = years.find((y) => y.startDate > fy.endDate && y.endDate > fy.endDate && years.every((o) => !(o.startDate > fy.endDate && o.endDate < y.endDate)))
    const view = provisionalDocumentsOf({ closing: day(fy.endDate), nextFiscalYearEnd: next ? day(next.endDate) : null, employees: current.employees, turnoverCents: current.turnoverCents, previous, today })
    if (view?.required !== true) continue
    for (const d of view.documents) {
      out.push({
        key: `${day(fy.endDate)}-${d.kind}`,
        ruleId: d.ruleId,
        legalDate: d.dueBy,
        label: `${d.label} (après l’exercice clos le ${fr(day(fy.endDate))})`,
        form: 'Documents de gestion prévisionnelle',
        note: `À adresser avec un rapport au commissaire aux comptes et au comité social et économique au plus tard le ${fr(d.communicateBy)}\u00a0; observations du commissaire aux comptes au plus tard le ${fr(d.auditorObservationsBy)}. Kledg ne l’établit pas.`,
      })
    }
  }
  return out
}
