/**
 * The OSS return of a quarter (guichet unique, #190, docs/declarations-tva.md),
 * on plain values: the sales taxed in another EU member state that the
 * company declares and pays in France through the one-stop shop (CGI art.
 * 298 sexdecies G; Directive 2006/112/CE art. 369a to 369k). Kledg prepares
 * the figures; the user files them on impots.gouv.fr (espace professionnel,
 * "Guichet unique OSS").
 *
 * - Period: the calendar quarter (Directive art. 369f), the return and its
 *   payment due by the last day of the month after it (art. 369f and 369i).
 * - What it lists: per member state of consumption, per rate, goods
 *   (distance sales) and services apart, the taxable amount and the VAT,
 *   as the return asks them (art. 369g). The supplies of the quarter are
 *   never negative: a credit note (or a refund) of a supply of the same
 *   quarter comes off it, one of a supply of an earlier quarter is a
 *   correction of that quarter's return, made in the return of the quarter
 *   of the credit note, per member state and period corrected, VAT amount
 *   (art. 369g, 4; Implementing Regulation 282/2011 art. 61; Commission
 *   Guide to the VAT One Stop Shop, July 2026, part 3 "Corrections" and
 *   question 12: "a correction to the One Stop Shop VAT return for the
 *   period in which the supply was declared"; impots.gouv.fr: within 3 years
 *   of the due date). A credit note whose supply Kledg does not know is a
 *   correction of a period to name by hand. The balance of a member state
 *   (supplies plus corrections) may be negative: that state refunds it, it
 *   never comes off what is due to the others.
 * - Source: the sales invoices with another member state's VAT (vatCountry,
 *   lib/invoices/oss.ts) whose entry is validated, by issue date. The VAT
 *   of a rate split between goods and services lines in proportion to their
 *   bases (allocateCents), as the posting plan splits it.
 */

import { allocateCents } from '@/lib/invoices/amounts'
import { lastDayOfMonth } from '@/lib/utils/date'

export interface OssInvoice {
  id: string
  number: string | null
  issueDate: string
  /** 381: a credit note, its amounts come off. */
  typeCode: string
  /** A credit note: the issue date of the supply it corrects, null when unknown. */
  correctedIssueDate?: string | null
  vatCountry: string
  lines: Array<{ vatRateBp: number; baseCents: number; nature: 'GOODS' | 'SERVICES' }>
  breakdown: Array<{ vatRateBp: number; baseCents: number; vatCents: number }>
}

export interface OssRow {
  country: string
  rateBp: number
  nature: 'GOODS' | 'SERVICES'
  baseCents: number
  vatCents: number
}

export interface OssCountryTotal {
  country: string
  /** Supplies of the quarter. */
  baseCents: number
  vatCents: number
  /** Corrections of earlier quarters (negative for credit notes). */
  correctionVatCents: number
  /** vatCents + correctionVatCents: to pay when positive, refunded by that state when negative. */
  balanceVatCents: number
}

/** A correction of the return of an earlier quarter, made in this one. */
export interface OssCorrection {
  country: string
  /** The quarter corrected ("2026-T1"), null when the supply is unknown: to name by hand. */
  period: string | null
  baseCents: number
  vatCents: number
}

export interface OssQuarter {
  /** "2026-T3". */
  period: string
  year: number
  quarter: number
  start: string
  end: string
  /** Last day to file and pay: the last day of the month after the quarter. */
  dueDate: string
}

const pad = (n: number) => String(n).padStart(2, '0')

/** The quarter of a key "2026-T3", null when it is not one. */
export function ossQuarterOf(key: string): OssQuarter | null {
  const match = /^(\d{4})-T([1-4])$/.exec(key)
  if (!match) return null
  const year = Number(match[1])
  const quarter = Number(match[2])
  const firstMonth = (quarter - 1) * 3 + 1
  const lastMonth = firstMonth + 2
  const dueYear = quarter === 4 ? year + 1 : year
  const dueMonth = quarter === 4 ? 1 : lastMonth + 1
  return {
    period: key,
    year,
    quarter,
    start: `${year}-${pad(firstMonth)}-01`,
    end: `${year}-${pad(lastMonth)}-${pad(lastDayOfMonth(year, lastMonth))}`,
    dueDate: `${dueYear}-${pad(dueMonth)}-${pad(lastDayOfMonth(dueYear, dueMonth))}`,
  }
}

/** The quarter whose return is due next on `today` (ISO day): the last quarter ended. */
export function ossQuarterDue(today: string): string {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const current = Math.floor((month - 1) / 3) + 1
  return current === 1 ? `${year - 1}-T4` : `${year}-T${current - 1}`
}

/** The quarter key ("2026-T1") of an ISO day. */
export function ossQuarterKeyOf(day: string): string {
  return `${day.slice(0, 4)}-T${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`
}

/**
 * Rows (member state, rate, goods or services), corrections of earlier
 * quarters and totals per member state of the documents of a quarter
 * starting on `quarterStart` (see the header). Without it, every credit
 * note comes off the rows.
 */
export function ossRowsOf(invoices: readonly OssInvoice[], quarterStart?: string): { rows: OssRow[]; corrections: OssCorrection[]; countries: OssCountryTotal[] } {
  const rows = new Map<string, OssRow>()
  const add = (country: string, rateBp: number, nature: OssRow['nature'], baseCents: number, vatCents: number) => {
    const key = `${country}|${rateBp}|${nature}`
    const row = rows.get(key) ?? { country, rateBp, nature, baseCents: 0, vatCents: 0 }
    row.baseCents += baseCents
    row.vatCents += vatCents
    rows.set(key, row)
  }
  const corrections = new Map<string, OssCorrection>()
  const correct = (country: string, period: string | null, baseCents: number, vatCents: number) => {
    const key = `${country}|${period ?? ''}`
    const row = corrections.get(key) ?? { country, period, baseCents: 0, vatCents: 0 }
    row.baseCents -= baseCents
    row.vatCents -= vatCents
    corrections.set(key, row)
  }
  for (const invoice of invoices) {
    const sign = invoice.typeCode === '381' ? -1 : 1
    if (sign < 0 && quarterStart !== undefined) {
      const corrected = invoice.correctedIssueDate ?? null
      if (corrected === null || corrected < quarterStart) {
        const period = corrected === null ? null : ossQuarterKeyOf(corrected)
        for (const rate of invoice.breakdown) correct(invoice.vatCountry, period, rate.baseCents, rate.vatCents)
        continue
      }
    }
    for (const rate of invoice.breakdown) {
      const lines = invoice.lines.filter((l) => l.vatRateBp === rate.vatRateBp)
      const goods = lines.filter((l) => l.nature === 'GOODS').reduce((t, l) => t + l.baseCents, 0)
      const services = lines.filter((l) => l.nature === 'SERVICES').reduce((t, l) => t + l.baseCents, 0)
      const weights = goods + services > 0 ? [goods, services] : [0, 1]
      const [goodsVat, servicesVat] = allocateCents(rate.vatCents, weights)
      const [goodsBase, servicesBase] = goods + services > 0 ? [goods, services] : [0, rate.baseCents]
      if (goodsBase !== 0 || goodsVat !== 0) add(invoice.vatCountry, rate.vatRateBp, 'GOODS', sign * goodsBase, sign * goodsVat)
      if (servicesBase !== 0 || servicesVat !== 0) add(invoice.vatCountry, rate.vatRateBp, 'SERVICES', sign * servicesBase, sign * servicesVat)
    }
  }
  const sorted = [...rows.values()].sort((a, b) => a.country.localeCompare(b.country) || b.rateBp - a.rateBp || a.nature.localeCompare(b.nature))
  const sortedCorrections = [...corrections.values()].sort((a, b) => a.country.localeCompare(b.country) || (a.period ?? '').localeCompare(b.period ?? ''))
  const byCountry = new Map<string, OssCountryTotal>()
  const totalOf = (country: string) => {
    const total = byCountry.get(country) ?? { country, baseCents: 0, vatCents: 0, correctionVatCents: 0, balanceVatCents: 0 }
    byCountry.set(country, total)
    return total
  }
  for (const row of sorted) {
    const total = totalOf(row.country)
    total.baseCents += row.baseCents
    total.vatCents += row.vatCents
  }
  for (const correction of sortedCorrections) totalOf(correction.country).correctionVatCents += correction.vatCents
  for (const total of byCountry.values()) total.balanceVatCents = total.vatCents + total.correctionVatCents
  return { rows: sorted, corrections: sortedCorrections, countries: [...byCountry.values()].sort((a, b) => a.country.localeCompare(b.country)) }
}
