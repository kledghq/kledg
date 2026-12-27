/**
 * The one format of an account number (KLEDG-R3-QUAL-27): the class digit,
 * then 1 to 19 digits or upper case letters. The cadre comptable has eight
 * classes (PCG art. 1111-1: balance sheet accounts 1 to 5, income statement
 * accounts 6 and 7, special accounts 8), so a number starting with 0 or 9
 * has no place in it: `isAccountCode` asks `Pcg_1111_1.classeDeCompte` of @kledg/law,
 * and the zod schemas of forms refine with it; the characters and the
 * length are Kledg's limits, not the text's. Kledg's own charts are numeric, but a chart imported from a FEC
 * (CompteNum, LPF art. A47 A-1, alphanumeric) or extended by Kledg (62568
 * padded to the length of the chart) may hold longer or alphanumeric
 * numbers: every form and API accepts what the chart can hold. Forms that
 * need one class add it with `accountCodeOfClass` (lib/api/zod-fields.ts).
 *
 * Two checks, because a chart imported from a FEC before the pattern was
 * narrowed may hold class 9 accounts (analytical accounting, which art.
 * 1111-1 leaves out of the cadre comptable without forbidding a company to
 * keep it): `isAccountCode` is the format of an account being created or
 * renumbered (classes 1 to 8 only), `isAccountReference` the format of an
 * account that already exists and is only referenced (classes 1 to 9), so
 * such an account can still be read, relabelled and used.
 *
 * Pure: usable on the client.
 */

import * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import * as Pcg_1131_1 from '@kledg/law/Pcg_1131_1'
import { accountClassIn, classDigit, subdivisionOfIn } from './pcg-labels'

/** Characters and length Kledg stores: 2 to 20 digits or upper case letters (a product limit). */
const ACCOUNT_CODE_CHARACTERS = /^[0-9A-Z]{2,20}$/

export const ACCOUNT_CODE_MESSAGE = 'Numéro de compte invalide : 2 à 20 chiffres ou lettres majuscules, en commençant par le chiffre de la classe.'

/** An account being created or renumbered: a class of the cadre comptable, 1 to 8 (PCG art. 1111-1, Pcg_1111_1.classeDeCompte). */
export function isAccountCode(code: unknown): code is string {
  return typeof code === 'string' && ACCOUNT_CODE_CHARACTERS.test(code) && Pcg_1111_1.classeDeCompte(accountClassIn(code)).dansLeCadreComptable
}

/**
 * An account being created of class `accountClass` (a digit) or under the
 * root `root` (two digits or more): the root itself or one of its
 * subdivisions (PCG art. 1131-1, Pcg_1131_1.subdivision).
 */
export function isAccountCodeUnder(code: unknown, root: string): code is string {
  if (!isAccountCode(code)) return false
  if (root.length === 1) return classDigit(code) === Number(root)
  return code === root || Pcg_1131_1.subdivision(subdivisionOfIn(code, root)).subdivision
}

/** An account that already exists in a chart: the same format, class 9 of an imported chart included. */
export const ACCOUNT_REFERENCE_PATTERN = /^[1-9][0-9A-Z]{1,19}$/

export function isAccountReference(code: unknown): code is string {
  if (typeof code !== 'string' || !ACCOUNT_CODE_CHARACTERS.test(code)) return false
  return Pcg_1111_1.classeDeCompte(accountClassIn(code)).dansLeCadreComptable || classDigit(code) === 9
}
