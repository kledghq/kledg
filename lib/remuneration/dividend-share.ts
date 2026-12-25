/**
 * The dividends of a self-employed manager above 10 % of the capital, the
 * share premiums and the current accounts, in the base of the contributions
 * (CSS art. L131-6, then L136-3, II, 2° from 28 December 2023:
 * Securite_sociale_l136_3.PartDividendesDuJour).
 */

import * as Securite_sociale_l136_3 from '@kledg/law/Securite_sociale_l136_3'
import { cents, date, money, percentOf } from '@kledg/law/valeurs'
import { LawNotHeldError } from '@/lib/corporate-tax/rules'
import { heldScope } from '@/lib/law/held'

/** The part of `dividendsCents` above the threshold, and the threshold, on `asOf` (CSS art. L131-6, then L136-3, II, 2°). */
export function selfEmployedDividendShare(input: { asOf: string; dividendsCents: number; capitalAndPremiumsCents: number; currentAccountsCents: number }): { thresholdCents: number; subjectCents: number } {
  const r = Securite_sociale_l136_3.partDividendesDuJour({
    dateAppreciationIn: date(input.asOf),
    dividendesIn: money(input.dividendsCents, 'dividendsCents'),
    capitalEtPrimesIn: money(input.capitalAndPremiumsCents, 'capitalAndPremiumsCents'),
    comptesCourantsIn: money(input.currentAccountsCents, 'currentAccountsCents'),
  })
  if (!r.applicable) throw new LawNotHeldError('la part des dividendes d’un non salarié soumise à cotisations (CSS, art. L136-3, II, 2°)', input.asOf)
  return { thresholdCents: cents(r.seuil), subjectCents: cents(r.partAssujettie) }
}

/** The threshold of CSS art. L136-3, II, 2° as a percent of the capital, premiums and current accounts (10). */
export function selfEmployedDividendThresholdPercent(asOf: string): number {
  const what = 'le seuil des dividendes d’un non salarié (CSS, art. L136-3, II, 2°)'
  const zero = { dateAppreciationIn: date(asOf), dividendesIn: money(0), capitalEtPrimesIn: money(0), comptesCourantsIn: money(0) }
  if (Securite_sociale_l136_3.partDividendesDuJour(zero).article.tag !== 'ArticleL136_3') throw new LawNotHeldError(what, asOf)
  return heldScope(Securite_sociale_l136_3, what, asOf, () => percentOf(Securite_sociale_l136_3.partDividendesAssujettie(zero).fractionSeuil))
}
