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
 * - a chiffre d'affaires of 250 M€ or more: floor of the last acompte.
 */

import { corporateTaxAccounts, patronageReductionRules, vehicleDepreciationCaps, type form2033DDeficits, type form2058BDeficits } from '@kledg/law'
import { formatCentsFr } from '@/lib/utils/money'
import { formatBp, formatEuros, formatFraction, formatLawDay } from '@/lib/utils/law-format'
import { longDayFr, type Form2069RciPatronage } from './adjustments'
import { carryBackClaimRefund } from '@kledg/law'
import { liasseLinesOf } from './liasse-lines'
import type { InterestLimits } from './partner-interest'
import { formHeading } from '@/lib/forms/millesime'
import { carryBackCap, corporateTaxRates, deficitWholeImputationCents, largeCompanyTurnoverCents, parentQuotePartRate, parentSubsidiaryThresholdBp } from './rules'
import { nonProfessionalAssetsFigures, passiveSharePercent, type NonProfessionalAssetsTest, NON_PROFESSIONAL_ASSETS_ACCOUNT } from './non-professional-assets'

type HeldForm<F extends (...args: never[]) => unknown> = Extract<ReturnType<F>, { available: true }>
/**
 * The lines of the last return that carry the deficits left at the closing:
 * 2033-D-SD, cadre II, line 870 (régime simplifié) and 2058-B-SD, cadre I,
 * line YK (régime normal), as `form2033DDeficits` and `form2058BDeficits`
 * name them (notices 2033-NOT-SD and 2032-NOT-SD).
 */
const DEFICITS_CARRIED_2033D: keyof HeldForm<typeof form2033DDeficits>['lines'] = '870'
const DEFICITS_CARRIED_2058B: keyof HeldForm<typeof form2058BDeficits>['lines'] = 'YK'

/** The lines of the 2033-B-SD and 2058-A-SD where an excess of depreciation is added back (`liasseAdjustmentLine`), "318" and "WE" in 2026. */
function excessDepreciationLinesFr(closingDate: string): string {
  const lines = liasseLinesOf(closingDate, 'excessDepreciation').form
  return ` (2033-B ligne ${lines.simplified}, 2058-A ligne ${lines.normal})`
}

/** The acquisition window of the deductible fonds (CGI art. 39, 1, 2°): "entre le 1 janvier 2022 et le 31 décembre 2029". */
const goodwillWindowFr = (window: { start: string; end: string } | null) => (window === null ? 'quand le texte en admet la déduction' : `entre le ${longDayFr(window.start)} et le ${longDayFr(window.end)}`)

export type CheckSeverity = 'blocking' | 'warning' | 'info' | 'ok'

export interface CorporateTaxCheck {
  id: 'drafts' | 'bank' | 'in-progress' | 'reduced-rate' | 'deficits' | 'dividends' | 'group' | 'receptions' | 'foreign-tax' | 'tax-group' | 'acomptes' | 'non-professional-assets' | 'goodwill' | 'provisions' | 'scs-share' | 'acomptes-cover' | 'carry-back' | 'patronage' | 'vehicle-taxes' | 'vehicle-depreciation' | 'partner-interest' | 'interest-limits' | 'related-interest' | 'last-acompte' | 'debt-waivers-39' | 'acompte-credits' | 'form-millesimes'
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
  /** Art. 212, I and 212 bis (interestDeductionLimits of @kledg/law); null when the law holds no version. */
  interestLimits?: InterestLimits | null
  /** Debt waivers of art. 39, 1, 9° typed, and whether the text of art. 209, I at the closing counts them. */
  article39Waivers?: { cents: number; counted: boolean } | null
  /** Credits typed for the relevés d'acompte that no acompte could absorb. */
  acompteCreditsLeftCents?: number
  /** 95 or 98 when the chiffre d'affaires reaches 250 M€ (CGI art. 1668, 1, a and b). */
  largeCompanyFloorPercent?: 95 | 98 | null
  /** The forms filled on another millésime than the one of their year, each with its warning (`millesimeWarning`, lib/forms/millesime.ts). */
  otherMillesimes?: string[]
}

/**
 * The figures of the mécénat reduction (CGI art. 238 bis) on `asOf`, from
 * @kledg/law `patronageReductionRules`: rate, the gifts above which the
 * second rate applies (null when there is no second rate), the fixed ceiling
 * (null when none) and its share of the turnover, and the gifts above which
 * a declaration is due (null when none is).
 */
function patronageFigures(asOf: string) {
  const rules = patronageReductionRules({ asOf })
  if (!rules.applicable) return null
  const secondRate = rules.secondRatePercent !== rules.ratePercent
  return {
    rateBp: Math.round(rules.ratePercent * 100),
    firstRateUpTo: secondRate ? rules.secondRateFromCents : null,
    secondRateBp: secondRate ? Math.round(rules.secondRatePercent * 100) : null,
    fixedCeilingCents: rules.amountCeilingCents > 0 ? rules.amountCeilingCents : null,
    /** Per mille of the turnover. */
    turnoverPerMille: rules.turnoverCeilingPerMille,
    declarationAboveCents: rules.declarationProvided ? rules.declarationAboveCents : null,
  }
}

/** Lowest and highest depreciation caps of a passenger car acquired on `asOf` (CGI art. 39, 4, a, @kledg/law `vehicleDepreciationCaps`, WLTP). */
function vehicleCapRange(asOf: string): { lowCents: number; highCents: number } | null {
  const caps = vehicleDepreciationCaps({ asOf, acquiredOn: asOf, wltp: true })
  if (!caps.applicable) return null
  const all = [caps.lowEmissionCapCents, caps.intermediateCapCents, caps.generalCapCents, caps.reducedCapCents].filter((c): c is number => c !== null)
  return { lowCents: Math.min(...all), highCents: Math.max(...all) }
}

/** When the carry-back claim of the exercice closed on `asOf` is refunded if unused (CGI art. 220 quinquies, I, `carryBackClaimRefund`). */
function refundTermFr(asOf: string): string {
  const rule = carryBackClaimRefund({ asOf, claimCents: 0, usedCents: 0, requestOn: asOf })
  return rule.applicable ? `La créance se rembourse après le ${formatLawDay(rule.term)} si elle n’a pas servi à payer l’impôt.` : 'La créance se rembourse si elle n’a pas servi à payer l’impôt dans le délai du texte.'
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
      detail: `${euros(input.foreignTaxCents)} au compte 6954. Selon la convention fiscale, l’impôt étranger ouvre un crédit d’impôt (il n’est alors pas déductible) ou se déduit : ajoutez la ligne à la main.`,
    })
  }
  if (input.taxGroupCents !== 0) {
    checks.push({
      id: 'tax-group',
      severity: 'warning',
      title: 'Intégration fiscale',
      detail: `Le compte ${corporateTaxAccounts().taxGroup.number} a bougé : dans un groupe intégré, l’impôt est calculé par la société tête de groupe (CGI, art. 223 A). Kledg ne prépare pas cet impôt.`,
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
  if (assets?.possible && assets.firstClosing) {
    // Rate and thresholds of the closing day (CGI art. 235 ter C), from @kledg/law
    const tanp = nonProfessionalAssetsFigures(input.closingDate)
    checks.push({
      id: 'non-professional-assets',
      severity: 'warning',
      title: 'Taxe sur les actifs non professionnels à examiner',
      detail: `Actif de ${euros(assets.assetsCents)} en valeur nette comptable et revenus passifs (loyers, dividendes, intérêts, redevances) de ${passiveSharePercent(assets)} % des produits d’exploitation et financiers\u00a0: la société remplit deux des conditions de la taxe${tanp ? ` de ${formatFraction(tanp.rate)}` : ''} sur ses actifs non professionnels (CGI, art. 235 ter C), due pour les exercices clos à compter du ${longDayFr(assets.firstClosing)}. Elle est due si, de plus, une personne physique, avec son conjoint ou partenaire, ses ascendants, descendants, frères et sœurs, détient au moins ${tanp ? formatBp(tanp.holdingFromBp) : 'la part fixée par la loi'} des droits de vote ou des droits financiers, directement ou non, ou exerce en fait le pouvoir de décision\u00a0: Kledg ne peut pas le vérifier. ${tanp ? `Le seuil de ${formatEuros(tanp.assetsFromCents)} porte` : 'Le seuil d’actif porte'} sur la valeur vénale des actifs. La taxe porte sur les biens non affectés à l’activité (chasse, pêche, véhicules de tourisme, yachts, aéronefs, bijoux, chevaux, vins, logements dont l’associé se réserve la jouissance)\u00a0: Kledg ne la calcule pas. Elle se déclare sur une annexe à la déclaration de résultat et se paie au plus tard avec le solde de l’impôt sur les sociétés (relevé 2572). Comptabilisée au compte ${NON_PROFESSIONAL_ASSETS_ACCOUNT}, Kledg la réintègre (non déductible).`,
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
    checks.push({
      id: 'interest-limits',
      severity: 'warning',
      title: 'Charges financières nettes au-delà de leur plafond',
      detail: `Les charges financières nettes de l’exercice (${euros(limits.netChargesCents)}) dépassent le plafond de ${euros(limits.capCents)} : la part au-delà de 30 % du résultat fiscal retraité (EBITDA fiscal) n’est pas déductible (CGI, art. 212 bis). Kledg ne calcule pas cet EBITDA : ajoutez la réintégration à la main (2058-A ligne XZ, 2033-B ligne 330).`,
    })
  }
  if (limits?.legalPersonAssociate && (input.partnerInterestCents ?? 0) > 0) {
    checks.push({
      id: 'related-interest',
      severity: 'info',
      title: 'Intérêts versés à un associé personne morale',
      detail: `Un associé est une personne morale : les intérêts de son compte courant ne sont déductibles que dans la limite du taux de l’article 39, 1, 3° ou du taux qu’aurait obtenu la société auprès d’une banque, s’il est plus élevé (CGI, art. 212, I). Kledg ne distingue pas les prêteurs du compte 6615 : ajoutez l’excédent à la main s’il y en a.`,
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
  return checks
}

/** The figures can be declared as computed: no blocking check. */
export function isReliable(checks: CorporateTaxCheck[]): boolean {
  return checks.every((c) => c.severity !== 'blocking')
}
