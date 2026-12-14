/**
 * The figures of the relevé détaillé des frais généraux (2067-SD) that
 * @kledg/law does not give yet (0.14.0). Each one is isolated here, behind
 * a function shaped like the law function expected from kledghq/law (branch
 * catala/dividends, module Cgian4_4_j "RelevéDesFraisGénéraux"), with a
 * LAW-MISSING note: swapping a provisional value for the law is a change of
 * this file only. Pure and client-safe.
 *
 * What already comes from @kledg/law is not restated: the number of
 * best-paid persons, 5 or 10 above 200 employees (highestPaidHeadcount, CGI
 * art. 39, 5), and the labels of the accounts (pcgAccount).
 */

import { highestPaidHeadcount, pcgAccount, type LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const CGI_54_QUATER = source('CGI, art. 54 quater', 'LEGIARTI000021657803')
export const CGI_ANN4_4K = source('CGI, annexe IV, art. 4 K', 'LEGIARTI000022243757')
export const CGI_ANN2_36 = source('CGI, annexe II, art. 36', 'LEGIARTI000006293719')

/** The categories of general expenses of CGI ann. IV art. 4 J, 1° to 5° (art. 39, 5, a to f). */
export const GENERAL_EXPENSES_CATEGORIES = ['pay', 'travel', 'vehiclesAndProperty', 'gifts', 'reception'] as const
export type GeneralExpensesCategory = (typeof GENERAL_EXPENSES_CATEGORIES)[number]

export interface GeneralExpensesThresholds {
  /** Number of best-paid persons (highestPaidHeadcount of @kledg/law). */
  persons: number
  /** 1°: all the pay of the best-paid persons together. */
  totalPayCents: number
  /** 1°: the pay of one of them. */
  individualPayCents: number
  /** 2°: their travel costs. */
  travelCents: number
  /** 3°: vehicles and other property they use outside the premises, and buildings not used for the business. */
  vehiclesAndPropertyCents: number
  /** 4°: gifts, advertising objects excluded. */
  giftsCents: number
  /** 4°: unit value, all taxes included, per beneficiary, of the advertising objects left out of the gifts. */
  advertisingObjectUnitCents: number
  /** 5°: reception costs, restaurants and shows included. */
  receptionCents: number
  sources: LawSource[]
}

/** A version of ann. IV art. 4 J: its first day, its Légifrance id and its figures for 5 persons (10 above 200 employees). */
interface Version4J {
  from: string
  id: string
  totalPay: { five: number; ten: number }
  advertisingObjectUnitCents: number
}

// Versions read from Légifrance (LEGI, CGIAN4 art. 4 J): 300 000 / 150 000 € and 69 € from 2016-06-13,
// 73 € from 2021-06-12, 540 000 / 270 000 € from 2025-02-02. The other figures did not change since 2016.
const VERSIONS_4J: readonly Version4J[] = [
  { from: '2016-06-13', id: 'LEGIARTI000032694413', totalPay: { five: 15_000_000, ten: 30_000_000 }, advertisingObjectUnitCents: 6_900 },
  { from: '2021-06-12', id: 'LEGIARTI000043644632', totalPay: { five: 15_000_000, ten: 30_000_000 }, advertisingObjectUnitCents: 7_300 },
  { from: '2025-02-02', id: 'LEGIARTI000051113363', totalPay: { five: 27_000_000, ten: 54_000_000 }, advertisingObjectUnitCents: 7_300 },
]

/**
 * The thresholds above which the relevé of CGI art. 54 quater is filed with
 * the return of the exercice closed on `asOf` (ann. IV art. 4 J, version in
 * force on the closing day: the Catala module reads it so). Null before the
 * first version Kledg holds (2016-06-13) or when @kledg/law holds no
 * version of art. 39, 5 for the number of persons.
 */
// LAW-MISSING: thresholds of the relevé des frais généraux, CGI ann. IV art. 4 J (expected from catala/dividends as Cgian4_4_j RelevéDesFraisGénéraux): provisional 270 000 € / 540 000 € (150 000 € / 300 000 € before 2025-02-02) for the 5 or 10 best-paid persons, 50 000 € for one of them, 15 000 € travel, 30 000 € vehicles and property, 3 000 € gifts (advertising objects up to 73 €, 69 € before 2021-06-12), 6 100 € reception
export function generalExpensesThresholds(input: { asOf: string; employees: number }): GeneralExpensesThresholds | null {
  const version = [...VERSIONS_4J].reverse().find((v) => input.asOf >= v.from)
  if (!version) return null
  const headcount = highestPaidHeadcount({ asOf: input.asOf, employees: Math.max(0, Math.trunc(input.employees)) })
  if (!headcount.applicable) return null
  const ten = headcount.persons > 5
  return {
    persons: headcount.persons,
    totalPayCents: ten ? version.totalPay.ten : version.totalPay.five,
    individualPayCents: 5_000_000,
    travelCents: 1_500_000,
    vehiclesAndPropertyCents: 3_000_000,
    giftsCents: 300_000,
    advertisingObjectUnitCents: version.advertisingObjectUnitCents,
    receptionCents: 610_000,
    sources: [CGI_54_QUATER, source('CGI, annexe IV, art. 4 J', version.id), CGI_ANN4_4K, ...headcount.sources],
  }
}

/** Accounts of the PCG whose balance Kledg reads for a category, with their label of the day. */
export interface CategoryAccounts {
  category: GeneralExpensesCategory
  /** Account roots: a balance on an account starting with one of them counts. */
  roots: Array<{ number: string; label: string }>
}

/**
 * The PCG accounts each category is read from, in the books of the
 * exercice: 641 "Rémunérations du personnel" for the pay (a cross-check of
 * the payslips, which give the pay person by person), 6251 "Voyages et
 * déplacements" and 6256 "Missions" for the travel costs, 6234 "Cadeaux à
 * la clientèle" for the gifts, 6257 "Réceptions" for the reception costs
 * (PCG art. 932-1, list of accounts). Vehicles and property (3°) have no
 * account of their own: the user enters them. No text maps the categories
 * of art. 4 J to accounts.
 */
// LAW-MISSING: the PCG accounts of each category of the relevé des frais généraux (CGI ann. IV art. 4 J and 4 K, PCG art. 932-1; no posting scheme in @kledg/law): provisional 641 pay, 6251 and 6256 travel, 6234 gifts, 6257 reception, none for vehicles and property
export function generalExpensesAccounts(asOf: string): CategoryAccounts[] {
  const label = (number: string) => {
    const account = pcgAccount(number, asOf)
    return account.applicable && account.label ? account.label : number
  }
  const roots = (...numbers: string[]) => numbers.map((number) => ({ number, label: label(number) }))
  return [
    { category: 'pay', roots: roots('641') },
    { category: 'travel', roots: roots('6251', '6256') },
    { category: 'vehiclesAndProperty', roots: [] },
    { category: 'gifts', roots: roots('6234') },
    { category: 'reception', roots: roots('6257') },
  ]
}

/** The title of each category, as ann. IV art. 4 J words it (the frames of the 2067-SD follow it). */
// LAW-MISSING: the frames of the form 2067-SD and their titles (no form in @kledg/law): provisional, the wording of CGI ann. IV art. 4 J, 1° to 5°
export function generalExpensesFrames(): Array<{ category: GeneralExpensesCategory; frame: string; title: string }> {
  return [
    { category: 'pay', frame: 'I', title: 'Rémunérations directes et indirectes, y compris les remboursements de frais, versées aux personnes les mieux rémunérées' },
    { category: 'travel', frame: 'II', title: 'Frais de voyage et de déplacement exposés par ces personnes' },
    { category: 'vehiclesAndProperty', frame: 'III', title: 'Dépenses et charges afférentes aux véhicules et autres biens dont elles disposent en dehors des locaux professionnels, et aux immeubles non affectés à l’exploitation' },
    { category: 'gifts', frame: 'IV', title: 'Cadeaux de toute nature, à l’exception des objets spécialement conçus pour la publicité' },
    { category: 'reception', frame: 'V', title: 'Frais de réception, y compris les frais de restaurant et de spectacles' },
  ]
}
