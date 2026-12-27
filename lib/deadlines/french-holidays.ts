/**
 * French public holidays (jours fériés légaux) and business days, on ISO
 * calendar days (yyyy-mm-dd). Pure, usable on both sides. The holidays are the Catala rule of
 * @kledg/law (module Travail_l3133_1, scope `joursFeries`), the list of the Code du travail, art.
 * L3133-1 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033020901):
 * 1er janvier, lundi de Pâques, 1er mai, 8 mai, Ascension, lundi de
 * Pentecôte, 14 juillet, 15 août, 1er novembre, 11 novembre, 25 décembre.
 * Local holidays (Alsace-Moselle: Vendredi saint and 26 décembre; overseas
 * abolition days) are not national and are left out.
 *
 * A business day (jour ouvré) is a Monday to Friday that is not a public
 * holiday: the day the administration counts for "le deuxième jour ouvré
 * suivant le 1er mai" and for deadlines postponed to the next business day.
 */

import * as Travail_l3133_1 from '@kledg/law/Travail_l3133_1'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'
import { addIsoDays } from '@/lib/utils/date'

const shift = addIsoDays

/** The holidays of a year as the law reads them; throws for a year no version of art. L3133-1 holds (before 2009). */
function lawHolidays(year: number): { easter: string; holidays: string[] } {
  const asOf = `${String(year).padStart(4, '0')}-01-01`
  if (!textInForce(Travail_l3133_1, asOf)) throw new Error(`Kledg ne connaît pas les jours fériés de ${year} (C. trav., art. L3133-1).`)
  const r = Travail_l3133_1.joursFeries({ dateAppreciationIn: date(asOf) })
  return { easter: isoDate(r.paques), holidays: r.jours.map(isoDate) }
}

/** Easter Sunday of a year, as yyyy-mm-dd (@kledg/law `joursFeries` of Travail_l3133_1). */
export function easterSunday(year: number): string {
  return lawHolidays(year).easter
}

export interface PublicHoliday {
  date: string
  name: string
}

/** Names of the holidays, in the order of art. L3133-1 (the order @kledg/law returns them in). */
const NAMES = ["Jour de l'an", 'Lundi de Pâques', 'Fête du travail', 'Victoire 1945', 'Ascension', 'Lundi de Pentecôte', 'Fête nationale', 'Assomption', 'Toussaint', 'Armistice 1918', 'Noël']

const cache = new Map<number, PublicHoliday[]>()

/** The eleven national public holidays of a year, in date order. */
export function frenchPublicHolidays(year: number): PublicHoliday[] {
  const cached = cache.get(year)
  if (cached) return cached
  const holidays = lawHolidays(year)
    .holidays.map((date, i) => ({ date, name: NAMES[i] ?? 'Jour férié' }))
    .sort((x, y) => x.date.localeCompare(y.date))
  cache.set(year, holidays)
  return holidays
}

export function isFrenchPublicHoliday(day: string): boolean {
  const year = Number(day.slice(0, 4))
  return frenchPublicHolidays(year).some((h) => h.date === day)
}

/** 0 Sunday to 6 Saturday, of a calendar day. */
function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay()
}

export function isBusinessDay(day: string): boolean {
  const weekday = weekdayOf(day)
  return weekday !== 0 && weekday !== 6 && !isFrenchPublicHoliday(day)
}

/** `day` itself when it is a business day, else the next business day. */
export function nextBusinessDay(day: string): string {
  let current = day
  while (!isBusinessDay(current)) current = shift(current, 1)
  return current
}

/** The `n`th business day strictly after `day` (n >= 1). */
export function nthBusinessDayAfter(day: string, n: number): string {
  let current = day
  let count = 0
  while (count < n) {
    current = shift(current, 1)
    if (isBusinessDay(current)) count++
  }
  return current
}
