/**
 * Checks shown with the impôt sur les sociétés worksheet: what makes the
 * figures incomplete (blocking) and what deserves a look (warning). Pure:
 * the loader gathers the counts and balances.
 *
 * Blocking, the tax result would be wrong:
 * - draft entries of the fiscal year: only validated entries make the
 *   result (validation makes an entry definitive, PCG art. 1031-3);
 * - bank lines of the year not reconciled: their entries, charges or
 *   products, are probably missing.
 * Warnings and information:
 * - the year is not over: the figures are those of the entries so far;
 * - a reduced rate question is not answered (CGI art. 219, I, b);
 * - the deficits carried forward are not known (CGI art. 209, I);
 * - dividends (761) Kledg did not attribute to a subsidiary held for 5 %;
 * - accounts whose deductibility Kledg cannot judge (réceptions 6257,
 *   foreign taxes 6954, intégration fiscale 698);
 * - the acomptes recorded differ from the payments booked on 444;
 * - the taxe sur les actifs non professionnels may be due (CGI art. 235
 *   ter C): assets of 5 M€ or more and passive income above half the
 *   products, read in the books; the control by a natural person is for
 *   the user to confirm (non-professional-assets.ts);
 * - fonds commerciaux amortised and deductible only if not acquired from a
 *   related business (CGI art. 39, 1, 2°), or amortised on 2807 without an
 *   asset of the register;
 * - an SCS: only the commanditaires' share is at IS by law (CGI art. 206,
 *   4), the commandités' share is at IR (art. 8) unless the SCS opted;
 * - the acomptes paid already reach the IS of the exercice in progress:
 *   the company may stop paying (CGI art. 1668, 4 bis);
 * - a carry-back asked without a deficit, above its ceiling, without the
 *   previous return, or whose créance differs from account 699 (CGI art.
 *   220 quinquies);
 * - a mécénat reduction the IS cannot absorb, gifts above the ceiling or
 *   above 10 000 € (CGI art. 238 bis);
 * - vehicles in the books (2182) and none in the register of vehicles:
 *   the annual taxes (CIBS art. L. 421-94 and following) and the
 *   depreciation cap (CGI art. 39, 4) are computed from the register;
 * - vehicles of the register whose depreciation cap Kledg cannot compute
 *   (leased, not linked to an asset, emissions unknown);
 * - interest paid to partners (6615) while the inputs of the limit of CGI
 *   art. 39, 1, 3° are not typed;
 * - debt waivers of art. 39, 1, 9° typed for an exercice whose text of art.
 *   209, I does not count them;
 * - credits typed for the relevés d'acompte that the acomptes cannot absorb;
 * - a chiffre d'affaires of 250 M€ or more: floor of the last acompte;
 * - the contribution exceptionnelle of large companies (loi n° 2025-127,
 *   art. 48), computed when the exercice is one it concerns, with its
 *   advance payment and balance;
 * - the research and innovation credit computed from the expenses typed:
 *   the part set off, the claim, its use and its refund (CGI art. 244
 *   quater B, 199 ter B);
 * - a dissolution recorded during the exercice (Company.liquidationStartedOn):
 *   the IS established as on a cessation and the return within sixty days
 *   (CGI art. 201 and 221, 2; `cessationTaxation`, `Cgi_201.delaisDeCessation`);
 * - a change of the turnover, or of the headcount and the gross fixed
 *   assets, beyond the bounds of CGI art. 221, 5, b against the exercice
 *   before (`Cgi_221.changementDActiviteReelle`): a change of real activity if it comes from
 *   an activity added or given up;
 * - gains of a merger or a contribution typed on the 2059-B-SD, or deficits
 *   transferred on a merger: the statement of the gains in deferral and the
 *   register of CGI art. 54 septies, with the fine of art. 1763 for a
 *   missing one (`Cgi_54_septies.etatDeSuivi` and `registre`, `Cgi_1763.amendeDocument`).
 */

import type * as F2033_2033_d from '@kledg/law/F2033_2033_d'
import type * as F2050_2058_b from '@kledg/law/F2050_2058_b'
import * as Cgi_1763 from '@kledg/law/Cgi_1763'
import * as Cgi_201 from '@kledg/law/Cgi_201'
import * as Pcg_1221_69 from '@kledg/law/Pcg_1221_69'
import * as Cgi_220_quinquies from '@kledg/law/Cgi_220_quinquies'
import * as Cgi_221 from '@kledg/law/Cgi_221'
import * as Cgi_238_bis from '@kledg/law/Cgi_238_bis'
import * as Cgi_39 from '@kledg/law/Cgi_39'
import * as Cgi_54_septies from '@kledg/law/Cgi_54_septies'
import { cents, date, decimal, decimalOf, integer, isoDate, money, percentOf, textInForce, UNIT } from '@kledg/law/valeurs'
import { formatCentsFr } from '@/lib/utils/money'
import { formatBp, formatEuros, formatFraction, formatLawDay, formatPercent } from '@/lib/utils/law-format'
import { FOREIGN_TAX_ACCOUNT, longDayFr, type Form2069RciPatronage } from './adjustments'
import type { ForeignExpensesResult } from './foreign-expenses'
import { internationalChecks, type InternationalCheckId, type InternationalContext, type InternationalFacts } from './international'
import type { ExceptionalContributionResult, ResearchCreditUse } from './compute'
import type { ResearchCredit } from './adjustments'
import type { ExceptionalContributionSchedule } from './acomptes'
import { liasseLinesOf } from './liasse-lines'
import type { InterestLimits } from './partner-interest'
import { formHeading } from '@/lib/forms/millesime'
import { carryBackCap, corporateTaxRates, deficitWholeImputationCents, largeCompanyTurnoverCents, parentQuotePartRate, parentSubsidiaryThresholdBp } from './rules'
import { nonProfessionalAssetsFigures, passiveSharePercent, type NonProfessionalAssetsTaxResult, type NonProfessionalAssetsTest, NON_PROFESSIONAL_ASSETS_ACCOUNT } from './non-professional-assets'

/**
 * The lines of the last return that carry the deficits left at the closing:
 * 2033-D-SD, cadre II, line 870 (régime simplifié) and 2058-B-SD, cadre I,
 * line YK (régime normal), as `deficitsReportables` and `suiviDesDeficits` of their modules
 * name them (notices 2033-NOT-SD and 2032-NOT-SD).
 */
type LineOf<K> = K extends `ligne${infer L}` ? L : never
const DEFICITS_CARRIED_2033D = '870' satisfies LineOf<keyof F2033_2033_d.DeficitsReportables>
const DEFICITS_CARRIED_2058B = 'YK' satisfies Uppercase<LineOf<keyof F2050_2058_b.SuiviDesDeficits>>

/** The lines of the 2033-B-SD and 2058-A-SD where an excess of depreciation is added back (`liasseAdjustmentLine`), "318" and "WE" in 2026. */
function excessDepreciationLinesFr(closingDate: string): string {
  const lines = liasseLinesOf(closingDate, 'excessDepreciation').form
  return ` (2033-B ligne ${lines.simplified}, 2058-A ligne ${lines.normal})`
}

/** The acquisition window of the deductible fonds (CGI art. 39, 1, 2°): "entre le 1 janvier 2022 et le 31 décembre 2029". */
const goodwillWindowFr = (window: { start: string; end: string } | null) => (window === null ? 'quand le texte en admet la déduction' : `entre le ${longDayFr(window.start)} et le ${longDayFr(window.end)}`)

export type CheckSeverity = 'blocking' | 'warning' | 'info' | 'ok'

export interface CorporateTaxCheck {
  id: 'drafts' | 'bank' | 'in-progress' | 'reduced-rate' | 'deficits' | 'dividends' | 'group' | 'receptions' | 'foreign-tax' | 'tax-group' | 'acomptes' | 'non-professional-assets' | 'goodwill' | 'provisions' | 'scs-share' | 'acomptes-cover' | 'carry-back' | 'patronage' | 'vehicle-taxes' | 'vehicle-depreciation' | 'partner-interest' | 'interest-limits' | 'related-interest' | 'related-lenders' | 'related-interest-rate' | 'last-acompte' | 'debt-waivers-39' | 'acompte-credits' | 'form-millesimes' | 'exceptional-contribution' | 'research-credit' | 'family-credit' | 'foreign-expenses' | 'cessation' | 'activity-change' | 'deferred-gains' | InternationalCheckId
  severity: CheckSeverity
  title: string
  detail: string
  /** Page of the company that fixes it, relative to the company. */
  link?: { label: string; page: string }
  items?: string[]
}

export interface CheckInput {
  /** Closing day of the exercice: the day the legal figures of the messages are read on. */
  closingDate: string
  drafts: { count: number; numbers: string[] }
  unreconciled: { count: number; totalCents: number }
  yearInProgress: boolean
  unanswered: string[]
  deficitsKnown: boolean
  /** Dividends of 761 not deducted under the parent-subsidiary regime. */
  otherDividendsCents: number
  /** Subsidiaries the user cannot read (their stake and dividends are not known). */
  unreachableSubsidiaries: number
  receptionsCents: number
  foreignTaxCents: number
  taxGroupCents: number
  acomptes: { recordedCents: number; bookedCents: number }
  /** Conditions of the taxe sur les actifs non professionnels read in the books (CGI art. 235 ter C). */
  nonProfessionalAssets?: NonProfessionalAssetsTest
  /** The tax of CGI art. 235 ter C on the facts typed (`nonProfessionalAssetsTax`); null when the exercice is not one it concerns. */
  nonProfessionalAssetsTax?: NonProfessionalAssetsTaxResult | null
  /** Fonds commerciaux: those whose amortisation is deductible, and amortisation booked on 2807 without a fonds in the register. */
  /** The fonds amortised, and the acquisition window of the text in force at the closing (`goodwillWindow`). */
  goodwill?: { deductibleLabels: string[]; unmatchedBookedCents: number; window: { start: string; end: string } | null }
  /** What Kledg could not know of the deductibility of the provisions (lib/provisions/tax.ts). */
  provisionNotices?: string[]
  /** The company is a société en commandite simple. */
  scs?: boolean
  /** The exercice is in progress and the acomptes paid reach its IS (CGI art. 1668, 4 bis). */
  acomptesCoverTax?: boolean
  /** The carry-back option typed by the user, with the deficit of the year and the créance booked on 699. */
  carryBack?: { requestedCents: number; previousKnown: boolean; ceilingCents: number; carriedBackCents: number; receivableCents: number; bookedCents: number; deficitCents: number } | null
  /** Part of a non-refundable reduction the IS could not absorb. */
  creditsLostCents?: number
  patronage?: { giftsCents: number; ceilingCents: number; reductionCents: number; carriedForwardGiftsCents: number; declarationRequired: boolean; form?: Form2069RciPatronage | null } | null
  /** Vehicles in the books (2182, net debit), taxes on vehicles booked (63514), and what the register holds: its vehicles, those leased, those the depreciation cap could not be computed for. */
  vehicles?: { assetsCents: number; taxBookedCents: number; registered?: number; leased?: string[]; notComputed?: Array<{ registration: string; reason: 'no-asset' | 'no-emissions' }> }
  /** Interest on partners' current accounts booked (6615). */
  partnerInterestCents?: number
  /** The limit of art. 39, 1, 3° was computed (the average sums and the rate are typed). */
  partnerInterestComputed?: boolean
  /** Art. 212, I and 212 bis (Cgi_212.interetsDUnPret, Cgi_212.interetsDesPrets, Cgi_212_bis.chargesFinancieresNettes of @kledg/law); null when the law holds no version. */
  interestLimits?: InterestLimits | null
  /** The limit rate of art. 39, 1, 3° of the exercice is known (the law's or typed). */
  partnerLimitRateKnown?: boolean
  /** Debt waivers of art. 39, 1, 9° typed, and whether the text of art. 209, I at the closing counts them. */
  article39Waivers?: { cents: number; counted: boolean } | null
  /** Credits typed for the relevés d'acompte that no acompte could absorb. */
  acompteCreditsLeftCents?: number
  /** 95 or 98 when the chiffre d'affaires reaches 250 M€ (CGI art. 1668, 1, a and b). */
  largeCompanyFloorPercent?: 95 | 98 | null
  /** The forms filled on another millésime than the one of their year, each with its warning (`millesimeWarning`, lib/forms/millesime.ts). */
  otherMillesimes?: string[]
  /** The contribution exceptionnelle, when the exercice is one it concerns, and its payment. */
  exceptional?: { result: ExceptionalContributionResult; schedule: ExceptionalContributionSchedule | null; /** Advance payment typed (2572-SD V-A07); null or absent: not recorded. */ advancePaidCents?: number | null } | null
  /** The research and innovation credit computed from the expenses typed, and its use. */
  research?: { credit: ResearchCredit; use: ResearchCreditUse | null } | null
  /**
   * The cessation or dissolution falling in the exercice (lib/deadlines/engine.ts corporateTaxCessation, from @kledg/law
   * Cgi_201.delaisDeCessation and Cgi_221.impositionImmediate): its kind and day, the day the return is due and the notice, and whether the
   * exercice closes on that day as it must.
   */
  cessation?: { ceasedOn: string; kind: 'dissolution' | 'business-sale' | 'other-sale' | 'closure'; returnBy: string; noticeBy: string | null; estimated: boolean; returnDays: number; closesExercice: boolean } | null
  /** Turnover, headcount and gross fixed assets of the exercice and of the one before; `headcountKnown` false: the headcounts are not held (counted as 0). */
  activity?: { before: ActivityFigures; after: ActivityFigures; headcountKnown: boolean; /** The user's answer (facts.ts): an activity added, given up or transferred during the exercice, or none; null: not answered. */ operation?: 'none' | 'added' | 'given-up' | null } | null
  /** A family credit typed as an amount before Kledg computed it: not counted. */
  familyCreditTypedCents?: number
  /** Expenses paid abroad typed (foreign-expenses.ts): their deductibility under CGI art. 238 A and the relevé of art. 54 quater. */
  foreignExpenses?: ForeignExpensesResult | null
  /** Gains of mergers or contributions typed on the 2059-B-SD (cadre B), deficits transferred on a merger, and the day the return is due (the statement is filed with it). */
  deferredGains?: { contributionGainsCents: number; transferredDeficits: boolean; returnDueOn: string } | null
  /** The international facts typed for the exercice and the figures they are read on (international.ts). */
  international?: { facts: InternationalFacts; context: InternationalContext } | null
}

/** "9,27 %": a percent of @kledg/law in French. */
const percentFr = (n: number) => `${String(Math.round(n * 100) / 100).replace('.', ',')}\u00a0%`

/** The contribution exceptionnelle of large companies (loi n° 2025-127, art. 48). */
function exceptionalCheck(input: NonNullable<CheckInput['exceptional']>): CorporateTaxCheck | null {
  const { result, schedule } = input
  const items = [`Chiffre d’affaires ramené à douze mois\u00a0: ${euros(result.turnoverCents)} pour l’exercice, ${euros(result.previousTurnoverCents)} pour l’exercice précédent.`]
  if (!result.previousKnown) items.push('Le chiffre d’affaires ou l’impôt de l’exercice précédent n’est pas connu de Kledg (déclaration non enregistrée)\u00a0: ils sont comptés pour zéro.')
  if (!result.liable) {
    // Below the threshold and the exercice before known: nothing to show
    if (result.previousKnown) return null
    return {
      id: 'exceptional-contribution',
      severity: 'info',
      title: 'Contribution exceptionnelle des grandes entreprises',
      detail: 'L’exercice est l’un de ceux que vise la contribution exceptionnelle sur les bénéfices des grandes entreprises (loi n° 2025-127 du 14 février 2025, art. 48). Le chiffre d’affaires connu n’atteint pas son seuil\u00a0: vérifiez celui de l’exercice précédent.',
      items,
    }
  }
  items.push(`Assiette\u00a0: ${euros(result.baseCents)}, moyenne de l’impôt sur les sociétés de l’exercice et de l’exercice précédent. Taux\u00a0: ${percentFr(result.ratePercent)}.`)
  if (schedule) {
    // The figures of loi n° 2025-127, art. 48, VIII (Loi_2025_127_48.versementAnticipe) and of CGI art. 1731 (Cgi_1731.majoration)
    const { advancePercent, shortfallPercent, shortfallThresholdCents, surchargePercent } = schedule.figures
    items.push(`Versement anticipé dû\u00a0: ${euros(schedule.advancePaymentCents)}, ${percentFr(advancePercent)} ${schedule.estimateFrom === 'typed' ? `de l’estimation saisie (${euros(schedule.estimatedCents)})` : 'de la contribution calculée par Kledg, faute d’estimation saisie'}, avec le dernier acompte d’impôt sur les sociétés de l’exercice.`)
    if (schedule.releve2571) items.push(`Relevé d’acompte 2571-SD du dernier acompte de l’exercice${schedule.releve2571.millesime !== schedule.releve2571.requestedMillesime ? ` (millésime ${schedule.releve2571.millesime}, le plus proche connu de Kledg)` : ''}\u00a0: ligne B07 ${euros(schedule.releve2571.b07Cents)}, ligne B08 ${euros(schedule.releve2571.b08Cents)} (case 35 de la page 1), ligne B09 ${schedule.releve2571.b09Cents === null ? 'vide (chiffre d’affaires des entreprises de transport maritime soumises à la taxe au tonnage)' : euros(schedule.releve2571.b09Cents)}.`)
    if (schedule.paidFrom === 'due') {
      items.push(`Versement anticipé non saisi\u00a0: le relevé de solde ne le déduit pas. Saisissez-le dans les lignes ajoutées à la main (versement anticipé de la contribution exceptionnelle). S’il est versé tel quel, le solde sera de ${euros(schedule.balanceCents)} au plus tard le ${formatLawDay(schedule.balanceDue)} (cadre V du 2572-SD).`)
    } else {
      items.push(`Versement anticipé saisi\u00a0: ${euros(schedule.paidCents)}, déduit sur le relevé de solde (ligne V-A07). ${schedule.refundCents > 0 ? `Excédent de ${euros(schedule.refundCents)} remboursé au plus tard le ${formatLawDay(schedule.refundBy)}.` : `Solde de ${euros(schedule.balanceCents)} au plus tard le ${formatLawDay(schedule.balanceDue)}.`}`)
    }
    if (schedule.shortfallCents > 0) items.push(`Versement anticipé inférieur de ${euros(schedule.shortfallCents)} à ${percentFr(advancePercent)} de la contribution due${schedule.lateInterestAndSurcharge ? `\u00a0: l’écart dépasse ${percentFr(shortfallPercent)} et ${euros(shortfallThresholdCents)}, l’intérêt de retard et la majoration${surchargePercent === null ? '' : ` de ${percentFr(surchargePercent)}`} s’appliquent (CGI, art. 1727 et 1731)` : ', sans intérêt de retard ni majoration'}.`)
  }
  return {
    id: 'exceptional-contribution',
    severity: 'warning',
    title: `Contribution exceptionnelle de ${euros(result.contributionCents)}`,
    detail: `La société est redevable de la contribution exceptionnelle sur les bénéfices des grandes entreprises${result.secondExercice ? ' pour le second exercice qu’elle vise' : ''} (loi n° 2025-127 du 14 février 2025, art. 48). Elle n’est pas déductible du résultat et aucun crédit d’impôt ne s’y impute. Kledg prend le chiffre d’affaires des comptes 70\u00a0: la loi retient celui réalisé en France, et pour une société mère d’un groupe intégré la somme des chiffres d’affaires du groupe.`,
    items,
  }
}

/** The research and innovation credit (CGI art. 244 quater B) and its claim (art. 199 ter B). */
function researchCheck(input: NonNullable<CheckInput['research']>): CorporateTaxCheck {
  const { credit, use } = input
  const items = [`Crédit d’impôt recherche\u00a0: ${euros(credit.researchCreditCents)} sur une base de ${euros(credit.researchBaseCents)}.`]
  const sizeLabel = credit.size === 'small' ? 'micro ou petite entreprise' : credit.size === 'medium' ? 'moyenne entreprise' : 'grande entreprise'
  if (credit.innovationCreditCents > 0 || credit.sme) items.push(`Crédit d’impôt innovation\u00a0: ${euros(credit.innovationCreditCents)} sur une base de ${euros(credit.innovationBaseCents)}, réservé aux petites et moyennes entreprises au sens du droit de l’Union.`)
  items.push(credit.sizeFrom === 'answer'
    ? `Taille au sens du droit de l’Union (règlement n° 651/2014, annexe I)\u00a0: ${sizeLabel}, selon votre réponse.`
    : `Taille au sens du droit de l’Union (règlement n° 651/2014, annexe I) non indiquée\u00a0: Kledg retient ${sizeLabel}${credit.sme ? ' parce que des dépenses d’innovation sont saisies' : ''}. Indiquez-la dans les informations de l’exercice, en comptant les entreprises partenaires et liées.`)
  if (use) {
    items.push(`Imputé sur l’impôt de l’exercice\u00a0: ${euros(use.imputedCents)}.`)
    if (use.claimCents > 0) {
      const window = use.firstClosing && use.lastClosing ? ` Elle paie l’impôt des exercices clos du ${formatLawDay(use.firstClosing)} au ${formatLawDay(use.lastClosing)}` : ''
      const refund = use.refundableNow
        ? ` et se rembourse dès maintenant (${use.ground === 'new-company' ? 'entreprise nouvelle' : 'petite ou moyenne entreprise'}, CGI, art. 199 ter B, II), sur demande avec le relevé de solde`
        : `${use.term ? `, et se rembourse après le ${formatLawDay(use.term)}` : ''} si elle n’a pas servi\u00a0; les petites et moyennes entreprises, les entreprises nouvelles, les jeunes entreprises innovantes et celles en procédure collective en obtiennent le remboursement immédiat (CGI, art. 199 ter B, II)`
      items.push(`Créance sur l’État de ${euros(use.claimCents)}\u00a0: l’excédent qui ne s’impute pas.${window}${refund}. Kledg ne suit pas les créances des exercices antérieurs\u00a0: imputez-les à la main.`)
    }
  }
  if (credit.detailedStatement) items.push('Dépenses de recherche au-delà du seuil de l’état détaillé\u00a0: joignez l’état décrivant les travaux de recherche (CGI, art. 244 quater B, III bis).')
  else if (credit.doctorsStatement) items.push('Joignez l’état de la part des docteurs dans l’effectif de recherche (CGI, art. 244 quater B, III bis).')
  return {
    id: 'research-credit',
    severity: 'info',
    title: `Crédit d’impôt recherche et innovation de ${euros(credit.creditCents)}`,
    detail: 'Kledg calcule le crédit à partir des dépenses saisies par catégorie (CGI, art. 244 quater B)\u00a0: dotations aux amortissements, dépenses de personnel des chercheurs (avec les frais de fonctionnement forfaitaires), opérations confiées à des organismes agréés non liés, dépenses d’innovation, subventions reçues. Les autres catégories (jeunes docteurs, organismes liés, brevets, normalisation, honoraires de conseil, outre-mer) se saisissent comme une ligne de crédit d’impôt. Déclarez le crédit sur le formulaire 2069-A-SD et le relevé de solde (2572-SD, partie II-C).',
    items,
  }
}

const CESSATION_TITLES: Record<NonNullable<CheckInput['cessation']>['kind'], string> = {
  dissolution: 'Dissolution',
  'business-sale': 'Cession du fonds',
  'other-sale': 'Cession de l’entreprise',
  closure: 'Cessation de l’activité',
}

/**
 * A cessation or a dissolution during the exercice: the IS established at
 * once (CGI art. 201, 1 and 3; 221, 2), the return of the last exercice
 * within sixty days, the notice within forty-five days (dates from
 * @kledg/law, lib/deadlines/engine.ts corporateTaxCessation), the
 * exercice to close on that day, no carry-back (art. 220 quinquies, II).
 */
function cessationCheck(cessation: NonNullable<CheckInput['cessation']>): CorporateTaxCheck {
  const items = [`Déclaration du résultat du dernier exercice au plus tard le ${formatLawDay(cessation.returnBy)}, soit ${cessation.returnDays} jours après ${cessation.kind === 'business-sale' ? 'la publication de la cession' : cessation.kind === 'other-sale' ? 'la prise de possession par l’acquéreur' : cessation.kind === 'closure' ? 'la fermeture définitive' : 'la dissolution'}${cessation.estimated ? ' (compté depuis la cession, faute de date de publication sur la page Informations)' : ''}.`]
  if (cessation.noticeBy) items.push(`Avis de cessation à l’administration au plus tard le ${formatLawDay(cessation.noticeBy)}.`)
  else {
    // A dissolution followed by the closure of the business on the same day: the notice of art. 201, 1
    const closure = textInForce(Cgi_201, cessation.ceasedOn) === null ? null : Cgi_201.delaisDeCessation({ dateAppreciationIn: date(cessation.ceasedOn), evenementIn: Cgi_201.Evenement.CessationDEntreprise(date(cessation.ceasedOn)) })
    if (closure?.applicable) items.push(`Si l’entreprise cesse son activité à la même date\u00a0: avis de cessation à l’administration au plus tard le ${formatLawDay(isoDate(closure.dateLimiteAvis))}.`)
  }
  if (!cessation.closesExercice) items.push(`L’exercice doit être arrêté au ${formatLawDay(cessation.ceasedOn)}\u00a0: modifiez sa date de fin dans les exercices pour que Kledg calcule l’impôt et la liasse du dernier exercice.`)
  return {
    id: 'cessation',
    severity: cessation.closesExercice ? 'warning' : 'blocking',
    title: `${CESSATION_TITLES[cessation.kind]} le ${formatLawDay(cessation.ceasedOn)}\u00a0: imposition immédiate`,
    detail: cessation.kind === 'dissolution'
      ? 'La dissolution entraîne l’établissement immédiat de l’impôt sur les sociétés, comme en cas de cessation (CGI, art. 221, 2 et 201, 3)\u00a0: le bénéfice de l’exercice arrêté à la date de la dissolution, les bénéfices en sursis d’imposition et les plus-values latentes sont imposés. Le report en arrière des déficits est exclu pour cet exercice.'
      : 'La cession ou la cessation entraîne l’établissement immédiat de l’impôt sur le bénéfice du dernier exercice, arrêté à cette date, et sur les bénéfices en sursis d’imposition et les plus-values (CGI, art. 201, 1 et 3). Le report en arrière des déficits est exclu pour cet exercice (art. 220 quinquies, II).',
    items,
    ...(cessation.closesExercice ? {} : { link: { label: 'Voir les exercices', page: 'fiscal-years' } }),
  }
}

/** The figures of an exercice compared by CGI art. 221, 5, b. */
export interface ActivityFigures {
  turnoverCents: number
  /** Average headcount. */
  headcount: number
  /** Gross amount of the fixed assets. */
  grossFixedAssetsCents: number
}

/** A change of the activity figures beyond the bounds of CGI art. 221, 5, b against the exercice before. */
function activityCheck(input: NonNullable<CheckInput['activity']>, closingDate: string): CorporateTaxCheck | null {
  const operation = input.operation ?? null
  // Answered: no operation, nothing to examine; an operation, the test of that one only (CGI art. 221, 5, b)
  if (operation === 'none') return null
  if (textInForce(Cgi_221, closingDate) === null) return null
  const test = (op: Cgi_221.Operation) => Cgi_221.changementDActiviteReelle({
    dateAppreciationIn: date(closingDate),
    operationIn: op,
    chiffreAffairesAvantIn: money(input.before.turnoverCents, 'before.turnoverCents'),
    effectifAvantIn: decimal(input.before.headcount),
    actifImmobiliseBrutAvantIn: money(input.before.grossFixedAssetsCents, 'before.grossFixedAssetsCents'),
    chiffreAffairesApresIn: money(input.after.turnoverCents, 'after.turnoverCents'),
    effectifApresIn: decimal(input.after.headcount),
    actifImmobiliseBrutApresIn: money(input.after.grossFixedAssetsCents, 'after.grossFixedAssetsCents'),
  })
  const added = test(Cgi_221.Operation.AdjonctionDActivite(UNIT))
  const givenUp = test(Cgi_221.Operation.AbandonOuTransfertDActivite(UNIT))
  const change = operation === 'added' ? (added.changement ? added : null) : operation === 'given-up' ? (givenUp.changement ? givenUp : null) : added.changement ? added : givenUp.changement ? givenUp : null
  if (!change) return null
  const what = change.critereChiffreAffaires ? 'le chiffre d’affaires' : 'l’effectif moyen et l’actif immobilisé brut'
  const direction = change === added ? 'augmente' : 'diminue'
  const consequence = 'l’impôt est établi comme en cas de cessation et les déficits antérieurs ne sont plus reportables, sauf agrément (CGI, art. 221, 5, c)'
  return {
    id: 'activity-change',
    severity: 'warning',
    title: operation ? 'Changement de l’activité réelle' : 'Changement d’activité réelle à examiner',
    detail: operation
      ? `Une activité a été ${operation === 'added' ? 'ajoutée' : 'abandonnée ou transférée'} pendant l’exercice et, par rapport à l’exercice précédent, ${what} ${direction} au-delà de la limite de l’article 221, 5, b du CGI\u00a0: c’est un changement de l’activité réelle, ${consequence}.`
      : `Par rapport à l’exercice précédent, ${what} ${direction} au-delà de la limite de l’article 221, 5, b du CGI. Si cette variation vient de l’adjonction d’une activité ou de l’abandon ou du transfert d’une activité, c’est un changement de l’activité réelle\u00a0: ${consequence}. Si la variation tient à l’activité existante, il n’y a rien à faire. Indiquez-le dans les informations de l’exercice.`,
    items: [
      `Chiffre d’affaires\u00a0: ${euros(input.before.turnoverCents)} pour l’exercice précédent, ${euros(input.after.turnoverCents)} pour l’exercice.`,
      `Actif immobilisé brut\u00a0: ${euros(input.before.grossFixedAssetsCents)} puis ${euros(input.after.grossFixedAssetsCents)}.`,
      input.headcountKnown ? `Effectif moyen\u00a0: ${String(input.before.headcount).replace('.', ',')} puis ${String(input.after.headcount).replace('.', ',')}.` : 'Effectif moyen non connu de Kledg (paie tenue ailleurs)\u00a0: seul le chiffre d’affaires est comparé.',
    ],
  }
}

/** The statement of the gains in deferral and the register of CGI art. 54 septies, and the fine of art. 1763. */
function deferredGainsCheck(input: NonNullable<CheckInput['deferredGains']>, closingDate: string): CorporateTaxCheck | null {
  if (textInForce(Cgi_54_septies, closingDate) === null) return null
  const asOf = date(closingDate)
  const statementRequired = Cgi_54_septies.etatDeSuivi({ dateAppreciationIn: asOf, placeeSousUnRegimeDuIIn: true }).etatAJoindre
  const registerRequired = Cgi_54_septies.registre({ dateAppreciationIn: asOf, plusValuesReporteesIn: true, biensIn: Cgi_54_septies.BiensPortesAuRegistre.BiensALActif(UNIT) }).registreATenir
  if (!statementRequired && !registerRequired) return null
  const fineOf = (document: Cgi_1763.Document, omittedCents: number) => textInForce(Cgi_1763, input.returnDueOn) === null ? null : Cgi_1763.amendeDocument({
    dateAppreciationIn: date(input.returnDueOn),
    documentIn: document,
    sommesOmisesIn: money(omittedCents, 'omittedCents'),
    sommesReellementDeductiblesIn: false,
    premiereInfractionIn: false,
    reparationIn: Cgi_1763.Reparation.NonReparee(UNIT),
  })
  const fine = fineOf(Cgi_1763.Document.EtatDeSuivi(UNIT), input.contributionGainsCents)
  const register = fineOf(Cgi_1763.Document.Registre54Septies(UNIT), 0)
  const items = [
    ...(input.contributionGainsCents > 0 ? [`Plus-values de fusion ou d’apport saisies sur le 2059-B-SD (cadre B)\u00a0: ${euros(input.contributionGainsCents)}.`] : []),
    ...(input.transferredDeficits ? ['Déficits transférés saisis sur l’impôt de l’exercice (fusion ou opération assimilée).'] : []),
  ]
  if (fine?.documentVise) items.push(`Un état manquant, inexact ou incomplet est puni d’une amende de ${percentFr(percentOf(fine.taux))} des sommes omises${input.contributionGainsCents > 0 ? `, soit ${euros(cents(fine.amende))} sur les plus-values saisies` : ''} (CGI, art. 1763, I)${register?.documentVise ? ', et de même pour le registre' : ''}.`)
  return {
    id: 'deferred-gains',
    severity: 'warning',
    title: 'État de suivi des plus-values en sursis d’imposition',
    detail: 'Après une fusion, un apport partiel d’actif, une scission ou un apport de titres placé sous un régime de sursis ou de report (CGI, art. 210 A à 210 C, 38, 7 bis, 151 octies...), la société joint à chaque déclaration de résultat l’état de suivi des plus-values dont l’imposition est différée (CGI, art. 54 septies, I). Pour les plus-values sur les biens non amortissables reçus, elle tient en plus un registre, conservé jusqu’à la fin de la troisième année qui suit la sortie du dernier bien inscrit (II). Kledg ne prépare ni l’état ni le registre.',
    items,
  }
}

/**
 * The figures of the mécénat reduction (CGI art. 238 bis) on `asOf`, from
 * @kledg/law `Cgi_238_bis.reductionMecenat`: rate, the gifts above which the
 * second rate applies (null when there is no second rate), the fixed ceiling
 * (null when none) and its share of the turnover, and the gifts above which
 * a declaration is due (null when none is).
 */
function patronageFigures(asOf: string) {
  if (textInForce(Cgi_238_bis, asOf) === null) return null
  const none = money(0)
  const r = Cgi_238_bis.reductionMecenat({ dateAppreciationIn: date(asOf), versementsIn: none, versementsAideAuxPersonnesIn: none, chiffreAffairesIn: none })
  const ratePercent = percentOf(r.taux)
  const secondRatePercent = percentOf(r.tauxAuDelaDuSeuil)
  const secondRate = secondRatePercent !== ratePercent
  const ceilingCents = cents(r.plancherDuPlafond)
  return {
    rateBp: Math.round(ratePercent * 100),
    firstRateUpTo: secondRate ? cents(r.seuilSecondTaux) : null,
    secondRateBp: secondRate ? Math.round(secondRatePercent * 100) : null,
    fixedCeilingCents: ceilingCents > 0 ? ceilingCents : null,
    /** Per mille of the turnover. */
    turnoverPerMille: Math.round(decimalOf(r.fractionChiffreAffaires) * 1_000_000) / 1_000,
    declarationAboveCents: r.declarationPrevue ? cents(r.seuilDeclaration) : null,
  }
}

/** Lowest and highest depreciation caps of a passenger car acquired on `asOf` (CGI art. 39, 4, a, @kledg/law `Cgi_39.plafondAmortissementVehicule`, WLTP). */
function vehicleCapRange(asOf: string): { lowCents: number; highCents: number } | null {
  if (textInForce(Cgi_39, asOf) === null) return null
  const none = money(0)
  const r = Cgi_39.plafondAmortissementVehicule({ dateAppreciationIn: date(asOf), dateAcquisitionIn: date(asOf), emissionsIn: integer(0), methodeWltpIn: true, prixAcquisitionIn: none, amortissementExerciceIn: none })
  const bands = !r.ancienPlafond
  const all = [bands ? cents(r.plafondFaiblesEmissions) : null, bands ? cents(r.plafondIntermediaire) : null, cents(r.plafondGeneral), r.plafondReduitPrevu ? cents(r.plafondReduit) : null].filter((c): c is number => c !== null)
  return { lowCents: Math.min(...all), highCents: Math.max(...all) }
}

/** When the carry-back claim of the exercice closed on `asOf` is refunded if unused (CGI art. 220 quinquies, I, `Cgi_220_quinquies.remboursementDeLaCreance`). */
function refundTermFr(asOf: string): string {
  if (textInForce(Cgi_220_quinquies, asOf) === null) return 'La créance se rembourse si elle n’a pas servi à payer l’impôt dans le délai du texte.'
  const none = money(0)
  const rule = Cgi_220_quinquies.remboursementDeLaCreance({ dateAppreciationIn: date(asOf), creanceIn: none, creanceUtiliseeIn: none, dateDemandeIn: date(asOf), procedureOuverteIn: false, procedureDeConciliationIn: false })
  return `La créance se rembourse après le ${formatLawDay(isoDate(rule.dateTerme))} si elle n’a pas servi à payer l’impôt.`
}

const perMilleFr = (n: number) => `${String(n).replace('.', ',')}\u00a0‰`

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
/** "1 790,00 €": formatCentsFr already ends with the euro sign. */
const euros = (cents: number) => formatCentsFr(cents)

export function corporateTaxChecks(input: CheckInput): CorporateTaxCheck[] {
  const checks: CorporateTaxCheck[] = []
  checks.push(
    input.drafts.count > 0
      ? {
          id: 'drafts',
          severity: 'blocking',
          title: `${plural(input.drafts.count, 'écriture', 'écritures')} en brouillon sur l’exercice`,
          detail: 'Seules les écritures validées font le résultat. Validez ou supprimez les brouillons de l’exercice, puis revenez à l’impôt.',
          link: { label: 'Voir les brouillons', page: 'entries?statut=brouillon' },
          items: input.drafts.numbers,
        }
      : { id: 'drafts', severity: 'ok', title: 'Aucune écriture en brouillon sur l’exercice', detail: 'Toutes les écritures de l’exercice sont validées.' },
  )
  checks.push(
    input.unreconciled.count > 0
      ? {
          id: 'bank',
          severity: 'blocking',
          title: `${plural(input.unreconciled.count, 'opération bancaire', 'opérations bancaires')} non ${input.unreconciled.count > 1 ? 'rapprochées' : 'rapprochée'} sur l’exercice`,
          detail: `Pour ${euros(input.unreconciled.totalCents)} : leurs écritures manquent peut-être, et avec elles des charges ou des produits. Rapprochez-les avant de calculer l’impôt.`,
          link: { label: 'Rapprocher', page: 'reconciliation' },
        }
      : { id: 'bank', severity: 'ok', title: 'Opérations bancaires de l’exercice rapprochées', detail: 'Chaque opération bancaire de l’exercice a son écriture.' },
  )
  if (input.yearInProgress) {
    checks.push({
      id: 'in-progress',
      severity: 'info',
      title: 'Exercice en cours',
      detail: 'Le résultat est celui des écritures passées jusqu’à aujourd’hui : l’impôt affiché est une estimation, qui changera d’ici la clôture.',
    })
  }
  if (input.unanswered.length > 0) {
    checks.push({
      id: 'reduced-rate',
      severity: 'warning',
      title: 'Conditions du taux réduit à confirmer',
      detail: (() => {
        const rates = corporateTaxRates(input.closingDate)
        return `Tant qu’une condition n’est pas confirmée, Kledg calcule tout le bénéfice au taux normal de ${formatBp(rates.normalBp)} et indique ce que donnerait le taux réduit de ${formatBp(rates.reducedBp)}.`
      })(),
      items: input.unanswered,
    })
  }
  if (!input.deficitsKnown) {
    checks.push({
      id: 'deficits',
      severity: 'warning',
      title: 'Déficits reportables non renseignés',
      detail: `Indiquez les déficits fiscaux reportables au début de l’exercice (0 s’il n’y en a pas), d’après la dernière déclaration (2033-D cadre II ligne ${DEFICITS_CARRIED_2033D}, ou 2058-B ligne ${DEFICITS_CARRIED_2058B}).`,
    })
  }
  if (input.otherDividendsCents > 0) {
    checks.push({
      id: 'dividends',
      severity: 'warning',
      title: 'Produits de participations à examiner',
      detail: `${euros(input.otherDividendsCents)} de produits de participations (761) ne viennent pas d’une filiale détenue à ${formatBp(parentSubsidiaryThresholdBp(input.closingDate))} au moins d’après les associés enregistrés : ils restent imposables. Si le régime des sociétés mères s’applique (CGI, art. 145), ajoutez la déduction et la quote-part de ${formatFraction(parentQuotePartRate(input.closingDate))} à la main.`,
    })
  }
  if (input.unreachableSubsidiaries > 0) {
    checks.push({
      id: 'group',
      severity: 'info',
      title: `${plural(input.unreachableSubsidiaries, 'filiale', 'filiales')} hors de votre accès`,
      detail: 'Kledg ne lit pas la participation ni les dividendes d’une filiale dont vous n’êtes pas membre : vérifiez à la main le régime des sociétés mères pour elle.',
    })
  }
  if (input.receptionsCents > 0) {
    checks.push({
      id: 'receptions',
      severity: 'info',
      title: 'Réceptions à vérifier',
      detail: `${euros(input.receptionsCents)} au compte 6257 (réceptions). Elles sont déductibles si elles servent l’intérêt de la société ; une dépense somptuaire ou personnelle se réintègre à la main (CGI, art. 39, 4 ; approbation par les associés, art. 223 quater).`,
    })
  }
  if (input.foreignTaxCents !== 0) {
    checks.push({
      id: 'foreign-tax',
      severity: 'info',
      title: 'Impôts dus à l’étranger',
      detail: `${euros(input.foreignTaxCents)} au compte ${FOREIGN_TAX_ACCOUNT}. Selon la convention fiscale, l’impôt étranger ouvre un crédit d’impôt (il n’est alors pas déductible) ou se déduit : ajoutez la ligne à la main.`,
    })
  }
  if (input.taxGroupCents !== 0) {
    checks.push({
      id: 'tax-group',
      severity: 'warning',
      title: 'Intégration fiscale',
      detail: `Le compte ${Pcg_1221_69.integrationFiscale({ natureIn: Pcg_1221_69.Nature.Charge(UNIT) }).compte} a bougé : dans un groupe intégré, l’impôt est calculé par la société tête de groupe (CGI, art. 223 A). Kledg ne prépare pas cet impôt.`,
    })
  }
  const { recordedCents, bookedCents } = input.acomptes
  if ((recordedCents !== 0 || bookedCents !== 0) && recordedCents !== bookedCents) {
    checks.push({
      id: 'acomptes',
      severity: 'warning',
      title: 'Acomptes enregistrés et comptabilisés différents',
      detail: 'Les acomptes versés pour cet exercice, enregistrés ici, ne correspondent pas aux paiements passés au débit du compte 444 (hors solde de l’exercice précédent et créance de report en arrière). Vérifiez les deux.',
      items: [`Acomptes enregistrés : ${euros(recordedCents)}`, `Débits du compte 444 sur l’exercice : ${euros(bookedCents)}`],
    })
  }
  const assets = input.nonProfessionalAssets
  const assetsTax = input.nonProfessionalAssetsTax ?? null
  const assetsTyped = assetsTax !== null && (assetsTax.assetsFrom === 'typed' || assetsTax.shareFrom === 'typed' || assetsTax.baseCents !== null)
  if (assetsTax && assetsTyped) {
    const tanp = nonProfessionalAssetsFigures(input.closingDate)
    const items = [
      `Valeur vénale de l’ensemble des actifs\u00a0: ${euros(assetsTax.assetsCents)}${assetsTax.assetsFrom === 'books' ? ' (valeur nette comptable, faute de valeur vénale saisie)' : ''}${tanp ? `, seuil de ${formatEuros(tanp.assetsFromCents)}` : ''}\u00a0: ${assetsTax.assetsConditionMet ? 'atteint' : 'non atteint'}.`,
      `Part d’une personne physique et de sa famille\u00a0: ${assetsTax.sharePercent === null ? 'non connue' : formatPercent(assetsTax.sharePercent)}${assetsTax.decisionPowerInFact ? ', pouvoir de décision exercé en fait' : ''}\u00a0: condition ${assetsTax.holdingConditionMet ? 'remplie' : 'non remplie'}.`,
      `Revenus passifs\u00a0: ${passiveSharePercent(assetsTax)} % des produits d’exploitation et financiers\u00a0: condition ${assetsTax.passiveIncomeConditionMet ? 'remplie' : 'non remplie'}.`,
    ]
    if (assetsTax.due) {
      checks.push({
        id: 'non-professional-assets',
        severity: 'warning',
        title: assetsTax.taxCents === null ? 'Taxe sur les actifs non professionnels due' : `Taxe sur les actifs non professionnels de ${euros(assetsTax.taxCents)}`,
        detail: assetsTax.taxCents === null
          ? `Les trois conditions de la taxe de ${formatPercent(assetsTax.ratePercent)} sont remplies (CGI, art. 235 ter C)\u00a0: saisissez sa base, la valeur vénale des actifs non affectés à l’activité au jour de la clôture, pour que Kledg la calcule.`
          : `Taxe de ${formatPercent(assetsTax.ratePercent)} sur une base de ${euros(assetsTax.baseCents ?? 0)} (CGI, art. 235 ter C, IV). Elle se déclare sur une annexe à la déclaration de résultat et se paie au plus tard avec le solde de l’impôt sur les sociétés (VII). Non déductible\u00a0: comptabilisée au compte ${NON_PROFESSIONAL_ASSETS_ACCOUNT}, Kledg la réintègre.`,
        items,
      })
    } else {
      checks.push({ id: 'non-professional-assets', severity: 'info', title: 'Taxe sur les actifs non professionnels non due', detail: 'D’après les informations saisies, la société ne remplit pas les trois conditions de la taxe (CGI, art. 235 ter C, I).', items })
    }
  } else if (assets?.possible && assets.firstClosing) {
    // Rate and thresholds of the closing day (CGI art. 235 ter C), from @kledg/law
    const tanp = nonProfessionalAssetsFigures(input.closingDate)
    checks.push({
      id: 'non-professional-assets',
      severity: 'warning',
      title: 'Taxe sur les actifs non professionnels à examiner',
      detail: `Actif de ${euros(assets.assetsCents)} en valeur nette comptable et revenus passifs (loyers, dividendes, intérêts, redevances) de ${passiveSharePercent(assets)} % des produits d’exploitation et financiers\u00a0: la société remplit deux des conditions de la taxe${tanp ? ` de ${formatFraction(tanp.rate)}` : ''} sur ses actifs non professionnels (CGI, art. 235 ter C), due pour les exercices clos à compter du ${longDayFr(assets.firstClosing)}. Elle est due si, de plus, une personne physique, avec son conjoint ou partenaire, ses ascendants, descendants, frères et sœurs, détient au moins ${tanp ? formatBp(tanp.holdingFromBp) : 'la part fixée par la loi'} des droits de vote ou des droits financiers, directement ou non, ou exerce en fait le pouvoir de décision\u00a0: Kledg ne peut pas le vérifier. ${tanp ? `Le seuil de ${formatEuros(tanp.assetsFromCents)} porte` : 'Le seuil d’actif porte'} sur la valeur vénale des actifs. La taxe porte sur les biens non affectés à l’activité (chasse, pêche, véhicules de tourisme, yachts, aéronefs, bijoux, chevaux, vins, logements dont l’associé se réserve la jouissance)\u00a0: saisissez la part détenue et la base de la taxe sur la carte de la taxe pour que Kledg la calcule. Elle se déclare sur une annexe à la déclaration de résultat et se paie au plus tard avec le solde de l’impôt sur les sociétés (relevé 2572). Comptabilisée au compte ${NON_PROFESSIONAL_ASSETS_ACCOUNT}, Kledg la réintègre (non déductible).`,
    })
  }
  if (input.goodwill && input.goodwill.deductibleLabels.length > 0) {
    checks.push({
      id: 'goodwill',
      severity: 'info',
      title: 'Amortissement du fonds commercial déduit',
      detail: `Le fonds acquis ${goodwillWindowFr(input.goodwill.window)} s’amortit en franchise d’impôt, sauf s’il a été acquis auprès d’une entreprise liée ou contrôlée par la même personne physique que la société (CGI, art. 39, 1, 2°)\u00a0: dans ce cas, réintégrez l’amortissement à la main${excessDepreciationLinesFr(input.closingDate)}.`,
      items: input.goodwill.deductibleLabels,
    })
  }
  if (input.goodwill && input.goodwill.unmatchedBookedCents > 0) {
    checks.push({
      id: 'goodwill',
      severity: 'warning',
      title: 'Amortissement d’un fonds commercial hors du registre',
      detail: `${euros(input.goodwill.unmatchedBookedCents)} d’amortissement au compte 2807 sans fonds commercial suivi dans les immobilisations. Il n’est déductible que pour un fonds acquis ${goodwillWindowFr(input.goodwill.window)} (CGI, art. 39, 1, 2°)\u00a0: sinon, réintégrez-le à la main, ou enregistrez le fonds dans les immobilisations.`,
      link: { label: 'Voir les immobilisations', page: 'fixed-assets' },
    })
  }
  if (input.provisionNotices && input.provisionNotices.length > 0) {
    checks.push({
      id: 'provisions',
      severity: 'warning',
      title: 'Déductibilité des provisions à compléter',
      detail: 'Kledg applique les règles de déductibilité des provisions (CGI, art. 39, 1, 5° et 2) avec ce qu’il connaît. Pour ces provisions, une donnée lui manque : ajustez à la main la réintégration (2033-B ligne 322, 2058-A ligne WI) ou la déduction.',
      items: input.provisionNotices,
      link: { label: 'Voir les provisions', page: 'provisions' },
    })
  }
  if (input.scs) {
    checks.push({
      id: 'scs-share',
      severity: 'warning',
      title: 'Société en commandite simple',
      detail: 'Sauf option de la société pour l’impôt sur les sociétés, seule la part des bénéfices des commanditaires y est soumise (CGI, art. 206, 4)\u00a0; la part des commandités est imposée à l’impôt sur le revenu (art. 8). Kledg calcule l’impôt sur tout le résultat\u00a0: déduisez la part des commandités par une ligne à la main.',
    })
  }
  if (input.acomptesCoverTax) {
    checks.push({
      id: 'acomptes-cover',
      severity: 'info',
      title: 'Acomptes versés au moins égaux à l’impôt estimé',
      detail: 'Les acomptes déjà versés pour cet exercice atteignent l’impôt sur les sociétés que Kledg estime pour lui, avant crédits d’impôt : vous pouvez vous dispenser des acomptes restants (CGI, art. 1668, 4 bis : case 04 du relevé 2571). Si l’impôt définitif se révèle plus élevé, l’insuffisance d’acomptes expose à des pénalités.',
    })
  }
  const carryBack = input.carryBack
  if (carryBack) {
    const items: string[] = []
    if (carryBack.deficitCents === 0) items.push('L’exercice n’est pas déficitaire : il n’y a rien à reporter en arrière.')
    if (!carryBack.previousKnown) items.push('Le dépôt de la déclaration de l’exercice précédent n’est pas enregistré : son bénéfice, limite du report, n’est pas connu.')
    else if (carryBack.requestedCents > carryBack.carriedBackCents && carryBack.deficitCents > 0) items.push(`Montant demandé ramené à ${euros(carryBack.carriedBackCents)} : au plus le déficit de l’exercice, le bénéfice de l’exercice précédent et ${formatEuros(carryBackCap(input.closingDate))}.`)
    if (carryBack.carriedBackCents > 0 && carryBack.bookedCents !== carryBack.receivableCents) items.push(`Créance estimée à ${euros(carryBack.receivableCents)}, compte 699 créditeur de ${euros(carryBack.bookedCents)} : comptabilisez la créance (débit 444, crédit 699) ou vérifiez son montant.`)
    checks.push({
      id: 'carry-back',
      severity: items.length > 0 ? 'warning' : 'info',
      title: 'Report en arrière du déficit',
      detail: `L’option se formule sur la déclaration de résultat (2058-A ligne ZL, 2033-B ligne 356) et le formulaire 2039-SD, dont Kledg calcule les montants sans le remplir. Saisissez à la main la part du bénéfice précédent distribuée, et celle dont l’impôt a été payé par des crédits ou réductions, dont seule la part non distribuée est retirée du plafond (CGI, art. 220 quinquies ; BOI-IS-DEF-20-10 § 180). ${refundTermFr(input.closingDate)}`,
      items,
    })
  }
  const patronage = input.patronage
  if (patronage && patronage.giftsCents > 0) {
    const items: string[] = [`Réduction d’impôt : ${euros(patronage.reductionCents)} (plafond des dons retenus : ${euros(patronage.ceilingCents)}).`]
    if (patronage.carriedForwardGiftsCents > 0) items.push(`${euros(patronage.carriedForwardGiftsCents)} de dons dépassent le plafond : ils ouvrent droit à la réduction sur les cinq exercices suivants.`)
    if ((input.creditsLostCents ?? 0) > 0) items.push(`${euros(input.creditsLostCents ?? 0)} de réduction dépassent l’impôt de l’exercice : non remboursés, à reporter sur l’impôt des cinq exercices suivants.`)
    const figures = patronageFigures(input.closingDate)
    const rci = patronage.form
    if (rci?.line) items.push(`Déclaration des réductions et crédits d’impôt, ${formHeading('2069-RCI-SD', rci, 'formulaire')}\u00a0: ligne mécénat, cadre ${rci.line.frame}, ${formatEuros(rci.line.amount * 100)}${rci.annexRequired ? ', avec son annexe III (bénéficiaires des dons)' : ''}.`)
    if (patronage.declarationRequired) {
      const above = figures?.declarationAboveCents
      items.push(`${above ? `Dons de plus de ${formatEuros(above)}` : 'Dons au-delà du seuil de déclaration'} : déclarez les montants, les bénéficiaires et les contreparties sur la déclaration des réductions et crédits d’impôt (art. 238 bis, 6).`)
    }
    checks.push({
      id: 'patronage',
      severity: 'info',
      title: 'Réduction d’impôt mécénat',
      detail: figures
        ? `Kledg réintègre les dons saisis et calcule la réduction (CGI, art. 238 bis) : ${formatBp(figures.rateBp)} des dons${figures.firstRateUpTo !== null && figures.secondRateBp !== null ? `, ${formatBp(figures.secondRateBp)} au-delà de ${formatEuros(figures.firstRateUpTo)}` : ''}${figures.fixedCeilingCents !== null && figures.turnoverPerMille !== null ? `, retenus dans la limite de ${formatEuros(figures.fixedCeilingCents)} ou de ${perMilleFr(figures.turnoverPerMille)} du chiffre d’affaires` : ''}. Les dons à des organismes d’aide aux personnes en difficulté restent à ${formatBp(figures.rateBp)} : saisis ici, ils sont comptés avec les autres.`
        : 'Kledg réintègre les dons saisis et calcule la réduction (CGI, art. 238 bis).',
      items,
    })
  }
  const vehicles = input.vehicles
  if (vehicles && (vehicles.registered ?? 0) === 0 && vehicles.assetsCents > 0) {
    checks.push({
      id: 'vehicle-taxes',
      severity: 'info',
      title: 'Véhicules à inscrire au registre',
      detail: `${euros(vehicles.assetsCents)} de matériel de transport (compte 2182) et aucun véhicule au registre. Les véhicules de tourisme affectés à l’activité supportent deux taxes annuelles, sur les émissions de CO2 et de polluants (CIBS, art. L. 421-94 et suivants), non déductibles du résultat, et leur amortissement n’est déductible que jusqu’à un plafond (CGI, art. 39, 4). Inscrivez-les au registre des véhicules : Kledg calcule les taxes de chaque année et l’amortissement à réintégrer.`,
      link: { label: 'Registre des véhicules', page: 'impot-societes/vehicules' },
    })
  }
  if (vehicles && ((vehicles.leased?.length ?? 0) > 0 || (vehicles.notComputed?.length ?? 0) > 0)) {
    const items = [
      ...(vehicles.leased ?? []).map((name) => `${name} : véhicule loué ou en crédit-bail. Demandez au bailleur la part du loyer qui correspond à l’amortissement du prix au-delà du plafond et réintégrez-la à la main.`),
      ...(vehicles.notComputed ?? []).map((v) =>
        v.reason === 'no-asset'
          ? `${v.registration} : véhicule possédé sans immobilisation rattachée. Rattachez-le à son immobilisation dans le registre pour que son amortissement soit plafonné.`
          : `${v.registration} : émissions de CO2 non renseignées, le plafond ne peut pas être déterminé. Réintégrez à la main la part d’amortissement qui dépasse le plafond.`,
      ),
    ]
    const capRange = vehicleCapRange(input.closingDate)
    checks.push({
      id: 'vehicle-depreciation',
      severity: 'warning',
      title: 'Amortissement de véhicules de tourisme à plafonner à la main',
      detail: `L’amortissement d’un véhicule de tourisme n’est déductible que pour la part de son prix d’acquisition sous un plafond${capRange ? ` de ${formatEuros(capRange.lowCents)} à ${formatEuros(capRange.highCents)}` : ''} selon ses émissions de CO2 (CGI, art. 39, 4). Kledg le calcule pour les véhicules possédés rattachés à une immobilisation ; pour ceux-ci, il ne le peut pas (2058-A ligne WE, 2033-B ligne 318).`,
      link: { label: 'Registre des véhicules', page: 'impot-societes/vehicules' },
      items,
    })
  }
  if ((input.partnerInterestCents ?? 0) > 0 && !input.partnerInterestComputed) {
    checks.push({
      id: 'partner-interest',
      severity: 'info',
      title: 'Intérêts des comptes courants d’associés',
      detail: `${euros(input.partnerInterestCents ?? 0)} au compte 6615. Ces intérêts ne sont déductibles que dans la limite du taux effectif moyen des prêts à taux variable aux entreprises, publié chaque trimestre, et si le capital est entièrement libéré (CGI, art. 39, 1, 3°). Indiquez ci-dessous les sommes moyennes laissées par les associés et le taux limite de l’exercice : Kledg réintègre l’excédent (2058-A ligne XZ, 2033-B ligne 330).`,
    })
  }
  const limits = input.interestLimits
  if (limits && !limits.nothingDisallowed) {
    const conditional = limits.conditional.accounts.length > 0
      ? ` Les comptes ${limits.conditional.accounts.join(', ')} ne sont pas retenus : seule une partie de leur solde est une charge ou un produit financier de l’article 212 bis, III (crédit-bail, pertes de change sur financements, intérêts de titres de créance...) ; ajoutez-la à la main s’il y a lieu.`
      : ''
    checks.push({
      id: 'interest-limits',
      severity: 'warning',
      title: 'Charges financières nettes au-delà de leur plafond',
      detail:
        limits.addBackCents > 0
          ? `Les charges financières nettes de l’exercice (${euros(limits.netChargesCents)}) dépassent le plafond de ${euros(limits.capCents)}, le plus élevé de 3 millions d’euros et de 30 % de l’EBITDA fiscal (${euros(limits.taxEbitdaCents ?? 0)}) : Kledg réintègre ${euros(limits.addBackCents)} (CGI, art. 212 bis ; 2058-A ligne XZ, 2033-B ligne 330). Le report des charges non déduites sur les exercices suivants n’est pas suivi.${conditional}`
          : `Les charges financières nettes de l’exercice (${euros(limits.netChargesCents)}) dépassent 3 millions d’euros : la part au-delà de 30 % de l’EBITDA fiscal n’est pas déductible (CGI, art. 212 bis).${conditional}`,
    })
  }
  // Art. 212, I: the loans of the register lent by a related or associée enterprise (partner-interest.ts, interestDeductionLimits)
  const relatedLoans = limits?.relatedLoans ?? []
  if (limits && limits.unansweredLenders.length > 0 && limits.legalPersonAssociate) {
    checks.push({
      id: 'related-lenders',
      severity: 'warning',
      title: 'Lien des prêteurs associés à indiquer',
      detail: `Un associé est une personne morale : indiquez dans le registre des emprunts si ${limits.unansweredLenders.map((l) => l.lenderName).join(', ')} est une entreprise liée ou associée. Ses intérêts ne sont alors déductibles qu’au taux de l’article 39, 1, 3° ou au taux du marché que la société justifie (CGI, art. 212, I) : Kledg réintègre l’excédent.`,
      link: { label: 'Registre des emprunts', page: 'emprunts' },
    })
  } else if (limits?.legalPersonAssociate && relatedLoans.length === 0 && (input.partnerInterestCents ?? 0) > 0) {
    checks.push({
      id: 'related-interest',
      severity: 'info',
      title: 'Intérêts versés à un associé personne morale',
      detail: `Un associé est une personne morale : les intérêts de son compte courant ne sont déductibles que dans la limite du taux de l’article 39, 1, 3° ou du taux qu’aurait obtenu la société auprès d’une banque, s’il est plus élevé (CGI, art. 212, I). Enregistrez son compte courant ou son prêt dans le registre des emprunts en indiquant qu’il s’agit d’une entreprise liée ou associée : Kledg calcule alors l’excédent.`,
      link: { label: 'Registre des emprunts', page: 'emprunts' },
    })
  }
  if (relatedLoans.length > 0 && limits && relatedLoans.every((l) => l.appliedRateBp === 0) && limits.relatedNonDeductibleCents === 0 && input.partnerLimitRateKnown === false) {
    checks.push({
      id: 'related-interest-rate',
      severity: 'warning',
      title: 'Taux limite manquant pour les prêts d’entreprises liées',
      detail: 'Kledg ne connaît pas le taux de l’article 39, 1, 3° pour cet exercice : indiquez-le dans la carte des comptes courants d’associés pour appliquer l’article 212, I aux prêts des entreprises liées ou associées.',
    })
  }
  if (input.article39Waivers && !input.article39Waivers.counted) {
    checks.push({
      id: 'debt-waivers-39',
      severity: 'warning',
      title: 'Abandons de créances de l’article 39, 1, 9° non retenus',
      detail: `${euros(input.article39Waivers.cents)} saisis. Ces abandons n’ont relevé la limite de ${formatEuros(deficitWholeImputationCents(input.closingDate))} des déficits que dans la rédaction de l’article 209, I du CGI en vigueur du 31 décembre 2020 au 30 décembre 2023 : pour cet exercice, clos hors de cette période, ils ne sont pas comptés.`,
    })
  }
  if ((input.acompteCreditsLeftCents ?? 0) > 0) {
    checks.push({
      id: 'acompte-credits',
      severity: 'info',
      title: 'Crédits non imputés sur les acomptes',
      detail: `${euros(input.acompteCreditsLeftCents ?? 0)} de crédits saisis pour les relevés d’acompte dépassent les acomptes dus : le reste s’impute sur le solde (relevé 2572) ou se rembourse. L’excédent de l’exercice précédent (ligne A16) ne s’impute que sur le premier acompte.`,
    })
  }
  if (input.largeCompanyFloorPercent) {
    checks.push({
      id: 'last-acompte',
      severity: 'warning',
      title: 'Dernier acompte des grandes entreprises',
      detail: `Chiffre d’affaires de ${formatEuros(largeCompanyTurnoverCents(input.closingDate))} ou plus : le dernier acompte de l’exercice suivant doit porter le total des acomptes à ${input.largeCompanyFloorPercent} % au moins de l’impôt estimé pour cet exercice (CGI, art. 1668, 1). Kledg calcule le quart de l’impôt de référence : ajustez le dernier acompte à votre estimation.`,
    })
  }
  // A form of another millésime than its year's: filled all the same, the user checks its boxes on the form of the year
  if ((input.otherMillesimes ?? []).length > 0) {
    checks.push({
      id: 'form-millesimes',
      severity: 'warning',
      title: 'Formulaires d’un autre millésime',
      detail: 'Kledg ne tient pas encore le formulaire de l’année pour ces déclarations : il les remplit sur le millésime le plus proche qu’il tient. Les cases changent rarement d’une année à l’autre, vérifiez-les sur le formulaire de l’année avant de déclarer.',
      items: input.otherMillesimes,
    })
  }
  const exceptional = input.exceptional ? exceptionalCheck(input.exceptional) : null
  if (exceptional) checks.push(exceptional)
  if (input.research) checks.push(researchCheck(input.research))
  const foreign = input.foreignExpenses
  if (foreign && foreign.rows.some((r) => r.covered !== null)) {
    const added = foreign.adjustments.reduce((sum, a) => sum + a.amountCents, 0)
    checks.push({
      id: 'foreign-expenses',
      severity: 'warning',
      title: 'Dépenses payées à un bénéficiaire établi dans un pays à fiscalité privilégiée',
      detail: `${added > 0 ? `${euros(added)} de dépenses ne sont pas déductibles faute des preuves de l’article 238 A du CGI : Kledg les réintègre au résultat fiscal.` : 'Les preuves de l’article 238 A du CGI sont indiquées : les dépenses restent déductibles. Conservez-les pour un contrôle.'}${foreign.statement?.due ? ` Joignez à la déclaration de résultat le relevé des dépenses déduites payées dans un État ou territoire non coopératif (CGI, art. 54 quater), soit ${euros(foreign.statement.totalCents)}.` : ''}`,
      items: foreign.rows.filter((r) => r.covered !== null).map((r) => `${r.label} : ${euros(r.amountCents)}, ${r.covered === 'non-cooperative-state' ? 'État ou territoire non coopératif' : 'régime fiscal privilégié'}, ${r.deductible ? 'déductible' : 'non déductible'}${r.onStatement ? ', porté sur le relevé' : ''}.`),
    })
  }
  if (input.familyCreditTypedCents && input.familyCreditTypedCents > 0) {
    checks.push({
      id: 'family-credit',
      severity: 'warning',
      title: 'Crédit d’impôt famille à ressaisir',
      detail: `Un crédit d’impôt famille de ${euros(input.familyCreditTypedCents)} a été saisi en montant. Kledg le calcule désormais à partir des dépenses de l’exercice (CGI, art. 244 quater F)\u00a0: le montant saisi n’est plus compté. Saisissez les dépenses de crèche, d’aide aux services à la personne et de formation ou de congés, et les subventions reçues, puis retirez l’ancienne ligne.`,
    })
  }
  if (input.cessation) checks.push(cessationCheck(input.cessation))
  const activity = input.activity ? activityCheck(input.activity, input.closingDate) : null
  if (activity) checks.push(activity)
  const deferred = input.deferredGains ? deferredGainsCheck(input.deferredGains, input.closingDate) : null
  if (deferred) checks.push(deferred)
  if (input.international) checks.push(...internationalChecks(input.international.facts, input.international.context))
  return checks
}

/** The figures can be declared as computed: no blocking check. */
export function isReliable(checks: CorporateTaxCheck[]): boolean {
  return checks.every((c) => c.severity !== 'blocking')
}
