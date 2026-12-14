/**
 * The figures of the dividend obligations that @kledg/law does not give
 * (0.16.0), each with a LAW-MISSING note. Pure and client-safe.
 *
 * What comes from @kledg/law is not restated: the 12,8 % withholding and
 * its exemption (dividendWithholding, withholdingExemptionDeadline), the
 * prélèvements sociaux (investmentIncomeSocialLevies), the 2777-SD and its
 * due date (form2777Lines, form2777DueDate), the IFU and its deadline
 * (ifuObligation, ifuBoxes), the normal IS rate (corporateTaxRates), the
 * nine months of C. com. L232-13 (dividendPaymentDeadline) and the accounts
 * (pcgAccount, dividendsPayableAccounts, bankBalances).
 */

import { corporateTaxRates, dividendFlatTax, pcgAccount, type LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

/** A line of the 2777-SD Kledg prints: the code @kledg/law gives (form2777Lines), or null for the line it does not compute. */
export type Form2777LineCode = 'EA' | 'AB' | 'QG' | 'QI' | 'QH' | 'AAC' | 'AAI' | 'nonResident'

/**
 * The wording of the lines of the 2777-SD that Kledg prints next to the
 * amounts @kledg/law computes (form2777Lines gives the codes and the
 * amounts, not the wording), and the line of the retenue à la source on the
 * dividends of non-residents (CGI art. 119 bis, 2; cadre 7 of the form),
 * which form2777Lines does not compute: Kledg prints its amount without a
 * code, outside the total QR of @kledg/law.
 */
// LAW-MISSING: wording of the lines of the 2777-SD (millésime 2026) and the cadre 7 line of the retenue à la source of non-residents (CGI art. 119 bis, 2; not in form2777Lines): provisional, the wording of the form
export function form2777LineLabels(): Record<Form2777LineCode, string> {
  return {
    EA: 'Revenus distribués soumis au prélèvement de l’article 117 quater du CGI (12,8 %)',
    AB: 'Intérêts soumis au prélèvement de l’article 125 A du CGI (12,8 %)',
    QG: 'Contribution sociale généralisée sur les revenus de placement, paiements avant 2026',
    QI: 'Contribution sociale généralisée sur les revenus de placement, paiements depuis 2026',
    QH: 'Prélèvement de solidarité (CGI, art. 235 ter)',
    AAC: 'Contribution au remboursement de la dette sociale, revenus distribués',
    AAI: 'Contribution au remboursement de la dette sociale, autres produits',
    nonResident: 'Retenue à la source sur les revenus distribués à des non-résidents (CGI, art. 119 bis, 2)',
  }
}

/**
 * Rate of the retenue à la source of CGI art. 119 bis, 2 on dividends paid
 * to a beneficiary whose tax domicile or seat is outside France (art. 187,
 * 1): the rate of art. 200 A, 1, B, 1° for a natural person, the normal IS
 * rate of art. 219, I, second paragraph, for a legal person. The 75 % of a
 * non-cooperative State and the treaty rates are left to the user, who
 * enters the rate applied.
 */
// LAW-MISSING: rate of the retenue à la source of CGI art. 187, 1 (expected from catala/dividends): provisional, read from dividendFlatTax (natural person) and corporateTaxRates (legal person) as the article refers to them
export function nonResidentWithholdingRateBp(input: { asOf: string; kind: 'natural' | 'legal' }): { rateBp: number; sources: LawSource[] } | null {
  if (input.kind === 'natural') {
    const flat = dividendFlatTax({ asOf: input.asOf, grossCents: 0 })
    return flat.applicable ? { rateBp: Math.round(flat.rate * 10_000), sources: [source('CGI, art. 187', 'LEGIARTI000051218440'), ...flat.sources] } : null
  }
  const rates = corporateTaxRates({ asOf: input.asOf })
  return rates.applicable ? { rateBp: Math.round(rates.normalRatePercent * 100), sources: [source('CGI, art. 187', 'LEGIARTI000051218440'), ...rates.sources] } : null
}

/** A zone of the IFU (2561) @kledg/law computes (ifuBoxes). */
export type IfuZone = 'AY' | 'AZ' | 'AR' | 'AD' | 'DQ' | 'BX'

/**
 * The wording of the zones of the IFU (2561) and the boxes of the 2042
 * they prefill: ifuBoxes of @kledg/law gives the amount of each zone, the
 * boxes only in its documentation.
 */
// LAW-MISSING: wording of the zones of the IFU 2561 (millésime 2026) and the 2042 boxes they feed (ifuBoxes gives the amounts only): provisional, AY 2DC, AZ 2TS, AR 2TR, AD 2CK, DQ 2BH, BX 2DG
export function ifuZoneLabels(): Record<IfuZone, { box: string; label: string }> {
  return {
    AY: { box: '2DC', label: 'Revenus distribués éligibles à l’abattement de 40 %' },
    AZ: { box: '2TS', label: 'Revenus distribués non éligibles à l’abattement de 40 %' },
    AR: { box: '2TR', label: 'Intérêts et produits de placement à revenu fixe' },
    AD: { box: '2CK', label: 'Prélèvement forfaitaire non libératoire retenu (crédit d’impôt)' },
    DQ: { box: '2BH', label: 'Revenus ayant supporté les prélèvements sociaux avec CSG déductible' },
    BX: { box: '2DG', label: 'Revenus ayant supporté le seul prélèvement de solidarité' },
  }
}

/**
 * The accounts the withholding on a dividend is credited to until the 2777
 * is paid: 4422 "Prélèvements forfaitaires non libératoires" for the
 * prélèvement of art. 117 quater, 4423 "Retenues et prélèvements sur les
 * distributions" for the prélèvements sociaux and the retenue à la source
 * (PCG list of art. 1121-1, labels from pcgAccount). No article of the PCG
 * functioning says which subdivision of 442 each one goes to.
 */
// LAW-MISSING: the account of each withholding on a distribution under 442, and of the rounding of the 2777 to the euro (PCG art. 1121-1, no posting scheme in @kledg/law): provisional 4422 for the PFNL, 4423 for the prélèvements sociaux and the retenue à la source, 658 / 758 for the rounding
export function withholdingAccounts(asOf: string): {
  incomeTax: { number: string; label: string }
  socialLevies: { number: string; label: string }
  nonResident: { number: string; label: string }
  roundingCharge: { number: string; label: string }
  roundingIncome: { number: string; label: string }
} {
  const label = (number: string) => {
    const account = pcgAccount(number, asOf)
    return account.applicable && account.label ? account.label : number
  }
  const pfnl = '4422'
  const distributions = '4423'
  return {
    incomeTax: { number: pfnl, label: label(pfnl) },
    socialLevies: { number: distributions, label: label(distributions) },
    nonResident: { number: distributions, label: label(distributions) },
    roundingCharge: { number: '658', label: label('658') },
    roundingIncome: { number: '758', label: label('758') },
  }
}
