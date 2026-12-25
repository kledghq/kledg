/**
 * The day of the month a company files its CA3, read from the law instead
 * of guessed: the grid of CIBS art. A161-29 (CGI, annexe IV, art. 39 before
 * 2025-01-01) gives it by place of filing, legal form and SIREN, and
 * art. A161-30 moves it to the 24th for a period in which import VAT
 * became due. All three are Catala modules of @kledg/law (Cibs_a161_29,
 * Cibs_a161_30, Cgian4_39), called by module subpath.
 *
 * Pure; settings.ts reads its range and earliest day from here.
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

import * as CibsA16129 from '@kledg/law/Cibs_a161_29'
import * as CibsA16130 from '@kledg/law/Cibs_a161_30'
import * as Cgian439 from '@kledg/law/Cgian4_39'
import { date, int, UNIT } from '@kledg/law/valeurs'

type VatFilingPlace = 'paris_inner_ring' | 'other' | 'non_residents'
type VatFilingLegalForm = 'sole_trader' | 'company' | 'sa' | 'other'

/**
 * The day of the month following the period by which the CA3 is due, from
 * the 15th to the 24th; null on a day no grid is held for. Weekends and
 * holidays are not applied.
 */
function vatFilingDay(input: { asOf: string; place: VatFilingPlace; legalForm: VatFilingLegalForm; siren?: string; surname?: string; importVat?: boolean }): number | null {
  const d = date(input.asOf)
  const paris = input.place === 'paris_inner_ring'
  const needsSiren = paris && (input.legalForm === 'company' || input.legalForm === 'sa')
  if (needsSiren && !/^\d{9}$/.test(input.siren ?? '')) throw new TypeError('siren (9 digits) is required for a company filing in Paris, Hauts-de-Seine, Seine-Saint-Denis or Val-de-Marne')
  const needsName = input.place !== 'non_residents' && input.legalForm === 'sole_trader'
  const initial = (input.surname ?? '').trim().normalize('NFD').charAt(0).toUpperCase()
  if (needsName && !/^[A-Z]$/.test(initial)) throw new TypeError('surname is required for a sole trader')
  const nameAToH = needsName && initial <= 'H'
  const sirenStart = BigInt(needsSiren ? Number(input.siren!.slice(0, 2)) : 0)
  const importVat = input.importVat ?? false
  // LAW-IN-KLEDG: the day of the CA3, CIBS art. A161-29 and A161-30 from 2025, CGI ann. IV art. 39 (versions that set the day themselves) before.
  if (CibsA16129.texteApplicable({ dateAppreciationIn: d }).texte.tag !== 'AucunTexte') {
    const L = CibsA16129.LieuDepot
    const F = CibsA16129.FormeJuridique
    const lieu = { paris_inner_ring: L.ParisPetiteCouronne, other: L.AutresDepartements, non_residents: L.NonResidents }[input.place]
    const forme = { sole_trader: F.EntrepriseIndividuelle, company: F.SocieteAutreQueSA, sa: F.SocieteAnonyme, other: F.Autre }[input.legalForm]
    const base = CibsA16129.jourLimite({ dateAppreciationIn: d, lieuIn: lieu(UNIT), formeIn: forme(UNIT), nomDeAAHIn: nameAToH, sirenDeuxPremiersChiffresIn: sirenStart })
    return int(CibsA16130.jour({ dateAppreciationIn: d, jourA161_29In: base.jourLimite, tvaImportationOuSortieDeSuspensionIn: importVat }).jourLimite)
  }
  const cgi = Cgian439.texteApplicable({ dateAppreciationIn: d }).texte.tag
  if (cgi === 'AucunTexte' || cgi === 'Cgian439_2025_01_01') return null
  const L = Cgian439.LieuImposition
  const F = Cgian439.FormeJuridique
  const lieu = { paris_inner_ring: L.ParisPetiteCouronne, other: L.AutresDepartements, non_residents: L.NonEtablis }[input.place]
  const forme = { sole_trader: F.EntrepriseIndividuelle, company: F.SocieteAutreQueSA, sa: F.SocieteAnonyme, other: F.Autre }[input.legalForm]
  const r = Cgian439.jourLimite({
    dateAppreciationIn: d,
    lieuIn: lieu(UNIT),
    formeIn: forme(UNIT),
    nomDeAAHIn: nameAToH,
    sirenDeuxPremiersChiffresIn: sirenStart,
    declarationRecapitulativeGroupeIn: false,
    tvaProduitsPetroliersIn: false,
    importationsDeclareesIn: importVat,
  })
  return r.jourLimite.tag === 'Present' ? int(r.jourLimite.value) : null
}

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
  return vatFilingDay({ asOf, place, legalForm: legalType === 'SA' ? 'sa' : 'company', siren })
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
 * (CIBS art. A161-30, 2°: the 24th), from @kledg/law; null
 * when no such day applies on `asOf`.
 */
export function importVatFilingDay(asOf: string): number | null {
  const withImport = vatFilingDay({ asOf, place: 'other', legalForm: 'company', importVat: true })
  const grid = vatFilingDay({ asOf, place: 'other', legalForm: 'company', importVat: false })
  return withImport !== null && grid !== null && withImport !== grid ? withImport : null
}

/** A SIREN of each two-digit prefix and a surname of each letter: every row of the grid. */
const GRID_SIRENS = Array.from({ length: 100 }, (_, i) => `${String(i).padStart(2, '0')}0000000`)
const GRID_SURNAMES = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))

/** The days the grid gives a legal form in the places of filing named, on `asOf`. */
function gridDays(asOf: string, legalForm: VatFilingLegalForm, places: readonly VatFilingPlace[]): number[] {
  const days = new Set<number>()
  for (const place of places) {
    for (let i = 0; i < GRID_SIRENS.length; i++) {
      const day = vatFilingDay({ asOf, place, legalForm, siren: GRID_SIRENS[i], surname: GRID_SURNAMES[i % GRID_SURNAMES.length] })
      if (day !== null) days.add(day)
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
