/**
 * The 2494-SD of a calendar quarter, the return of the withholdings at
 * source on sums paid to non-residents: page 3 the salaries, pensions and
 * annuities of CGI art. 182 A, page 4 the payments of CGI art. 182 A bis
 * (artistic performances) and 182 B (fees, royalties, services used in
 * France, sports performances), page 1 the recapitulation, the due date
 * and the surcharge of a payment by cheque. The arithmetic of the form comes
 * from Ras2494_declaration of @kledg/law, each page 4 line from the
 * withholding of Cgi_182_b or Cgi_182_a_bis (purchaseWithholdingOf,
 * non-resident-withholding.ts), each page 3 line from the tariff of
 * Cgi_182_a on the base of the payslip. Pure: form-2494.service.ts loads the quarter.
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

import * as Cgi_182_a from '@kledg/law/Cgi_182_a'
import * as Cgi_83 from '@kledg/law/Cgi_83'
import * as Ras2494_declaration from '@kledg/law/Ras2494_declaration'
import * as Ras2494_declaration_types from '@kledg/law/Ras2494_declaration_types'
import { formulaireOf, holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { UNIT, cents, date, decimal, integer, isoDate, money } from '@kledg/law/valeurs'
import { percentOf4 } from '@/lib/law/numbers'
import { textSource, type TextSource } from '@/lib/law/text-source'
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
  /** Ras2494_declaration of @kledg/law; null when nothing was withheld in the quarter. */
  form: (Form2494 & { millesime: number; sources: TextSource[] }) | null
  /** The millésime of the year is not held: the return is not filled. */
  notHeld: { millesime: number } | null
  rows: Form2494Row[]
  /** What to check: withholding due and not booked, booked amount differing from the law, a rule not held. */
  warnings: string[]
  sources: TextSource[]
}

/** A page 3 line of the 2494-SD: a salary of CGI art. 182 A, its base split by the tariff. */
export interface Form2494SalaryLine {
  amountCents: number
  basisCents: number
  at0Cents: number
  at12Cents: number
  at20Cents: number
}

/** A page 4 line of the 2494-SD: a payment of CGI art. 182 A bis or 182 B. */
export interface Form2494Line {
  grossCents: number
  basisCents: number
  ratePercent: number
  withholdingCents: number
  column: 'artisticOrSports' | 'other'
}

export interface Form2494Page3Line {
  column3Cents: number
  column4Cents: number
  column6Cents: number
  column7Cents: number
  column8Cents: number
  column9Cents: number
  column10Cents: number
  column11Cents: number
}

export interface Form2494Page4Line {
  column3Cents: number
  column4Cents: number
  column5Percent: number
  column6Cents: number
  column7Cents: number
}

/** The 2494-SD as Ras2494_declaration computes it. */
export interface Form2494 {
  page3: Form2494Page3Line[]
  page4: Form2494Page4Line[]
  page3Totals: Form2494Page3Line
  page4Totals: Form2494Page4Line
  salariesCents: number
  artisticOrSportsCents: number
  otherIncomeCents: number
  totalCents: number
  dueDate: string
  chequeSurchargeCents: number
}

/** The 2494-SD of the millésime (`formulaires` of Ras2494_declaration), null when @kledg/law does not hold it (`millesimesDisponibles`). */
function form2494Sources(millesime: number): TextSource[] | null {
  const form = holdsMillesime(Ras2494_declaration, millesime) ? formulaireOf(Ras2494_declaration.formulaires, millesime) : null
  return form ? [{ label: `Formulaire ${form.form} (cerfa n° ${form.cerfa}), millésime ${form.millesime}`, url: form.url }] : null
}

const page3Of = (c: Ras2494_declaration_types.ColonnesDeLaPage3): Form2494Page3Line => ({
  column3Cents: cents(c.colonne3),
  column4Cents: cents(c.colonne4),
  column6Cents: cents(c.colonne6),
  column7Cents: cents(c.colonne7),
  column8Cents: cents(c.colonne8),
  column9Cents: cents(c.colonne9),
  column10Cents: cents(c.colonne10),
  column11Cents: cents(c.colonne11),
})
const page4Of = (c: Ras2494_declaration_types.ColonnesDeLaPage4): Form2494Page4Line => ({
  column3Cents: cents(c.colonne3),
  column4Cents: cents(c.colonne4),
  column5Percent: percentOf4(c.colonne5),
  column6Cents: cents(c.colonne6),
  column7Cents: cents(c.colonne7),
})

/** The 2494-SD of a quarter of `year` (the millésime of the year), null when the millésime is not held. */
function form2494Of(input: { year: number; quarter: Quarter; lines: Form2494Line[]; salaryLines: Form2494SalaryLine[]; paidByCheque?: boolean }): (Form2494 & { millesime: number; sources: TextSource[] }) | null {
  const sources = form2494Sources(input.year)
  if (!sources) return null
  const r = Ras2494_declaration.declaration({
    millesimeIn: millesimeIn(Ras2494_declaration, input.year, '2494-SD'),
    anneeIn: integer(input.year, 'year'),
    trimestreIn: integer(input.quarter, 'quarter'),
    lignesPage3In: input.salaryLines.map((l, i) => ({
      montant: money(l.amountCents, `salaryLines[${i}].amountCents`),
      base: money(l.basisCents, `salaryLines[${i}].basisCents`),
      fractionA0: money(l.at0Cents, `salaryLines[${i}].at0Cents`),
      fractionA12: money(l.at12Cents, `salaryLines[${i}].at12Cents`),
      fractionA20: money(l.at20Cents, `salaryLines[${i}].at20Cents`),
      outreMer: false,
    })),
    lignesPage4In: input.lines.map((l, i) => ({
      montantBrut: money(l.grossCents, `lines[${i}].grossCents`),
      base: money(l.basisCents, `lines[${i}].basisCents`),
      taux: decimal(`${Math.round(l.ratePercent * 1_000_000)}/100000000`),
      retenue: money(l.withholdingCents, `lines[${i}].withholdingCents`),
      colonne: (l.column === 'artisticOrSports' ? Ras2494_declaration_types.ColonneDeLaRetenue.PrestationsArtistiquesOuSportives : Ras2494_declaration_types.ColonneDeLaRetenue.AutresRevenus)(UNIT),
    })),
    payeParChequeIn: input.paidByCheque ?? false,
  })
  return {
    millesime: input.year,
    sources,
    page3: r.page3.map(page3Of),
    page4: r.page4.map(page4Of),
    page3Totals: page3Of(r.totauxPage3),
    page4Totals: page4Of(r.totauxPage4),
    salariesCents: cents(r.totalColonne11Page3),
    artisticOrSportsCents: cents(r.totalColonne6Page4),
    otherIncomeCents: cents(r.totalColonne7Page4),
    totalCents: cents(r.totalAPayer),
    dueDate: isoDate(r.dateLimite),
    chequeSurchargeCents: cents(r.majorationCheque),
  }
}

/** The page 4 lines of a purchase: each part in scope with a withholding, in the column of its kind. */
export function purchaseLines(purchase: Form2494Purchase): Array<{ line: Form2494Line; part: WithholdingPart }> {
  if (!purchase.withholding.withheld) return []
  return purchase.withholding.parts.flatMap((part) => {
    const r = part.law
    if (!r.inScope || r.withholdingCents === 0) return []
    const column = part.kind === 'artist' || part.kind === 'sports' ? 'artisticOrSports' : 'other'
    return [{ line: { grossCents: part.grossCents, basisCents: r.basisCents, ratePercent: r.ratePercent, withholdingCents: r.withholdingCents, column }, part }]
  })
}

/**
 * The page 3 line of a payslip: the base of the payslip (net taxable less
 * the deduction of CGI art. 83, 3°) split by the monthly tariff of
 * Cgi_182_a.retenue; null when a rule is not held on the day.
 */
export function salaryLineOf(payslip: Form2494Payslip): { line: Form2494SalaryLine; sources: TextSource[] } | null {
  const asOf = monthEnd(payslip.month)
  const deductionSource = textSource('CGI, art. 83, 3°', Cgi_83, asOf)
  if (!deductionSource) return null
  const ratePercent = percentOf4(Cgi_83.deductionForfaitaire({ dateAppreciationIn: date(asOf), revenuBrutIn: money(0) }).taux)
  const basisCents = Math.max(payslip.taxableCents - Math.round((payslip.taxableCents * ratePercent) / 100), 0)
  const tariffSource = textSource('CGI, art. 182 A', Cgi_182_a, asOf)
  if (!tariffSource) return null
  const tariff = Cgi_182_a.retenue({
    dateAppreciationIn: date(asOf),
    baseIn: money(basisCents, 'basisCents'),
    periodeIn: Cgi_182_a.Periode.Mois(UNIT),
    nombreDePeriodesIn: integer(1),
    sommesDeSourceFrancaiseIn: true,
    beneficiaireNonDomicilieIn: true,
    salairesDeLArticle182ABisIn: false,
    gainDuIvDeLArticle163BisHIn: false,
    outreMerIn: false,
  })
  if (!tariff.applicable) return null
  const lower = cents(tariff.limiteBasse)
  const upper = cents(tariff.limiteHaute)
  const at0Cents = Math.min(basisCents, lower)
  const at12Cents = Math.min(Math.max(basisCents - lower, 0), upper - lower)
  const at20Cents = Math.max(basisCents - upper, 0)
  return {
    line: { amountCents: payslip.netPayCents + payslip.withholdingCents, basisCents, at0Cents, at12Cents, at20Cents },
    sources: [deductionSource, tariffSource],
  }
}

function monthEnd(firstDay: string): string {
  const [y, m] = firstDay.split('-').map(Number)
  return `${y}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

const euros = (cents: number) => `${(cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`

function addSources(into: TextSource[], more: readonly TextSource[]) {
  for (const s of more) if (!into.some((o) => o.label === s.label)) into.push(s)
}

/** The 2494-SD of a quarter from its purchases and payslips (see the module header). */
export function form2494Quarter(input: { year: number; quarter: Quarter; purchases: readonly Form2494Purchase[]; payslips: readonly Form2494Payslip[]; paidByCheque?: boolean }): Form2494Quarter {
  const { start, end } = quarterDays(input.year, input.quarter)
  const rows: Form2494Row[] = []
  const lines: Form2494Line[] = []
  const salaryLines: Form2494SalaryLine[] = []
  const warnings: string[] = []
  const sources: TextSource[] = []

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
  const law = form2494Of({ year: input.year, quarter: input.quarter, lines, salaryLines, paidByCheque: input.paidByCheque })
  if (!law) {
    warnings.push(`Kledg ne connaît pas le formulaire 2494-SD de ${input.year}\u00a0: reportez les lignes ci-dessous sur le formulaire de l’année.`)
    return { key, year: input.year, quarter: input.quarter, start, end, form: null, notHeld: { millesime: input.year }, rows, warnings, sources }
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
