/**
 * French VAT rates by territory and by day, from the rate modules of
 * @kledg/law (module subpaths: the forms use them too).
 *
 * Three territories apply French VAT at their own rates:
 * - mainland France: 20 %, 10 %, 5,5 %, and 2,1 % for the operations the
 *   law names one by one (press, reimbursed medicines...);
 * - Corsica: the mainland rates, and the particular rates of 13 % and
 *   0,9 %;
 * - Guadeloupe, Martinique and La Réunion: 8,5 %, 2,1 %, and the particular
 *   rates of 1,75 % and 1,05 %. In Guyane and Mayotte VAT is provisionally
 *   not applicable (CGI art. 294, 1): no rate, no territory here.
 *
 * Sources, until 2026-12-31: CGI art. 278
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000026950057),
 * 279 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053562872),
 * 278-0 bis (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053562844),
 * 296 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000028419532),
 * 296 bis (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006309578),
 * 297 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048827176).
 * From 2027-01-01: CIBS art. L213-151
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054526012),
 * which names the five levels (normal, intermédiaire, réduit, très réduit,
 * nul) for each territory.
 *
 * The rate of an operation follows the place where it is taxed, not the
 * seat of the seller: a mainland company working on a building in Corsica
 * or in La Réunion bills that territory's rate. So a rate of another
 * territory is a warning on a sale, never a refusal; a rate of no
 * territory is refused (isFrenchVatRate, amounts.ts).
 */

import * as Cgi278 from '@kledg/law/Cgi_278'
import * as Cgi2780Bis from '@kledg/law/Cgi_278_0_bis'
import * as Cgi279 from '@kledg/law/Cgi_279'
import * as Cgi281Quater from '@kledg/law/Cgi_281_quater'
import * as Cgi281Sexies from '@kledg/law/Cgi_281_sexies'
import * as Cgi294 from '@kledg/law/Cgi_294'
import * as Cgi296 from '@kledg/law/Cgi_296'
import * as Cgi296Bis from '@kledg/law/Cgi_296_bis'
import * as Cgi297 from '@kledg/law/Cgi_297'
import * as CibsL2117 from '@kledg/law/Cibs_l211_7'
import * as CibsL213151 from '@kledg/law/Cibs_l213_151'
import * as CibsL213167 from '@kledg/law/Cibs_l213_167'
import * as CibsL213190 from '@kledg/law/Cibs_l213_190'
import * as CibsL213212 from '@kledg/law/Cibs_l213_212'
import * as CibsL213230 from '@kledg/law/Cibs_l213_230'
import { date, textInForce, UNIT, type CDate, type Decimal } from '@kledg/law/valeurs'

/** Where an operation takes place, as CGI art. 294 and CIBS art. L211-7 name the places. */
type VatPlace = 'metropole' | 'corsica' | 'monaco' | 'guadeloupe' | 'martinique' | 'reunion' | 'guyane' | 'mayotte' | 'saint_barthelemy' | 'saint_martin' | 'saint_pierre_et_miquelon' | 'other_overseas_collectivity'

export type VatTerritory = 'mainland' | 'corsica' | 'overseas'

/** First day the rates are held for by @kledg/law (20 % and 10 % replaced 19,6 % and 7 % that day). */
export const VAT_RATES_HELD_FROM = '2014-01-01'

const TERRITORIES: readonly VatTerritory[] = ['mainland', 'corsica', 'overseas']

/**
 * A line without VAT (an exempt or out-of-scope operation) carries 0 in
 * Kledg on any day: not a rate of the law before 2027 (an exemption is not a
 * rate; the taux nul of CIBS art. L213-151 exists from 2027), the way Kledg
 * writes "no VAT".
 */
const NO_VAT_BP = 0

/** A Catala rate in basis points (0.2 is 2000). */
const bp = (d: Decimal): number => Number((d.num * BigInt(10000)) / d.den)

/** The particular rates of Corsica or overseas in rate tables of the law, highest first. */
const particularOf = (territory: VatTerritory, tables: readonly { corse: readonly Decimal[]; outreMer: readonly Decimal[] }[]): number[] =>
  territory === 'mainland' ? [] : tables.flatMap((t) => (territory === 'corsica' ? t.corse : t.outreMer).map(bp))

/**
 * The rate levels in force in a territory on a day, basis points, or null
 * before the first version held: the general levels and the particular
 * rates of Corsica and overseas.
 */
function rateLevels(territory: VatTerritory, d: CDate): number[] | null {
  const a = { dateAppreciationIn: d }
  // LAW-IN-KLEDG: the rate levels of a territory, CIBS art. L213-151 with the particular rates of L213-167, L213-190, L213-212 and L213-230 from 2027; until 2026 CGI art. 278, 279, 278-0 bis, 281 quater, 281 sexies and 297 (Corsica), 296 and 296 bis (overseas).
  if (textInForce(CibsL213151, d)) {
    const r = CibsL213151.niveauxTaux({ ...a, territoireIn: territory === 'overseas' ? CibsL213151.Territoire.GuadeloupeMartiniqueReunion(UNIT) : CibsL213151.Territoire.Metropole(UNIT) })
    const particular = particularOf(territory, [CibsL213167.tauxParticuliers(a), CibsL213190.tauxParticuliers(a), CibsL213212.tauxParticuliers(a), CibsL213230.tauxParticuliers(a)])
    return [r.normal, r.intermediaire, r.reduit, r.tresReduit, r.nul].map(bp).concat(particular)
  }
  if (!textInForce(Cgi278, d)) return null
  if (territory === 'overseas') {
    if (!textInForce(Cgi296, d)) return null
    const r = Cgi296.taux(a)
    return [bp(r.tauxNormal), bp(r.tauxReduit), ...particularOf('overseas', [Cgi296Bis.tauxParticuliers(a)])]
  }
  const rates = [bp(Cgi278.taux(a).taux), bp(Cgi279.taux(a).taux), bp(Cgi2780Bis.taux(a).taux)]
  if (territory === 'corsica' && textInForce(Cgi297, d)) rates.push(...particularOf('corsica', [Cgi297.tauxParticuliers(a)]))
  if (textInForce(Cgi281Quater, d)) rates.push(bp(Cgi281Quater.taux(a).taux))
  if (textInForce(Cgi281Sexies, d)) rates.push(bp(Cgi281Sexies.taux(a).taux))
  return rates
}

/**
 * Rates in force in a territory on a day (basis points, highest first):
 * the levels of the law (before 2027 the 2,1 % of CGI art. 281 quater and
 * 281 sexies in mainland France and Corsica, the 2,1 % reduced rate
 * overseas), and 0 for the lines without VAT; null before the first
 * version held.
 */
export function vatRatesOfTerritory(territory: VatTerritory, day: string): readonly number[] | null {
  const levels = rateLevels(territory, date(day))
  if (!levels) return null
  return [...new Set([...levels, NO_VAT_BP])].sort((x, y) => y - x)
}

/** Every French rate in force on a day, all territories together, highest first; null before the first version held. */
export function frenchVatRatesOn(day: string): number[] | null {
  const byTerritory = TERRITORIES.map((t) => vatRatesOfTerritory(t, day))
  if (byTerritory.some((rates) => rates === null)) return null
  return [...new Set(byTerritory.flatMap((rates) => rates ?? []))].sort((a, b) => b - a)
}

/**
 * Whether a rate is a French VAT rate on a day, in any territory. A day
 * before the first version held is judged on that version (Kledg holds no
 * older rate).
 */
export function isFrenchVatRateOn(rateBp: number, day: string): boolean {
  return (frenchVatRatesOn(day) ?? frenchVatRatesOn(VAT_RATES_HELD_FROM) ?? []).includes(rateBp)
}

/** Saint-Barthélemy (97133) and Saint-Martin (97150): collectivités of art. 74 of the Constitution sharing the 971 prefix (GAPS 147). */
const PLACE_IN_971: Record<string, VatPlace> = { '97133': 'saint_barthelemy', '97150': 'saint_martin' }

/** Where a French postal code lies, as CGI art. 294 and CIBS art. L211-7 sort places (the mapping is Kledg's). */
function placeOfPostalCode(code: string): VatPlace {
  if (code.startsWith('20')) return 'corsica'
  if (PLACE_IN_971[code]) return PLACE_IN_971[code]
  const overseas: Record<string, VatPlace> = { '971': 'guadeloupe', '972': 'martinique', '973': 'guyane', '974': 'reunion', '975': 'saint_pierre_et_miquelon', '976': 'mayotte', '977': 'saint_barthelemy', '978': 'saint_martin', '980': 'monaco' }
  if (overseas[code.slice(0, 3)]) return overseas[code.slice(0, 3)]
  if (/^9[78]/.test(code)) return 'other_overseas_collectivity'
  return 'metropole'
}

const COLLECTIVITE = {
  metropole: 'Metropole', corsica: 'Corse', monaco: 'Monaco', guadeloupe: 'Guadeloupe', martinique: 'Martinique', reunion: 'LaReunion', guyane: 'Guyane', mayotte: 'Mayotte',
  saint_barthelemy: 'SaintBarthelemy', saint_martin: 'SaintMartin', saint_pierre_et_miquelon: 'SaintPierreEtMiquelon', other_overseas_collectivity: 'AutreCollectiviteDOutreMer',
} as const

/** Whether French VAT applies at a place on a day; null before the first wording held. */
function vatAppliesAt(place: VatPlace, d: CDate): boolean | null {
  const ctor = COLLECTIVITE[place]
  // LAW-IN-KLEDG: where French VAT applies, CIBS art. L211-7 (with L112-4 and L112-4-2) from 2027, CGI art. 294, 1 until 2026.
  const cibs = CibsL2117.territoireDeTaxation({ dateAppreciationIn: d, collectiviteIn: CibsL2117.Collectivite[ctor](UNIT) })
  if (cibs.applicable) return cibs.taxeApplicable
  const cgi = Cgi294.applicabilite({ dateAppreciationIn: d, collectiviteIn: Cgi294.Collectivite[ctor](UNIT) })
  return cgi.applicable ? cgi.taxeApplicable : null
}

const TERRITORY_OF_PLACE: Partial<Record<VatPlace, VatTerritory>> = { metropole: 'mainland', monaco: 'mainland', corsica: 'corsica', guadeloupe: 'overseas', martinique: 'overseas', reunion: 'overseas' }

/**
 * VAT territory of a company on `day` (today by default) from the postal
 * code of its seat: 20xxx is Corsica, 971 Guadeloupe, 972 Martinique and 974
 * La Réunion the overseas departments with their own rates, Monaco (980) the
 * mainland's. Whether French VAT applies there is CGI art. 294 until 2026,
 * CIBS art. L211-7 from 2027 (vatAppliesAt): null
 * where it does not (Guyane, Mayotte, Saint-Barthélemy 97133, Saint-Martin
 * 97150, the other overseas collectivities), for a seat abroad, a code that
 * is not a French one, or a day before the first wording the law holds.
 */
export function vatTerritoryOf(postalCode: string | null | undefined, country: string | null | undefined = 'FR', day: string = new Date().toISOString().slice(0, 10)): VatTerritory | null {
  if (country && country !== 'FR') return null
  const code = (postalCode ?? '').replace(/\s/g, '')
  if (!/^\d{5}$/.test(code)) return null
  const place = placeOfPostalCode(code)
  if (!vatAppliesAt(place, date(day))) return null
  return TERRITORY_OF_PLACE[place] ?? null
}

const TERRITORY_NAMES: Record<VatTerritory, string> = {
  mainland: 'en France métropolitaine',
  corsica: 'en Corse',
  overseas: 'en Guadeloupe, en Martinique et à La Réunion',
}

const percent = (rateBp: number) => `${String(rateBp / 100).replace('.', ',')} %`

/**
 * Warning (French) on a sale whose rates are not all rates of the seller's
 * territory on the day of the invoice: the rate is one of another French
 * territory, right only when the operation is taxed there. Null when every
 * rate is one of the territory, when the territory is unknown or the day
 * is before the rates held.
 */
export function vatRateTerritoryWarning(input: { ratesBp: readonly number[]; territory: VatTerritory | null; day: string }): string | null {
  if (!input.territory) return null
  const own = vatRatesOfTerritory(input.territory, input.day)
  if (!own) return null
  const foreign = [...new Set(input.ratesBp.filter((rate) => !own.includes(rate)))].sort((a, b) => b - a)
  if (foreign.length === 0) return null
  const elsewhere = TERRITORIES.filter((t) => t !== input.territory && foreign.some((rate) => vatRatesOfTerritory(t, input.day)?.includes(rate)))
  const source = input.day >= '2027-01-01' ? 'CIBS art. L213-151' : 'CGI art. 278 à 279, 296 et 297'
  return `${foreign.length > 1 ? 'Les taux de' : 'Le taux de'} ${foreign.map(percent).join(', ')} ${foreign.length > 1 ? 'ne sont pas des taux applicables' : 'n’est pas un taux applicable'} ${TERRITORY_NAMES[input.territory]}, où la société a son siège${
    elsewhere.length > 0 ? ` : ${foreign.length > 1 ? 'ils s’appliquent' : 'il s’applique'} ${elsewhere.map((t) => TERRITORY_NAMES[t]).join(' ou ')}` : ''
  }. Vérifiez que l’opération y est bien taxée (${source}).`
}
