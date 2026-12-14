/**
 * Values of the corporate tax obligations of a simple SASU that @kledg/law
 * does not give yet (0.16.0). Each one is isolated here with a
 * LAW-MISSING note, shaped like the law function expected from
 * kledghq/law: swapping a provisional value for the law is a change of
 * this file only. Pure and client-safe.
 */

import type { LawSource } from '@kledg/law'

/**
 * The line of the tax result tables on which the sumptuary expenses and
 * other charges of CGI art. 39, 4 (hunting, fishing, yachts, residences de
 * plaisance) are added back: 2033-B-SD line 322 "Autres charges et
 * dépenses somptuaires (art. 39-4 du CGI)" and 2058-A-SD line WF.
 */
// LAW-MISSING: liasseAdjustmentLine has no 'sumptuaryExpenses' adjustment (2033-B-SD line 322, 2058-A-SD line WF, forms 2033-SD and 2050 of millésime 2026; CGI art. 39, 4 and 223 quater). Provisional: 322 / WF.
export function sumptuaryExpensesLine(): { form: { simplified: string; normal: string }; sources: LawSource[] } {
  return {
    form: { simplified: '322', normal: 'WF' },
    sources: [{ label: 'CGI, art. 39, 4', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680' }],
  }
}

/**
 * Who may claim the 40 % allowance on dividends (CGI art. 158, 3, 2°): a
 * natural person domiciled in France for tax purposes. Read from the kind
 * and residence of each beneficiary of a distribution recorded in Kledg.
 */
// LAW-MISSING: dividendAbatementRate gives the rate, not who is eligible (CGI art. 158, 3, 2° and 1°: natural persons domiciled in France, income subject to the barème). Provisional: natural person and resident.
export function eligibleToDividendAllowance(beneficiary: { kind: string; resident: boolean }): boolean {
  return beneficiary.kind === 'natural' && beneficiary.resident
}

// LAW-MISSING: the legal interest rate by half-year (C. mon. fin. L313-2) that carryBackEarlyRefundInterest takes off an early
// refund of the carry-back claim, and the limit rate of the interest on partners' current accounts by closing date (CGI art. 39,
// 1, 3°, BOI-BIC-CHG-50-50-30). No provisional value: the user types the limit rate of the exercice on the worksheet, and the
// early refund (collective procedures only) is left to the user.
