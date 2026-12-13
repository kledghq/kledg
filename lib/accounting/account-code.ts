/**
 * The one format of an account number (KLEDG-R3-QUAL-27): the class digit,
 * then 1 to 19 digits or upper case letters. The cadre comptable has eight
 * classes (PCG art. 1111-1: balance sheet accounts 1 to 5, income statement
 * accounts 6 and 7, special accounts 8), so a number starting with 0 or 9
 * has no place in it; the test compares the pattern with `accountNumber` of
 * @kledg/law. Kledg's own charts are numeric, but a chart imported from a FEC
 * (CompteNum, LPF art. A47 A-1, alphanumeric) or extended by Kledg (62568
 * padded to the length of the chart) may hold longer or alphanumeric
 * numbers: every form and API accepts what the chart can hold. Forms that
 * need one class add it with `accountCodeOfClass` (lib/api/zod-fields.ts).
 *
 * Pure, no imports: usable on the client.
 */

export const ACCOUNT_CODE_PATTERN = /^[1-8][0-9A-Z]{1,19}$/

export const ACCOUNT_CODE_MESSAGE = 'Numéro de compte invalide : 2 à 20 chiffres ou lettres majuscules, en commençant par le chiffre de la classe.'

export function isAccountCode(code: unknown): code is string {
  return typeof code === 'string' && ACCOUNT_CODE_PATTERN.test(code)
}
