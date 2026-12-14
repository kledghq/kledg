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

/**
 * How the minoration of CIBS art. L. 421-111 (15 000 € on the cumulated
 * taxes of the vehicles whose costs the company bears) splits between the
 * two lines of the declaration, the CO2 tax and the pollutant tax (3310-A
 * lines 117 and 118, 3517-S lines 70B and 70C). Provisional: on the CO2 tax
 * first, the rest on the pollutant tax; the total due is the law's.
 */
// LAW-MISSING: companyBorneVehicleMinoration gives the amount due on the cumulated taxes (CIBS art. L421-111, LEGIARTI000044603007; BOI-AIS-MOB-10-30-20 § 30 to 50), not how it splits between the CO2 tax and the pollutant tax lines of the 3310-A and the 3517-S (notices silent). Provisional: CO2 first.
export function companyBorneMinorationSplit(input: { co2Cents: number; pollutantsCents: number; minorationCents: number }): { co2Cents: number; pollutantsCents: number } {
  const onCo2 = Math.min(input.co2Cents, input.minorationCents)
  const onPollutants = Math.min(input.pollutantsCents, input.minorationCents - onCo2)
  return { co2Cents: input.co2Cents - onCo2, pollutantsCents: input.pollutantsCents - onPollutants }
}

/**
 * What the yearly statement of the vehicles (état récapitulatif, CIBS art.
 * L. 421-164) shows for each vehicle. Since 1 March 2025 the article leaves
 * the list to a decree that is not in the codes; the list below is the one
 * of its 2022-2025 wording: the technical figures of the tariff, the first
 * registration (in France too), the condition of use among those of art.
 * L. 421-95, the periods of use, exempt vehicles shown apart by ground.
 * Kledg holds one date of first registration and gives it for both.
 */
// LAW-MISSING: the content of the état récapitulatif of the vehicle taxes (CIBS art. L421-164, LEGIARTI000051214908: "Un décret détermine ... les éléments"; previous wording LEGIARTI000044602853 lists them); no function of @kledg/law gives the columns. Provisional: the 2022-2025 list.
export function vehicleStatementContent(): { columns: readonly string[]; sources: LawSource[] } {
  return {
    columns: ['tariff-figures', 'first-registration', 'first-registration-in-france', 'condition-of-use', 'periods-of-use', 'exemption-ground', 'co2-tax', 'pollutant-tax'],
    sources: [
      { label: 'CIBS, art. L. 421-164 (rédaction 2022-2025)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602853' },
      { label: 'CIBS, art. L. 421-164', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051214908' },
    ],
  }
}
