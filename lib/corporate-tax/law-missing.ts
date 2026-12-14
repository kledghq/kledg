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

// The early refund of the carry-back claim (collective procedures only) is left to the user: the legal interest rate it would
// need is legalInterestRate of @kledg/law. The limit rate of the interest on partners' current accounts (CGI art. 39, 1, 3°) is
// partnerInterestLimitRate of @kledg/law, called in partner-interest.ts.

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

/**
 * CGI art. 54 bis, al. 1: the companies of art. 53 A (and, by art. 223, 3,
 * those at the impôt sur les sociétés, régime réel normal or simplifié)
 * attach to the return of results of each exercice "un état comportant
 * l'indication de l'affectation de chacun des véhicules de tourisme au sens
 * de l'article L. 421-2 du code des impositions sur les biens et services
 * ayant figuré à leur actif ou dont l'entreprise a assumé les frais au cours
 * de cet exercice". The article names only the affectation; the other
 * columns Kledg gives (cost, depreciation and its non-deductible part of
 * CGI art. 39, 4, rents) are the figures the administration reads it with.
 */
// LAW-MISSING: when the statement of the passenger cars of CGI art. 54 bis is due and what it holds (LEGIARTI000044873799; CGI art. 223, 3; expected from kledghq/law as "vehicleStatementRequired"): provisional, due when one passenger car was on the assets or its costs borne during the exercice, attached to the return of results, the affectation of each car.
export function vehicleStatementRequired(input: { passengerCars: number }): { required: boolean; attachedTo: 'return-of-results'; contents: readonly ['allocation']; sources: LawSource[] } {
  return {
    required: input.passengerCars > 0,
    attachedTo: 'return-of-results',
    contents: ['allocation'],
    sources: [
      { label: 'CGI, art. 54 bis', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044873799' },
      { label: 'CGI, art. 223, 3', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000034387974' },
    ],
  }
}

/**
 * CGI art. 1729 B: a document to hand to the tax administration (other than
 * the returns of art. 1728 and 1729) not filed in time costs 150 €; each
 * omission or inaccuracy 15 €, the fines of the documents filed together
 * being at least 60 € and at most 10 000 €; no fine for a first offence in
 * the year and the three before when the company repairs it, spontaneously
 * or within thirty days of a request. The statement of CGI art. 54 bis is
 * such a document. Same amounts in the wording in force from 2027-01-01.
 */
// LAW-MISSING: the fine for a document not filed or incomplete (CGI art. 1729 B, LEGIARTI000043982240, LEGIARTI000054140358 from 2027-01-01; expected from kledghq/law as "lateDocumentFine"): provisional, 150 €, 15 € per omission, 60 € to 10 000 € in all, first offence repaired waived.
export function lateDocumentFine(input: { omissions: number }): { missingFineCents: number; omissionFineCents: number; omissionsCents: number; minimumCents: number; maximumCents: number; firstOffenceWaived: boolean; sources: LawSource[] } {
  const minimumCents = 6_000
  const maximumCents = 1_000_000
  const raw = input.omissions * 1_500
  return {
    missingFineCents: 15_000,
    omissionFineCents: 1_500,
    omissionsCents: input.omissions > 0 ? Math.min(maximumCents, Math.max(minimumCents, raw)) : 0,
    minimumCents,
    maximumCents,
    firstOffenceWaived: true,
    sources: [{ label: 'CGI, art. 1729 B', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000043982240' }],
  }
}
