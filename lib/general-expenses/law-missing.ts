/**
 * The figures of the relevé détaillé des frais généraux (2067-SD) that
 * @kledg/law does not give (0.25.0): the PCG accounts each category is read
 * from and the titles of the categories. Each one is isolated here with a
 * LAW-MISSING note. Pure and client-safe.
 *
 * What comes from @kledg/law is not restated: the trigger of the relevé, its
 * thresholds by version of CGI ann. IV art. 4 J and the number of best-paid
 * persons (generalExpensesStatement), the boxes of the form
 * (form2067Lines, lib/general-expenses/rules.ts), and the labels of the
 * accounts (Pcg_1131_1.compteDivisionnaire).
 */

import type { TextSource } from '@/lib/law/text-source'
import { compteDivisionnaire } from '@kledg/law/Pcg_1131_1'
import { listLabel, subdivisionIn } from '@/lib/accounting/pcg-labels'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): TextSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const CGI_ANN4_4K = source('CGI, annexe IV, art. 4 K', 'LEGIARTI000022243757')
export const CGI_ANN2_36 = source('CGI, annexe II, art. 36', 'LEGIARTI000006293719')

/** The categories of general expenses of CGI ann. IV art. 4 J, 1° to 5° (art. 39, 5, a to f). */
export const GENERAL_EXPENSES_CATEGORIES = ['pay', 'travel', 'vehiclesAndProperty', 'gifts', 'reception'] as const
export type GeneralExpensesCategory = (typeof GENERAL_EXPENSES_CATEGORIES)[number]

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
    const account = compteDivisionnaire(subdivisionIn(number, asOf))
    return (account.applicable && account.dansLaListe && listLabel(number)) || number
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
// LAW-MISSING: the titles of the categories of CGI ann. IV art. 4 J, 1° to 5° (form2067Lines gives the boxes of the 2067-SD, not these titles): provisional, the wording of the article
export function generalExpensesFrames(): Array<{ category: GeneralExpensesCategory; frame: string; title: string }> {
  return [
    { category: 'pay', frame: 'I', title: 'Rémunérations directes et indirectes, y compris les remboursements de frais, versées aux personnes les mieux rémunérées' },
    { category: 'travel', frame: 'II', title: 'Frais de voyage et de déplacement exposés par ces personnes' },
    { category: 'vehiclesAndProperty', frame: 'III', title: 'Dépenses et charges afférentes aux véhicules et autres biens dont elles disposent en dehors des locaux professionnels, et aux immeubles non affectés à l’exploitation' },
    { category: 'gifts', frame: 'IV', title: 'Cadeaux de toute nature, à l’exception des objets spécialement conçus pour la publicité' },
    { category: 'reception', frame: 'V', title: 'Frais de réception, y compris les frais de restaurant et de spectacles' },
  ]
}
