/**
 * The documents that go with a VAT return in the simple case, computed with
 * @kledg/law and laid out with the worksheet (compute.ts, the PDF and CSV
 * of export-vat-return.service.tsx). Pure, in cents; the forms take whole
 * euros. Kledg never files them.
 *
 * - Annex 3310-A-SD of the CA3 (cerfa n° 10960*36), or lines 36 to 94 of
 *   the CA12: the annual taxes on the passenger vehicles of the register
 *   (lib/corporate-tax/vehicle-taxes.ts), on lines 117 (CO2, code 4323) and
 *   118 (air pollutants, code 4313) of the annex, 70B and 70C of the CA12
 *   (`ligneDeTaxeSurLesVehicules` of A3310_2026_taxes and Ca12_cadre_iv), each tax rounded to the euro
 *   (CIBS art. L. 171-3, `Cibs_l171_3.arrondiMontantAcquitte`), plus the other taxes of
 *   the annex the user typed; the total (`totalDeLAnnexe` of A3310_2026_taxes) goes to line 29 of
 *   the CA3, line 55 of the CA12. The taxes of a calendar year are declared
 *   in January of the next year at the monthly or quarterly regime (CIBS
 *   art. D. 421-48 and A. 421-49, law-missing.ts): on the annex of the CA3
 *   of December or of the fourth quarter, filed in January; at the
 *   simplified regime, on the CA12 of the exercice (CIBS art. D. 161-27).
 * - Refund request 3519-SD: from the credit of line 25 of the CA3, the
 *   amount requested (line 26, recorded with the filing, else the whole
 *   credit as a simulation), box R, the minimum printed on the form (760 €
 *   in the year, 150 € for the request of December or of the fourth
 *   quarter) and the cap at the credit (`demandeDeRemboursement` of Demande3519_2017_demande), the credit still
 *   carried after it (CGI ann. II art. 242-0 E, `Cgian2_242_0_e.creditApresDemande`)
 *   and when to file it (CGI ann. II art. 242-0 A and 242-0 C).
 * - Avis d'acompte 3514-SD of the simplified regime: for each instalment
 *   the CA12 announces (55 % in July, 40 % in December of line 57), line 01
 *   the instalment, 02 the credit to deduct, 03 the amount to pay, the
 *   exemption under 1 000 € of line 57 and the 5 % surcharge of a late
 *   payment (`avisDAcompte` and `majorationDeRetard` of Avis3514_2015_avis). Line 02 of the first one takes the
 *   credit of line 52 of the CA12 (form 3516), each next one the credit
 *   left by the one before; a reduced instalment (CGI art. 287, 3) goes on
 *   line 01, with the surcharge of the part left unpaid. When the company
 *   gives the VAT it estimates for the year, line 04 (suspension, notice of
 *   the 3514-SD, point D) compares it with the instalments already paid:
 *   the debits of 44581 before the month of the notice, else the
 *   instalments declared on the notices before it.
 */

import type { TextSource } from '@/lib/law/text-source'
import * as A3310_2026_taxes from '@kledg/law/A3310_2026_taxes'
import * as Avis3514_2015_avis from '@kledg/law/Avis3514_2015_avis'
import * as Ca12_cadre_iv from '@kledg/law/Ca12_cadre_iv'
import * as Ca12_cadre_iv_types from '@kledg/law/Ca12_cadre_iv_types'
import * as Demande3519_2017_demande from '@kledg/law/Demande3519_2017_demande'
import * as Cgian2_242_0_c from '@kledg/law/Cgian2_242_0_c'
import * as Cgian2_242_0_e from '@kledg/law/Cgian2_242_0_e'
import { UNIT, cents as centsOf, date, money, textInForce } from '@kledg/law/valeurs'
import * as Cibs_l171_3 from '@kledg/law/Cibs_l171_3'
import { printedAdvertisingReturnOf } from '@/lib/other-taxes/printed-advertising'
import { FORM_SOURCES, VAT_RETURN_LINES, printedLine, vatFormsMillesimeIn } from './forms'
import { formatCentsFr } from '@/lib/utils/money'
import { BOI_VEHICLE_TAXES, CGI_ANN2_242_0_A, CGI_ANN2_242_0_C, CIBS_A161_28, CIBS_A421_49, CIBS_D421_48, CIBS_D454_9, refund3519Timing } from './law-missing'
import type { VatForm } from './periods'
import { roundEuros } from './round'

/**
 * The tax on printed advertising of the expenses of a calendar year (lib/other-taxes, printedAdvertisingTaxOf): the expenses of 6236, the base of line 47 of the annex 3310-A, and the tax.
 */
export interface PrintedAdvertisingOfYear {
  expensesYear: number
  baseCents: number
  taxCents: number
  sources: TextSource[]
}

/** The vehicle taxes of a calendar year, from the register (lib/corporate-tax/vehicle-register.service.ts). */
export interface VehicleTaxesOfYear {
  year: number
  co2Cents: number
  pollutantsCents: number
  /** Vehicles whose taxes are computed. */
  vehicleCount: number
  /** Vehicles used that year whose taxes cannot be computed (a figure of the scale is missing). */
  notComputed: string[]
}

export interface AnnexLine {
  line: string
  /** Box code of the form, four digits; null for a total. */
  box: string | null
  label: string
  amountCents: number
  /** Whole euros to type. */
  amount: number
  status: 'computed' | 'entered' | 'total'
  hint: string
}

export interface TaxesAssimileesAnnex {
  /** 3310-A: annex of the CA3; 3517-S: lines 36 to 94 of the CA12. */
  form: '3310-A' | '3517-S'
  /** The calendar year of the vehicle taxes; null when the return carries none. */
  year: number | null
  /** The year of the expenses whose tax on printed advertising the annex carries; null for none. */
  printedAdvertisingYear: number | null
  /** What the annex carries, in French (« taxes 2026 sur les véhicules de tourisme du registre (lignes 117 et 118) »). */
  subject: string
  lines: AnnexLine[]
  /** Line of the return the total goes to: CA3 29, CA12 55. */
  carriedTo: '29' | '55'
  totalCents: number
  totalEuros: number
  notComputed: string[]
  sources: TextSource[]
}

const PRINTED_ADVERTISING_LABEL = 'Taxe sur la publicité diffusée au moyen de documents imprimés'

const TAX_LABELS = {
  co2: 'Taxe annuelle sur les émissions de dioxyde de carbone des véhicules de tourisme',
  pollutants: 'Taxe annuelle sur les émissions de polluants atmosphériques des véhicules de tourisme',
} as const

/** Rounded as CIBS art. L. 171-3 says (to the euro, 0,50 € counting for one), on 31 December of the year. */
function cibsEuros(cents: number, year: number): number {
  const asOf = `${year}-12-31`
  if (!textInForce(Cibs_l171_3, asOf)) throw new RangeError(`No rounding rule of CIBS art. L171-3 for ${year}`)
  return centsOf(Cibs_l171_3.arrondiMontantAcquitte({ dateAppreciationIn: date(asOf), montantIn: money(cents, 'amountCents') }).montantArrondi) / 100
}

/**
 * The annex of the return that carries the vehicle taxes of `vehicles.year`
 * (CA3: annex 3310-A, total on line 29; CA12: lines 70B and 70C, total of
 * lines 36 to 94 on line 55) and the tax on printed advertising of
 * `printedAdvertising.expensesYear` (line 47 of the annex 3310-A, base the
 * expenses at 1 %; on the CA12, its line of taxes assimilées), with the
 * other taxes of the annex the user typed (`otherTaxesCents`, undefined when
 * none). Null when it carries neither tax and nothing was typed.
 */
export function vehicleTaxAnnex(form: VatForm, vehicles: VehicleTaxesOfYear | null, otherTaxesCents: number | undefined, printedAdvertising: PrintedAdvertisingOfYear | null = null): TaxesAssimileesAnnex {
  const annexForm = form === 'CA3' ? '3310-A' : '3517-S'
  const lines: AnnexLine[] = []
  const subjects: string[] = []
  const amounts: number[] = []
  let booksCents = 0
  if (vehicles) {
    // Lines 117 and 118 of the annex 3310-A, 70B and 70C of the CA12 (`ligneDeTaxeSurLesVehicules`)
    const taxLine = (tax: 'co2' | 'pollutants') => {
      const r =
        form === 'CA3'
          ? A3310_2026_taxes.ligneDeTaxeSurLesVehicules({ taxeIn: tax === 'co2' ? A3310_2026_taxes.TaxeSurLesVehiculesDeTourisme.EmissionsDeDioxydeDeCarbone(UNIT) : A3310_2026_taxes.TaxeSurLesVehiculesDeTourisme.EmissionsDePolluantsAtmospheriques(UNIT) })
          : Ca12_cadre_iv.ligneDeTaxeSurLesVehicules({ millesimeIn: vatFormsMillesimeIn(Ca12_cadre_iv, '3517-S-SD'), taxeIn: tax === 'co2' ? Ca12_cadre_iv_types.TaxeSurLesVehiculesDeTourisme.EmissionsDeDioxydeDeCarbone(UNIT) : Ca12_cadre_iv_types.TaxeSurLesVehiculesDeTourisme.EmissionsDePolluantsAtmospheriques(UNIT) })
      return { line: printedLine(r.ligne), code: Number(r.code) }
    }
    const co2 = taxLine('co2')
    const pollutants = taxLine('pollutants')
    const co2Euros = cibsEuros(vehicles.co2Cents, vehicles.year)
    const pollutantsEuros = cibsEuros(vehicles.pollutantsCents, vehicles.year)
    const from = `Registre des véhicules, année ${vehicles.year}`
    lines.push(
      { line: co2.line, box: String(co2.code).padStart(4, '0'), label: TAX_LABELS.co2, amountCents: vehicles.co2Cents, amount: co2Euros, status: 'computed', hint: `${from} : ${vehicles.vehicleCount} véhicule${vehicles.vehicleCount > 1 ? 's' : ''}, tarif annuel au prorata des jours d’utilisation (CIBS, art. L. 421-107), arrondi à l’euro.` },
      { line: pollutants.line, box: String(pollutants.code).padStart(4, '0'), label: TAX_LABELS.pollutants, amountCents: vehicles.pollutantsCents, amount: pollutantsEuros, status: 'computed', hint: `${from} : tarif de la catégorie de chaque véhicule au prorata des jours d’utilisation, arrondi à l’euro.` },
    )
    amounts.push(co2Euros * 100, pollutantsEuros * 100)
    booksCents += vehicles.co2Cents + vehicles.pollutantsCents
    subjects.push(`taxes ${vehicles.year} sur les véhicules de tourisme du registre (lignes ${co2.line} et ${pollutants.line})`)
  }
  if (printedAdvertising) {
    const expenses = `Dépenses ${printedAdvertising.expensesYear} de catalogues et imprimés (compte 6236) de ${formatCentsFr(printedAdvertising.baseCents)}, à 1 %`
    // Line 47, code 4213, on the annex 3310-A and on the CA12 (`ligneDeTaxeSurLaPubliciteImprimee`)
    const r = form === 'CA3' ? A3310_2026_taxes.ligneDeTaxeSurLaPubliciteImprimee({}) : Ca12_cadre_iv.ligneDeTaxeSurLaPubliciteImprimee({ millesimeIn: vatFormsMillesimeIn(Ca12_cadre_iv, '3517-S-SD') })
    const taxLine = { line: printedLine(r.ligne), code: Number(r.code) }
    const box = String(taxLine.code).padStart(4, '0')
    if (form === 'CA3') {
      // The annex computes line 47 from its base and counts it in its total (`totalDeLAnnexe`, below): not in `amounts`
      lines.push({ line: taxLine.line, box, label: PRINTED_ADVERTISING_LABEL, amountCents: printedAdvertising.taxCents, amount: 0, status: 'computed', hint: `${expenses} : base de la ligne ${taxLine.line}, taxe arrondie à l’euro. Page Taxes diverses.` })
      subjects.push(`taxe sur les imprimés publicitaires des dépenses ${printedAdvertising.expensesYear} (ligne ${taxLine.line})`)
    } else {
      const amount = roundEuros(printedAdvertising.taxCents)
      lines.push({ line: taxLine.line, box, label: PRINTED_ADVERTISING_LABEL, amountCents: printedAdvertising.taxCents, amount, status: 'computed', hint: `${expenses}, arrondie à l’euro : ligne ${taxLine.line} du cadre des taxes assimilées de la CA12. Page Taxes diverses.` })
      amounts.push(amount * 100)
      subjects.push(`taxe sur les imprimés publicitaires des dépenses ${printedAdvertising.expensesYear} (ligne ${taxLine.line})`)
    }
    booksCents += printedAdvertising.taxCents
  }
  const other = otherTaxesCents === undefined ? 0 : Math.max(otherTaxesCents, 0)
  if (otherTaxesCents !== undefined) {
    const computed = [vehicles ? 'taxes sur les véhicules' : null, printedAdvertising ? 'taxe sur les imprimés publicitaires' : null].filter((t) => t !== null).join(' et ')
    lines.push({ line: 'Autres', box: null, label: 'Autres taxes de l’annexe, saisies pour cette période', amountCents: other, amount: roundEuros(other), status: 'entered', hint: `Montant saisi dans « Montants hors comptabilité », hors ${computed} calculée${computed.includes(' et ') || vehicles ? 's' : ''} par Kledg.` })
    amounts.push(other)
    booksCents += other
  }
  let totalEuros: number
  if (form === 'CA3') {
    // One call: line 47 from its base, the other lines served in `autresTaxesIn`
    const law = A3310_2026_taxes.totalDeLAnnexe({
      baseLigne47In: money(printedAdvertising?.baseCents ?? 0, 'printedAdvertisingBaseCents'),
      baseLigne90aAIn: money(0),
      baseLigne90aBIn: money(0),
      autresTaxesIn: amounts.map((c, i) => money(c, `taxesCents[${i}]`)),
    })
    totalEuros = centsOf(law.totalLignes47A133) / 100
    const line47 = lines.find((l) => l.label === PRINTED_ADVERTISING_LABEL)
    if (line47) line47.amount = centsOf(law.ligne47) / 100
  } else {
    totalEuros = amounts.reduce((s, cents) => s + roundEuros(cents), 0)
  }
  // The annex 3310-A of the CA3, or the CA12 whose cadre holds the taxes served
  const formSources: TextSource[] = form === 'CA3' ? [...FORM_SOURCES.a3310] : vehicles || printedAdvertising ? [...FORM_SOURCES.ca12] : []
  const carriedTo = form === 'CA3' ? '29' : '55'
  lines.push({
    line: form === 'CA3' ? 'Total' : '55',
    box: null,
    label: form === 'CA3' ? 'Total des lignes 47 à 133, à reporter ligne 29 de la CA3' : 'Total des lignes 36 à 94, ligne 55 de la CA12',
    amountCents: booksCents,
    amount: totalEuros,
    status: 'total',
    hint: 'Somme des lignes arrondies.',
  })
  return {
    form: annexForm,
    year: vehicles?.year ?? null,
    printedAdvertisingYear: printedAdvertising?.expensesYear ?? null,
    subject: subjects.length > 0 ? subjects.join(' et ') : 'autres taxes saisies',
    lines,
    carriedTo,
    totalCents: totalEuros * 100,
    totalEuros,
    notComputed: vehicles?.notComputed ?? [],
    sources: [...formSources, ...(printedAdvertising?.sources ?? []), ...(vehicles ? [CIBS_D421_48, ...(form === 'CA3' ? [CIBS_A421_49] : []), BOI_VEHICLE_TAXES] : []), ...(printedAdvertising ? [CIBS_D454_9, CIBS_A161_28] : [])],
  }
}

/**
 * The year of the expenses whose tax on printed advertising a return
 * carries, null for none, as `printedAdvertisingReturnOf` (lib/other-taxes) reads
 * CIBS art. L454-34, D454-9, D161-27 and A161-28 (CGI art. 302 bis MA, V up
 * to the 2024 expenses): the CA3 of March (monthly) or of the first quarter
 * of the next year, filed in April; at the simplified regime, the CA12 whose
 * exercice holds the day the law names (31 December of the expenses year
 * from 2025; March of the next year for the 2024 expenses).
 */
export function printedAdvertisingYearOf(period: { form: VatForm; start: string; end: string }): number | null {
  if (period.form === 'CA3') {
    if (period.end.slice(5) !== '03-31') return null
    const vatRegime = period.start.slice(0, 7) === period.end.slice(0, 7) ? 'monthly' : 'quarterly'
    const expensesYear = Number(period.end.slice(0, 4)) - 1
    const law = printedAdvertisingReturnOf({ expensesYear, vatRegime })
    return law !== null && law.returnPeriodEnd === period.end ? expensesYear : null
  }
  // The latest year first: the CA12 of 2025 holds both March 2025 (2024 expenses) and 31 December 2025; Kledg carries the 2025 expenses
  for (let y = Number(period.end.slice(0, 4)); y >= Number(period.start.slice(0, 4)) - 1; y--) {
    const law = printedAdvertisingReturnOf({ expensesYear: y, vatRegime: 'simplified', exerciceEnd: period.end })
    if (law !== null && law.exerciceHolding !== null && law.exerciceHolding >= period.start && law.exerciceHolding <= period.end) return y
  }
  return null
}

/**
 * The calendar year whose vehicle taxes a return carries, null for none:
 * the CA3 of December or of the fourth quarter (filed in January, CIBS art.
 * A. 421-49), the CA12 of a calendar exercice (CIBS art. D. 161-27). A CA12
 * of a shifted exercice declares the taxes over its exercice, which the
 * register does not compute (`shifted`).
 */
export function vehicleTaxYearOf(period: { form: VatForm; start: string; end: string }): { year: number } | { shifted: true } | null {
  if (period.form === 'CA3') return period.end.endsWith('-12-31') ? { year: Number(period.end.slice(0, 4)) } : null
  if (period.start.endsWith('-01-01') && period.end.endsWith('-12-31') && period.start.slice(0, 4) === period.end.slice(0, 4)) return { year: Number(period.end.slice(0, 4)) }
  return { shifted: true }
}

export interface Refund3519Worksheet {
  /** interim: a month or a quarter of the year (760 €); yearEnd: December or the fourth quarter (150 €). */
  filing: 'interim' | 'yearEnd'
  /** Line 25 of the CA3, whole euros. */
  creditEuros: number
  /** The refund recorded with the filing (line 26); else the whole credit, as a simulation. */
  requestedEuros: number
  simulated: boolean
  /** Box R of the 3519, to carry to line 26 of the CA3. */
  boxR: number
  thresholdEuros: number
  admissible: boolean
  notarisedMandateRequired: boolean
  /** What stays on line 27 after the request (CGI ann. II art. 242-0 E). */
  carriedForwardEuros: number
  timing: string
  /** The lines of the CA3 the request touches (forms.ts, `ouSeDeclarent` of the CA3 cadre B): the credit (25), the request (26), the credit carried (27) and where it goes on the next return (22). */
  lines: { credit: string; request: string; carried: string; nextReturn: string }
  sources: TextSource[]
}

/**
 * The 3519 of a CA3 with a credit (line 25); null without one, or on a day
 * @kledg/law holds no version of CGI ann. II art. 242-0 C. The filing of
 * the 3519 follows the request the CA3 makes (`Cgian2_242_0_c.demandeDeLaDeclaration`):
 * the annual request of December or of the fourth quarter is the year-end
 * one, any other the interim one.
 */
export function refund3519Worksheet(input: { periodEnd: string; creditEuros: number; refundRequestedEuros: number }): Refund3519Worksheet | null {
  if (input.creditEuros <= 0) return null
  if (!textInForce(Cgian2_242_0_c, input.periodEnd)) return null
  const on = date(input.periodEnd)
  const request = Cgian2_242_0_c.demandeDeLaDeclaration({ dateAppreciationIn: on, declarationDeposeeIn: Cgian2_242_0_c.Declaration.DeclarationDuRegimeNormal(UNIT), finDePeriodeIn: on }).demande
  const filing = request.tag === 'Annuelle' ? 'yearEnd' : 'interim'
  const { refund } = VAT_RETURN_LINES.CA3
  const simulated = input.refundRequestedEuros <= 0
  const requestedEuros = simulated ? input.creditEuros : input.refundRequestedEuros
  const law = Demande3519_2017_demande.demandeDeRemboursement({
    depotIn: filing === 'yearEnd' ? Demande3519_2017_demande.Depot.FinDAnnee(UNIT) : Demande3519_2017_demande.Depot.EnCoursDAnnee(UNIT),
    remboursementDemandeIn: money(requestedEuros * 100, 'refundRequestedCents'),
    creditIn: money(input.creditEuros * 100, 'creditCents'),
  })
  const boxR = centsOf(law.caseR) / 100
  const after = textInForce(Cgian2_242_0_e, input.periodEnd)
    ? Cgian2_242_0_e.creditApresDemande({ dateAppreciationIn: on, creditIn: money(input.creditEuros * 100), remboursementDemandeIn: money(law.recevable ? boxR * 100 : 0) })
    : null
  const carriedForwardEuros = after ? roundEuros(centsOf(after.creditImputable)) : input.creditEuros
  return {
    filing,
    creditEuros: input.creditEuros,
    requestedEuros,
    simulated,
    boxR,
    thresholdEuros: centsOf(law.seuil) / 100,
    admissible: law.recevable,
    notarisedMandateRequired: law.acteAuthentiqueExige,
    carriedForwardEuros,
    timing: refund3519Timing({ filing }),
    lines: { credit: refund.statementLine, request: refund.line, carried: refund.carriedLine, nextReturn: refund.nextReturnLine },
    sources: [...FORM_SOURCES.demande3519, CGI_ANN2_242_0_A, CGI_ANN2_242_0_C],
  }
}

export interface Instalment3514Worksheet {
  /** 7 or 12. */
  month: number
  monthName: string
  percent: number
  /** Line 57 of the CA12 the instalment is computed on, whole euros. */
  previousYearVatEuros: number
  exempt: boolean
  /** The instalment of CGI art. 287, 3 (its share of line 57), whole euros. */
  dueEuros: number
  /** The reduced or suspended instalment the company declares instead (modulation, CGI art. 287, 3, fourth and fifth paragraphs), whole euros; null when it pays the one due. */
  reducedEuros: number | null
  /** Line 01: the instalment declared (due, or reduced); line 02: credit of the CA12 (line 52, form 3516) and surplus of the previous instalment set against it; line 03: to pay. */
  line01: number
  line02: number
  line03: number
  /** Credit above the instalment, to set against the next one. */
  creditCarriedForward: number
  /** 5 % of line 03 when paid late (CGI art. 1731). */
  latePenalty: number
  /** The 5 % surcharge (CGI art. 1731) on the part left unpaid by the reduction, should the tax of the half-year prove it unjustified; 0 without a reduction. */
  reductionSurchargeEuros: number
  /**
   * Line 04 (notice of the 3514-SD, point D), when the company gave the VAT it estimates for the year: the instalments
   * already paid (from the books, 44581, or the notices before this one), what is left to pay of the estimate, and
   * whether line 01 settles it so that the box is ticked. Null without an estimate.
   */
  suspension: { estimatedYearVatEuros: number; instalmentsPaidEuros: number; paidFrom: 'books' | 'notices'; remainingVatEuros: number; line04: boolean } | null
  sources: TextSource[]
}

/** What the company declares on top of line 57: the credit of line 52 of the CA12 (form 3516) and a reduced instalment by month. */
export interface Instalment3514Options {
  /** Line 52 of the CA12: credit set against the instalments, whole euros (BOI-TVA-DECLA-20-20-30-20, § 360 to 370 and 440). */
  creditEuros?: number
  /** Instalment declared instead of the one due, by month, whole euros. */
  reducedEuros?: Partial<Record<number, number>>
  /** VAT the company estimates for the year (line 04, suspension), whole euros; null or absent: none given. */
  estimatedYearVatEuros?: number | null
  /** Instalments of the year the books show paid before the month of each notice (debits of 44581), whole euros by month; absent: the notices before it. */
  paidBeforeEuros?: Partial<Record<number, number>>
}

/**
 * The 3514 of each instalment a CA12 announces (`instalments`, from
 * `simplifiedRegimeInstalments`), on line 57 of that CA12, through
 * `avisDAcompte` of Avis3514_2015_avis. Line 02 of the first one takes the
 * credit of line 52 of that CA12 set against the instalments (form 3516;
 * notice of the 3514-SD, cadre 1; BOI-TVA-DECLA-20-20-30-20, § 360 to 370),
 * each next one the credit left by the one before (§ 440). A reduced
 * instalment goes on line 01 instead of the one due (the law's "instalment
 * expected, or modulated"); the part it leaves unpaid is the base of the
 * surcharge should the reduction prove unjustified (CGI art. 1731, 1).
 */
export function instalment3514Worksheets(
  line57Euros: number,
  instalments: ReadonlyArray<{ month: number; monthName: string; percent: number; euros: number }>,
  options: Instalment3514Options = {},
): Instalment3514Worksheet[] {
  let credit = Math.max(options.creditEuros ?? 0, 0)
  // The instalments declared on the notices before each one: what was paid when the books do not say
  let declaredBefore = 0
  const estimate = options.estimatedYearVatEuros ?? null
  return instalments.map((instalment) => {
    const typed = options.reducedEuros?.[instalment.month]
    const reduced = typed === undefined || typed === null || typed >= instalment.euros ? null : Math.max(typed, 0)
    const declared = reduced ?? instalment.euros
    const booked = options.paidBeforeEuros?.[instalment.month]
    const paid = booked === undefined ? { euros: declaredBefore, from: 'notices' as const } : { euros: Math.max(booked, 0), from: 'books' as const }
    const notice = (instalmentCents: number, creditToDeductCents: number) =>
      Avis3514_2015_avis.avisDAcompte({
        tvaDeLExercicePrecedentIn: money(line57Euros * 100, 'previousYearVatCents'),
        acompteAttenduOuModuleIn: money(instalmentCents, 'instalmentCents'),
        creditADeduireIn: money(creditToDeductCents, 'creditToDeductCents'),
        tvaCollecteeDuSemestreIn: money(0),
        tvaDeductibleDuSemestreIn: money(0),
        remboursementDemandeIn: money(0),
      })
    const law = notice(declared * 100, credit * 100)
    const euros = (m: Parameters<typeof centsOf>[0]) => centsOf(m) / 100
    const line01 = euros(law.ligne01)
    const line03 = euros(law.ligne03)
    const latePenalty = euros(Avis3514_2015_avis.majorationDeRetard({ acompteIn: law.ligne03 }).majoration)
    // Line 04 (notice, point D): what is left to pay of the estimate, and whether line 01 settles it
    const suspension =
      estimate === null
        ? null
        : Avis3514_2015_avis.suspensionDeLAcompte({
            tvaEstimeeDeLExerciceIn: money(Math.max(estimate, 0) * 100, 'estimatedYearVatCents'),
            acomptesDejaVersesIn: money(paid.euros * 100, 'instalmentsPaidCents'),
            acompteMinoreIn: money(declared * 100, 'instalmentCents'),
          })
    declaredBefore += line01
    // The surcharge of the part left unpaid: 5 % of it as line 03 of an instalment of that amount paid late
    const shortfall = reduced === null ? 0 : instalment.euros - reduced
    const surcharge = shortfall > 0 ? euros(Avis3514_2015_avis.majorationDeRetard({ acompteIn: notice(shortfall * 100, 0).ligne03 }).majoration) : 0
    credit = euros(law.reliquatDeCredit)
    return {
      month: instalment.month,
      monthName: instalment.monthName,
      percent: instalment.percent,
      previousYearVatEuros: line57Euros,
      exempt: law.dispenseDePaiement,
      dueEuros: instalment.euros,
      reducedEuros: reduced,
      line01,
      line02: euros(law.ligne02),
      line03,
      creditCarriedForward: credit,
      latePenalty,
      reductionSurchargeEuros: surcharge,
      suspension:
        estimate !== null && suspension
          ? { estimatedYearVatEuros: Math.max(estimate, 0), instalmentsPaidEuros: paid.euros, paidFrom: paid.from, remainingVatEuros: euros(suspension.acompteSuffisant), line04: suspension.ligne04 }
          : null,
      sources: [...FORM_SOURCES.avis3514],
    }
  })
}
