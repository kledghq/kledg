/**
 * The OSS return of a quarter (guichet unique, #190, docs/declarations-tva.md),
 * on plain values: the sales taxed in another EU member state that the
 * company declares and pays in France through the one-stop shop (CGI art.
 * 298 sexdecies G; Directive 2006/112/CE art. 369a to 369k). Kledg prepares
 * the figures; the user files them on impots.gouv.fr (espace professionnel,
 * "Guichet unique OSS").
 *
 * - Period: the calendar quarter (CGI art. 298 sexdecies G, V, `regimeParticulier`
 *   of @kledg/law), the return and its payment due by the last day of the
 *   month after it (CGI ann. IV art. 41 nonies, `delaiDeDepot` of @kledg/law; Directive art. 369f
 *   and 369i).
 * - What it lists: per member state of consumption, per rate, goods
 *   (distance sales) and services apart, the taxable amount and the VAT,
 *   as the return asks them (art. 369g). The supplies of the quarter are
 *   never negative: a credit note (or a refund) of a supply of the same
 *   quarter comes off it, one of a supply of an earlier quarter is a
 *   correction of that quarter's return, made in the return of the quarter
 *   of the credit note, per member state and period corrected, VAT amount
 *   (art. 369g, 4; Implementing Regulation 282/2011 art. 61,
 *   `Reglement_2011_282_61.modification` of @kledg/law; Commission
 *   Guide to the VAT One Stop Shop, July 2026, part 3 "Corrections" and
 *   question 12: "a correction to the One Stop Shop VAT return for the
 *   period in which the supply was declared"), within three years of the
 *   day the corrected return was due (CGI art. 298 sexdecies G, VI,
 *   `modificationDeclaration` of @kledg/law). A credit note whose supply Kledg does not know is a
 *   correction of a period to name by hand. Art. 61 corrects a quarter up
 *   to the second of 2021 by amending its own return, not in a later one
 *   (left out of the totals here), and a return not filed yet on the day
 *   of the credit note takes it in its own figures: Kledg knows a return
 *   filed only from the day the user recorded (DeclarationStatus), and
 *   reads one it knows nothing of as filed. The balance of a member state
 *   (supplies plus corrections) may be negative: that state refunds it, it
 *   never comes off what is due to the others.
 * - Source: the sales invoices with another member state's VAT (vatCountry,
 *   lib/invoices/oss.ts) whose entry is validated, by issue date. The VAT
 *   of a rate split between goods and services lines in proportion to their
 *   bases (allocateCents), as the posting plan splits it.
 */

import * as Cgi_298_sexdecies_g from '@kledg/law/Cgi_298_sexdecies_g'
import * as Cgi_298_sexdecies_f from '@kledg/law/Cgi_298_sexdecies_f'
import * as Cgian4_41_nonies from '@kledg/law/Cgian4_41_nonies'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import * as Reglement_2011_282_61 from '@kledg/law/Reglement_2011_282_61'
import { UNIT, date, isoDate, optional, textInForce } from '@kledg/law/valeurs'
import { allocateCents } from '@/lib/invoices/amounts'
import { paysOf } from '@/lib/invoices/oss'
import { heldScope } from '@/lib/law/held'

export interface OssInvoice {
  id: string
  number: string | null
  issueDate: string
  /** 381: a credit note, its amounts come off. */
  typeCode: string
  /** A credit note: the issue date of the supply it corrects, null when unknown. */
  correctedIssueDate?: string | null
  /**
   * A credit note: the day the return of the quarter of the supply it
   * corrects was filed, as the user recorded it (DeclarationStatus of
   * `tva-oss:<quarter>`); null or absent when Kledg knows nothing of it,
   * read as filed.
   */
  correctedReturnFiledOn?: string | null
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
  /** Last day a later return may correct that quarter (CGI art. 298 sexdecies G, VI); null when the period is unknown. */
  lastDay: string | null
  /** This return, filed by its due date, is still in time to correct that quarter; null when the period is unknown. */
  inTime: boolean | null
  /**
   * The quarter is corrected by amending its own return, not in this one
   * (a quarter up to the second of 2021, Implementing Regulation 282/2011
   * art. 61, 1, `Reglement_2011_282_61.modification`): left out of the
   * totals of this return.
   */
  byAmendment: boolean
}

export interface OssQuarter {
  /** "2026-T3". */
  period: string
  year: number
  quarter: number
  start: string
  end: string
  /** Last day to file (CGI ann. IV art. 41 nonies): the last day of the month after the quarter. */
  dueDate: string
  /** Last day to pay the VAT of the return (CGI art. 298 sexdecies G, VIII; CIBS art. L217-3 from 2027), Ordonnance_2025_1247_49.paiementGuichetUnique. */
  paymentDueDate: string
  /**
   * The scheme of the return: the Union one (CGI art. 298 sexdecies G). The
   * non-Union scheme of CGI art. 298 sexdecies F is for a supplier
   * established neither by its seat nor by an establishment in the EU
   * (CGI art. 298 sexdecies F): never a company Kledg keeps the
   * books of, established in France.
   */
  scheme: 'union' | 'nonUnion'
}

const pad = (n: number) => String(n).padStart(2, '0')

/** The quarter of the Union scheme return of a service supplied on `day` (CGI art. 298 sexdecies G, V); null before the first version held. */
function ossPeriodOf(day: string): { start: string; end: string } | null {
  const d = date(day)
  if (!textInForce(Cgi_298_sexdecies_g, d)) return null
  const r = Cgi_298_sexdecies_g.regimeParticulier({ dateAppreciationIn: d, operationIn: Cgi_298_sexdecies_g.Operation.PrestationDeServices(UNIT), etabliEnFranceIn: true, destinataireNonAssujettiIn: true, imposableDansUnAutreEtatMembreIn: true, etabliDansLEtatDeConsommationIn: false, serviceDeLArticle259DIn: false, departEtArriveeDansLeMemeEtatIn: false })
  return { start: isoDate(r.debutPeriode), end: isoDate(r.finPeriode) }
}

/**
 * The quarter of a key "2026-T3", null when it is not one or when no
 * version of CGI art. 298 sexdecies G held by @kledg/law applies to it. Its
 * days are the period of the return of CGI art. 298 sexdecies G, V, its due
 * date that of CGI ann. IV art. 41 nonies, the last day of its payment that
 * of CGI art. 298 sexdecies G, VIII (CIBS art. L217-3 from 2027).
 */
export function ossQuarterOf(key: string): OssQuarter | null {
  const match = /^(\d{4})-T([1-4])$/.exec(key)
  if (!match) return null
  const year = Number(match[1])
  const quarter = Number(match[2])
  const scheme = ossPeriodOf(`${year}-${pad((quarter - 1) * 3 + 1)}-01`)
  if (!scheme) return null
  const end = date(scheme.end)
  const dueDate = textInForce(Cgian4_41_nonies, end) ? optional(Cgian4_41_nonies.delaiDeDepot({ dateAppreciationIn: end }).dernierJour) : null
  const paymentDueDate = optional(Ordonnance_2025_1247_49.paiementGuichetUnique({ dateAppreciationIn: end }).dernierJour)
  if (dueDate === null || paymentDueDate === null) return null
  // A company established in France (Kledg's) is never eligible to the non-Union scheme
  const start = date(scheme.start)
  const nonUnion = textInForce(Cgi_298_sexdecies_f, start) !== null && Cgi_298_sexdecies_f.regimeParticulier({ dateAppreciationIn: start, etabliDansLUnionIn: true, destinataireNonAssujettiDansLUnionIn: true }).peutSePrevaloir
  return {
    period: key,
    year,
    quarter,
    start: scheme.start,
    end: scheme.end,
    dueDate: isoDate(dueDate),
    paymentDueDate: isoDate(paymentDueDate),
    scheme: nonUnion ? 'nonUnion' : 'union',
  }
}

/**
 * Whether the return due on `asOf` may still correct the quarter `period`
 * (CGI art. 298 sexdecies G, VI: three years from the day its return was
 * due). Throws when no version of the article applies on `asOf`.
 */
export function ossCorrectionWindow(period: string, asOf: string): { lastDay: string; inTime: boolean } | null {
  const corrected = ossQuarterOf(period)
  if (!corrected) return null
  const day = date(asOf)
  if (!textInForce(Cgi_298_sexdecies_g, day)) throw new RangeError(`No rule on the correction of a one-stop shop return on ${asOf}`)
  const law = Cgi_298_sexdecies_g.modificationDeclaration({ dateAppreciationIn: day, dateLimiteInitialeIn: date(corrected.dueDate) })
  return { lastDay: isoDate(law.dateLimiteModification), inTime: law.dansLeDelai }
}

/** The quarter whose return is due next on `today` (ISO day): the last quarter ended. */
export function ossQuarterDue(today: string): string {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const current = Math.floor((month - 1) / 3) + 1
  return current === 1 ? `${year - 1}-T4` : `${year}-T${current - 1}`
}

/** The quarter key ("2026-T1") of an ISO day: the quarter of its return (CGI art. 298 sexdecies G, V), the calendar quarter before the law applies. */
export function ossQuarterKeyOf(day: string): string {
  const start = ossPeriodOf(day)?.start ?? day
  return `${start.slice(0, 4)}-T${Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1}`
}

/**
 * How the return corrects a credit note of `creditDay` of a supply of
 * `correctedDay` taxed in `country` (Implementing Regulation 282/2011 art.
 * 61, `Reglement_2011_282_61.modification`): the quarter corrected, by
 * amending its return or by an adjustment in the return of the credit
 * note; neither when that return was not filed yet on `creditDay`, which
 * then takes it in its own figures. Throws LawNotHeldError before
 * 2019-01-01, the first version held.
 */
function correctionOf(creditDay: string, correctedDay: string, country: string, filed: boolean) {
  const law = heldScope(Reglement_2011_282_61, 'la modification d’une déclaration du guichet unique (règlement d’exécution (UE) n° 282/2011, art. 61)', creditDay, () =>
    Reglement_2011_282_61.modification({ dateAppreciationIn: date(creditDay), dateOperationIn: date(correctedDay), etatMembreDeConsommationIn: paysOf(country), declarationInitialeDeposeeIn: filed }),
  )
  return { period: ossQuarterKeyOf(isoDate(law.periodeModifieeDebut)), byAmendment: law.parModificationDeLaDeclaration, inLaterReturn: law.parAjustementDansUneDeclarationUlterieure }
}

/**
 * Rows (member state, rate, goods or services), corrections of earlier
 * quarters and totals per member state of the documents of a quarter
 * starting on `quarterStart` (see the header). Without it, every credit
 * note comes off the rows. `elsewhereVatCents`: the VAT of the documents
 * dated in the quarter that another return declares (a correction by
 * amendment, a credit note an earlier return not filed yet takes), less
 * that of documents of another quarter this return takes, so that the
 * quarter's 44579 equals the totals plus it.
 */
export function ossRowsOf(invoices: readonly OssInvoice[], quarterStart?: string): { rows: OssRow[]; corrections: OssCorrection[]; countries: OssCountryTotal[]; elsewhereVatCents: number } {
  const rows = new Map<string, OssRow>()
  const add = (country: string, rateBp: number, nature: OssRow['nature'], baseCents: number, vatCents: number) => {
    const key = `${country}|${rateBp}|${nature}`
    const row = rows.get(key) ?? { country, rateBp, nature, baseCents: 0, vatCents: 0 }
    row.baseCents += baseCents
    row.vatCents += vatCents
    rows.set(key, row)
  }
  const corrections = new Map<string, OssCorrection>()
  // The return of this quarter, filed by its due date, makes the corrections
  const quarter = quarterStart === undefined ? null : ossQuarterOf(ossQuarterKeyOf(quarterStart))
  const dueDate = quarter?.dueDate ?? null
  const correct = (country: string, period: string | null, byAmendment: boolean, baseCents: number, vatCents: number) => {
    const key = `${country}|${period ?? ''}`
    const window = period !== null && dueDate !== null ? ossCorrectionWindow(period, dueDate) : null
    const row = corrections.get(key) ?? { country, period, baseCents: 0, vatCents: 0, lastDay: window?.lastDay ?? null, inTime: window?.inTime ?? null, byAmendment }
    row.baseCents -= baseCents
    row.vatCents -= vatCents
    corrections.set(key, row)
  }
  let elsewhereVatCents = 0
  const vatOf = (invoice: OssInvoice) => invoice.breakdown.reduce((t, rate) => t + rate.vatCents, 0) * (invoice.typeCode === '381' ? -1 : 1)
  for (const invoice of invoices) {
    const sign = invoice.typeCode === '381' ? -1 : 1
    if (sign < 0 && quarterStart !== undefined) {
      const corrected = invoice.correctedIssueDate ?? null
      if (corrected === null) {
        for (const rate of invoice.breakdown) correct(invoice.vatCountry, null, false, rate.baseCents, rate.vatCents)
        continue
      }
      if (corrected < quarterStart) {
        // Filed on the day of the credit note: recorded on or before it, or not recorded at all (Kledg's reading)
        const filedOn = invoice.correctedReturnFiledOn ?? null
        const law = correctionOf(invoice.issueDate, corrected, invoice.vatCountry, filedOn === null || filedOn <= invoice.issueDate)
        if (!law.byAmendment && !law.inLaterReturn) {
          // That return, not filed yet, takes the credit note in its own figures
          elsewhereVatCents += vatOf(invoice)
          continue
        }
        if (law.byAmendment) elsewhereVatCents += vatOf(invoice)
        for (const rate of invoice.breakdown) correct(invoice.vatCountry, law.period, law.byAmendment, rate.baseCents, rate.vatCents)
        continue
      }
    }
    // A credit note of a later quarter that this return, not filed on its day, takes (oss-return.service.ts)
    if (quarter !== null && invoice.issueDate > quarter.end) elsewhereVatCents -= vatOf(invoice)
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
  for (const correction of sortedCorrections) if (!correction.byAmendment) totalOf(correction.country).correctionVatCents += correction.vatCents
  for (const total of byCountry.values()) total.balanceVatCents = total.vatCents + total.correctionVatCents
  return { rows: sorted, corrections: sortedCorrections, countries: [...byCountry.values()].sort((a, b) => a.country.localeCompare(b.country)), elsewhereVatCents }
}
