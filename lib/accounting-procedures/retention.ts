/**
 * Retention schedule of the books and supporting documents of each fiscal
 * year (pure module), from @kledg/law:
 * - Ccom_l123_22.conservation: the books and the supporting documents are
 *   kept ten years (C. com. art. L123-22, al. 2), counted here from the
 *   closing day of the year;
 * - Lpf_l102_b.conservation: the right of communication of the tax
 *   administration on the books, documents and supporting documents (LPF
 *   art. L102 B), from the last operation recorded: ten years for documents
 *   from 2027 and for those whose period expires after 2027-01-01 (loi n°
 *   2026-534, art. 36, II, Loi_2026_534_36.conservation); those drawn up or
 *   received electronically are kept in that form (I, al. 2) until
 *   `electronicFormUntil`.
 * The day of the last operation of a fiscal year is at the latest its
 * closing day: the schedule counts from it, the version of L102 B read on
 * that day.
 */

import type { TextSource } from '@/lib/law/text-source'
import * as Ccom_l123_22 from '@kledg/law/Ccom_l123_22'
import * as Loi_2026_534_36 from '@kledg/law/Loi_2026_534_36'
import * as Lpf_l102_b from '@kledg/law/Lpf_l102_b'
import { date, int, isoDate, textInForce } from '@kledg/law/valeurs'
import { textSourceIn } from '@/lib/law/text-source'

/** Retention of a document dated `asOf` under LPF art. L102 B, I (Lpf_l102_b.conservation), with the version read that day. */
export interface TaxRetention {
  version: string
  sources: TextSource[]
  years: number
  keepUntil: string
  electronicFormUntil: string
  registersKeepUntil: string
}

/** LPF art. L102 B, I in the version `held` of Lpf_l102_b ("version 2023-2026" until the current one). */
function l102bSources(day: string): TextSource[] {
  const held = textInForce(Lpf_l102_b, day)
  const { from, to, url } = held?.text ?? {}
  const lastYear = to ? (to.endsWith('-01-01') ? Number(to.slice(0, 4)) - 1 : Number(to.slice(0, 4))) : null
  const label = lastYear === null || !from ? 'LPF, art. L102 B, I' : `LPF, art. L102 B, I (version ${from.slice(0, 4)}-${lastYear})`
  return url ? [{ label, url }] : []
}

/** Lpf_l102_b.conservation on `asOf`, and the article in the version of that day; null before the first version held. */
export function taxRetentionOn(asOf: string): TaxRetention | null {
  const held = textInForce(Lpf_l102_b, asOf)
  if (!held) return null
  const r = Lpf_l102_b.conservation({ dateAppreciationIn: date(asOf) })
  return {
    version: held.version,
    sources: l102bSources(asOf),
    years: int(r.dureeAnnees),
    keepUntil: isoDate(r.finDeConservation),
    electronicFormUntil: isoDate(r.finDeFormeInformatique),
    registersKeepUntil: isoDate(r.finDeConservationDesRegistres),
  }
}

/**
 * Retention under LPF art. L102 B of a document dated `asOf`, read on
 * `readOn`, with the transition of loi n° 2026-534, art. 36, II
 * (`Loi_2026_534_36.conservation`): a document whose period of the version
 * of its day expires after 2027-01-01 keeps its starting day and takes the
 * ten years of the version of 2027-01-01. Null before the first version of
 * L102 B held.
 */
export function taxRetentionWithTransition(input: { asOf: string; readOn: string }): TaxRetention | null {
  if (!textInForce(Lpf_l102_b, input.asOf)) return null
  const r = Loi_2026_534_36.conservation({ dateAppreciationIn: date(input.readOn), dateDuDocumentIn: date(input.asOf) })
  const versionDay = r.transition ? '2027-01-01' : input.asOf
  return {
    version: r.texteL102B.tag,
    sources: [...l102bSources(versionDay), ...(r.transition ? textSourceIn('Loi n° 2026-534 du 25 juin 2026, art. 36, II', Loi_2026_534_36, input.readOn) : [])],
    years: int(r.dureeAnnees),
    keepUntil: isoDate(r.finDeConservation),
    electronicFormUntil: isoDate(r.finDeFormeInformatique),
    registersKeepUntil: isoDate(r.finDeConservationDesRegistres),
  }
}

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
    const tax = taxRetentionWithTransition({ asOf: fy.endDate, readOn: today })
    const booksSources = booksText?.text?.url ? [{ label: 'Code de commerce, art. L123-22, al. 2', url: booksText.text.url }] : []
    for (const s of [...booksSources, ...(tax ? tax.sources : [])]) sources.set(s.label, s)
    const b = books ? { years: int(books.dureeAnnees), keepUntil: isoDate(books.finDeConservation) } : null
    const t = tax ? { years: tax.years, keepUntil: tax.keepUntil, electronicFormUntil: tax.electronicFormUntil } : null
    const ends = [b?.keepUntil, t?.keepUntil].filter((d): d is string => d !== undefined)
    return { fiscalYearId: fy.id, year: fy.year, startDate: fy.startDate, endDate: fy.endDate, books: b, tax: t, kept: ends.length === 0 || ends.some((d) => d >= today) }
  })
  return { years, sources: [...sources.values()] }
}
