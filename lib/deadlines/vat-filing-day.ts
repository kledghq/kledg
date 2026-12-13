/**
 * The day of the month a company files its CA3, read from the law instead
 * of guessed: the grid of CIBS art. A161-29 (CGI, annexe IV, art. 39 before
 * 2025-01-01) gives it by place of filing, legal form and SIREN, and
 * art. A161-30 moves it to the 24th for a period in which import VAT
 * became due. Both are the Catala rules of @kledg/law (`vatFilingDay`).
 *
 * Pure; settings.ts reads its range and earliest day from here (the
 * settings card bundles `vatFilingDay`, a named import).
 *
 * Not computed, the earliest day of the legal form stays (settings.ts):
 * - a sole trader: the grid goes by the first letter of the surname, which
 *   Kledg does not hold apart from the business name;
 * - a company with no postal code, or no 9-digit SIREN where the grid
 *   needs one (Paris, Hauts-de-Seine, Seine-Saint-Denis, Val-de-Marne);
 * - a company filing with the non-residents service: not known to Kledg.
 *
 * Sources:
 * - CIBS art. A161-29: https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051359495
 * - CIBS art. A161-30: https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049803722
 */

import { vatFilingDay, type VatFilingLegalForm, type VatFilingPlace } from '@kledg/law'

export interface VatFilingFacts {
  legalType: string | null | undefined
  siren?: string | null
  /** Postal code of the company's address: the place of filing is taken as the registered office. */
  postalCode?: string | null
}

/** Paris (75), Hauts-de-Seine (92), Seine-Saint-Denis (93) and Val-de-Marne (94): the first column of the grid. */
const INNER_RING = new Set(['75', '92', '93', '94'])

/** The grid day of the company on `asOf` (YYYY-MM-DD), or null when the grid cannot be read for it. */
export function legalVatFilingDay(facts: VatFilingFacts, asOf: string): number | null {
  const { legalType } = facts
  if (!legalType || legalType === 'EI') return null
  const postalCode = (facts.postalCode ?? '').trim()
  if (!/^\d{5}$/.test(postalCode)) return null
  const place = INNER_RING.has(postalCode.slice(0, 2)) ? 'paris_inner_ring' : 'other'
  const siren = (facts.siren ?? '').replace(/\s/g, '')
  if (place === 'paris_inner_ring' && !/^\d{9}$/.test(siren)) return null
  const result = vatFilingDay({ asOf, place, legalForm: legalType === 'SA' ? 'sa' : 'company', siren })
  return result.applicable ? result.day : null
}

/**
 * True when, on `asOf`, a period with import VAT is filed on its own day
 * whatever the grid day (CIBS art. A161-30, 2°; CGI, annexe IV, art. 39,
 * 1, 2° from 2022-02-05 to 2024-12-31).
 */
export function importVatFiledOn24th(asOf: string): boolean {
  return importVatFilingDay(asOf) !== null
}

/**
 * The day a period with import VAT is filed on `asOf` whatever the grid day
 * (CIBS art. A161-30, 2°: the 24th), from @kledg/law (`vatFilingDay`); null
 * when no such day applies on `asOf`.
 */
export function importVatFilingDay(asOf: string): number | null {
  const withImport = vatFilingDay({ asOf, place: 'other', legalForm: 'company', importVat: true })
  const grid = vatFilingDay({ asOf, place: 'other', legalForm: 'company', importVat: false })
  return withImport.applicable && grid.applicable && withImport.day !== grid.day ? withImport.day : null
}

/** A SIREN of each two-digit prefix and a surname of each letter: every row of the grid. */
const GRID_SIRENS = Array.from({ length: 100 }, (_, i) => `${String(i).padStart(2, '0')}0000000`)
const GRID_SURNAMES = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))

/** The days the grid gives a legal form in the places of filing named, on `asOf`. */
function gridDays(asOf: string, legalForm: VatFilingLegalForm, places: readonly VatFilingPlace[]): number[] {
  const days = new Set<number>()
  for (const place of places) {
    for (let i = 0; i < GRID_SIRENS.length; i++) {
      const result = vatFilingDay({ asOf, place, legalForm, siren: GRID_SIRENS[i], surname: GRID_SURNAMES[i % GRID_SURNAMES.length] })
      if (result.applicable) days.add(result.day)
    }
  }
  return [...days]
}

/** The first and last day the grid gives any taxpayer on `asOf` (15 and 24 since 2012); null before the first version @kledg/law holds. */
export function vatFilingDayRange(asOf: string): { min: number; max: number } | null {
  const days = (['sole_trader', 'company', 'sa', 'other'] as const).flatMap((form) => gridDays(asOf, form, ['paris_inner_ring', 'other', 'non_residents']))
  return days.length > 0 ? { min: Math.min(...days), max: Math.max(...days) } : null
}

/**
 * The earliest day the grid gives a company of this legal form established
 * in France on `asOf`, used when the grid cannot be read for the company
 * (legalVatFilingDay), so the default is never later than its real day:
 * sole traders (EI) 15, SA 23, other companies 19 since 2025; legal form
 * unknown: the earliest day of any form. Null before the first version
 * @kledg/law holds.
 */
const earliestCache = new Map<string, number | null>()
export function earliestVatFilingDay(legalType: string | null | undefined, asOf: string): number | null {
  const key = `${legalType ?? ''}|${asOf}`
  const cached = earliestCache.get(key)
  if (cached !== undefined) return cached
  const forms: VatFilingLegalForm[] = !legalType ? ['sole_trader', 'company', 'sa'] : legalType === 'EI' ? ['sole_trader'] : legalType === 'SA' ? ['sa'] : ['company']
  const days = forms.flatMap((form) => gridDays(asOf, form, ['paris_inner_ring', 'other']))
  const earliest = days.length > 0 ? Math.min(...days) : null
  earliestCache.set(key, earliest)
  return earliest
}
