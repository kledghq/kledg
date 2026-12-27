/**
 * Simulation of the intégration fiscale of a group (régime des groupes de
 * sociétés, CGI art. 223 A to 223 U; BOI-IS-GPE): which companies could
 * form the group, its result (résultat d'ensemble), its impôt sur les
 * sociétés, compared with the sum of the companies' own IS. Pure, amounts in
 * cents, percentages in basis points: the service gathers what each
 * company's IS worksheet computes (lib/corporate-tax), the tests feed plain
 * values. An indicative simulation for one fiscal year, to review with an
 * accountant: Kledg never opts, files nor pays anything.
 *
 * Rules applied (each one names its source in INTEGRATION_SOURCES):
 * 1. Perimeter (art. 223 A; BOI-IS-GPE-10-20-10): the parent company, liable
 *    to IS and not itself held at 95 % or more by another company liable to
 *    IS, and each company it holds at 95 % at least, directly or indirectly
 *    through companies of the group: indirect holdings multiply the
 *    successive percentages, a company holding 95 % at least of another
 *    counting as holding it in full (CGI, annexe III, art. 46 quater-0 ZF),
 *    and only chains through members count. Every
 *    member is liable to IS and closes on the same dates, twelve-month
 *    exercices (BOI-IS-GPE-10-30). French tax residence and the option
 *    (notified by the parent at the latest when the result return of the
 *    preceding exercice is due, for five exercices) are listed for the user
 *    to confirm.
 * 2. Résultat d'ensemble (art. 223 B): the sum of the members' tax results,
 *    each as its own worksheet computes it (before deficits), then:
 *    - dividends between members eligible to the régime mère-fille: the
 *      quote-part de frais et charges is 1 % instead of 5 % (art. 216, I,
 *      1°; BOI-IS-GPE-20-20-20-20), so 4 % of them come off; dividends
 *      between members outside that régime are deducted at 99 % (art. 223
 *      B). Since the versions in force from 2023-12-31, both only hold for
 *      companies "membre[s] de ce groupe depuis plus d'un exercice": in the
 *      first exercice of a group the 5 % stays and nothing is deducted. The
 *      input says whether the companies have been members for more than one
 *      exercice; by default they have not (a group to form), the lines are
 *      listed with what they will give from the second exercice;
 *    - management fees between members are a produit of one and a charge of
 *      the other: neutral in the sum, nothing to adjust (shown with the gap
 *      when the two books disagree);
 *    - what the books cannot tell (provisions on another member, sales of
 *      fixed assets between members, abandons de créances and subventions,
 *      the financial charges rule of art. 223 B bis) is listed and only
 *      counted when the user types an amount.
 * 3. Deficits: the deficits of a member from before the group only offset
 *    that member's own profit (art. 223 I, 1, a and 4), within the limit of
 *    art. 209, I applied to that profit (Cgi_223_i.deficitsAnterieurs); a
 *    loss of the group carries forward at the group level (art. 223 C).
 * 4. IS of the group (art. 219, I, b): the reduced rate of 15 % applies once,
 *    on 42 500 € of the résultat d'ensemble, when the sum of the members'
 *    chiffres d'affaires is 10 000 000 € at most and the parent's capital
 *    meets the conditions (paid up, 75 % held by natural persons); the
 *    contribution sociale (art. 235 ter ZC) once, on the IS above 763 000 €.
 *    Conseil d'État, 13 March 2025, n° 481538: the chiffre d'affaires of a
 *    company of a group is the whole group's, integrated or not; the
 *    separate figures of each company come from its own answers and may
 *    have to be reviewed in that light.
 */

import * as Cgi_209 from '@kledg/law/Cgi_209'
import * as Cgi_216 from '@kledg/law/Cgi_216'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_223_a from '@kledg/law/Cgi_223_a'
import * as Cgi_223_b from '@kledg/law/Cgi_223_b'
import * as Cgi_223_i from '@kledg/law/Cgi_223_i'
import { cents, date, decimalOf, integer, money, textInForce } from '@kledg/law/valeurs'
import { inForce, roundToEuro, socialContributionOf } from '@/lib/corporate-tax/rules'
import { formatCentsFr } from '@/lib/utils/money'

const INTEGRATION_SOURCES = {
  cgi223A: { label: 'CGI, art. 223 A (société mère, seuil de détention, exercices, durée de l’option)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048834056' },
  cgiAnn3: { label: 'CGI, annexe III, art. 46 quater-0 ZF (détention indirecte\u00a0: produit des taux successifs, une société détenue au seuil au moins étant tenue pour détenue en totalité)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031391602' },
  cgi223: { label: 'CGI, art. 223 A à 223 U (régime des groupes de sociétés\u00a0: résultat d’ensemble, art. 223 B\u00a0; déficits, art. 223 C et 223 I\u00a0; cessions entre sociétés du groupe, art. 223 F)', url: 'https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000006069577/LEGISCTA000006162535/' },
  cgi216: { label: 'CGI, art. 216, I, 1° (quote-part de frais et charges réduite pour les dividendes entre sociétés membres d’un groupe depuis plus d’un exercice)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048831340' },
  cgi209: { label: 'CGI, art. 209, I (imputation des déficits et sa limite)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048847486' },
  cgi219: { label: 'CGI, art. 219, I, b (taux réduit des PME\u00a0: chiffre d’affaires du groupe, conditions appréciées chez la société mère)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542939' },
  cgi235terZC: { label: 'CGI, art. 235 ter ZC (contribution sociale, due par la société mère pour le groupe)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031011715' },
  bofipDetention: { label: 'BOI-IS-GPE-10-20-10 (seuil de détention, directe ou indirecte par des sociétés du groupe)', url: 'https://bofip.impots.gouv.fr/bofip/5049-PGP.html/identifiant=BOI-IS-GPE-10-20-10-20210324' },
  bofipExercices: { label: 'BOI-IS-GPE-10-30 (formation du groupe, exercices de douze mois aux mêmes dates)', url: 'https://bofip.impots.gouv.fr/bofip/10058-PGP.html/identifiant=BOI-IS-GPE-10-30-50-20200415' },
  bofipDividendes: { label: 'BOI-IS-GPE-20-20-20-20 (quote-part de frais et charges des dividendes entre sociétés du groupe)', url: 'https://bofip.impots.gouv.fr/bofip/8531-PGP.html/identifiant=BOI-IS-GPE-20-20-20-20-20161005' },
  ce2025: { label: 'Conseil d’État, 13 mars 2025, n° 481538 (chiffre d’affaires du groupe pour le taux réduit)', url: 'https://www.impots.gouv.fr/actualite/taux-reduit-dimpot-sur-les-societes-le-critere-du-chiffre-daffaires-revu-pour-les' },
} as const

export type IntegrationSourceKey = keyof typeof INTEGRATION_SOURCES

/** The label of a source, with the holding threshold of art. 223 A on `asOf` where it names it (Cgi_223_a.detentionGroupe). */
function sourceLabel(id: IntegrationSourceKey, asOf: string): string {
  const threshold = () => percentFr(integrationThresholdBp(asOf) / 10_000)
  if (id === 'cgiAnn3') return `CGI, annexe III, art. 46 quater-0 ZF (détention indirecte\u00a0: produit des taux successifs, une société détenue à ${threshold()} au moins étant tenue pour détenue en totalité)`
  if (id === 'bofipDetention') return `BOI-IS-GPE-10-20-10 (détention de ${threshold()}, directe ou indirecte par des sociétés du groupe)`
  return INTEGRATION_SOURCES[id].label
}

const INTEGRATION_NOTICE =
  'Simulation indicative de l’intégration fiscale pour un exercice, à faire vérifier par votre expert-comptable\u00a0: Kledg n’exerce pas l’option et ne dépose rien. Les retraitements que les livres ne montrent pas sont listés et ne comptent que si vous saisissez leur montant.'

/** Holding giving access to the group on `asOf` (art. 223 A, I: 95 %), in basis points: the `seuil` of Cgi_223_a.detentionGroupe (versions from 2014). */
export function integrationThresholdBp(asOf: string): number {
  inForce(Cgi_223_a, 'le seuil de détention de l’intégration fiscale (CGI, art. 223 A)', asOf)
  const rule = Cgi_223_a.detentionGroupe({ dateAppreciationIn: date(asOf), titresDuCapitalIn: integer(1), titresDetenusIn: integer(0), titresDesSalariesIn: integer(0) })
  return Math.round(decimalOf(rule.seuil) * 10_000)
}

/**
 * What dividends between members take off the résultat d'ensemble once the
 * payer has been a member for more than one exercice (or would, for the
 * first exercice): under the régime mère-fille, the quote-part of 5 % less
 * that of art. 216, I, 1° within the group (Cgi_216.quotePartFraisEtCharges:
 * 1 % from 2016) and, before 2016, the quote-part art. 223 B takes off
 * (Cgi_223_b.produitsDeParticipationDuGroupe); outside it, 100 % until 2018
 * and 99 % from 2019.
 */
export function groupDividendEffect(asOf: string, dividendsCents: number, parentRegime: boolean, membersForMoreThanOneExercice: boolean): { amountCents: number; groupRate: number; outsideRate: number; deductedRate: number; costShareDeductedCents: number } {
  const what = 'le régime des dividendes entre sociétés du groupe (CGI, art. 216 et 223 B)'
  if (dividendsCents < 0) throw new RangeError(`dividendsCents must not be negative, got ${dividendsCents}`)
  inForce(Cgi_223_b, what, asOf)
  inForce(Cgi_216, what, asOf)
  const d = date(asOf)
  const deduction = Cgi_223_b.produitsDeParticipationDuGroupe({ dateAppreciationIn: d, produitsIn: money(dividendsCents), regimeDesSocietesMeresIn: parentRegime, versanteMembreDepuisPlusDUnExerciceIn: membersForMoreThanOneExercice })
  const costShare = (sameTaxGroup: boolean) =>
    Cgi_216.quotePartFraisEtCharges({ dateAppreciationIn: d, produitsDesParticipationsIn: money(dividendsCents), societesDuMemeGroupeIn: sameTaxGroup, membresDepuisPlusDUnExerciceIn: sameTaxGroup && membersForMoreThanOneExercice, filialeEuropeenneEligibleIn: false })
  const outside = costShare(false)
  const inGroup = costShare(true)
  const costShareDeductedCents = cents(deduction.quotePartRetranchee)
  const offCents = parentRegime ? cents(outside.quotePart) - cents(inGroup.quotePart) + costShareDeductedCents : cents(deduction.montantRetranche)
  const amountCents = offCents === 0 ? 0 : -offCents
  return { amountCents, groupRate: decimalOf(inGroup.taux), outsideRate: decimalOf(outside.taux), deductedRate: decimalOf(deduction.tauxRetranche), costShareDeductedCents }
}

/** A rate (0.99) in French: "99 %". */
const percentFr = (rate: number) => `${(Math.round(rate * 10_000) / 100).toString().replace('.', ',')}\u00a0%`

export interface IntegrationCompanyInput {
  id: string
  name: string
  role: 'holding' | 'subsidiary'
  /**
   * The company's IS worksheet: ready, or why there is none (not liable to
   * IS, regime not set, no fiscal year on the period).
   */
  status: 'ready' | 'not-subject' | 'missing-regime' | 'no-fiscal-year'
  fiscalYear: { startDate: string; endDate: string; months: number | null } | null
  /** Tax result before deficits, rounded to the euro (its worksheet). */
  resultBeforeDeficitsCents: number
  /** Deficits carried forward at the start of the year; null when not known (counted as none). */
  deficitsOpeningCents: number | null
  turnoverCents: number
  /** IS and contribution sociale of the company taxed on its own. */
  separateTaxCents: number
  separateSocialCents: number
  /** Answers of the reduced rate (they matter for the parent). */
  capitalPaidUp: boolean | null
  naturalPersons75: boolean | null
}

export interface IntegrationInput {
  holdingId: string
  companies: IntegrationCompanyInput[]
  /** Direct holdings between the companies read (basis points). */
  holdings: Array<{ holderId: string; companyId: string; bp: number }>
  /** Whether a company liable to IS holds 95 % or more of the parent: true, false, or null (not known). */
  parentHeldByCompany: boolean | null
  /**
   * The companies have been members of the group for more than one exercice
   * (CGI art. 216, I, 1° and 223 B, versions from 2023-12-31): the 1 %
   * quote-part and the 99 % deduction only apply then. Absent or false: the
   * first exercice of a group, where they do not apply.
   */
  membersForMoreThanOneExercice?: boolean
  /** Dividends a company received from another company of the group, and whether its worksheet applied the régime mère-fille. */
  dividends: Array<{ receiverId: string; payerId: string; cents: number; parentRegime: boolean }>
  /** Management fees between companies of the group: the seller's produit, the buyer's charge. */
  managementFees: Array<{ sellerId: string; buyerId: string; revenueCents: number; chargeCents: number }>
  /** Amounts typed by the user for the retraitements the books cannot show (signed: positive adds to the result). */
  manual: Partial<Record<ManualNeutralisationId, number>>
  /** Subsidiaries not read: not in the simulation, which says so. */
  unreachable: number
}

export type CheckStatus = 'ok' | 'ko' | 'check'

export interface IntegrationCheck {
  id: string
  label: string
  status: CheckStatus
  detail: string
  source: IntegrationSourceKey
}

interface IntegrationMembership {
  companyId: string
  name: string
  role: 'holding' | 'subsidiary'
  /** The parent's holding through the members, in basis points (null for the parent). */
  interestBp: number | null
  member: boolean
  checks: IntegrationCheck[]
}

export type ManualNeutralisationId = 'provisions' | 'asset_sales' | 'waivers' | 'financial_charges' | 'other'

export const MANUAL_NEUTRALISATIONS: Array<{ id: ManualNeutralisationId; label: string; hint: string; source: IntegrationSourceKey }> = [
  { id: 'provisions', label: 'Provisions sur une autre société du groupe', hint: 'Dotations sur les titres, prêts ou créances d’un membre\u00a0: réintégrées (montant positif), reprises déduites (négatif).', source: 'cgi223' },
  { id: 'asset_sales', label: 'Cessions d’immobilisations entre sociétés du groupe', hint: 'La plus-value est déduite (montant négatif), la moins-value réintégrée (positif), jusqu’à la sortie du bien du groupe (art. 223 F).', source: 'cgi223' },
  { id: 'waivers', label: 'Abandons de créances et subventions entre sociétés du groupe', hint: 'Neutralisés\u00a0: la charge de l’une et le produit de l’autre\u00a0; saisissez l’écart éventuel.', source: 'cgi223' },
  { id: 'financial_charges', label: 'Limitation des charges financières au niveau du groupe', hint: 'Plafond des charges financières nettes apprécié pour le groupe (art. 223 B bis)\u00a0: réintégration éventuelle.', source: 'cgi223' },
  { id: 'other', label: 'Autres retraitements', hint: 'Tout autre retraitement que votre expert-comptable retient.', source: 'cgi223' },
]

interface IntegrationAdjustment {
  id: string
  label: string
  /** Signed: positive adds to the résultat d'ensemble. */
  amountCents: number
  /** Computed from the books, typed by the user, or listed only (not counted). */
  origin: 'books' | 'manual' | 'info'
  detail: string
  source: IntegrationSourceKey
}

interface IntegrationTax {
  taxableProfitCents: number
  reducedRate: { applied: boolean; eligible: boolean | null; baseCents: number; taxCents: number }
  normalRate: { baseCents: number; taxCents: number }
  corporateTaxCents: number
  /** The IS if the reduced rate applied, when a condition is not answered. */
  ifEligibleCents: number | null
  socialContribution: { exempt: boolean; cents: number }
  totalCents: number
}

export interface IntegrationSimulation {
  /** False when no subsidiary meets the conditions or the parent cannot head a group. */
  possible: boolean
  checks: IntegrationCheck[]
  members: IntegrationMembership[]
  /** Results of the members as they stand, before the group adjustments. */
  results: Array<{ companyId: string; name: string; resultBeforeDeficitsCents: number }>
  sumOfResultsCents: number
  adjustments: IntegrationAdjustment[]
  resultBeforeDeficitsCents: number
  deficits: { openingCents: number; usableCents: number; imputedCents: number; groupDeficitCents: number; byCompany: Array<{ companyId: string; openingCents: number | null; usableCents: number }> }
  turnoverCents: number
  group: IntegrationTax | null
  /** Sum of the members' own IS and contribution sociale. */
  separateTotalCents: number
  /** Separate minus group: positive is a saving, negative a cost. */
  savingCents: number
  warnings: string[]
  notice: string
  sources: Array<{ id: IntegrationSourceKey; label: string; url: string }>
}

/** An exact fraction (BigInt numerator and denominator, denominator > 0). */
interface Ratio {
  n: bigint
  d: bigint
}

const gcd = (a: bigint, b: bigint): bigint => {
  let x = a < BigInt(0) ? -a : a
  let y = b
  while (y !== BigInt(0)) [x, y] = [y, x % y]
  return x === BigInt(0) ? BigInt(1) : x
}
const ratio = (n: bigint, d: bigint): Ratio => {
  const g = gcd(n, d)
  return { n: n / g, d: d / g }
}
const ZERO_RATIO: Ratio = { n: BigInt(0), d: BigInt(1) }
const ONE_RATIO: Ratio = { n: BigInt(1), d: BigInt(1) }
const addRatio = (a: Ratio, b: Ratio): Ratio => ratio(a.n * b.d + b.n * a.d, a.d * b.d)
const sameRatio = (a: Ratio, b: Ratio): boolean => a.n * b.d === b.n * a.d
const minOne = (a: Ratio): Ratio => (a.n > a.d ? ONE_RATIO : a)
/** The fraction in basis points, rounded down: 94,9968 % is 9 499, never 9 500. */
const floorBp = (a: Ratio): number => Number((a.n * BigInt(10_000)) / a.d)
/** At least 95 %, compared exactly: n / d >= 9 500 / 10 000. */
const reachesThreshold = (a: Ratio, thresholdBp: number): boolean => a.n * BigInt(10_000) >= BigInt(thresholdBp) * a.d

/**
 * The parent's holding in each company through the members only (art. 223
 * A): the members are the companies held at 95 % at least that way, so the
 * two are found together, step after step until nothing changes. An
 * indirect holding is the product of the successive rates, but "la société
 * qui détient 95 % au moins du capital d'une autre société est considérée
 * comme détenant ce capital en totalité" (CGI, annexe III, art. 46
 * quater-0 ZF, https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031391602):
 * a member, held at 95 % at least, counts as held in full, so its own
 * holdings count for their whole rate. 99,86 % x 95,13 % is read as
 * 100 % x 95,13 % = 95,13 %: a member. The rule does not serve to judge
 * the holding of the parent itself (same article), which is another check
 * (parentHeldByCompany). Exact fractions (BigInt), compared exactly with
 * the threshold; the basis points returned are rounded down, so a holding
 * shown at 95 % is one.
 */
export function integrationInterests(parentId: string, companyIds: readonly string[], holdings: ReadonlyArray<{ holderId: string; companyId: string; bp: number }>, thresholdBp: number): Map<string, number> {
  const direct = new Map<string, Map<string, Ratio>>()
  for (const h of holdings) {
    if (h.bp <= 0 || h.holderId === h.companyId) continue
    const row = direct.get(h.companyId) ?? new Map<string, Ratio>()
    row.set(h.holderId, addRatio(row.get(h.holderId) ?? ZERO_RATIO, ratio(BigInt(Math.round(h.bp)), BigInt(10_000))))
    direct.set(h.companyId, row)
  }
  let members = new Set<string>([parentId])
  let interest = new Map<string, Ratio>([[parentId, ONE_RATIO]])
  for (let step = 0; step < 20; step++) {
    const next = new Map<string, Ratio>([[parentId, ONE_RATIO]])
    for (const id of companyIds) {
      if (id === parentId) continue
      let total = ZERO_RATIO
      // A member is held at 95 % at least: held in full for this count (art. 46 quater-0 ZF).
      for (const [holder, fraction] of direct.get(id) ?? []) if (members.has(holder)) total = addRatio(total, fraction)
      next.set(id, minOne(total))
    }
    const nextMembers = new Set([parentId, ...companyIds.filter((id) => id !== parentId && reachesThreshold(next.get(id) ?? ZERO_RATIO, thresholdBp))])
    const stable =
      nextMembers.size === members.size &&
      [...nextMembers].every((id) => members.has(id)) &&
      [...next].every(([id, v]) => sameRatio(interest.get(id) ?? ZERO_RATIO, v))
    members = nextMembers
    interest = next
    if (stable) break
  }
  const result = new Map<string, number>()
  for (const [id, v] of interest) if (id !== parentId) result.set(id, floorBp(v))
  return result
}

const formatBp = (bp: number) => `${(bp / 100).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}\u00a0%`
const STATUS_REASON: Record<Exclude<IntegrationCompanyInput['status'], 'ready'>, string> = {
  'not-subject': 'Société à l’impôt sur le revenu\u00a0: elle ne peut pas être membre.',
  'missing-regime': 'Régime d’imposition des bénéfices non renseigné sur la page Informations de la société.',
  'no-fiscal-year': 'Aucun exercice sur la période de la holding.',
}

function taxOfGroup(asOf: string, taxableProfitCents: number, turnoverCents: number, parent: IntegrationCompanyInput): IntegrationTax {
  // Twelve-month exercices (art. 223 A): IS of the result d'ensemble at the rates of the parent's closing day, with the
  // group's chiffre d'affaires and the parent's capital conditions (Cgi_219.impotSurLesSocietes, CGI art. 219, I)
  const twelveMonths = { months: 12, days: 365 }
  inForce(Cgi_219, 'l’impôt sur les sociétés du groupe (CGI, art. 219, I et 223 A)', asOf)
  const lawWith = (capitalEntierementLibereIn: boolean, detentionPersonnesPhysiquesIn: boolean) => {
    const r = Cgi_219.impotSurLesSocietes({
      dateAppreciationIn: date(asOf),
      beneficeImposableIn: money(taxableProfitCents),
      chiffreAffairesIn: money(turnoverCents),
      dureeExerciceIn: Cgi_219.DureeExercice.MoisEntiers(integer(12)),
      capitalEntierementLibereIn,
      detentionPersonnesPhysiquesIn,
    })
    return { reducedRateApplies: r.tauxReduitApplicable, reducedBaseCents: cents(r.baseTauxReduit), normalBaseCents: cents(r.baseTauxNormal), reducedTaxCents: cents(r.impotTauxReduit), normalTaxCents: cents(r.impotTauxNormal), taxCents: cents(r.impot) }
  }
  const ifMet = lawWith(true, true)
  const answers = [parent.capitalPaidUp, parent.naturalPersons75]
  const eligible = !ifMet.reducedRateApplies || answers.includes(false) ? false : answers.includes(null) ? null : true
  const tax = eligible === true ? ifMet : lawWith(parent.capitalPaidUp === true, parent.naturalPersons75 === true)
  const ifEligibleCents = eligible === null ? ifMet.taxCents : null
  const social = socialContributionOf(asOf, { taxCents: tax.taxCents, turnoverCents, duration: twelveMonths, capitalPaidUp: parent.capitalPaidUp, naturalPersons75: parent.naturalPersons75 })
  const exempt = social.exempt
  const socialCents = social.cents
  return {
    taxableProfitCents,
    reducedRate: { applied: eligible === true, eligible, baseCents: tax.reducedBaseCents, taxCents: tax.reducedTaxCents },
    normalRate: { baseCents: tax.normalBaseCents, taxCents: tax.normalTaxCents },
    corporateTaxCents: tax.taxCents,
    ifEligibleCents,
    socialContribution: { exempt, cents: socialCents },
    totalCents: tax.taxCents + socialCents,
  }
}

/**
 * The dates check of a member from Cgi_223_a.exercicesDuGroupe ('unknown'
 * when no version holds on its closing day): an exercice of other
 * than twelve months is admitted once per period of the option, which Kledg
 * does not hold (to check).
 */
function exerciceCheck(exercice: Cgi_223_a.ExercicesDuGroupe | 'unknown' | null): Pick<IntegrationCheck, 'status' | 'detail'> {
  if (!exercice) return { status: 'ko', detail: 'L’exercice n’a pas les dates de celui de la holding.' }
  if (exercice === 'unknown') return { status: 'check', detail: 'Kledg ne connaît pas la règle des exercices du groupe à cette date : à vérifier.' }
  if (!exercice.memesDates) return { status: 'ko', detail: 'L’exercice n’a pas les dates de celui de la holding.' }
  if (exercice.douzeMois) return { status: 'ok', detail: 'Mêmes dates que la holding.' }
  if (exercice.exerciceConforme) return { status: 'check', detail: 'L’exercice ne dure pas douze mois : admis une seule fois par période d’option (CGI art. 223 A), à vérifier.' }
  return { status: 'ko', detail: 'L’exercice ne dure pas douze mois.' }
}

export function simulateTaxIntegration(input: IntegrationInput): IntegrationSimulation {
  const parent = input.companies.find((c) => c.id === input.holdingId)
  if (!parent) throw new Error('simulateTaxIntegration: the parent company is missing')
  const parentYear = parent.fiscalYear
  // Day the rules of @kledg/law are read at: the parent's closing day
  const asOf = parentYear?.endDate ?? new Date().toISOString().slice(0, 10)
  const thresholdBp = integrationThresholdBp(asOf)

  // 1. The parent can head a group.
  const parentChecks: IntegrationCheck[] = [
    {
      id: 'parent-is',
      label: 'La holding est soumise à l’impôt sur les sociétés',
      status: parent.status === 'ready' ? 'ok' : 'ko',
      detail: parent.status === 'ready' ? 'Régime d’impôt sur les sociétés renseigné.' : STATUS_REASON[parent.status],
      source: 'cgi223A',
    },
    {
      id: 'parent-not-held',
      label: `La holding n’est pas elle-même détenue à ${formatBp(thresholdBp)} ou plus par une société soumise à l’impôt sur les sociétés`,
      status: input.parentHeldByCompany === null ? 'check' : input.parentHeldByCompany ? 'ko' : 'ok',
      detail:
        input.parentHeldByCompany === null
          ? 'Les associés de la holding ne sont pas tous connus\u00a0: à vérifier.'
          : input.parentHeldByCompany
            ? `Une société détient ${formatBp(thresholdBp)} ou plus de la holding\u00a0: c’est elle qui pourrait être la tête du groupe.`
            : `Aucune société ne détient ${formatBp(thresholdBp)} ou plus de la holding.`,
      source: 'bofipDetention',
    },
    {
      id: 'parent-year',
      label: 'Exercice de douze mois',
      status: parentYear?.months === 12 ? 'ok' : 'ko',
      detail: parentYear ? (parentYear.months === 12 ? 'L’exercice de la holding dure douze mois.' : 'L’exercice de la holding ne dure pas douze mois.') : 'Aucun exercice.',
      source: 'bofipExercices',
    },
    {
      id: 'residence',
      label: 'Sociétés établies en France',
      status: 'check',
      detail: 'Kledg tient des sociétés françaises (SIREN)\u00a0: à confirmer pour chaque société.',
      source: 'cgi223A',
    },
    {
      id: 'option',
      label: 'Option notifiée par la holding avec l’accord de chaque filiale',
      status: 'check',
      detail: 'Au plus tard à la date limite de dépôt de la déclaration de résultat de l’exercice qui précède le premier exercice du groupe\u00a0; l’option vaut pour cinq exercices.',
      source: 'cgi223A',
    },
  ]
  const parentOk = parentChecks.every((c) => c.status !== 'ko')

  // 2. The members: 95 % through the members, liable to IS, same twelve-month dates.
  const interests = integrationInterests(
    input.holdingId,
    input.companies.map((c) => c.id),
    input.holdings,
    thresholdBp,
  )
  const memberships: IntegrationMembership[] = input.companies.map((c) => {
    if (c.id === input.holdingId) return { companyId: c.id, name: c.name, role: c.role, interestBp: null, member: parentOk, checks: parentChecks }
    const bp = interests.get(c.id) ?? 0
    // Dates and length of the exercice (Cgi_223_a.exercicesDuGroupe, CGI art. 223 A); liability to IS is its own check below
    const exercice =
      c.fiscalYear && parentYear
        ? textInForce(Cgi_223_a, c.fiscalYear.endDate)
          ? Cgi_223_a.exercicesDuGroupe({
              dateAppreciationIn: date(c.fiscalYear.endDate),
              soumiseALImpotSurLesSocietesIn: true,
              ouvertureIn: date(c.fiscalYear.startDate),
              clotureIn: date(c.fiscalYear.endDate),
              ouvertureSocieteMereIn: date(parentYear.startDate),
              clotureSocieteMereIn: date(parentYear.endDate),
              exceptionDejaUtiliseeIn: false,
            })
          : 'unknown'
        : null
    const checks: IntegrationCheck[] = [
      {
        id: 'detention',
        label: `Détenue à ${formatBp(thresholdBp)} au moins par la holding, directement ou par des sociétés du groupe`,
        status: bp >= thresholdBp ? 'ok' : 'ko',
        detail: `Détention par la holding et les membres du groupe\u00a0: ${formatBp(bp)}.`,
        source: 'cgiAnn3',
      },
      {
        id: 'is',
        label: 'Soumise à l’impôt sur les sociétés',
        status: c.status === 'ready' ? 'ok' : 'ko',
        detail: c.status === 'ready' ? 'Régime d’impôt sur les sociétés renseigné.' : STATUS_REASON[c.status],
        source: 'cgi223A',
      },
      {
        id: 'dates',
        label: 'Exercice de douze mois aux mêmes dates que la holding',
        ...exerciceCheck(exercice),
        source: 'bofipExercices',
      },
    ]
    return { companyId: c.id, name: c.name, role: c.role, interestBp: bp, member: parentOk && checks.every((x) => x.status === 'ok'), checks }
  })
  const memberIds = new Set(memberships.filter((m) => m.member).map((m) => m.companyId))
  const possible = parentOk && memberIds.size >= 2
  const members = input.companies.filter((c) => memberIds.has(c.id))
  const nameOf = (id: string) => input.companies.find((c) => c.id === id)?.name ?? 'Société du groupe'

  const warnings: string[] = []
  if (input.unreachable > 0) {
    warnings.push(
      input.unreachable === 1
        ? 'Une filiale n’est pas lue, faute d’accès\u00a0: elle n’est pas dans la simulation, même si elle pourrait être membre du groupe.'
        : `${input.unreachable} filiales ne sont pas lues, faute d’accès\u00a0: elles ne sont pas dans la simulation, même si elles pourraient être membres du groupe.`,
    )
  }

  // 3. Résultat d'ensemble.
  const adjustments: IntegrationAdjustment[] = []
  const established = input.membersForMoreThanOneExercice === true
  let firstExerciceDividends = false
  for (const d of input.dividends) {
    if (!memberIds.has(d.receiverId) || !memberIds.has(d.payerId) || d.cents <= 0) continue
    // What the law gives for the exercice simulated, and once the companies are members for more than one exercice
    const effect = groupDividendEffect(asOf, d.cents, d.parentRegime, established)
    const later = established ? effect : groupDividendEffect(asOf, d.cents, d.parentRegime, true)
    const cents = later.amountCents
    if (effect.amountCents !== later.amountCents) {
      // First exercice of the group: neither the reduced quote-part nor the deduction (art. 216, I, 1°; art. 223 B).
      firstExerciceDividends = true
      adjustments.push({
        id: `dividends-${d.receiverId}-${d.payerId}`,
        label: `Dividendes de ${nameOf(d.payerId)} à ${nameOf(d.receiverId)}\u00a0: aucun retraitement le premier exercice du groupe`,
        amountCents: 0,
        origin: 'info',
        detail: d.parentRegime
          ? `Sur ${formatCentsFr(d.cents)} de dividendes, la quote-part de frais et charges reste de ${percentFr(later.outsideRate)} tant que les deux sociétés ne sont pas membres du groupe depuis plus d’un exercice\u00a0; ensuite elle passe à ${percentFr(later.groupRate)} (${formatCentsFr(cents)} sur le résultat d’ensemble).`
          : `Dividendes hors régime mère-fille\u00a0: ils restent imposés tant que les deux sociétés ne sont pas membres du groupe depuis plus d’un exercice\u00a0; ensuite ${percentFr(later.deductedRate)} en sont déduits (${formatCentsFr(cents)} sur le résultat d’ensemble).`,
        source: d.parentRegime ? 'cgi216' : 'cgi223',
      })
      continue
    }
    if (d.parentRegime && effect.costShareDeductedCents > 0) {
      adjustments.push({
        id: `dividends-${d.receiverId}-${d.payerId}`,
        label: `Dividendes de ${nameOf(d.payerId)} à ${nameOf(d.receiverId)}\u00a0: quote-part de frais et charges retranchée`,
        amountCents: cents,
        origin: 'books',
        detail: `Sur ${formatCentsFr(d.cents)} de dividendes, la quote-part de frais et charges de ${percentFr(effect.outsideRate)} est retranchée du résultat d’ensemble (CGI, art. 223 B).`,
        source: 'cgi223',
      })
    } else if (d.parentRegime) {
      adjustments.push({
        id: `dividends-${d.receiverId}-${d.payerId}`,
        label: `Dividendes de ${nameOf(d.payerId)} à ${nameOf(d.receiverId)}\u00a0: quote-part de ${percentFr(effect.groupRate)} au lieu de ${percentFr(effect.outsideRate)}`,
        amountCents: cents,
        origin: 'books',
        detail: `Sur ${formatCentsFr(d.cents)} de dividendes, la quote-part de frais et charges passe de ${percentFr(effect.outsideRate)} à ${percentFr(effect.groupRate)}.`,
        source: 'bofipDividendes',
      })
    } else {
      adjustments.push({
        id: `dividends-${d.receiverId}-${d.payerId}`,
        label: `Dividendes de ${nameOf(d.payerId)} à ${nameOf(d.receiverId)} hors régime mère-fille\u00a0: déduits à ${percentFr(effect.deductedRate)}`,
        amountCents: cents,
        origin: 'books',
        detail: `Dividendes entre sociétés du groupe imposés dans le résultat de la société qui les reçoit\u00a0: ${percentFr(effect.deductedRate)} en sont déduits.`,
        source: 'cgi223',
      })
    }
  }
  if (firstExerciceDividends) {
    warnings.push(
      'Dividendes entre sociétés du groupe\u00a0: la quote-part réduite et la déduction ne valent que pour des sociétés membres du groupe depuis plus d’un exercice (CGI, art. 216, I, 1° et 223 B). La simulation est celle du premier exercice du groupe\u00a0; indiquez que le groupe existe depuis plus d’un exercice pour les appliquer.',
    )
  }
  for (const f of input.managementFees) {
    if (!memberIds.has(f.sellerId) || !memberIds.has(f.buyerId)) continue
    const gap = f.revenueCents - f.chargeCents
    adjustments.push({
      id: `fees-${f.sellerId}-${f.buyerId}`,
      label: `Frais de gestion de ${nameOf(f.sellerId)} à ${nameOf(f.buyerId)}\u00a0: neutres dans le résultat d’ensemble`,
      amountCents: 0,
      origin: 'info',
      detail:
        gap === 0
          ? `Produit chez ${nameOf(f.sellerId)} et charge chez ${nameOf(f.buyerId)} pour le même montant\u00a0: ils s’annulent dans la somme, sans retraitement.`
          : `Les deux livres ne concordent pas (écart de ${formatCentsFr(gap)})\u00a0: à régulariser avant de conclure.`,
      source: 'cgi223',
    })
  }
  for (const m of MANUAL_NEUTRALISATIONS) {
    const typed = input.manual[m.id]
    adjustments.push({
      id: `manual-${m.id}`,
      label: m.label,
      amountCents: typed ?? 0,
      origin: typed === undefined ? 'info' : 'manual',
      detail: typed === undefined ? `Non calculé. ${m.hint}` : m.hint,
      source: m.source,
    })
  }

  const results = members.map((c) => ({ companyId: c.id, name: c.name, resultBeforeDeficitsCents: c.resultBeforeDeficitsCents }))
  const sumOfResultsCents = results.reduce((s, r) => s + r.resultBeforeDeficitsCents, 0)
  const resultBeforeDeficitsCents = roundToEuro(sumOfResultsCents + adjustments.reduce((s, a) => s + (a.origin === 'info' ? 0 : a.amountCents), 0), asOf)

  // 4. Deficits from before the group: each on its member's own profit, within the limit of art. 209, I
  // applied to that profit (CGI art. 223 I, 1, a and 4, Cgi_223_i.deficitsAnterieurs).
  const byCompany = members.map((c) => {
    const opening = c.deficitsOpeningCents
    const deficits = Math.max(opening ?? 0, 0)
    // Nothing to impute without deficits or without a profit of the member
    if (deficits === 0 || c.resultBeforeDeficitsCents <= 0) return { companyId: c.id, openingCents: opening, usableCents: 0 }
    const what = 'l’imputation des déficits antérieurs à l’intégration (CGI, art. 223 I)'
    // The article applies the limit of art. 209, I: both texts must hold a version on the day
    inForce(Cgi_223_i, what, asOf)
    inForce(Cgi_209, what, asOf)
    const law = Cgi_223_i.deficitsAnterieurs({ dateAppreciationIn: date(asOf), resultatDeLaSocieteIn: money(c.resultBeforeDeficitsCents), profitsRetranchesIn: money(0), pertesAjouteesIn: money(0), deficitsAnterieursALEntreeIn: money(deficits), abandonsProcedureIn: money(0) })
    return { companyId: c.id, openingCents: opening, usableCents: cents(law.deficitImpute) }
  })
  const openingCents = byCompany.reduce((s, b) => s + Math.max(b.openingCents ?? 0, 0), 0)
  const usableCents = byCompany.reduce((s, b) => s + b.usableCents, 0)
  const imputedCents = roundToEuro(usableCents, asOf)
  // The résultat d'ensemble adds the members' results after their own deficits: a loss left carries forward at the group level (art. 223 C).
  const afterDeficitsCents = resultBeforeDeficitsCents - imputedCents
  const groupDeficitCents = afterDeficitsCents < 0 ? -afterDeficitsCents : 0
  if (members.some((c) => c.deficitsOpeningCents === null)) {
    warnings.push('Les déficits antérieurs d’une société ne sont pas connus (sa page Impôt sur les sociétés)\u00a0: comptés à zéro.')
  }

  // 5. IS of the group, once.
  const turnoverCents = members.reduce((s, c) => s + Math.max(c.turnoverCents, 0), 0)
  const taxableProfitCents = Math.max(afterDeficitsCents, 0)
  const group = possible ? taxOfGroup(asOf, taxableProfitCents, turnoverCents, parent) : null
  const separateTotalCents = members.reduce((s, c) => s + c.separateTaxCents + c.separateSocialCents, 0)
  if (possible && group?.reducedRate.eligible === null) {
    warnings.push('Les conditions de capital de la holding pour le taux réduit ne sont pas renseignées (sa page Impôt sur les sociétés)\u00a0: l’impôt du groupe est calculé au taux normal.')
  }
  if (!possible) {
    warnings.push(parentOk ? 'Aucune filiale lue ne remplit les conditions\u00a0: pas de groupe à simuler.' : 'La holding ne peut pas être tête de groupe\u00a0: voyez les conditions.')
  }

  const used = new Set<IntegrationSourceKey>(['cgi223A', 'cgiAnn3', 'cgi223', 'bofipDetention', 'bofipExercices', 'cgi216', 'bofipDividendes', 'cgi209', 'cgi219', 'cgi235terZC', 'ce2025'])
  return {
    possible,
    checks: parentChecks,
    members: memberships,
    results,
    sumOfResultsCents,
    adjustments,
    resultBeforeDeficitsCents,
    deficits: { openingCents, usableCents, imputedCents, groupDeficitCents, byCompany },
    turnoverCents,
    group,
    separateTotalCents: possible ? separateTotalCents : 0,
    savingCents: possible && group ? separateTotalCents - group.totalCents : 0,
    warnings,
    notice: INTEGRATION_NOTICE,
    sources: [...used].map((id) => ({ id, ...INTEGRATION_SOURCES[id], label: sourceLabel(id, asOf) })),
  }
}
