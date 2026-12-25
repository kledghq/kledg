/**
 * The 2494-SD of a calendar quarter, the return of the withholdings at
 * source on sums paid to non-residents: page 3 the salaries, pensions and
 * annuities of CGI art. 182 A, page 4 the payments of CGI art. 182 A bis
 * (artistic performances) and 182 B (fees, royalties, services used in
 * France, sports performances), page 1 the recapitulation, the due date
 * and the surcharge of a payment by cheque. The arithmetic of the form comes
 * from form2494 of @kledg/law, each page 4 line from form2494LineOf on the
 * result of nonResidentFeeWithholding or nonResidentArtistWithholding
 * (purchaseWithholdingOf, non-resident-withholding.ts), each page 3 line
 * from the tariff of nonResidentSalaryWithholding on the base of the
 * payslip. Pure: form-2494.service.ts loads the quarter.
 *
 * What Kledg decides:
 * - a purchase is on the return when its withholding is booked (the
 *   invoice's entry credits 4425); one whose withholding is due and not
 *   booked is listed to check, not added;
 * - the base of a salary line mirrors the payslip (lib/payroll,
 *   nonResidentWithholdingOf): the net taxable pay less the deduction for
 *   professional expenses of CGI art. 83, 3° (Cgi_83.deductionForfaitaire)
 *   at the rate of the month, on the last day of the pay month; column 3 is
 *   the net pay before the withholding;
 * - the millésime is the year of the payments: the form of a year serves
 *   the returns of its quarters. A year whose form @kledg/law does not hold
 *   is shown as such, never filled with another year's.
 */

import {
  form2494,
  form2494LineOf,
  nonResidentSalaryWithholding,
  type Form2494,
  type Form2494Line,
  type Form2494SalaryLine,
  type LawSource,
} from '@kledg/law'
import * as Cgi_83 from '@kledg/law/Cgi_83'
import { date, money } from '@kledg/law/valeurs'
import { percentOf4 } from '@/lib/law/numbers'
import { textSource } from '@/lib/law/text-source'
import type { PurchaseWithholding, WithholdingPart } from './non-resident-withholding'

export type Quarter = 1 | 2 | 3 | 4
export const QUARTER_KEY_PATTERN = /^\d{4}-T[1-4]$/

/** yyyy-Tn of a day. */
export const quarterKeyOf = (day: string) => `${day.slice(0, 4)}-T${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`
export function parseQuarterKey(key: string): { year: number; quarter: Quarter } {
  if (!QUARTER_KEY_PATTERN.test(key)) throw new Error(`Invalid quarter ${key}`)
  return { year: Number(key.slice(0, 4)), quarter: Number(key.slice(6)) as Quarter }
}
/** First and last day of a quarter. */
export function quarterDays(year: number, quarter: Quarter): { start: string; end: string } {
  const first = (quarter - 1) * 3 + 1
  const last = new Date(Date.UTC(year, first + 2, 0)).getUTCDate()
  return { start: `${year}-${String(first).padStart(2, '0')}-01`, end: `${year}-${String(first + 2).padStart(2, '0')}-${String(last).padStart(2, '0')}` }
}

/** A purchase invoice of the quarter whose withholding is due (purchaseWithholdingOf through invoiceWithholding). */
export interface Form2494Purchase {
  invoiceId: string
  number: string | null
  day: string
  supplier: string
  /** The withholding booked on the invoice's entry (credit of 4425), cents. */
  bookedCents: number
  withholding: Extract<PurchaseWithholding, { status: 'due' }>
}

/** A payslip of the quarter with the withholding of CGI art. 182 A. */
export interface Form2494Payslip {
  payslipId: string
  employee: string
  /** First day of the pay month. */
  month: string
  /** Day the pay is paid: the quarter of the return. */
  paidOn: string
  taxableCents: number
  netPayCents: number
  withholdingCents: number
}

export interface Form2494Row {
  /** Who: the supplier or the employee. */
  beneficiary: string
  reference: string
  day: string
  page: 3 | 4
  /** Page 3: column 3 (net before withholding); page 4: column 3 (gross). */
  amountCents: number
  basisCents: number
  ratePercent: number | null
  withholdingCents: number
  column: 'salaries' | 'artisticOrSports' | 'other'
}

export interface Form2494Quarter {
  key: string
  year: number
  quarter: Quarter
  start: string
  end: string
  /** form2494 of @kledg/law; null when nothing was withheld in the quarter. */
  form: (Form2494 & { millesime: number; sources: LawSource[] }) | null
  /** The millésime of the year is not held: the return is not filled. */
  notHeld: { millesime: number } | null
  rows: Form2494Row[]
  /** What to check: withholding due and not booked, booked amount differing from the law, a rule not held. */
  warnings: string[]
  sources: LawSource[]
}

const kindOf = (kind: WithholdingPart['kind']) => (kind === 'artist' ? 'artistic' : kind)

/** The page 4 lines of a purchase, from form2494LineOf on each part. */
export function purchaseLines(purchase: Form2494Purchase): Array<{ line: Form2494Line; part: WithholdingPart }> {
  if (!purchase.withholding.withheld) return []
  return purchase.withholding.parts.flatMap((part) => {
    const line = form2494LineOf({ kind: kindOf(part.kind), grossCents: part.grossCents, result: part.law })
    return line ? [{ line, part }] : []
  })
}

/**
 * The page 3 line of a payslip: the base of the payslip (net taxable less
 * the deduction of CGI art. 83, 3°) split by the monthly tariff of
 * nonResidentSalaryWithholding; null when a rule is not held on the day.
 */
export function salaryLineOf(payslip: Form2494Payslip): { line: Form2494SalaryLine; sources: LawSource[] } | null {
  const asOf = monthEnd(payslip.month)
  const deductionSource = textSource('CGI, art. 83, 3°', Cgi_83, asOf)
  if (!deductionSource) return null
  const ratePercent = percentOf4(Cgi_83.deductionForfaitaire({ dateAppreciationIn: date(asOf), revenuBrutIn: money(0) }).taux)
  const basisCents = Math.max(payslip.taxableCents - Math.round((payslip.taxableCents * ratePercent) / 100), 0)
  const tariff = nonResidentSalaryWithholding({ asOf, netCents: basisCents, period: 'month' })
  if (!tariff.applicable) return null
  const at0Cents = Math.min(basisCents, tariff.lowerLimitCents)
  const at12Cents = Math.min(Math.max(basisCents - tariff.lowerLimitCents, 0), tariff.upperLimitCents - tariff.lowerLimitCents)
  const at20Cents = Math.max(basisCents - tariff.upperLimitCents, 0)
  return {
    line: { amountCents: payslip.netPayCents + payslip.withholdingCents, basisCents, at0Cents, at12Cents, at20Cents },
    sources: [deductionSource, ...tariff.sources],
  }
}

function monthEnd(firstDay: string): string {
  const [y, m] = firstDay.split('-').map(Number)
  return `${y}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

const euros = (cents: number) => `${(cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`

function addSources(into: LawSource[], more: readonly LawSource[]) {
  for (const s of more) if (!into.some((o) => o.label === s.label)) into.push(s)
}

/** The 2494-SD of a quarter from its purchases and payslips (see the module header). */
export function form2494Quarter(input: { year: number; quarter: Quarter; purchases: readonly Form2494Purchase[]; payslips: readonly Form2494Payslip[]; paidByCheque?: boolean }): Form2494Quarter {
  const { start, end } = quarterDays(input.year, input.quarter)
  const rows: Form2494Row[] = []
  const lines: Form2494Line[] = []
  const salaryLines: Form2494SalaryLine[] = []
  const warnings: string[] = []
  const sources: LawSource[] = []

  for (const p of input.purchases) {
    const reference = p.number ?? p.invoiceId
    if (!p.withholding.withheld) continue
    if (p.bookedCents === 0) {
      warnings.push(`Facture ${reference} de ${p.supplier} du ${frDay(p.day)}\u00a0: retenue de ${euros(p.withholding.withholdingCents)} due et non comptabilisée. Indiquez la retenue sur la fiche du fournisseur ou sur la facture, puis comptabilisez-la\u00a0: Kledg ne la reporte pas sur la 2494-SD tant qu’elle n’est pas dans les écritures.`)
      continue
    }
    if (p.bookedCents !== p.withholding.withholdingCents) {
      warnings.push(`Facture ${reference} de ${p.supplier}\u00a0: ${euros(p.bookedCents)} comptabilisés au compte 4425 pour une retenue calculée de ${euros(p.withholding.withholdingCents)}. La 2494-SD reprend la retenue calculée\u00a0: vérifiez l’écriture.`)
    }
    addSources(sources, p.withholding.sources)
    for (const { line, part } of purchaseLines(p)) {
      lines.push(line)
      rows.push({ beneficiary: p.supplier, reference, day: p.day, page: 4, amountCents: line.grossCents, basisCents: line.basisCents, ratePercent: line.ratePercent, withholdingCents: line.withholdingCents, column: part.kind === 'artist' || part.kind === 'sports' ? 'artisticOrSports' : 'other' })
    }
  }

  for (const s of input.payslips) {
    if (s.withholdingCents <= 0) continue
    const salary = salaryLineOf(s)
    if (!salary) {
      warnings.push(`Bulletin de ${s.employee} (${s.month.slice(0, 7)})\u00a0: Kledg ne connaît pas le tarif de l’article 182 A du CGI à cette date. Remplissez sa ligne de la page 3 à la main.`)
      continue
    }
    addSources(sources, salary.sources)
    salaryLines.push(salary.line)
    rows.push({ beneficiary: s.employee, reference: `Paie ${s.month.slice(0, 7)}`, day: s.paidOn, page: 3, amountCents: salary.line.amountCents, basisCents: salary.line.basisCents, ratePercent: null, withholdingCents: s.withholdingCents, column: 'salaries' })
  }

  const key = `${input.year}-T${input.quarter}`
  if (lines.length === 0 && salaryLines.length === 0) return { key, year: input.year, quarter: input.quarter, start, end, form: null, notHeld: null, rows, warnings, sources }
  const law = form2494({ millesime: input.year, year: input.year, quarter: input.quarter, lines, salaryLines, paidByCheque: input.paidByCheque })
  if (!law.available) {
    warnings.push(`Kledg ne connaît pas le formulaire 2494-SD de ${input.year}\u00a0: reportez les lignes ci-dessous sur le formulaire de l’année.`)
    return { key, year: input.year, quarter: input.quarter, start, end, form: null, notHeld: { millesime: law.millesime }, rows, warnings, sources }
  }
  addSources(sources, law.sources)
  // The page 3 total of the form against the payslips: each line rounded to the euro by the form, the payslip to the cent
  const payslipCents = rows.filter((r) => r.page === 3).reduce((t, r) => t + r.withholdingCents, 0)
  if (Math.abs(law.salariesCents - payslipCents) > 100 * salaryLines.length) {
    warnings.push(`Page 3\u00a0: la 2494-SD calcule ${euros(law.salariesCents)} de retenues sur salaires, les bulletins en retiennent ${euros(payslipCents)}. Vérifiez les bulletins (déduction pour frais professionnels plafonnée, convention fiscale).`)
  }
  return { key, year: input.year, quarter: input.quarter, start, end, form: law, notHeld: null, rows, warnings, sources }
}

const frDay = (iso: string) => iso.split('-').reverse().join('/')
