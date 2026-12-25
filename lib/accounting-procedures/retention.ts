/**
 * Retention schedule of the books and supporting documents of each fiscal
 * year (pure module), from @kledg/law:
 * - Ccom_l123_22.conservation: the books and the supporting documents are
 *   kept ten years (C. com. art. L123-22, al. 2), counted here from the
 *   closing day of the year;
 * - Lpf_l102_b.conservation: the right of communication of the tax
 *   administration on the books, documents and supporting documents (LPF
 *   art. L102 B), from the last operation recorded: ten years for documents
 *   from 2027 and for those still kept on 2027-01-01 (transition in
 *   law-missing.ts); those drawn up or received electronically are kept in
 *   that form (I, al. 2) until `electronicFormUntil`.
 * The day of the last operation of a fiscal year is at the latest its
 * closing day: the schedule counts from it, the version of L102 B read on
 * that day.
 */

import type { TextSource } from '@/lib/law/text-source'
import * as Ccom_l123_22 from '@kledg/law/Ccom_l123_22'
import { date, int, isoDate, textInForce } from '@kledg/law/valeurs'
import { taxRetentionWithTransition } from './law-missing'

export interface RetentionYear {
  fiscalYearId: string
  year: number
  startDate: string
  endDate: string
  /** Books and supporting documents (C. com. L123-22). */
  books: { years: number; keepUntil: string } | null
  /** Tax right of communication (LPF L102 B), electronic documents in their electronic form. */
  tax: { years: number; keepUntil: string; electronicFormUntil: string } | null
  /** Neither period is over on `today`. */
  kept: boolean
}

export interface RetentionSchedule {
  years: RetentionYear[]
  sources: TextSource[]
}

export function retentionSchedule(fiscalYears: ReadonlyArray<{ id: string; year: number; startDate: string; endDate: string }>, today: string): RetentionSchedule {
  const sources = new Map<string, TextSource>()
  const years = fiscalYears.map((fy) => {
    const booksText = textInForce(Ccom_l123_22, fy.endDate)
    const books = booksText ? Ccom_l123_22.conservation({ dateAppreciationIn: date(fy.endDate) }) : null
    const tax = taxRetentionWithTransition({ asOf: fy.endDate })
    const booksSources = booksText?.text?.url ? [{ label: 'Code de commerce, art. L123-22, al. 2', url: booksText.text.url }] : []
    for (const s of [...booksSources, ...(tax ? tax.sources : [])]) sources.set(s.label, s)
    const b = books ? { years: int(books.dureeAnnees), keepUntil: isoDate(books.finDeConservation) } : null
    const t = tax ? { years: tax.years, keepUntil: tax.keepUntil, electronicFormUntil: tax.electronicFormUntil } : null
    const ends = [b?.keepUntil, t?.keepUntil].filter((d): d is string => d !== undefined)
    return { fiscalYearId: fy.id, year: fy.year, startDate: fy.startDate, endDate: fy.endDate, books: b, tax: t, kept: ends.length === 0 || ends.some((d) => d >= today) }
  })
  return { years, sources: [...sources.values()] }
}
