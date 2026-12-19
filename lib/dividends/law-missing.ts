/**
 * The figures of the dividend obligations that @kledg/law does not give
 * (0.26.0), each with a LAW-MISSING note. Pure and client-safe.
 *
 * What comes from @kledg/law is not restated: the 12,8 % withholding and
 * its exemption (dividendWithholding, withholdingExemptionDeadline), the
 * prélèvements sociaux (investmentIncomeSocialLevies), the retenue à la
 * source of non-residents (nonResidentWithholdingRate), the 2777-SD and its
 * due date (form2777Lines, form2777DueDate), the IFU and its deadline
 * (ifuObligation, ifuBoxes), the
 * nine months of C. com. L232-13 (dividendPaymentDeadline) and the accounts
 * (pcgAccount, dividendsPayableAccounts, bankBalances).
 */

import { pcgAccount } from '@kledg/law'

/** A line of the 2777-SD Kledg prints: the code @kledg/law gives (form2777Lines), or `conventional` for a line of cadre 7 at a conventional rate, which has no code on the form. */
export type Form2777LineCode = 'EA' | 'AB' | 'QG' | 'QI' | 'QH' | 'AAC' | 'AAI' | 'HE' | 'HF' | 'HK' | 'HA' | 'conventional'

/**
 * The wording of the lines of the 2777-SD that Kledg prints next to the
 * amounts @kledg/law computes (form2777Lines gives the codes and the
 * amounts, not the wording).
 */
// LAW-MISSING: wording of the lines of the 2777-SD (millésime 2026), form2777Lines gives the codes and amounts only: provisional, the wording of the form
export function form2777LineLabels(): Record<Form2777LineCode, string> {
  return {
    EA: 'Revenus distribués soumis au prélèvement de l’article 117 quater du CGI (12,8 %)',
    AB: 'Intérêts soumis au prélèvement de l’article 125 A du CGI (12,8 %)',
    QG: 'Contribution sociale généralisée sur les revenus de placement, paiements avant 2026',
    QI: 'Contribution sociale généralisée sur les revenus de placement, paiements depuis 2026',
    QH: 'Prélèvement de solidarité (CGI, art. 235 ter)',
    AAC: 'Contribution au remboursement de la dette sociale, revenus distribués',
    AAI: 'Contribution au remboursement de la dette sociale, autres produits',
    HE: 'Retenue à la source, revenus distribués à des personnes physiques non résidentes (CGI, art. 187, 1)',
    HF: 'Retenue à la source, personnes physiques, paiements dans un État ou territoire non coopératif (CGI, art. 187, 2)',
    HK: 'Retenue à la source, revenus distribués à des personnes morales non résidentes (CGI, art. 187, 1)',
    HA: 'Retenue à la source, personnes morales, paiements dans un État ou territoire non coopératif (CGI, art. 187, 2)',
    conventional: 'Retenue à la source au taux conventionnel',
  }
}

/** A zone of the IFU (2561) @kledg/law computes (ifuBoxes). */
export type IfuZone = 'AY' | 'AZ' | 'AR' | 'AD' | 'DQ' | 'BX' | 'BN' | 'BP'

/**
 * The wording of the zones of the IFU (2561) and the boxes of the 2042
 * they prefill: ifuBoxes of @kledg/law gives the amount of each zone, the
 * boxes only in its documentation.
 */
// LAW-MISSING: wording of the zones of the IFU 2561 (millésime 2026) and the 2042 boxes they feed (ifuBoxes gives the amounts only): provisional, AY 2DC, AZ 2TS, AR 2TR, AD 2CK, DQ 2BH, BX 2DG; BN and BP (non-residents) feed no box of the 2042
export function ifuZoneLabels(): Record<IfuZone, { box: string | null; label: string }> {
  return {
    AY: { box: '2DC', label: 'Revenus distribués éligibles à l’abattement de 40 %' },
    AZ: { box: '2TS', label: 'Revenus distribués non éligibles à l’abattement de 40 %' },
    AR: { box: '2TR', label: 'Intérêts et produits de placement à revenu fixe' },
    AD: { box: '2CK', label: 'Prélèvement forfaitaire non libératoire retenu (crédit d’impôt)' },
    DQ: { box: '2BH', label: 'Revenus ayant supporté les prélèvements sociaux avec CSG déductible' },
    BX: { box: '2DG', label: 'Revenus ayant supporté le seul prélèvement de solidarité' },
    BN: { box: null, label: 'Revenus distribués à un bénéficiaire non résident (base de la retenue à la source)' },
    BP: { box: null, label: 'Retenue à la source opérée sur ces revenus' },
  }
}

/**
 * Where the payments to a beneficiary not domiciled in France go on the
 * IFU: the notice of the 2561 puts the income in zone BN and the retenue à
 * la source in zone BP (an income exempt under a treaty or CGI art. 119
 * ter in BN, BP at 0). ifuBoxes of @kledg/law adds amounts zone by zone
 * but sorts no non-resident payment into its zones.
 */
// LAW-MISSING: the zones of the IFU 2561 of a payment to a non-resident (ifuBoxes takes amounts by zone, no rule sorts them): provisional, the gross in BN and the retenue in BP, after the notice of the 2561
export function nonResidentIfuAmounts(grossCents: number, withholdingCents: number): Array<{ zone: 'BN' | 'BP'; cents: number }> {
  return [
    { zone: 'BN', cents: grossCents },
    { zone: 'BP', cents: withholdingCents },
  ]
}

/**
 * The forms of a treaty rate on dividends paid to a non-resident: the
 * beneficiary fills the 5000 (attestation of residence, certified by its
 * tax office) and the 5001 (dividends), the company keeps them before it
 * applies the reduced rate or the exemption of the treaty (BOI-INT-DG-20-20-20-20). Kledg cannot fill the beneficiary's part: it
 * tracks that the company holds them (treatyFormsHeld).
 */
// LAW-MISSING: the forms 5000 and 5001 a treaty rate on dividends requires (BOFiP BOI-INT-DG-20-20-20-20, no rule in @kledg/law): provisional, the reduced rate only once the company says it holds them
export const TREATY_FORMS = { forms: '5000 et 5001', source: 'BOI-INT-DG-20-20-20-20' } as const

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
