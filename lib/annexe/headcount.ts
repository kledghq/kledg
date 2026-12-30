/**
 * Average headcount of a fiscal year for the annexe (PCG art. 837-1) from
 * the employment contracts of the payroll (pure module). C. com. art.
 * D123-200 counts the average number of employees of the exercice as CSS
 * art. L130-1, I does: each month, the share of each employee by working
 * time and days employed (R130-1, II, Securite_sociale_r130_1.partDuSalarie of @kledg/law),
 * then the average of the months, months without anyone left out (R130-1,
 * I, effectifAnnuel). The officers (mandat social, contract kind
 * corporate_officer) hold no employment contract and are not counted.
 *
 * Kledg can tell only when its payroll covers the company: a contract in
 * the year, or no salary in the books (641). Salaries booked with no
 * contract in Kledg (a payroll run elsewhere) leave the headcount unknown.
 */

import { roleAccountOn } from '@/lib/accounting/pcg-labels'
import * as Securite_sociale_r130_1 from '@kledg/law/Securite_sociale_r130_1'
import { date, integer, textInForce } from '@kledg/law/valeurs'
import { quantity, quantityOf } from '@/lib/law/numbers'
import { addIsoDays, addIsoMonths } from '@/lib/utils/date'

export interface ContractSpan {
  kind: string
  startDate: string
  endDate: string | null
  /** Working time over the legal one, 1 for full time. */
  workingTimeShare: number
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1

/** The months of the fiscal year as [first day, last day], cut to the year. */
function monthsOf(start: string, end: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  let first = start
  while (first <= end) {
    const nextMonth = addIsoMonths(`${first.slice(0, 7)}-01`, 1)
    const last = addIsoDays(nextMonth, -1)
    out.push([first, last < end ? last : end])
    first = nextMonth
  }
  return out
}

/** Null when Kledg cannot tell (salaries in the books, no contract in the payroll). */
export function averageHeadcount(fiscalYear: { startDate: string; endDate: string }, contracts: readonly ContractSpan[], salariesBooked: boolean): number | null {
  const inYear = contracts.filter((c) => c.startDate <= fiscalYear.endDate && (c.endDate === null || c.endDate >= fiscalYear.startDate))
  if (inYear.length === 0 && salariesBooked) return null
  const employees = inYear.filter((c) => c.kind !== 'corporate_officer')
  let known = true
  const monthly = monthsOf(fiscalYear.startDate, fiscalYear.endDate).map(([from, to]) => {
    const daysInMonth = daysBetween(`${from.slice(0, 7)}-01`, addIsoDays(addIsoMonths(`${from.slice(0, 7)}-01`, 1), -1))
    return employees.reduce((sum, c) => {
      const a = c.startDate > from ? c.startDate : from
      const b = c.endDate !== null && c.endDate < to ? c.endDate : to
      if (a > b) return sum
      if (!textInForce(Securite_sociale_r130_1, to)) {
        known = false
        return sum
      }
      const share = Securite_sociale_r130_1.partDuSalarie({ dateAppreciationIn: date(to), quotiteIn: quantity(c.workingTimeShare, 'workingTimeShare'), joursEmployesIn: integer(daysBetween(a, b), 'daysEmployed'), joursDuMoisIn: integer(daysInMonth, 'daysInMonth') })
      return sum + quantityOf(share.part)
    }, 0)
  })
  if (!known) return null
  if (!textInForce(Securite_sociale_r130_1, fiscalYear.endDate)) return null
  return quantityOf(Securite_sociale_r130_1.effectifAnnuel({ dateAppreciationIn: date(fiscalYear.endDate), effectifsMensuelsIn: monthly.map((n, i) => quantity(n, `monthlyHeadcounts[${i}]`)) }).effectif)
}

/**
 * Salaries are booked in the year (a balance on the account of the role
 * RemunerationsDuPersonnel of the list in force at the closing `asOf`, 641,
 * `compteDuRole` of PCG art. 1121-1 or 932-1): with no contract in Kledg, a
 * payroll run elsewhere, and the headcount is not known.
 */
export function salariesBookedIn(accounts: ReadonlyArray<{ code: string; debitCents: number; creditCents: number }>, asOf: string): boolean {
  const salaries = roleAccountOn('RemunerationsDuPersonnel', asOf)?.number
  return !!salaries && accounts.some((a) => a.code.startsWith(salaries) && a.debitCents - a.creditCents !== 0)
}

/**
 * Employees on `day` (the closing, C. com. R232-2): the employment
 * contracts running that day, the officers left out; null when Kledg cannot
 * tell (salaries in the books, no contract in the payroll).
 */
export function employeesOn(day: string, fiscalYear: { startDate: string; endDate: string }, contracts: readonly ContractSpan[], salariesBooked: boolean): number | null {
  const inYear = contracts.filter((c) => c.startDate <= fiscalYear.endDate && (c.endDate === null || c.endDate >= fiscalYear.startDate))
  if (inYear.length === 0 && salariesBooked) return null
  return inYear.filter((c) => c.kind !== 'corporate_officer' && c.startDate <= day && (c.endDate === null || c.endDate >= day)).length
}
