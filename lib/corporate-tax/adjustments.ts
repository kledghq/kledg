/**
 * The reintegrations and deductions Kledg can read with certainty in the
 * books of a fiscal year, and the manual lines the user adds. Pure: the
 * loader passes the balances of the accounts (closing entry excluded) and
 * the dividends received from subsidiaries.
 *
 * Read from the accounts, only what the account says for sure:
 * - 695 impôts sur les bénéfices (6954, impôts dus à l'étranger, aside: a
 *   foreign tax may give a credit instead) and 696 suppléments d'IS liés
 *   aux distributions: never deductible (CGI art. 213, and art. 235 ter ZC
 *   for the contribution sociale). A credit balance (an IS provision
 *   reversed) is deducted. 2033-B-SD 324, 2058-A-SD I7.
 * - 63514 taxe sur les véhicules des sociétés: the annual taxes on vehicles
 *   of CIBS art. L. 421-94 are not deductible (CGI art. 213). 2033-B 324,
 *   2058-A WG.
 * - 6582 pénalités, amendes fiscales et pénales (PCG 2025), and 6712 of
 *   older charts: not deductible (CGI art. 39, 2). 2033-B 330, 2058-A WJ.
 *   The contractual penalties (6581, 6711 of older charts) stay deductible.
 * - 699 produits, reports en arrière des déficits: the carry-back credit is
 *   not taxable (CGI art. 220 quinquies). 2033-B 350, 2058-A XG (ZI).
 * - 63516 taxe sur les actifs non professionnels, the sub-account Kledg
 *   gives it (non-professional-assets.ts): not deductible (CGI art. 235
 *   ter C, IX, and art. 39, 1, 4°). 2033-B 324 (impôts et taxes non
 *   déductibles), 2058-A WQ (réintégrations diverses): the forms of the
 *   first returns that carry it are not published yet, the boxes are the
 *   closest ones of the 2026 forms.
 *
 * From the fixed asset register and the provisions (goodwillAdjustments,
 * provisionAdjustments):
 * - amortisation of a fonds commercial (207): not deductible, except for a
 *   fonds acquired from 1 January 2022 to 31 December 2029 (CGI art. 39,
 *   1, 2°, second and third paragraphs, as amended by the loi de finances
 *   pour 2026, art. 13). 2033-B 318, 2058-A WE;
 * - the non-deductible part of the dotations to provisions (CGI art. 39,
 *   1, 5° and 2, by the nature of each provision, lib/provisions/tax.ts)
 *   reintegrated, 2033-B 322, 2058-A WI; the part of their reprises that
 *   was not deducted, deducted as already taxed, 2033-B 350, 2058-A WU.
 * Not read, because the account alone does not say it: réceptions (6257),
 * gifts, vehicle depreciation above the ceilings of art. 39-4 (needs the
 * CO2 rate), sumptuary expenses: manual lines, flagged by the checks when
 * the account moved.
 *
 * Parent-subsidiary regime (CGI art. 145 and 216; BOI-IS-BASE-10-10): the
 * dividends (761) received from a subsidiary the company holds for 5 % at
 * least, as the group data records it, are deducted, less a quote-part de
 * frais et charges of 5 % of them. On the 2058-A-SD the deduction goes on
 * line XA for its net amount, the quote-part in box 2A of that line (notice
 * n° 2032, line XA); on the 2033-B-SD the dividends go on line 350 and the
 * quote-part on line 330 (notice n° 2033). Kledg cannot check that the
 * titres are nominatifs and kept two years: the line says so. Other
 * dividends stay taxable unless the user adds a manual line.
 *
 * Manual lines (manualAdjustments): besides the plain reintegrations,
 * deductions and credits, the user gives what only he knows and Kledg
 * applies the rule:
 * - debt waivers received in a conciliation or an insolvency procedure:
 *   they raise the 1 000 000 € limit of the deficits (CGI art. 209, I);
 * - debt waivers of CGI art. 39, 1, 9° (rents waived during the health
 *   crisis): they raised the same limit in the text of art. 209, I in force
 *   from 2020-12-31 to 2023-12-30 (LEGIARTI000042909650), so they count for
 *   an exercice closed in that window only (`Cgi_209.parametresImputationDeficits`);
 * - deficits transferred on a merger with an agrément or de plein droit
 *   (CGI art. 209, II): 2058-B K4 bis, 2033-D 982 bis;
 * - the deficit of the year carried back, on option (CGI art. 220
 *   quinquies): 2058-A ZL, 2033-B 356, with the part of the previous
 *   profit that was distributed, and the part exempt or whose tax was paid
 *   with credits or reductions, both taken off the ceiling of the option;
 * - the rents subject to the contribution sur les revenus locatifs (CGI
 *   art. 234 nonies): relevé de solde 2572-SD, part IV, and line B01 of
 *   the last relevé d'acompte 2571-SD of the next exercice;
 * - the contribution sur les revenus locatifs paid for the exercice (its
 *   acompte, line B01 of the last relevé 2571-SD, less refunds obtained):
 *   relevé de solde 2572-SD, line IV-A03 (notice 2572-NOT-SD). Kledg books
 *   the acomptes of IS alone (line A18) and cannot tell the CRL apart in 444;
 * - the foreign tax credits other than on securities set off against the
 *   contribution sociale: relevé de solde 2572-SD, line III-A02 (code 19,
 *   notice 2572-NOT-SD). The books hold the foreign tax (6954), not the
 *   credit the tax treaty gives;
 * - the credits set off on the relevés d'acompte 2571-SD of the next
 *   exercice, line by line (A07 to A16);
 * - gross gains and losses on titres de participation held two years: the
 *   net gain is taxed at 0 % and deducted (2058-A WH), a net loss is not
 *   deductible (ZN), and a quote-part of 12 % of the gross gains is added
 *   back (WQ, box M8), even with a net loss (CGI art. 219, I, a quinquies;
 *   `Cgi_219.impositionPlusValueLongTerme` of @kledg/law);
 * - gifts giving right to the mécénat reduction (CGI art. 238 bis): added
 *   back, and the reduction (`Cgi_238_bis.reductionMecenat`) set off against the IS;
 * - research and innovation expenses by category of CGI art. 244 quater B
 *   (depreciation a, staff b, operations entrusted to non-linked bodies d
 *   bis, innovation k, grants of III): `Cgi_244_quater_b.creditImpotRecherche` gives the credit,
 *   a refundable credit line. The other categories (young doctors,
 *   inventors, linked bodies, patents, standardisation, collections,
 *   consulting fees, overseas and Corsica) are not typed: a research credit
 *   that needs them stays a plain credit line;
 * - the expenses of the crédit d'impôt famille by base (CGI art. 244 quater
 *   F: childcare, aid for services to persons, training and family leave)
 *   and the grants received for each: `Cgi_244_quater_f.creditImpotFamille` gives the credit, a
 *   refundable credit, line Famille of the 2069-RCI-SD;
 * - the advance payment of the contribution exceptionnelle of large
 *   companies (loi n° 2025-127, art. 48, VIII), made with the last acompte:
 *   2572-SD line V-A07.
 */

import * as Cgi_209 from '@kledg/law/Cgi_209'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_238_bis from '@kledg/law/Cgi_238_bis'
import * as Cgi_244_quater_b from '@kledg/law/Cgi_244_quater_b'
import * as Cgi_244_quater_f from '@kledg/law/Cgi_244_quater_f'
import * as Cgi_39 from '@kledg/law/Cgi_39'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import * as Pcg_1221_69 from '@kledg/law/Pcg_1221_69'
import { cents, date, integer, isoDate, money, percentOf, textInForce, UNIT, type Decimal } from '@kledg/law/valeurs'
import type { ProvisionTaxYear } from '@/lib/provisions/tax'
import type { AccountTotals } from '@/lib/reports/statements/allocation'
import type { Adjustment, CorporateTaxRegime, CreditLine } from './compute'
import type { ResearchCompanySize } from './facts'
import { NON_PROFESSIONAL_ASSETS_ACCOUNT } from './non-professional-assets'
import { liasseLinesOf } from './liasse-lines'
import { formatBp, formatFraction } from '@/lib/utils/law-format'
import { listedAccount, listedAccountBefore2025 } from '@/lib/accounting/pcg-labels'
import { liasseMillesimeOf, parentQuotePart, parentQuotePartRate, parentSubsidiaryStakeMet, parentSubsidiaryThresholdBp } from './rules'
import { form2069RciLines } from './form-2069-rci'

const debitBalance = (accounts: readonly AccountTotals[], test: (code: string) => boolean) =>
  accounts.filter((a) => test(a.code)).reduce((s, a) => s + a.debitCents - a.creditCents, 0)

// Charge of the IS and carry-back claim (PCG art. 1214-44, `Pcg_1214_44.impotSurLesBenefices`), charge of the taxe annuelle sur les véhicules (`Pcg_1214_44.autresImpots`)
const IS_LAW = Pcg_1214_44.impotSurLesBenefices({})
const IS_ACCOUNTS = { charge: { number: String(IS_LAW.compteDeCharge) }, carryBack: { number: String(IS_LAW.compteDuReportEnArriere) } }
const VEHICLE_TAX_ACCOUNT = String(Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.TaxeSurLesVehiculesDesSocietes(UNIT) }).compteDeCharge)
// Not in the texts: which of these accounts is not deductible. CGI art. 213 and 39, 2 name no account, the notice
// 2032-NOT-SD maps none; the list of PCG art. 1121-1 (pcgAccount, through listedAccount) only gives their titles:
// 696 « Suppléments d'impôt sur les sociétés liés aux distributions », 6954 « Impôts dus à l'étranger » (left out: a
// foreign tax may give a credit), 6582 « Pénalités, amendes fiscales et pénales », 6581 the contractual ones, and 6712
// of the list of art. 932-1 (fiscal years opened before 2025). Which one feeds which line is Kledg's reading.
const LIST_DAY = '2025-01-01'
// 696 « Suppléments d'impôt sur les sociétés liés aux distributions » (PCG art. 1221-69, `Pcg_1221_69.impotsSurLesBenefices`)
const SUPPLEMENTARY_TAX = String(Pcg_1221_69.impotsSurLesBenefices({}).compteSupplementDistributions)
/** 6954 « Impôts dus à l'étranger », a subdivision of 695 in the list of PCG art. 1121-1 (and of art. 932-1 before 2025): `listedAccount`. */
export const FOREIGN_TAX_ACCOUNT = listedAccount('6954', LIST_DAY).code
const PENALTIES = listedAccount('6582', LIST_DAY).code
const CONTRACTUAL_PENALTIES = listedAccount('6581', LIST_DAY).code
const FORMER_PENALTIES = listedAccountBefore2025('6712', '2024-01-01').code
const isIncomeTax = (code: string) => (code.startsWith(IS_ACCOUNTS.charge.number) && !code.startsWith(FOREIGN_TAX_ACCOUNT)) || code.startsWith(SUPPLEMENTARY_TAX)
const isVehicleTax = (code: string) => code.startsWith(VEHICLE_TAX_ACCOUNT)
const isPenalty = (code: string) => code.startsWith(PENALTIES) || code.startsWith(FORMER_PENALTIES)
const isCarryBack = (code: string) => code.startsWith(IS_ACCOUNTS.carryBack.number)
const isNonProfessionalAssetsTax = (code: string) => code.startsWith(NON_PROFESSIONAL_ASSETS_ACCOUNT)

/** A reintegration for a debit balance, a deduction for a credit one; nothing at zero. */
function signed(base: Omit<Adjustment, 'kind' | 'amountCents'>, debitCents: number, onCredit: Pick<Adjustment, 'label' | 'form' | 'hint'> | null): Adjustment | null {
  if (debitCents > 0) return { ...base, kind: 'reintegration', amountCents: debitCents }
  if (debitCents < 0 && onCredit) return { ...base, ...onCredit, kind: 'deduction', amountCents: -debitCents }
  return null
}

/**
 * The adjustments read from the books for an exercice closed on
 * `closingDate`, on the lines of 2033-B-SD and 2058-A-SD that
 * the F2033_<millésime>_2033_b and F2050_<millésime>_2058_a modules of @kledg/law name for them (liasse-lines.ts).
 */
export function bookAdjustments(accounts: readonly AccountTotals[], closingDate: string): Adjustment[] {
  const incomeTax = liasseLinesOf(closingDate, 'corporateTax')
  const vehicleTax = liasseLinesOf(closingDate, 'companyVehicleTax')
  const penalties = liasseLinesOf(closingDate, 'finesAndPenalties')
  const carryBackLines = liasseLinesOf(closingDate, 'carryBackClaim')
  const incomeTaxRefund = liasseLinesOf(closingDate, 'corporateTaxRefund')
  const nonProfessionalAssets = liasseLinesOf(closingDate, 'nonProfessionalAssetsTax')
  const out: Array<Adjustment | null> = [
    signed(
      {
        id: 'books-income-tax',
        origin: 'books',
        label: `Impôt sur les sociétés comptabilisé (comptes ${IS_ACCOUNTS.charge.number} et ${SUPPLEMENTARY_TAX})`,
        form: incomeTax.form,
        source: 'cgi213',
        hint: 'L’impôt sur les sociétés et la contribution sociale ne sont pas déductibles de leur propre base.',
      },
      debitBalance(accounts, isIncomeTax),
      {
        label: `Reprise d’impôt sur les sociétés (comptes ${IS_ACCOUNTS.charge.number} et ${SUPPLEMENTARY_TAX} créditeurs)`,
        form: incomeTaxRefund.form,
        hint: 'Un impôt comptabilisé en trop puis repris n’est pas un produit imposable.',
      },
    ),
    signed(
      {
        id: 'books-vehicle-tax',
        origin: 'books',
        label: `Taxes sur les véhicules des sociétés (compte ${VEHICLE_TAX_ACCOUNT})`,
        form: vehicleTax.form,
        source: 'cgi213',
        hint: 'Les taxes annuelles sur les véhicules (CIBS, art. L. 421-94) ne sont pas déductibles.',
      },
      debitBalance(accounts, isVehicleTax),
      null,
    ),
    signed(
      {
        id: 'books-penalties',
        origin: 'books',
        label: `Pénalités, amendes fiscales et pénales (compte ${PENALTIES}, ou ${FORMER_PENALTIES})`,
        form: penalties.form,
        source: 'cgi39',
        hint: `Les sanctions pécuniaires et pénalités mises à la charge des contrevenants à des obligations légales ne sont pas déductibles. Les pénalités contractuelles (${CONTRACTUAL_PENALTIES}) le restent.`,
      },
      debitBalance(accounts, isPenalty),
      null,
    ),
    signed(
      {
        id: 'books-non-professional-assets',
        origin: 'books',
        label: `Taxe sur les actifs non professionnels (compte ${NON_PROFESSIONAL_ASSETS_ACCOUNT})`,
        form: nonProfessionalAssets.form,
        source: 'cgi235terC',
        hint: 'La taxe sur les actifs non professionnels n’est pas déductible (CGI, art. 235 ter C, IX, et art. 39, 1, 4°).',
      },
      debitBalance(accounts, isNonProfessionalAssetsTax),
      null,
    ),
  ]
  const carryBack = -debitBalance(accounts, isCarryBack)
  if (carryBack > 0) {
    out.push({
      id: 'books-carry-back',
      kind: 'deduction',
      origin: 'books',
      label: `Créance de report en arrière des déficits (compte ${IS_ACCOUNTS.carryBack.number})`,
      amountCents: carryBack,
      form: carryBackLines.form,
      memo: { simplified: carryBackLines.memo.simplified, normal: carryBackLines.memo.normal, amountCents: carryBack, label: 'Créance dégagée par le report en arrière du déficit' },
      source: 'cgi220quinquies',
      hint: 'La créance née du report en arrière n’est pas imposable (CGI, art. 220 quinquies).',
    })
  }
  return out.filter((a): a is Adjustment => a !== null)
}

/** A fonds commercial of the register (account 207) and its amortisation of the fiscal year. */
export interface GoodwillAsset {
  label: string
  acquisitionDate: string
  /** Amortisation of the fiscal year (recorded, else the plan's), cents. */
  yearCents: number
}

/**
 * Whether the amortisation of a fonds acquired on that day is deductible
 * for an exercice closed on `closing` (CGI art. 39, 1, 2°, third paragraph,
 * `Cgi_39.amortissementFondsCommercial` of @kledg/law): the window is read in the text in
 * force at the closing. It ran to 31 December 2025 until the loi de
 * finances pour 2026 (in force 2026-02-21) carried it to 31 December 2029,
 * so an exercice closed from 2026-01-01 to 2026-02-20 does not deduct the
 * amortisation of a fonds acquired after 2025.
 */
export function isDeductibleGoodwill(acquisitionDate: string, closing: string): boolean {
  if (textInForce(Cgi_39, closing) === null) return false
  return Cgi_39.amortissementFondsCommercial({ dateAppreciationIn: date(closing), dateAcquisitionIn: date(acquisitionDate), acquisAupresEntrepriseLieeIn: false }).deductible
}

/** Acquisition window of the deductible fonds in the text in force at the closing (`Cgi_39.amortissementFondsCommercial`); null before the rule existed. */
export function goodwillWindow(closing: string): { start: string; end: string } | null {
  if (textInForce(Cgi_39, closing) === null) return null
  const rule = Cgi_39.amortissementFondsCommercial({ dateAppreciationIn: date(closing), dateAcquisitionIn: date(closing), acquisAupresEntrepriseLieeIn: false })
  return rule.reglePrevue ? { start: isoDate(rule.debutPeriodeAcquisition), end: isoDate(rule.finPeriodeAcquisition) } : null
}

/** A day in long French form: "1 janvier 2022". */
export const longDayFr = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/**
 * The amortisation of the fonds commerciaux that is not deductible, at
 * most what the year booked on 2807 (nothing booked, nothing to add back).
 * Also returns the fonds whose amortisation is deductible, for the check
 * on the related-party exclusion Kledg cannot judge.
 */
export function goodwillAdjustments(assets: readonly GoodwillAsset[], bookedCents: number, closing: string): { adjustments: Adjustment[]; deductible: GoodwillAsset[]; nonDeductible: GoodwillAsset[] } {
  const amortised = assets.filter((a) => a.yearCents > 0)
  const nonDeductible = amortised.filter((a) => !isDeductibleGoodwill(a.acquisitionDate, closing))
  const deductible = amortised.filter((a) => isDeductibleGoodwill(a.acquisitionDate, closing))
  const window = goodwillWindow(closing)
  const amount = Math.min(nonDeductible.reduce((s, a) => s + a.yearCents, 0), Math.max(bookedCents, 0))
  if (amount <= 0) return { adjustments: [], deductible, nonDeductible }
  return {
    deductible,
    nonDeductible,
    adjustments: [
      {
        id: 'register-goodwill',
        kind: 'reintegration',
        origin: 'books',
        label: 'Amortissement du fonds commercial non déductible (compte 2807)',
        amountCents: amount,
        form: liasseLinesOf(closing, 'excessDepreciation').form,
        source: 'cgi39',
        hint: `${window === null ? 'Fonds acquis avant que le texte n’admette la déduction' : `Fonds acquis avant le ${longDayFr(window.start)} ou après le ${longDayFr(window.end)} (texte en vigueur à la clôture)`} : ${nonDeductible.map((a) => a.label).join(', ')}. Leur amortissement n’est pas déductible (CGI, art. 39, 1, 2°).`,
      },
    ],
  }
}

/**
 * The non-deductible part of the dotations added back, the part of the
 * reprises already taxed deducted (CGI art. 39, 1, 5° and 2,
 * `provisionDeductibility` and `provisionReversalTaxable` of @kledg/law,
 * computed by provisionTaxOfYear of lib/provisions/tax.ts). What Kledg
 * cannot know (`year.notices`) is shown by the check 'provisions'.
 */
export function provisionAdjustments(year: ProvisionTaxYear, closingDate: string): Adjustment[] {
  const dotations = year.lines.filter((p) => p.nonDeductibleCents > 0)
  const reprises = year.lines.filter((p) => p.nonTaxableCents > 0)
  const out: Adjustment[] = []
  const dotationCents = dotations.reduce((s, p) => s + p.nonDeductibleCents, 0)
  if (dotationCents > 0) {
    out.push({
      id: 'provisions-dotations',
      kind: 'reintegration',
      origin: 'books',
      label: 'Dotations aux provisions non déductibles',
      amountCents: dotationCents,
      form: liasseLinesOf(closingDate, 'nonDeductibleProvisions').form,
      source: 'cgi39',
      hint: `Part non déductible des dotations : ${dotations.map((p) => p.label).join(', ')} (CGI, art. 39, 1, 5° ; amendes et pénalités, art. 39, 2). À reporter aussi sur le relevé des provisions (2033-D ou 2058-B).`,
    })
  }
  const repriseCents = reprises.reduce((s, p) => s + p.nonTaxableCents, 0)
  if (repriseCents > 0) {
    out.push({
      id: 'provisions-reprises',
      kind: 'deduction',
      origin: 'books',
      label: 'Reprises de provisions non déductibles, déjà taxées',
      amountCents: repriseCents,
      form: liasseLinesOf(closingDate, 'nonDeductibleProvisionReversals').form,
      source: 'cgi39',
      hint: `Reprises de ${reprises.map((p) => p.label).join(', ')} : la part de la provision qui n’avait pas été déduite n’est pas imposée une seconde fois (CGI, art. 39, 1, 5°).`,
    })
  }
  return out
}

/** Dividends received from a company of the group, with the stake the group data records. */
export interface SubsidiaryDividend {
  subsidiaryId: string
  name: string
  /** Stake in basis points of a percent (500 = 5 %). */
  stakeBp: number
  dividendsCents: number
}

/**
 * The deduction of the dividends of qualifying subsidiaries, less the 5 %
 * quote-part. Régime normal (2058-A-SD): one deduction on line XA for the
 * net amount, the quote-part in box 2A of the line (notice n° 2032: "le
 * montant à déduire correspond au montant net des produits de
 * participation, défalcation faite d'une quote-part de frais et charges
 * [...] dont le montant est indiqué dans une case réservée à cet effet sur
 * la ligne XA"). Régime simplifié (2033-B-SD): the dividends on line 350,
 * the quote-part on line 330 (notice n° 2033).
 */
export function parentSubsidiaryAdjustments(closing: string, dividends: readonly SubsidiaryDividend[], regime: CorporateTaxRegime = 'simplified'): { adjustments: Adjustment[]; qualifying: SubsidiaryDividend[] } {
  const qualifying = dividends.filter((d) => d.dividendsCents > 0 && parentSubsidiaryStakeMet(closing, d.stakeBp))
  const total = qualifying.reduce((s, d) => s + d.dividendsCents, 0)
  if (total === 0) return { adjustments: [], qualifying: [] }
  const names = qualifying.map((d) => `${d.name} (${(d.stakeBp / 100).toLocaleString('fr-FR')} %)`).join(', ')
  const quotePart = parentQuotePart(closing, total)
  // The threshold of art. 145 and the rates of the quote-part of art. 216, I on the closing day, from @kledg/law
  const threshold = formatBp(parentSubsidiaryThresholdBp(closing))
  const rate = formatFraction(parentQuotePartRate(closing))
  const groupRate = formatFraction(parentQuotePartRate(closing, true))
  // The lines of the dividends and of the quote-part (`liasseAdjustmentLine`): 2058-A-SD XA net with the quote-part in its box 2A, 2033-B-SD 350 with the quote-part added back on 330
  const dividendLines = liasseLinesOf(closing, 'parentSubsidiaryDividends')
  const costShareLines = liasseLinesOf(closing, 'parentSubsidiaryCostShare')
  if (regime === 'normal') {
    return {
      qualifying,
      adjustments: [
        {
          id: 'group-dividends',
          kind: 'deduction',
          origin: 'group',
          label: `Dividendes de filiales, régime des sociétés mères, nets de la quote-part de frais et charges de ${rate}`,
          amountCents: total - quotePart,
          form: dividendLines.form,
          memo: { simplified: null, normal: costShareLines.memo.normal, amountCents: quotePart, label: 'Quote-part de frais et charges restant imposable' },
          source: 'cgi145',
        hint: `Filiales détenues à ${threshold} au moins d’après les associés enregistrés : ${names}. À vérifier : titres nominatifs, conservés deux ans, option pour le régime sur la déclaration.`,
        },
      ],
    }
  }
  return {
    qualifying,
    adjustments: [
      {
        id: 'group-dividends',
        kind: 'deduction',
        origin: 'group',
        label: 'Dividendes de filiales, régime des sociétés mères',
        amountCents: total,
        form: dividendLines.form,
        source: 'cgi145',
        hint: `Filiales détenues à ${threshold} au moins d’après les associés enregistrés : ${names}. À vérifier : titres nominatifs, conservés deux ans, option pour le régime sur la déclaration.`,
      },
      {
        id: 'group-quote-part',
        kind: 'reintegration',
        origin: 'group',
        label: `Quote-part de frais et charges de ${rate} sur ces dividendes`,
        amountCents: quotePart,
        form: costShareLines.form,
        source: 'cgi216',
        hint: `Sur le tableau 2033-B, les dividendes sont déduits ligne ${dividendLines.form.simplified} et la quote-part de ${rate} réintégrée ligne ${costShareLines.form.simplified}. ${groupRate} au lieu de ${rate} dans un groupe intégré : non couvert.`,
      },
    ],
  }
}

/** Lines A07 to A16 of the relevé d'acompte 2571-SD (2026 form): the credits set off on an acompte. */
/**
 * The lines of the relevé 2571-SD a credit typed by the user is stored
 * under (manual kinds acompte-a07 to acompte-a16): the stored keys. Which
 * credit each line holds and whether it goes on the first acompte only
 * come from @kledg/law (acomptes.ts, instalmentCreditLines).
 */
export const ACOMPTE_CREDIT_LINES = ['A07', 'A08', 'A09', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15', 'A16'] as const
export type AcompteCreditLine = (typeof ACOMPTE_CREDIT_LINES)[number]

export const MANUAL_KINDS = [
  'reintegration',
  'deduction',
  'sumptuary',
  'credit',
  'debt-waiver',
  'debt-waiver-39-1-9',
  'transferred-deficits',
  'carry-back',
  'carry-back-distributed',
  'carry-back-excluded',
  'carry-back-distributed-reduced',
  'carry-back-excluded-reduced',
  'participation-gain',
  'participation-loss',
  'patronage',
  'rental-income',
  'rental-contribution-paid',
  'social-contribution-foreign-credit',
  'research-depreciation',
  'research-staff',
  'research-entrusted',
  'research-grants',
  'innovation',
  'family-childcare',
  'family-personal-services',
  'family-training-leave',
  'family-childcare-grants',
  'family-personal-services-grants',
  'family-training-leave-grants',
  'family-credit',
  'exceptional-advance-paid',
  'acompte-a07',
  'acompte-a08',
  'acompte-a09',
  'acompte-a10',
  'acompte-a11',
  'acompte-a12',
  'acompte-a13',
  'acompte-a14',
  'acompte-a15',
  'acompte-a16',
] as const

export type ManualKind = (typeof MANUAL_KINDS)[number]

export interface ManualLine {
  id: string
  kind: ManualKind
  label: string
  amountCents: number
}

/** What the rules need to price the manual lines that are not plain amounts. */
export interface ManualContext {
  /** Closing day of the exercice: dates the texts (@kledg/law). */
  closing: string
  /** Chiffre d'affaires of the exercice (ceiling of the mécénat gifts: 20 000 € or 5 per mille). */
  turnoverCents: number
  /** Size in the sense of annex I of regulation (EU) No 651/2014 the user answered (facts.ts); null or absent: not answered. */
  researchSize?: ResearchCompanySize | null
}

export interface ManualResult {
  adjustments: Adjustment[]
  credits: CreditLine[]
  /** Debt waivers raising the 1 000 000 € limit of the deficits (CGI art. 209, I, fourth paragraph). */
  debtWaiversCents: number
  /** Deficits transferred to the company (2058-B K4 bis, 2033-D 982 bis). */
  transferredDeficitsCents: number
  /**
   * Debt waivers of CGI art. 39, 1, 9° typed by the user, and whether the
   * text of art. 209, I in force at the closing counts them (exercices
   * closed from 2020-12-31 to 2023-12-30); counted in debtWaiversCents then.
   */
  article39Waivers: { cents: number; counted: boolean } | null
  /** Amount of the year's deficit the company asks to carry back; null without the option. */
  carryBackRequestedCents: number | null
  /** Part of the previous profit that was distributed, taken off the ceiling of the carry-back. */
  carryBackDistributedCents: number
  /** Part of the previous profit exempt, taxed under art. 219, I, f, or whose tax was paid with credits or reductions. */
  carryBackExcludedCents: number
  /**
   * The parts of those two the 15 % column of the 2039-SD takes (lines 3 and 5, the profit taxed at the reduced rate), the
   * 25 % column taking the rest; null when not typed (Kledg then shares them in proportion of the profit of each column).
   */
  carryBackDistributedReducedCents: number | null
  carryBackExcludedReducedCents: number | null
  /** Rents subject to the contribution sur les revenus locatifs; null when none is typed. */
  rentalIncomeCents: number | null
  /** Contribution sur les revenus locatifs paid for the exercice (2572-SD IV-A03); null when none is typed. */
  rentalContributionPaidCents: number | null
  /** Foreign tax credits set off against the contribution sociale (2572-SD III-A02, code 19). */
  socialContributionForeignCreditsCents: number
  /**
   * IS on the net long-term gains of the exercice at their rate (titres de
   * participation: CGI art. 219, I, a quinquies, `Cgi_219.impositionPlusValueLongTerme`): the tax
   * excluded from the calculation of the next acomptes (2572-SD II-E01, code
   * 38; CGI art. 1668, 1). Whole cents, 0 without such a gain.
   */
  longTermGainTaxCents: number
  /** Credits set off on the relevés d'acompte of the next exercice, by line of the 2571-SD. */
  acompteCredits: Array<{ line: AcompteCreditLine; cents: number }>
  /** Gains and losses on titres de participation, when typed. */
  participation: { grossGainsCents: number; lossesCents: number; netCents: number; costShareCents: number } | null
  /** Mécénat gifts and their reduction, when typed. */
  patronage: { giftsCents: number; ceilingCents: number; reductionCents: number; carriedForwardGiftsCents: number; declarationRequired: boolean; form: Form2069RciPatronage | null } | null
  /** Crédit d'impôt recherche and innovation computed from the expenses typed (CGI art. 244 quater B, `Cgi_244_quater_b.creditImpotRecherche`); null when none is typed. */
  research: ResearchCredit | null
  /** Crédit d'impôt famille computed from the expenses typed (CGI art. 244 quater F, `Cgi_244_quater_f.creditImpotFamille`): 2069-RCI-SD line Famille, a refundable credit (II-C of the 2572-SD); 0 without expenses. */
  familyCreditCents: number
  /** The family credit computed, its rates and ceiling; null when no family expense is typed or @kledg/law holds no text for the closing. */
  family: FamilyCredit | null
  /** A family credit typed as an amount before Kledg computed it (kind family-credit): not counted, the user retypes the expenses. */
  familyCreditTypedCents: number
  /** Advance payment of the contribution exceptionnelle of large companies made with the last acompte (2572-SD V-A07); null when none is typed. */
  exceptionalAdvancePaidCents: number | null
}

/** The research and innovation credit of the expenses typed by category (`Cgi_244_quater_b.creditImpotRecherche` of @kledg/law). */
export interface ResearchCredit {
  /** The company is a micro, small or medium company in the sense of the EU regulation: answered, else assumed from innovation expenses typed. */
  sme: boolean
  /** The size given to `Cgi_244_quater_b.creditImpotRecherche`, and whether the user answered it (facts.ts) or Kledg assumed it. */
  size: ResearchCompanySize
  sizeFrom: 'answer' | 'assumed'
  researchBaseCents: number
  innovationBaseCents: number
  researchCreditCents: number
  innovationCreditCents: number
  creditCents: number
  /** Statements of CGI art. 244 quater B, III bis: of the research works, of the PhD holders. */
  detailedStatement: boolean
  doctorsStatement: boolean
}

/** The crédit d'impôt famille of the expenses typed (`Cgi_244_quater_f.creditImpotFamille` of @kledg/law, CGI art. 244 quater F). */
export interface FamilyCredit {
  childcareCents: number
  personalServicesCents: number
  trainingAndLeaveCents: number
  /** Grants received, deducted from each base. */
  grantsCents: number
  childcareRatePercent: number
  personalServicesRatePercent: number
  trainingAndLeaveRatePercent: number
  ceilingCents: number
  creditBeforeCeilingCents: number
  creditCents: number
}

/** The manual kinds that are expenses or grants of the family credit (CGI art. 244 quater F, I and II). */
export const FAMILY_KINDS = ['family-childcare', 'family-personal-services', 'family-training-leave', 'family-childcare-grants', 'family-personal-services-grants', 'family-training-leave-grants'] as const satisfies readonly ManualKind[]

/** The family credit of the expenses typed by base (`Cgi_244_quater_f.creditImpotFamille`); null when none is typed or @kledg/law holds no text for the closing. */
function familyCreditOf(lines: readonly ManualLine[], closing: string): FamilyCredit | null {
  if (!lines.some((l) => (FAMILY_KINDS as readonly string[]).includes(l.kind))) return null
  const input = {
    childcareCents: sumOf(lines, 'family-childcare'),
    personalServicesAidCents: sumOf(lines, 'family-personal-services'),
    trainingAndLeaveCents: sumOf(lines, 'family-training-leave'),
    childcareGrantsCents: sumOf(lines, 'family-childcare-grants'),
    personalServicesGrantsCents: sumOf(lines, 'family-personal-services-grants'),
    trainingAndLeaveGrantsCents: sumOf(lines, 'family-training-leave-grants'),
  }
  if (textInForce(Cgi_244_quater_f, closing) === null) return null
  const rule = Cgi_244_quater_f.creditImpotFamille({
    dateAppreciationIn: date(closing),
    depensesEtablissementsIn: money(input.childcareCents),
    depensesAideFinanciereIn: money(input.personalServicesAidCents),
    depensesFormationEtCongesIn: money(input.trainingAndLeaveCents),
    subventionsEtablissementsIn: money(input.childcareGrantsCents),
    subventionsAideFinanciereIn: money(input.personalServicesGrantsCents),
    subventionsFormationEtCongesIn: money(input.trainingAndLeaveGrantsCents),
    quotePartSocietesDePersonnesIn: money(0),
  })
  return {
    childcareCents: input.childcareCents,
    personalServicesCents: input.personalServicesAidCents,
    trainingAndLeaveCents: input.trainingAndLeaveCents,
    grantsCents: input.childcareGrantsCents + input.personalServicesGrantsCents + input.trainingAndLeaveGrantsCents,
    childcareRatePercent: percentOf(rule.tauxEtablissements),
    personalServicesRatePercent: percentOf(rule.tauxAideFinanciere),
    trainingAndLeaveRatePercent: percentOf(rule.tauxFormationEtConges),
    ceilingCents: cents(rule.plafond),
    creditBeforeCeilingCents: cents(rule.creditAvantPlafond),
    creditCents: cents(rule.credit),
  }
}

const RESEARCH_SIZES: Record<ResearchCompanySize, () => Cgi_244_quater_b.TailleEntreprise> = {
  small: () => Cgi_244_quater_b.TailleEntreprise.PetiteEntreprise(UNIT),
  medium: () => Cgi_244_quater_b.TailleEntreprise.MoyenneEntreprise(UNIT),
  other: () => Cgi_244_quater_b.TailleEntreprise.AutreEntreprise(UNIT),
}

/** A Catala rate in basis points, rounded down (0.12 gives 1 200). */
const basisPoints = (d: Decimal): number => Number((d.num * BigInt(10_000)) / d.den)

/** The manual kinds that are categories of the research and innovation credit (CGI art. 244 quater B, II and III). */
export const RESEARCH_KINDS = ['research-depreciation', 'research-staff', 'research-entrusted', 'research-grants', 'innovation'] as const satisfies readonly ManualKind[]

/**
 * The research and innovation credit of the expenses typed (`Cgi_244_quater_b.creditImpotRecherche`,
 * CGI art. 244 quater B, I to III bis). The size of the company in the sense
 * of annex I of regulation (EU) No 651/2014 is the user's answer (facts.ts):
 * the regulation adds up partner and linked enterprises Kledg does not hold.
 * Unanswered, innovation expenses typed mean the company claims it is a
 * small or medium company ('medium': the two sizes differ only for the
 * innovation expenses in Corsica, which Kledg does not take), else 'other'
 * (no innovation credit), and a check asks for the answer. Null when no
 * expense is typed, or when @kledg/law holds no text for the closing.
 */
function researchCreditOf(lines: readonly ManualLine[], closing: string, answered: ResearchCompanySize | null): ResearchCredit | null {
  if (!lines.some((l) => (RESEARCH_KINDS as readonly string[]).includes(l.kind))) return null
  const innovationCents = sumOf(lines, 'innovation')
  const size: ResearchCompanySize = answered ?? (innovationCents > 0 ? 'medium' : 'other')
  const sme = size !== 'other'
  if (textInForce(Cgi_244_quater_b, closing) === null) return null
  const none = money(0)
  const rule = Cgi_244_quater_b.creditImpotRecherche({
    dateAppreciationIn: date(closing),
    tailleIn: RESEARCH_SIZES[size](),
    amortissementsIn: money(sumOf(lines, 'research-depreciation')),
    depensesDePersonnelIn: money(sumOf(lines, 'research-staff')),
    depensesJeunesDocteursIn: none,
    remunerationsInventeursIn: none,
    operationsConfieesNonLieesIn: money(sumOf(lines, 'research-entrusted')),
    operationsConfieesLieesIn: none,
    fraisDeBrevetsIn: none,
    veilleTechnologiqueIn: none,
    salairesNormalisationIn: none,
    joursNormalisationIn: integer(0),
    depensesCollectionsIn: none,
    depensesInnovationIn: money(innovationCents),
    subventionsRechercheIn: money(sumOf(lines, 'research-grants')),
    subventionsInnovationIn: none,
    subventionsRembourseesIn: none,
    honorairesProportionnelsIn: none,
    honorairesAutresIn: none,
    rechercheOutreMerIn: none,
    innovationOutreMerIn: none,
    innovationCorseIn: none,
  })
  return {
    sme,
    size,
    sizeFrom: answered ? 'answer' : 'assumed',
    researchBaseCents: cents(rule.baseRecherche),
    innovationBaseCents: cents(rule.baseInnovation),
    researchCreditCents: cents(rule.creditRecherche),
    innovationCreditCents: cents(rule.creditInnovation),
    creditCents: cents(rule.credit),
    detailedStatement: rule.etatDetaille,
    doctorsStatement: rule.etatDocteurs,
  }
}

/**
 * The patronage line of the 2069-RCI-SD of the millésime the return is filed
 * with (`form2069RciLines` of form-2069-rci.ts, whole euros): its line, cadre and
 * category, the total of the form and whether annexe III is due. The other
 * credits are typed as free lines, without their line of the form: Kledg
 * does not place them.
 */
export interface Form2069RciPatronage {
  /** The millésime of the return (`requestedMillesime`, liasseMillesimeOf), else the nearest one held (lib/forms/millesime.ts). */
  millesime: number
  requestedMillesime: number
  line: { line: string; amount: number; frame: 1 | 2; category: string } | null
  total: number
  annexRequired: boolean
  sources: Array<{ label: string; url: string }>
}

function form2069RciPatronage(closing: string, giftsCents: number, turnoverCents: number): Form2069RciPatronage | null {
  // The form of the return's millésime, else the nearest one held: the 2069-RCI-SD of a year comes out in its spring
  const law = form2069RciLines(liasseMillesimeOf(closing), { closingDate: closing, donationsCents: giftsCents, turnoverCents })
  if (!law) return null
  const line = law.lines.find((l) => l.line === 'Mecenat') ?? null
  return {
    millesime: law.millesime,
    requestedMillesime: law.requestedMillesime,
    line: line ? { line: line.line, amount: line.amount, frame: line.frame, category: line.category } : null,
    total: law.total,
    annexRequired: law.annexRequired,
    sources: law.sources,
  }
}

const sumOf = (lines: readonly ManualLine[], kind: ManualKind) => lines.filter((l) => l.kind === kind).reduce((s, l) => s + Math.max(l.amountCents, 0), 0)

/**
 * Manual lines of the user as adjustments of the worksheet, the credits
 * d'impôt apart, and the amounts the deficit rules take. Without a context
 * (closing day), the lines that need a dated rule are left out.
 */
export function manualAdjustments(lines: readonly ManualLine[], context?: ManualContext): ManualResult {
  const adjustments: Adjustment[] = []
  const credits: CreditLine[] = []
  for (const line of lines) {
    if (line.kind === 'credit') {
      credits.push({ id: line.id, label: line.label, amountCents: line.amountCents })
      continue
    }
    if (line.kind === 'sumptuary') {
      // Sumptuary expenses and other charges of CGI art. 39, 4: added back (`liasseAdjustmentLine` sumptuaryExpenses: 330 / WF), and their global amount approved by the associés (art. 223 quater); dated, so left out without a context
      if (!context) continue
      adjustments.push({
        id: `manual-${line.id}`,
        kind: 'reintegration',
        origin: 'manual',
        label: line.label,
        amountCents: line.amountCents,
        form: liasseLinesOf(context.closing, 'sumptuaryExpenses').form,
        source: 'cgi39',
        sumptuary: true,
        hint: 'Dépense somptuaire ou charge de l’article 39, 4 du CGI : non déductible, et son montant est soumis à l’approbation des associés avec les comptes (CGI, art. 223 quater).',
      })
      continue
    }
    if (line.kind !== 'reintegration' && line.kind !== 'deduction') continue
    // The « divers » lines of the table of the closing's millésime (`liasseAdjustmentLine` otherAddBack / otherDeduction: 330 / WQ, 350 / XG); dated, so left out without a context
    if (!context) continue
    adjustments.push({
      id: `manual-${line.id}`,
      kind: line.kind,
      origin: 'manual',
      label: line.label,
      amountCents: line.amountCents,
      form: liasseLinesOf(context.closing, line.kind === 'reintegration' ? 'otherAddBack' : 'otherDeduction').form,
      source: null,
      hint: 'Ligne ajoutée à la main. Portez-la sur la ligne du formulaire qui lui correspond ; à défaut, sur les lignes « divers ».',
    })
  }

  const has = (kind: ManualKind) => lines.some((l) => l.kind === kind)
  let participation: ManualResult['participation'] = null
  let longTermGainTaxCents = 0
  if (context && (has('participation-gain') || has('participation-loss'))) {
    const grossGainsCents = sumOf(lines, 'participation-gain')
    const lossesCents = sumOf(lines, 'participation-loss')
    const netCents = grossGainsCents - lossesCents
    if (grossGainsCents < 0) throw new RangeError(`grossGainsCents must be zero or more, got ${grossGainsCents}`)
    const held = textInForce(Cgi_219, context.closing) !== null
    const asOf = date(context.closing)
    const nature = Cgi_219.NatureGain.TitresDeParticipation(UNIT)
    const rule = held ? Cgi_219.impositionPlusValueLongTerme({ dateAppreciationIn: asOf, natureIn: nature, montantNetIn: money(netCents), plusValuesBrutesIn: money(grossGainsCents) }) : null
    const costShareCents = rule ? cents(rule.quotePartFraisEtCharges) : 0
    participation = { grossGainsCents, lossesCents, netCents, costShareCents }
    if (rule && rule.regimeLongTerme) {
      // The separate tax on the net gain at its rate (0 % since 2007, art. 219, I, a quinquies, `Cgi_219.impositionPlusValueLongTerme`), left out of the next acomptes
      longTermGainTaxCents = Math.max(cents(rule.impotSepare), 0)
      // Rate of the net gain and share of costs of art. 219, I, a quinquies (0 % and 12 %), from `Cgi_219.tauxPlusValueLongTerme`
      const rateFr = formatBp(basisPoints(rule.taux))
      const shareFr = formatBp(basisPoints(Cgi_219.tauxPlusValueLongTerme({ dateAppreciationIn: asOf, natureIn: nature }).tauxQuotePart))
      // The lines of the net gain, the net loss and the share of costs (`liasseAdjustmentLine`, notices 2032-NOT-SD and 2033-NOT-SD)
      const gainLines = liasseLinesOf(context.closing, 'participationNetGain')
      const lossLines = liasseLinesOf(context.closing, 'participationNetLoss')
      const costShareLines = liasseLinesOf(context.closing, 'participationCostShare')
      if (netCents > 0) {
        adjustments.push({
          id: 'participation-net-gain',
          kind: 'deduction',
          origin: 'manual',
          label: `Plus-value nette à long terme sur titres de participation, imposée à ${rateFr}`,
          amountCents: netCents,
          form: gainLines.form,
          source: 'cgi219LongTerm',
          hint: `Titres de participation détenus depuis deux ans au moins (CGI, art. 219, I, a quinquies) : la plus-value nette à long terme est imposée à ${rateFr}, donc retirée du résultat imposé au taux normal. Hors titres de sociétés à prépondérance immobilière et de sociétés d’un État non coopératif. À reporter aussi sur le tableau des plus-values (2059-A ou 2033-C).`,
        })
      } else if (netCents < 0) {
        adjustments.push({
          id: 'participation-net-loss',
          kind: 'reintegration',
          origin: 'manual',
          label: 'Moins-value nette à long terme sur titres de participation, non déductible',
          amountCents: -netCents,
          form: lossLines.form,
          source: 'cgi219LongTerm',
          hint: `La moins-value nette à long terme relevant du taux de ${rateFr} ne se déduit pas du résultat et ne se reporte pas (CGI, art. 219, I, a quinquies).`,
        })
      }
      if (costShareCents > 0) {
        adjustments.push({
          id: 'participation-cost-share',
          kind: 'reintegration',
          origin: 'manual',
          label: `Quote-part de frais et charges de ${shareFr} des plus-values brutes sur titres de participation`,
          amountCents: costShareCents,
          form: costShareLines.form,
          memo: { ...costShareLines.memo, amountCents: costShareCents, label: `Quote-part de ${shareFr} des plus-values à taux zéro` },
          source: 'cgi219LongTerm',
          hint: `${shareFr} du montant brut des plus-values de cession de l’exercice, imposés au taux normal, même quand le résultat net des cessions est une moins-value (CGI, art. 219, I, a quinquies).`,
        })
      }
    }
  }

  let patronage: ManualResult['patronage'] = null
  if (context && has('patronage')) {
    const giftsCents = sumOf(lines, 'patronage')
    if (textInForce(Cgi_238_bis, context.closing) !== null) {
      const turnoverCents = Math.max(context.turnoverCents, 0)
      if (giftsCents < 0) throw new RangeError(`giftsCents must not be negative, got ${giftsCents}`)
      const rule = Cgi_238_bis.reductionMecenat({ dateAppreciationIn: date(context.closing), versementsIn: money(giftsCents), versementsAideAuxPersonnesIn: money(0), chiffreAffairesIn: money(turnoverCents) })
      patronage = { giftsCents, ceilingCents: cents(rule.plafond), reductionCents: cents(rule.reduction), carriedForwardGiftsCents: cents(rule.excedentReportable), declarationRequired: rule.declarationRequise, form: form2069RciPatronage(context.closing, giftsCents, turnoverCents) }
      if (giftsCents > 0) {
        adjustments.push({
          id: 'patronage-gifts',
          kind: 'reintegration',
          origin: 'manual',
          label: 'Dons ouvrant droit à la réduction d’impôt mécénat',
          amountCents: giftsCents,
          // No line names the gifts: the « divers à réintégrer » line (`liasseAdjustmentLine` otherAddBack; notices 2032-NOT-SD and 2033-NOT-SD)
          form: liasseLinesOf(context.closing, 'otherAddBack').form,
          source: 'cgi238bis',
          hint: 'Les dons qui ouvrent droit à la réduction d’impôt ne sont pas déductibles du résultat (CGI, art. 238 bis) : ils sont réintégrés, et la réduction vient en moins de l’impôt.',
        })
        credits.push({ id: 'patronage-reduction', label: 'Réduction d’impôt mécénat (CGI, art. 238 bis)', amountCents: patronage.reductionCents, nonRefundable: true })
      }
    }
  }

  // Research and innovation credit (CGI art. 244 quater B): a refundable credit, set off against the IS of the year by compute.ts (researchCreditImputation)
  const research = context ? researchCreditOf(lines, context.closing, context.researchSize ?? null) : null
  if (research && research.creditCents > 0) credits.push({ id: 'research-credit', label: 'Crédit d’impôt recherche et innovation (CGI, art. 244 quater B)', amountCents: research.creditCents, research: { sme: research.sme } })

  // Family credit (CGI art. 244 quater F): refundable, computed from the expenses and grants typed by base (`Cgi_244_quater_f.creditImpotFamille`)
  const family = context ? familyCreditOf(lines, context.closing) : null
  const familyCreditCents = family?.creditCents ?? 0
  if (familyCreditCents > 0) credits.push({ id: 'family-credit', label: 'Crédit d’impôt famille (CGI, art. 244 quater F)', amountCents: familyCreditCents })

  // Waivers of art. 39, 1, 9°: counted when the text of art. 209, I in force at the closing raises its limit by them (Cgi_209.parametresImputationDeficits).
  let article39Waivers: ManualResult['article39Waivers'] = null
  if (has('debt-waiver-39-1-9')) {
    const waiverCents = sumOf(lines, 'debt-waiver-39-1-9')
    const counted = context !== undefined && context !== null && textInForce(Cgi_209, context.closing) !== null && Cgi_209.parametresImputationDeficits({ dateAppreciationIn: date(context.closing) }).majorationAbandonsArticle39
    article39Waivers = { cents: waiverCents, counted }
  }

  return {
    adjustments,
    credits,
    debtWaiversCents: sumOf(lines, 'debt-waiver') + (article39Waivers?.counted ? article39Waivers.cents : 0),
    article39Waivers,
    carryBackDistributedCents: sumOf(lines, 'carry-back-distributed'),
    carryBackExcludedCents: sumOf(lines, 'carry-back-excluded'),
    carryBackDistributedReducedCents: has('carry-back-distributed-reduced') ? sumOf(lines, 'carry-back-distributed-reduced') : null,
    carryBackExcludedReducedCents: has('carry-back-excluded-reduced') ? sumOf(lines, 'carry-back-excluded-reduced') : null,
    rentalIncomeCents: has('rental-income') ? sumOf(lines, 'rental-income') : null,
    rentalContributionPaidCents: has('rental-contribution-paid') ? sumOf(lines, 'rental-contribution-paid') : null,
    socialContributionForeignCreditsCents: sumOf(lines, 'social-contribution-foreign-credit'),
    longTermGainTaxCents,
    acompteCredits: ACOMPTE_CREDIT_LINES.map((line) => ({ line, cents: sumOf(lines, `acompte-${line.toLowerCase()}` as ManualKind) })).filter((credit) => credit.cents > 0),
    transferredDeficitsCents: sumOf(lines, 'transferred-deficits'),
    carryBackRequestedCents: has('carry-back') ? sumOf(lines, 'carry-back') : null,
    participation,
    patronage,
    research,
    familyCreditCents,
    family,
    familyCreditTypedCents: sumOf(lines, 'family-credit'),
    exceptionalAdvancePaidCents: has('exceptional-advance-paid') ? sumOf(lines, 'exceptional-advance-paid') : null,
  }
}
