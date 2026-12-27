/**
 * Values of the corporate tax obligations of a simple SASU that @kledg/law
 * does not give yet (0.16.0). Each one is isolated here with a
 * LAW-MISSING note, shaped like the law function expected from
 * kledghq/law: swapping a provisional value for the law is a change of
 * this file only. Pure and client-safe.
 */

// The early refund of the carry-back claim (collective procedures only) is left to the user: the legal interest rate it would
// need is the taux de l'intérêt légal of the arrêtés of @kledg/law (lib/late-payments/legal-interest-rate.ts). The limit rate of the interest on partners' current accounts (CGI art. 39, 1, 3°) is
// partnerInterestLimitRate of partner-interest-rate.ts (the `tauxMoyenPratique` of the avis on usury of @kledg/law), called in partner-interest.ts.

/**
 * How the minoration of CIBS art. L. 421-111 (15 000 € on the cumulated
 * taxes of the vehicles whose costs the company bears) splits between the
 * two lines of the declaration, the CO2 tax and the pollutant tax (3310-A
 * lines 117 and 118, 3517-S lines 70B and 70C). Provisional: on the CO2 tax
 * first, the rest on the pollutant tax; the total due is the law's.
 */
// PRODUCT: the split of the minoration between the CO2 tax and the pollutant tax lines of the 3310-A and the 3517-S, CO2 first: no text sets it (CIBS art. L421-111 and BOI-AIS-MOB-10-30-20 § 30 to 50 give the amount due on the cumulated taxes, companyBorneVehicleMinoration; the notices are silent)
export function companyBorneMinorationSplit(input: { co2Cents: number; pollutantsCents: number; minorationCents: number }): { co2Cents: number; pollutantsCents: number } {
  const onCo2 = Math.min(input.co2Cents, input.minorationCents)
  const onPollutants = Math.min(input.pollutantsCents, input.minorationCents - onCo2)
  return { co2Cents: input.co2Cents - onCo2, pollutantsCents: input.pollutantsCents - onPollutants }
}
