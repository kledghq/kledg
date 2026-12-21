/**
 * The tax domicile of an employee (CGI art. 4 B), as Employee.taxCountry
 * records it: null or France (its overseas departments included, which have
 * their own ISO codes) is domiciled in France; any other country is not,
 * and the pay bears the withholding of CGI art. 182 A instead of the
 * prélèvement à la source. Pure, client-safe.
 */

/** France and the departments with their own ISO code: Guadeloupe, Martinique, Guyane, La Réunion, Mayotte. */
const FRANCE = new Set(['FR', 'GP', 'MQ', 'GF', 'RE', 'YT'])

/** The employee is domiciled abroad for tax purposes. */
export function taxDomicileAbroad(taxCountry: string | null | undefined): boolean {
  const code = taxCountry?.trim().toUpperCase()
  return !!code && !FRANCE.has(code)
}
