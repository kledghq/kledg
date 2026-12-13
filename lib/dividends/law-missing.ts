/**
 * The figures of the dividend obligations that @kledg/law does not give
 * yet (0.13.0). Each one is isolated here, behind a function shaped like
 * the law function expected from kledghq/law (branch catala/dividends), with
 * a LAW-MISSING note: swapping a provisional value for the law is a change
 * of this file only. Pure and client-safe.
 *
 * What already comes from @kledg/law is not restated: the rate of the
 * prélèvement forfaitaire non libératoire (dividendFlatTax), the CSG
 * (csgRate), the CRDS (crdsContribution), the prélèvement de solidarité
 * (solidarityLevy), the normal IS rate (corporateTaxRates), the nine
 * months of C. com. L232-13 (dividendPaymentDeadline) and the accounts
 * (pcgAccount, dividendsPayableAccounts, bankBalances).
 */

import { corporateTaxRates, dividendFlatTax, pcgAccount, type LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * Day the 2777-SD of the payments of `month` (yyyy-mm) is filed and paid:
 * "dans les quinze premiers jours du mois qui suit celui du paiement des
 * revenus" (CGI art. 1671 C for the prélèvement forfaitaire non
 * libératoire of art. 117 quater; the prélèvements sociaux of CSS art.
 * L136-7 are recovered with it; art. 1672 for the retenue à la source of
 * art. 119 bis, 2, under the same terms). Kept as written: no text found
 * moves a 15th falling on a weekend.
 */
// LAW-MISSING: due day of the 2777-SD (CGI art. 1671 C; expected from catala/dividends as "2777 due date"): provisional 15th of the month after the payment
export function form2777DueDate(month: string): { dueDate: string; sources: LawSource[] } {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 }
  const PROVISIONAL_DUE_DAY = 15
  return {
    dueDate: `${next.y}-${pad(next.m)}-${pad(PROVISIONAL_DUE_DAY)}`,
    sources: [source('CGI, art. 1671 C', 'LEGIARTI000026946708'), source('CGI, art. 1672', 'LEGIARTI000035088884'), source('CSS, art. L136-7', 'LEGIARTI000053584839')],
  }
}

/** A line of the 2777-SD Kledg fills: what it declares, its base and its amount. */
export type Form2777LineKind = 'pfnl' | 'csg' | 'crds' | 'solidarity' | 'nonResident'

/**
 * The lines of the 2777-SD, in the order of the form: the prélèvement
 * forfaitaire non libératoire (CGI art. 117 quater), the CSG, the CRDS and
 * the prélèvement de solidarité on investment income (CSS art. L136-7, CGI
 * art. 235 ter), the retenue à la source on dividends paid to non-residents
 * (CGI art. 119 bis, 2). Their numbers on the form are not given: Kledg
 * prints the label, the user reports the amount on the line of the same
 * name of the millésime.
 */
// LAW-MISSING: the lines of the 2777-SD and their numbers by millésime (expected from catala/dividends as "2777 lines"): provisional labels, no line number
export function form2777Lines(): Array<{ kind: Form2777LineKind; line: string | null; label: string }> {
  return [
    { kind: 'pfnl', line: null, label: 'Prélèvement forfaitaire non libératoire sur les revenus distribués (CGI, art. 117 quater)' },
    { kind: 'csg', line: null, label: 'Contribution sociale généralisée sur les revenus de placement (CSS, art. L136-7)' },
    { kind: 'crds', line: null, label: 'Contribution au remboursement de la dette sociale (ordonnance n° 96-50, art. 16)' },
    { kind: 'solidarity', line: null, label: 'Prélèvement de solidarité (CGI, art. 235 ter)' },
    { kind: 'nonResident', line: null, label: 'Retenue à la source sur les revenus distribués à des non-résidents (CGI, art. 119 bis, 2)' },
  ]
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

/**
 * The dispense of the prélèvement forfaitaire non libératoire (CGI art. 117
 * quater, I, 1, third paragraph): a natural person whose revenu fiscal de
 * référence of the year before last is under 50 000 € (single) or 75 000 €
 * (joint taxation) may ask for it, by a sworn statement given to the payer
 * by 30 November of the year before the payment. The prélèvements sociaux
 * stay due.
 */
// LAW-MISSING: thresholds and request day of the dispense of CGI art. 117 quater, I, 1 (expected from catala/dividends as "withholding dispense"): provisional 50 000 € / 75 000 €, 30 November of the year before
export function withholdingDispenseConditions(input: { paymentYear: number }): { singleCents: number; jointCents: number; referenceYear: number; requestBy: string; sources: LawSource[] } {
  return {
    singleCents: 5_000_000,
    jointCents: 7_500_000,
    referenceYear: input.paymentYear - 2,
    requestBy: `${input.paymentYear - 1}-11-30`,
    sources: [source('CGI, art. 117 quater', 'LEGIARTI000036428175'), source('CGI, art. 242 quater', 'LEGIARTI000042909872')],
  }
}

/**
 * Day the IFU (2561) of the income paid in `year` is filed, and its copy
 * given to each beneficiary: "avant le 16 février" of the year after (CGI
 * art. 242 ter, 1 and ann. III art. 49 D).
 */
// LAW-MISSING: due day of the IFU 2561 and of the beneficiary's copy (CGI art. 242 ter, ann. III art. 49 D; expected from catala/dividends): provisional 15 February of the year after
export function ifuDueDate(year: number): { dueDate: string; sources: LawSource[] } {
  return {
    dueDate: `${year + 1}-02-15`,
    sources: [source('CGI, art. 242 ter', 'LEGIARTI000047622843'), source('CGI, annexe III, art. 49 D', 'LEGIARTI000037100804')],
  }
}

/** A box of the IFU Kledg fills for a beneficiary. */
export type IfuBoxKind = 'eligibleDividends' | 'withheldCredit' | 'socialLeviesBase'

/**
 * The boxes of the IFU (2561) for dividends paid to a natural person
 * resident in France, named by the boxes of the 2042 they prefill: income
 * eligible to the 40 % abatement (2DC), the prélèvement non libératoire
 * withheld, a tax credit (2CK), the income that bore the prélèvements
 * sociaux with deductible CSG (2BH). Other beneficiaries (legal persons,
 * non-residents) are listed with their amounts, without boxes.
 */
// LAW-MISSING: the boxes of the IFU 2561 by millésime and kind of beneficiary (expected from catala/dividends as "IFU boxes"): provisional, the 2042 boxes 2DC, 2CK and 2BH they prefill
export function ifuBoxes(): Array<{ kind: IfuBoxKind; box: string; label: string }> {
  return [
    { kind: 'eligibleDividends', box: '2DC', label: 'Revenus distribués éligibles à l’abattement de 40 %' },
    { kind: 'withheldCredit', box: '2CK', label: 'Prélèvement forfaitaire non libératoire retenu (crédit d’impôt)' },
    { kind: 'socialLeviesBase', box: '2BH', label: 'Revenus ayant supporté les prélèvements sociaux avec CSG déductible' },
  ]
}

/**
 * The accounts the withholding on a dividend is credited to until the 2777
 * is paid: 4422 "Prélèvements forfaitaires non libératoires" for the
 * prélèvement of art. 117 quater, 4423 "Retenues et prélèvements sur les
 * distributions" for the prélèvements sociaux and the retenue à la source
 * (PCG list of art. 1121-1, labels from pcgAccount). No article of the PCG
 * functioning says which subdivision of 442 each one goes to.
 */
// LAW-MISSING: the account of each withholding on a distribution under 442 (PCG art. 1121-1, no posting scheme in @kledg/law): provisional 4422 for the PFNL, 4423 for the prélèvements sociaux and the retenue à la source
export function withholdingAccounts(asOf: string): { incomeTax: { number: string; label: string }; socialLevies: { number: string; label: string }; nonResident: { number: string; label: string } } {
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
  }
}
