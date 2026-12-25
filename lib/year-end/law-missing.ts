/**
 * What the accruals of the closing need and @kledg/law does not give yet
 * (0.16.0). The charges à payer follow Ccom_l123_20.passifARetenir (C. com.
 * L123-20, al. 3); the side of the income has no law function. Isolated
 * here behind a function shaped like the law function expected from
 * kledghq/law, with a LAW-MISSING note. Pure and client-safe.
 */

import type { TextSource } from '@/lib/law/text-source'

export const L123_21: TextSource = { label: 'C. com., art. L123-21', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006219313' }

/**
 * "Seuls les bénéfices réalisés à la date de clôture d'un exercice peuvent
 * être inscrits dans les comptes annuels." (C. com. L123-21, al. 1, version
 * of 2000-09-21). A sale delivered (goods) or performed (services) on or
 * before the closing day is realised at that day: its income belongs to the
 * year even when the invoice is issued after it (produit à recevoir,
 * account 4181). The second alinéa (partially performed operations) is not
 * applied: a simple company records the income when the delivery is done.
 */
// LAW-MISSING: income realised at the closing date, recorded in the year even when invoiced later (C. com. art. L123-21, al. 1, LEGIARTI000006219313): provisional, delivered or performed on or before the closing day
export function incomeRealisedAtClosing(input: { closingDate: string; deliveredOn: string }): { recognise: boolean; sources: TextSource[] } {
  return { recognise: input.deliveredOn <= input.closingDate, sources: [L123_21] }
}
