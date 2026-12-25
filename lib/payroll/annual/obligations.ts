/**
 * The yearly and headcount-threshold payroll obligations of a calendar year
 * (docs/paie.md, "Obligations liées à l'effectif"), each decided by the
 * compiled modules of @kledg/law:
 *
 * - employment of disabled workers (OETH): Travail_l5212_1.assujettissement,
 *   Travail_l5212_2.taux, Travail_d5212_2.nombreObligatoire, the contribution
 *   of Travail_d5212_20 with the deductions of D5212-22 to D5212-24, from the
 *   threshold of Travail_l5212_1.seuilEffectif, declared in the DSN of the
 *   period of Travail_d5212_8.periodeDeDeclaration
 *   (Securite_sociale_r133_14.echeanceDsn);
 * - participation: Travail_l3322_2.obligation, Travail_l3324_1.reserveSpeciale;
 * - value sharing of companies of 11 employees: Loi_2023_1107_5.obligation;
 * - construction effort (PEEC): Construction_et_de_l_habitation_l313_1.obligation,
 *   Construction_et_de_l_habitation_l313_4.cotisation (investment and 2485-SD);
 * - contribution supplémentaire à l'apprentissage (CSA): employerThresholds and
 *   thresholdCrossing (lib/payroll/headcount.ts), Travail_l6242_1.seuilTauxMajore
 *   (the higher rates above 2 000) and Travail_l6242_1.contribution;
 * - tax on foreign workers: Entree_..._l436_10.taxe, Entree_..._d436_2.declaration,
 *   the SMIC of lib/payroll/minimum-wage.ts;
 * - compte professionnel de prévention (C2P): Travail_d4163_2.exposition,
 *   declared in the DSN of the pay Travail_r4163_8.declaration gives,
 *   correctable until its rectificationJusquAu;
 * - BTP paid leave fund: Travail_d3141_12.caisse;
 * - filing of apprenticeship contracts: Travail_d6224_1.transmission.
 *
 * The headcounts are the averages of the months of each calendar year
 * (CSS art. L130-1, I and R130-1: lib/annexe/headcount.ts computes them
 * from the contracts with annualHeadcount and monthlyHeadcountShare). The
 * headcount of a year under L130-1 is the average of the year before; the
 * OETH counts the year of the declaration's year before (C. trav. art.
 * D5212-1), so the average of the year itself, and so does the CSA (L6242-1:
 * the headcount of the reference year). Pure, client-safe.
 */

import * as Construction_et_de_l_habitation_l313_1 from '@kledg/law/Construction_et_de_l_habitation_l313_1'
import * as Construction_et_de_l_habitation_l313_4 from '@kledg/law/Construction_et_de_l_habitation_l313_4'
import * as Construction_et_de_l_habitation_l313_5 from '@kledg/law/Construction_et_de_l_habitation_l313_5'
import * as Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_1 from '@kledg/law/Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_1'
import * as Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2 from '@kledg/law/Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2'
import * as Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_l436_10 from '@kledg/law/Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_l436_10'
import * as Loi_2023_1107_5 from '@kledg/law/Loi_2023_1107_5'
import * as Securite_sociale_l130_1 from '@kledg/law/Securite_sociale_l130_1'
import * as Securite_sociale_l133_10 from '@kledg/law/Securite_sociale_l133_10'
import * as Securite_sociale_r133_14 from '@kledg/law/Securite_sociale_r133_14'
import * as Securite_sociale_r243_6 from '@kledg/law/Securite_sociale_r243_6'
import * as Travail_d3141_12 from '@kledg/law/Travail_d3141_12'
import * as Travail_d4163_2 from '@kledg/law/Travail_d4163_2'
import * as Travail_d5212_2 from '@kledg/law/Travail_d5212_2'
import * as Travail_d5212_3 from '@kledg/law/Travail_d5212_3'
import * as Travail_d5212_8 from '@kledg/law/Travail_d5212_8'
import * as Travail_d5212_20 from '@kledg/law/Travail_d5212_20'
import * as Travail_d5212_21 from '@kledg/law/Travail_d5212_21'
import * as Travail_d5212_22 from '@kledg/law/Travail_d5212_22'
import * as Travail_d5212_23 from '@kledg/law/Travail_d5212_23'
import * as Travail_d5212_24 from '@kledg/law/Travail_d5212_24'
import * as Travail_d6224_1 from '@kledg/law/Travail_d6224_1'
import * as Travail_l3133_1 from '@kledg/law/Travail_l3133_1'
import * as Travail_l3322_2 from '@kledg/law/Travail_l3322_2'
import * as Travail_l3324_1 from '@kledg/law/Travail_l3324_1'
import * as Travail_l5212_1 from '@kledg/law/Travail_l5212_1'
import * as Travail_l5212_2 from '@kledg/law/Travail_l5212_2'
import * as Travail_l6242_1 from '@kledg/law/Travail_l6242_1'
import * as Travail_r4163_8 from '@kledg/law/Travail_r4163_8'
import { UNIT, cents, date, int, integer, isoDate, money, optional, textInForce, type CDate, type Versioned } from '@kledg/law/valeurs'
import { textSources, versionSource, type TextSource } from '@/lib/law/text-source'
import { bpOf, percentOf4, quantity, quantityOf } from '@/lib/law/numbers'
import { minimumWage } from '../minimum-wage'
import { employerThresholds, thresholdCrossing } from '../headcount'
import { formatBp, formatEuros, formatLawDay, formatPercent } from '@/lib/utils/law-format'
import type { PayrollAnnualFacts } from './facts'
import type { YearHeadcount } from '../headcount'

// LAW-MISSING: the month of the DSN that carries the contribution supplémentaire à l'apprentissage (DSN of April of the next year, URSSAF), no article in @kledg/law.
const CSA_DSN_MONTH = '04'

export const ANNUAL_OBLIGATION_IDS = ['oeth', 'participation', 'value-sharing', 'peec', 'csa', 'foreign-worker-tax', 'c2p', 'paid-leave-fund', 'apprentice-contract'] as const
export type AnnualObligationId = (typeof ANNUAL_OBLIGATION_IDS)[number]

export const ANNUAL_OBLIGATION_TITLES: Record<AnnualObligationId, string> = {
  oeth: 'Obligation d’emploi des travailleurs handicapés (OETH)',
  participation: 'Participation des salariés aux résultats',
  'value-sharing': 'Partage de la valeur (entreprises de 11 salariés et plus)',
  peec: 'Participation à l’effort de construction (PEEC)',
  csa: 'Contribution supplémentaire à l’apprentissage (CSA)',
  'foreign-worker-tax': 'Taxe sur l’emploi de travailleurs étrangers',
  c2p: 'Compte professionnel de prévention (C2P)',
  'paid-leave-fund': 'Caisse de congés payés du BTP',
  'apprentice-contract': 'Dépôt des contrats d’apprentissage',
}

/** The rule ids of the deadline calendar of these obligations (lib/payroll/annual/rules.ts). */
export type AnnualPayrollRuleId = 'paie-oeth' | 'paie-peec-investissement' | 'paie-peec-2485' | 'paie-csa' | 'paie-taxe-etrangers' | 'paie-c2p' | 'paie-contrat-apprentissage'

/** A deadline dated by @kledg/law, as the calendar engine takes it (DeadlineInput.lawDated). */
export interface AnnualPayrollDeadline {
  key: string
  ruleId: AnnualPayrollRuleId
  legalDate: string
  label: string
  form: string
  note: string
}

export type { YearHeadcount } from '../headcount'

/** The exercise opened in the year, with what the books give for participation and value sharing (loaded only when needed). */
export interface ExerciseFacts {
  startDate: string
  endDate: string
  /** B, C, S and VA of C. trav. art. L3324-1 for the exercise; null: not loaded or not computable. */
  participation: { netProfitCents: number; equityCents: number; salariesCents: number; valueAddedCents: number } | null
  /** Net tax profits and turnovers of the three exercises before, most recent first; null: not loaded. */
  lastThree: { profitsCents: number[]; turnoversCents: number[] } | null
}

export interface AnnualPayrollInput {
  year: number
  /** Average headcounts by calendar year (null: unknown), for the year and the six before. */
  headcounts: Readonly<Record<number, YearHeadcount | null>>
  facts: PayrollAnnualFacts
  /** Gross pay of the year (payslips), the base of the PEEC and the CSA; null when unknown. */
  payCents: number | null
  /** The pay of a month is paid in the month (DSN due date). */
  paidInSameMonth: boolean
  vatRegime: VatRegime
  /** Liable to the taxe sur les salaires for the year (CGI art. 231); null when Kledg cannot tell. */
  payrollTaxLiable: boolean | null
  exercise: ExerciseFacts | null
}

export interface AnnualObligation {
  id: AnnualObligationId
  title: string
  /** true: due this year; false: the condition is not met; null: Kledg cannot tell (a fact or a rule is missing). */
  applies: boolean | null
  /** Why, in French (threshold and headcount). */
  reason: string
  /** What is due, in French: amounts, deadlines, what to do. */
  lines: string[]
  amountCents: number | null
  deadlines: Array<{ date: string; label: string }>
  sources: TextSource[]
}

export interface AnnualPayrollResult {
  year: number
  /** The averages Kledg used, most recent first. */
  headcounts: Array<{ year: number; value: number | null; from: YearHeadcount['from'] | null }>
  obligations: AnnualObligation[]
  deadlines: AnnualPayrollDeadline[]
  /** For the loader: the exercise data to load, then compute again. */
  needs: { participationFinancials: boolean; valueSharingProfits: boolean; payrollTax: boolean }
}

const fmt = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')
const people = (n: number) => `${fmt(n)}\u00a0salarié${n >= 2 ? 's' : ''}`
const sourcesOf = (...lists: ReadonlyArray<readonly TextSource[]>) =>
  lists
    .flat()
    .map((s) => ({ label: s.label, url: s.url }))
    .filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
const noRule = (what: string, day: string) => `Kledg ne connaît pas la règle ${what} au ${formatLawDay(day)}.`

/** The average of a year, or null. */
const avg = (input: AnnualPayrollInput, year: number) => input.headcounts[year]?.value ?? null

/** The averages of the `n` years before `year`, most recent first; null when one is unknown. */
function before(input: AnnualPayrollInput, year: number, n = 5): number[] | null {
  const out: number[] = []
  for (let y = year - 1; y >= year - n; y--) {
    const h = input.headcounts[y]
    if (h === null || h === undefined) return null
    if (h.from === 'none') break // the employer did not exist yet
    out.push(h.value)
  }
  return out
}

interface Crossing {
  applies: boolean | null
  reached: boolean
  headcount: number | null
  sources: TextSource[]
  why: string
}

/** A threshold under the five years of CSS L130-1, II (thresholdCrossing), on the headcount `headcount` and the five years before `year`. */
function crossing(input: AnnualPayrollInput, asOf: string, threshold: number, headcount: number | null, previousOf: number): Crossing {
  if (headcount === null) return { applies: null, reached: false, headcount, sources: [], why: 'Effectif inconnu\u00a0: des salaires sont comptabilisés sans contrat de travail dans la paie de Kledg.' }
  const previous = before(input, previousOf)
  const crossed = thresholdCrossing(asOf, threshold, headcount, previous ?? [])
  if (!crossed) return { applies: null, reached: false, headcount, sources: [], why: noRule('du franchissement des seuils d’effectif', asOf) }
  const law = { ...crossed, sources: textSources(asOf, [['Code de la sécurité sociale, art. L130-1, II', Securite_sociale_l130_1]]) }
  if (law.reachedThisYear && previous === null) {
    return { applies: null, reached: true, headcount, sources: law.sources, why: `Effectif de ${fmt(headcount)}, au moins ${threshold}\u00a0; les effectifs des cinq années précédentes sont inconnus (saisissez-les dans les réglages de la paie), le seuil ne compte qu’atteint cinq années civiles consécutives (CSS, art. L130-1, II).` }
  }
  const why = !law.reachedThisYear
    ? `Effectif de ${fmt(headcount)}, sous le seuil de ${threshold}\u00a0salariés.`
    : law.applies
      ? `Effectif de ${fmt(headcount)}, au moins ${threshold}\u00a0salariés depuis cinq années civiles consécutives (CSS, art. L130-1, II).`
      : `Effectif de ${fmt(headcount)}, au moins ${threshold}\u00a0salariés, mais pas depuis cinq années civiles consécutives\u00a0: le seuil ne s’applique pas encore (CSS, art. L130-1, II).`
  return { applies: law.applies, reached: law.reachedThisYear, headcount, sources: law.sources, why }
}

/**
 * The DSN of a period (yyyy-mm): the due date of CSS art. R243-6 and the last day to send it (R133-14, I). The rule
 * takes a whole headcount: its whole part reaches the same thresholds (payslipHeadcount of lib/payroll/headcount.ts).
 */
function dsnOf(period: string, headcount: number, paidInSameMonth: boolean) {
  const asOf = `${period}-01`
  if (!textInForce(Securite_sociale_r133_14, asOf)) return null
  const r = Securite_sociale_r133_14.echeanceDsn({ dateAppreciationIn: date(asOf), effectifIn: integer(Math.floor(headcount), 'headcount'), paieMemeMoisIn: paidInSameMonth })
  const dueDate = optional(r.echeanceR243_6)
  const deadline = optional(r.dateLimite)
  if (!dueDate || !deadline) return null
  return {
    dueDate: isoDate(dueDate),
    deadline: isoDate(deadline),
    sources: textSources(asOf, [
      ['CSS, art. R133-14, I', Securite_sociale_r133_14],
      ['CSS, art. R243-6, II', Securite_sociale_r243_6],
      ['C. trav., art. L3133-1', Travail_l3133_1],
    ]),
  }
}

const MONTH_NAMES = ['de janvier', 'de février', 'de mars', 'd’avril', 'de mai', 'de juin', 'de juillet', 'd’août', 'de septembre', 'd’octobre', 'de novembre', 'de décembre']
/** "DSN d’avril 2027" for the period 2027-04. */
const dsnName = (period: string) => `DSN ${MONTH_NAMES[Number(period.slice(5, 7)) - 1]} ${period.slice(0, 4)}`

/** The headcount from which a yearly obligation applies on `asOf`, as the seuilEffectif of its article sets it; null when @kledg/law has no rule. */
function thresholdOf(label: string, module: Versioned<string>, seuilEffectif: (input: { dateAppreciationIn: CDate }) => { applicable: boolean; seuil: bigint }, asOf: string) {
  if (!textInForce(module, asOf)) return null
  const r = seuilEffectif({ dateAppreciationIn: date(asOf) })
  return r.applicable ? { threshold: int(r.seuil), sources: textSources(asOf, [[label, module]]) } : null
}

function oeth(input: AnnualPayrollInput, deadlines: AnnualPayrollDeadline[]): AnnualObligation {
  const y = input.year
  const asOf = `${y}-12-31`
  const base = { id: 'oeth' as const, title: ANNUAL_OBLIGATION_TITLES.oeth, lines: [] as string[], amountCents: null as number | null, deadlines: [] as AnnualObligation['deadlines'] }
  const headcount = avg(input, y)
  const threshold = thresholdOf('Code du travail, art. L5212-1', Travail_l5212_1, Travail_l5212_1.seuilEffectif, asOf)
  if (!threshold) return { ...base, applies: null, reason: noRule('du seuil de l’obligation d’emploi des travailleurs handicapés', asOf), sources: [] }
  const c = crossing(input, asOf, threshold.threshold, headcount, y)
  if (headcount === null) return { ...base, applies: null, reason: c.why, sources: [] }
  if (!textInForce(Travail_l5212_1, asOf)) return { ...base, applies: null, reason: noRule('de l’obligation d’emploi des travailleurs handicapés', asOf), sources: c.sources }
  const day = date(asOf)
  const effectif = quantity(headcount, 'headcount')
  const law = Travail_l5212_1.assujettissement({ dateAppreciationIn: day, effectifIn: effectif, seuilVingtFranchiIn: c.applies === true })
  const rateBp = bpOf(Travail_l5212_2.taux({ dateAppreciationIn: day }).taux)
  const requiredCount = textInForce(Travail_d5212_2, asOf) ? int(Travail_d5212_2.nombreObligatoire({ dateAppreciationIn: day, effectifAssujettissementIn: effectif }).nombreDu) : null
  const lawSources = textSources(asOf, [
    ['Code du travail, art. L5212-1', Travail_l5212_1],
    ['Code du travail, art. L5212-2', Travail_l5212_2],
    ['Code du travail, art. D5212-2', Travail_d5212_2],
  ])
  const sources = sourcesOf(c.sources, lawSources)
  const declares = law.declarationObligatoire ? ' Chaque employeur déclare tout de même chaque mois ses bénéficiaires de l’obligation d’emploi dans la DSN.' : ''
  if (!law.assujetti) return { ...base, applies: c.applies === null ? null : false, reason: `${c.why}${declares}`, sources }
  const wage = minimumWage(asOf)
  if (!wage) return { ...base, applies: true, reason: c.why, lines: [noRule('du SMIC', asOf)], sources }
  const contribution = oethContribution(asOf, headcount, input.facts, wage.hourlyCents)
  const lines = [`Taux d’emploi de ${formatBp(rateBp)}\u00a0: ${requiredCount ?? '?'} bénéficiaire${(requiredCount ?? 0) >= 2 ? 's' : ''} à employer.`]
  let amountCents: number | null = null
  if (contribution) {
    amountCents = contribution.dueCents
    lines.push(
      contribution.missing > 0
        ? `${fmt(contribution.missing)} bénéficiaire${contribution.missing >= 2 ? 's' : ''} manquant${contribution.missing >= 2 ? 's' : ''} (${fmt(contribution.beneficiaries)} déclaré${contribution.beneficiaries >= 2 ? 's' : ''}) à ${contribution.wageMultiple} fois le SMIC horaire\u00a0: contribution de ${formatEuros(contribution.grossCents)} avant déductions, ${formatEuros(contribution.dueCents)} due.`
        : `Obligation remplie avec ${fmt(contribution.beneficiaries)} bénéficiaire${contribution.beneficiaries >= 2 ? 's' : ''}\u00a0: pas de contribution.`,
    )
  } else lines.push(noRule('de la contribution OETH', asOf))
  // The DSN of the declaration (C. trav. art. D5212-8), by the rule in force when the year ends.
  const period = declarationPeriodOf(`${y + 1}-01-01`, y)
  const dsn = period ? dsnOf(period.period, headcount, input.paidInSameMonth) : null
  if (!period) lines.push(noRule('de la DSN de la déclaration annuelle (C. trav., art. D5212-8)', `${y + 1}-01-01`))
  const dated: AnnualObligation['deadlines'] = []
  if (dsn && period) {
    const label = `Déclaration annuelle de l’obligation d’emploi des travailleurs handicapés de ${y} (${dsnName(period.period)})`
    dated.push({ date: dsn.deadline, label })
    lines.push(`À déclarer, avec la contribution, dans la ${dsnName(period.period)}, au plus tard le ${formatLawDay(dsn.deadline)} (C. trav., art. D5212-8).`)
    deadlines.push({ key: String(y), ruleId: 'paie-oeth', legalDate: dsn.dueDate, label, form: 'DSN (DOETH)', note: `${amountCents ? `Contribution\u00a0: ${formatEuros(amountCents)}. ` : ''}Détail sur la page Paie. Kledg ne dépose rien.` })
  }
  return { ...base, applies: true, reason: c.why, lines, amountCents, deadlines: dated, sources: sourcesOf(threshold.sources, sources, contribution ? contribution.sources : [], wage.sources, period ? period.sources : []) }
}

// LAW-IN-KLEDG: the OETH contribution due is that of D5212-20 less the deductions of D5212-22 (whose rate depends on
// beneficiaries reaching half the rate of L5212-2), D5212-23 and D5212-24 (from 2021), never below zero; C. trav. art.
// D5212-3, D5212-20 to D5212-24, L5212-2.
/** The OETH contribution of the year (`asOf` its last day), null before D5212-20 holds. */
function oethContribution(asOf: string, headcount: number, f: PayrollAnnualFacts, hourlyMinimumWageCents: number) {
  if (!textInForce(Travail_d5212_20, asOf)) return null
  const day = date(asOf)
  const effectif = quantity(headcount, 'headcount')
  const beneficiaries = Travail_d5212_3.effectifBeneficiaires({
    dateAppreciationIn: day,
    beneficiairesMoinsDe50AnsIn: quantity(f.disabledBeneficiaries, 'disabledBeneficiaries'),
    beneficiaires50AnsEtPlusIn: quantity(f.disabledBeneficiaries50AndOver, 'disabledBeneficiaries50AndOver'),
  }).effectif
  const smic = money(hourlyMinimumWageCents, 'hourlyMinimumWageCents')
  const c = Travail_d5212_20.contribution({
    dateAppreciationIn: day,
    effectifAssujettissementIn: effectif,
    beneficiairesEmployesIn: beneficiaries,
    smicHoraireIn: smic,
    aucunBeneficiaireEmployeTroisAnsIn: f.noDisabledActionThreeYears,
    aucunAccordL5212_8TroisAnsIn: f.noDisabledActionThreeYears,
    contratsQuatreAnsIn: money(0),
  })
  const rate = Travail_l5212_2.taux({ dateAppreciationIn: day }).taux
  const two = BigInt(2)
  const halfRate = beneficiaries.num * two * rate.den * effectif.den >= rate.num * effectif.num * beneficiaries.den
  const contracts = Travail_d5212_22.deductionContrats({ dateAppreciationIn: day, prixNetDesCoutsIn: money(f.shelteredContractsNetCents, 'shelteredContractsNetCents'), contributionAvantDeductionsIn: c.contribution, auMoinsMoitieDuTauxIn: halfRate }).deduction
  const expenses = Travail_d5212_23.deductionDepenses({ dateAppreciationIn: day, depensesIn: money(f.disabledExpensesCents, 'disabledExpensesCents'), contributionAvantDeductionsIn: c.contribution }).deduction
  const jobs = textInForce(Travail_d5212_24, asOf)
    ? Travail_d5212_24.deductionEmplois({ dateAppreciationIn: day, effectifEmploisAptitudeIn: quantity(f.aptitudeJobsHeadcount, 'aptitudeJobsHeadcount'), smicHoraireIn: smic }).deduction
    : BigInt(0)
  const due = c.contribution - contracts - expenses - jobs
  return {
    beneficiaries: quantityOf(beneficiaries),
    missing: quantityOf(c.manquants),
    wageMultiple: quantityOf(c.multipleSmic),
    grossCents: cents(c.contribution),
    dueCents: cents(due > BigInt(0) ? due : BigInt(0)),
    sources: textSources(asOf, [
      ['Code du travail, art. D5212-20', Travail_d5212_20],
      ['Code du travail, art. D5212-3', Travail_d5212_3],
      ['Code du travail, art. D5212-21', Travail_d5212_21],
      ['Code du travail, art. D5212-22', Travail_d5212_22],
      ['Code du travail, art. D5212-23', Travail_d5212_23],
      ['Code du travail, art. D5212-24', Travail_d5212_24],
    ]),
  }
}

/** The DSN period (yyyy-mm) of the yearly OETH declaration of `year`, by the rule in force on `asOf` (C. trav. art. D5212-8). */
function declarationPeriodOf(asOf: string, year: number) {
  if (!textInForce(Travail_d5212_8, asOf)) return null
  const r = Travail_d5212_8.periodeDeDeclaration({ dateAppreciationIn: date(asOf), anneeIn: integer(year, 'year') })
  return { period: isoDate(r.periodeDEmploi).slice(0, 7), sources: textSources(asOf, [['Code du travail, art. D5212-8', Travail_d5212_8]]) }
}

/** Consecutive calendar years, up to `year`, whose L130-1 headcount (average of the year before) reaches `threshold`. */
function consecutiveYears(input: AnnualPayrollInput, year: number, threshold: number): number | null {
  let n = 0
  for (let y = year; y > year - 10; y--) {
    const h = input.headcounts[y - 1]
    if (h === null || h === undefined) return n === 0 ? null : n
    if (h.from === 'none' || h.value < threshold) return n
    n++
  }
  return n
}

function participation(input: AnnualPayrollInput, needs: AnnualPayrollResult['needs']): AnnualObligation {
  const base = { id: 'participation' as const, title: ANNUAL_OBLIGATION_TITLES.participation, lines: [] as string[], amountCents: null as number | null, deadlines: [] }
  const ex = input.exercise
  if (!ex) return { ...base, applies: null, reason: `Aucun exercice ne s’ouvre en ${input.year} dans Kledg.`, sources: [] }
  const headcount = avg(input, input.year - 1)
  const threshold = thresholdOf('Code du travail, art. L3322-2', Travail_l3322_2, Travail_l3322_2.seuilEffectif, ex.startDate)
  if (!threshold) return { ...base, applies: null, reason: noRule('du seuil de la participation', ex.startDate), sources: [] }
  const atLeast = threshold.threshold
  const years = consecutiveYears(input, input.year, atLeast)
  if (years === null || headcount === null) return { ...base, applies: null, reason: 'Effectif inconnu\u00a0: saisissez les effectifs des années précédentes dans les réglages de la paie.', sources: [] }
  if (!textInForce(Travail_l3322_2, ex.startDate)) return { ...base, applies: null, reason: noRule('de la participation', ex.startDate), sources: [] }
  const law = {
    required: Travail_l3322_2.obligation({ dateAppreciationIn: date(ex.startDate), moisAuMoins50TroisExercicesIn: integer(0), anneesConsecutivesAuMoins50In: integer(years, 'years') }).obligation,
    sources: textSources(ex.startDate, [['Code du travail, art. L3322-2', Travail_l3322_2]]),
  }
  if (!law.required) {
    const reason = headcount < atLeast ? `Effectif de ${fmt(headcount)}, sous le seuil de ${atLeast}\u00a0salariés.` : `Effectif d’au moins ${atLeast}\u00a0salariés depuis ${years} année${years >= 2 ? 's' : ''} seulement\u00a0: la participation s’impose après cinq années civiles consécutives (CSS, art. L130-1, II).`
    return { ...base, applies: false, reason, sources: law.sources }
  }
  const reason = `Effectif d’au moins ${atLeast}\u00a0salariés depuis ${years} années civiles consécutives\u00a0: la participation est obligatoire pour l’exercice ouvert le ${formatLawDay(ex.startDate)}.`
  needs.participationFinancials = true
  if (!ex.participation) return { ...base, applies: true, reason, lines: ['Kledg ne peut pas calculer la réserve spéciale de participation\u00a0: le résultat fiscal ou les comptes de l’exercice manquent.'], sources: law.sources }
  const p = ex.participation
  if (!textInForce(Travail_l3324_1, ex.endDate)) return { ...base, applies: true, reason, lines: [noRule('de la réserve spéciale de participation', ex.endDate)], sources: law.sources }
  const reserve = {
    reserveCents: cents(
      Travail_l3324_1.reserveSpeciale({ dateAppreciationIn: date(ex.endDate), beneficeNetIn: money(p.netProfitCents, 'netProfitCents'), capitauxPropresIn: money(p.equityCents, 'equityCents'), salairesIn: money(p.salariesCents, 'salariesCents'), valeurAjouteeIn: money(p.valueAddedCents, 'valueAddedCents') }).reserve,
    ),
    sources: textSources(ex.endDate, [['Code du travail, art. L3324-1', Travail_l3324_1]]),
  }
  return {
    ...base,
    applies: true,
    reason,
    amountCents: reserve.reserveCents,
    lines: [
      `Réserve spéciale de participation de l’exercice clos le ${formatLawDay(ex.endDate)}\u00a0: ${formatEuros(reserve.reserveCents)} (½ × (bénéfice net ${formatEuros(p.netProfitCents)} − 5\u00a0% des capitaux propres ${formatEuros(p.equityCents)}) × salaires ${formatEuros(p.salariesCents)} / valeur ajoutée ${formatEuros(p.valueAddedCents)}).`,
      'Un accord de participation se conclut avec les salariés\u00a0; la réserve se comptabilise au compte 691.',
    ],
    sources: sourcesOf(law.sources, reserve.sources),
  }
}

function valueSharing(input: AnnualPayrollInput, participationDue: boolean, needs: AnnualPayrollResult['needs']): AnnualObligation {
  const base = { id: 'value-sharing' as const, title: ANNUAL_OBLIGATION_TITLES['value-sharing'], lines: [] as string[], amountCents: null, deadlines: [] }
  const ex = input.exercise
  if (!ex) return { ...base, applies: null, reason: `Aucun exercice ne s’ouvre en ${input.year} dans Kledg.`, sources: [] }
  const headcount = avg(input, input.year - 1)
  if (headcount === null) return { ...base, applies: null, reason: 'Effectif inconnu\u00a0: saisissez les effectifs des années précédentes dans les réglages de la paie.', sources: [] }
  const three = ex.lastThree
  // The headcount and participation conditions alone: the same rule on three exercises that meet the profit condition.
  if (!textInForce(Loi_2023_1107_5, ex.startDate)) return { ...base, applies: null, reason: noRule('du partage de la valeur', ex.startDate), sources: [] }
  const obligation = (profitsCents: readonly number[], turnoversCents: readonly number[], schemeInPlace: boolean) =>
    Loi_2023_1107_5.obligation({
      dateAppreciationIn: date(ex.startDate),
      effectifIn: quantity(headcount, 'headcount'),
      tenueALaParticipationIn: participationDue,
      beneficesTroisExercicesIn: profitsCents.map((c, i) => money(c, `profitsCents[${i}]`)),
      chiffresAffairesTroisExercicesIn: turnoversCents.map((c, i) => money(c, `turnoversCents[${i}]`)),
      dispositifEnPlaceIn: schemeInPlace,
      exclueIn: false,
    })
  const probe = obligation([1, 1, 1], [1, 1, 1], false)
  const r = obligation(three?.profitsCents ?? [], three?.turnoversCents ?? [], input.facts.valueSharingSchemeInPlace)
  const law = { experimentalPeriod: r.periodeExperimentale, profitCondition: r.conditionBenefice, required: r.obligation, sources: textSources(ex.startDate, [['Loi n° 2023-1107 du 29 novembre 2023, art. 5', Loi_2023_1107_5]]) }
  if (!law.experimentalPeriod) return { ...base, applies: false, reason: `L’exercice ouvert le ${formatLawDay(ex.startDate)} est hors de la période d’expérimentation (exercices ouverts du 1er janvier 2025 au 28 novembre 2028).`, sources: law.sources }
  if (!probe.concernee) {
    const reason = participationDue ? 'La société est soumise à la participation.' : `Effectif de ${fmt(headcount)}, sous le seuil de 11\u00a0salariés.`
    return { ...base, applies: false, reason, sources: law.sources }
  }
  if (!three) {
    needs.valueSharingProfits = true
    return { ...base, applies: null, reason: `Effectif de ${fmt(headcount)}, au moins 11\u00a0salariés\u00a0: Kledg n’a pas les résultats des trois exercices précédents.`, sources: law.sources }
  }
  if (!law.profitCondition) return { ...base, applies: false, reason: `Effectif de ${fmt(headcount)}, au moins 11\u00a0salariés, mais le bénéfice net fiscal n’a pas atteint 1\u00a0% du chiffre d’affaires trois exercices de suite.`, sources: law.sources }
  if (!law.required) return { ...base, applies: false, reason: 'Un dispositif de partage de la valeur s’applique déjà.', sources: law.sources }
  return {
    ...base,
    applies: true,
    reason: `Effectif de ${fmt(headcount)}, au moins 11\u00a0salariés, et un bénéfice net fiscal d’au moins 1\u00a0% du chiffre d’affaires trois exercices de suite.`,
    lines: [`Pour l’exercice ouvert le ${formatLawDay(ex.startDate)}, mettez en place un dispositif de partage de la valeur\u00a0: participation, intéressement, abondement à un plan d’épargne salariale ou prime de partage de la valeur. Le texte ne prévoit pas de sanction propre.`],
    sources: law.sources,
  }
}

function peec(input: AnnualPayrollInput, deadlines: AnnualPayrollDeadline[], needs: AnnualPayrollResult['needs']): AnnualObligation {
  const y = input.year
  const base = { id: 'peec' as const, title: ANNUAL_OBLIGATION_TITLES.peec, lines: [] as string[], amountCents: null as number | null, deadlines: [] as AnnualObligation['deadlines'] }
  const asOf = `${y + 1}-01-01`
  const threshold = thresholdOf('CCH, art. L313-1', Construction_et_de_l_habitation_l313_1, Construction_et_de_l_habitation_l313_1.seuilEffectif, asOf)
  if (!threshold) return { ...base, applies: null, reason: noRule('du seuil de la participation à l’effort de construction', asOf), sources: [] }
  const c = crossing(input, asOf, threshold.threshold, avg(input, y - 1), y - 1)
  c.sources = sourcesOf(threshold.sources, c.sources)
  if (c.applies !== true) return { ...base, applies: c.applies === null ? null : false, reason: c.why, sources: c.sources }
  needs.payrollTax = true
  if (input.payrollTaxLiable === null) return { ...base, applies: null, reason: `${c.why} Kledg ne sait pas si la société est redevable de la taxe sur les salaires de ${y}.`, sources: c.sources }
  if (input.payCents === null) return { ...base, applies: null, reason: `${c.why} Kledg ne connaît pas les rémunérations de ${y}.`, sources: c.sources }
  if (!textInForce(Construction_et_de_l_habitation_l313_1, asOf)) return { ...base, applies: null, reason: noRule('de la participation à l’effort de construction', asOf), sources: c.sources }
  const e = Construction_et_de_l_habitation_l313_1.obligation({
    dateAppreciationIn: date(asOf),
    effectifIn: quantity(0),
    seuilCinquanteFranchiIn: true,
    assujettiTaxeSurLesSalairesIn: input.payrollTaxLiable,
    employeurPublicAdministratifIn: false,
    regimeAgricoleIn: false,
    remunerationsIn: money(input.payCents, 'payCents'),
    excedentReporteIn: money(input.facts.constructionCarriedSurplusCents, 'constructionCarriedSurplusCents'),
  })
  const effort = { liable: e.assujetti, rateBp: bpOf(e.taux), minimumCents: cents(e.montantMinimum), remainingCents: cents(e.resteAInvestir), sources: textSources(asOf, [['CCH, art. L313-1', Construction_et_de_l_habitation_l313_1]]) }
  if (!effort.liable) return { ...base, applies: false, reason: `${c.why} La société n’est pas redevable de la taxe sur les salaires.`, sources: sourcesOf(c.sources, effort.sources) }
  const contribution = constructionContribution(`${y}-12-31`, input.payCents, effort.minimumCents, input.facts.constructionInvestedCents)
  const lines = [`Investissement de ${formatBp(effort.rateBp)} des rémunérations de ${y} (${formatEuros(input.payCents)})\u00a0: ${formatEuros(effort.minimumCents)}, ${formatEuros(effort.remainingCents)} après les excédents antérieurs.`]
  const dated: AnnualObligation['deadlines'] = []
  let amountCents: number | null = effort.remainingCents
  if (contribution) {
    dated.push({ date: contribution.investmentDeadline, label: `Investissement de la PEEC sur les rémunérations de ${y}` })
    deadlines.push({ key: String(y), ruleId: 'paie-peec-investissement', legalDate: contribution.investmentDeadline, label: `Participation à l’effort de construction sur les rémunérations de ${y}`, form: 'PEEC (Action Logement)', note: `Montant à investir\u00a0: ${formatEuros(effort.remainingCents)}. Kledg ne verse rien.` })
    lines.push(`À investir au plus tard le ${formatLawDay(contribution.investmentDeadline)}.`)
    if (contribution.shortfallCents > 0) {
      amountCents = effort.remainingCents
      dated.push({ date: contribution.filingDeadline, label: `Bordereau 2485-SD et cotisation de 2\u00a0% sur les rémunérations de ${y}` })
      deadlines.push({ key: String(y), ruleId: 'paie-peec-2485', legalDate: contribution.filingDeadline, label: `Bordereau 2485-SD de la participation à l’effort de construction de ${y}`, form: '2485-SD', note: `Si l’investissement n’est pas fait à temps\u00a0: cotisation de ${formatEuros(contribution.contributionCents)}. Kledg ne dépose rien.` })
      lines.push(`Faute d’investissement de ${formatEuros(contribution.shortfallCents)} à temps, cotisation de 2\u00a0% de ${formatEuros(contribution.contributionCents)} à déclarer sur le bordereau 2485-SD au plus tard le ${formatLawDay(contribution.filingDeadline)}.`)
    } else lines.push('Investissement saisi suffisant\u00a0: pas de cotisation de 2\u00a0%.')
  }
  return { ...base, applies: true, reason: c.why, lines, amountCents, deadlines: dated, sources: sourcesOf(c.sources, effort.sources, contribution ? contribution.sources : []) }
}

/** The 2 % contribution when the PEEC is not invested in time, and the deadlines of the investment and the 2485-SD (CCH art. L313-4, L313-5); `asOf` a day of the year of the pay. */
function constructionContribution(asOf: string, payCents: number, obligationCents: number, investedCents: number) {
  if (!textInForce(Construction_et_de_l_habitation_l313_4, asOf)) return null
  const r = Construction_et_de_l_habitation_l313_4.cotisation({ dateAppreciationIn: date(asOf), remunerationsIn: money(payCents, 'payCents'), obligationIn: money(obligationCents, 'obligationCents'), investiIn: money(investedCents, 'investedCents') })
  return {
    shortfallCents: cents(r.insuffisance),
    contributionCents: cents(r.cotisation),
    investmentDeadline: isoDate(r.dateLimiteInvestissement),
    filingDeadline: isoDate(r.dateLimiteBordereau),
    sources: textSources(asOf, [
      ['CCH, art. L313-4', Construction_et_de_l_habitation_l313_4],
      ['CCH, art. L313-5', Construction_et_de_l_habitation_l313_5],
    ]),
  }
}

function csa(input: AnnualPayrollInput, deadlines: AnnualPayrollDeadline[]): AnnualObligation {
  const y = input.year
  const asOf = `${y}-12-31`
  const base = { id: 'csa' as const, title: ANNUAL_OBLIGATION_TITLES.csa, lines: [] as string[], amountCents: null as number | null, deadlines: [] as AnnualObligation['deadlines'] }
  const headcount = avg(input, y)
  if (headcount === null) return { ...base, applies: null, reason: 'Effectif inconnu\u00a0: des salaires sont comptabilisés sans contrat de travail dans la paie de Kledg.', sources: [] }
  const previous = before(input, y)
  const thresholds = employerThresholds(asOf, headcount, previous ?? [])
  const measure = thresholds?.thresholds.find((t) => t.measure === 'additional_apprenticeship_contribution')
  if (!thresholds || !measure) return { ...base, applies: null, reason: noRule('du seuil de la contribution supplémentaire à l’apprentissage', asOf), sources: [] }
  const reached = `Effectif de ${fmt(headcount)}`
  if (!measure.reachedThisYear) return { ...base, applies: false, reason: `${reached}, sous le seuil de ${measure.threshold}\u00a0salariés.`, sources: sourcesOf(measure.source ? [measure.source] : [], thresholds.sources) }
  if (previous === null) return { ...base, applies: null, reason: `${reached}, au moins ${measure.threshold}\u00a0salariés\u00a0; les effectifs des cinq années précédentes sont inconnus (CSS, art. L130-1, II).`, sources: thresholds.sources }
  if (!measure.applies) return { ...base, applies: false, reason: `${reached}, au moins ${measure.threshold}\u00a0salariés, mais pas depuis cinq années civiles consécutives (CSS, art. L130-1, II).`, sources: thresholds.sources }
  if (input.payCents === null) return { ...base, applies: null, reason: `${reached}\u00a0: Kledg ne connaît pas les rémunérations de ${y}.`, sources: thresholds.sources }
  // LAW-IN-KLEDG: the higher rates apply strictly above the threshold of seuilTauxMajore (C. trav. art. L6242-1,
  // « excède »), the headcount of the year and of each of the five years before above it (CSS art. L130-1, II).
  const higherRule = textInForce(Travail_l6242_1, asOf) ? Travail_l6242_1.seuilTauxMajore({ dateAppreciationIn: date(asOf) }) : null
  const higher = higherRule?.applicable ? { threshold: int(higherRule.seuil), sources: textSources(asOf, [['Code du travail, art. L6242-1', Travail_l6242_1]]) } : null
  if (!higher) return { ...base, applies: null, reason: noRule('du seuil des taux majorés de la contribution supplémentaire à l’apprentissage', asOf), sources: thresholds.sources }
  const large = thresholdCrossing(asOf, higher.threshold, headcount, previous)
  const above = (h: number) => h > higher.threshold
  const r = Travail_l6242_1.contribution({
    dateAppreciationIn: date(asOf),
    auMoins250SalariesIn: true,
    plusDe2000SalariesIn: large !== null && large.applies && above(headcount) && previous.every(above),
    effectifIn: quantity(headcount, 'headcount'),
    effectifAlternantsIn: quantity(input.facts.workStudyHeadcount, 'workStudyHeadcount'),
    effectifAlternantsAnneePrecedenteIn: quantity(input.facts.previousWorkStudyHeadcount, 'previousWorkStudyHeadcount'),
    assietteIn: money(input.payCents, 'payCents'),
    alsaceMoselleIn: false,
  })
  if (!r.regleDansCeTexte) return { ...base, applies: null, reason: noRule('de la contribution supplémentaire à l’apprentissage', asOf), sources: thresholds.sources }
  const law = {
    quotaPercent: percentOf4(r.quotient),
    progressExemption: r.exonerationProgression,
    liable: r.redevable,
    ratePercent: percentOf4(r.taux),
    declaredBaseCents: cents(r.assietteDeclaree),
    declaredContributionCents: cents(r.montantDeclare),
    sources: [versionSource('Code du travail, art. L6242-1', Travail_l6242_1.versions, r.texte.tag), ...textSources(asOf, [['Code de la sécurité sociale, art. L133-10', Securite_sociale_l133_10]])].filter((x) => x !== null),
  }
  const sources = sourcesOf(thresholds.sources, higher.sources, law.sources)
  const quota = `${reached}, au moins ${measure.threshold}\u00a0salariés depuis cinq ans, avec ${formatPercent(law.quotaPercent)} d’alternants`
  if (!law.liable) return { ...base, applies: false, reason: `${quota}${law.progressExemption ? ', en progression d’au moins 10\u00a0%' : ''}\u00a0: pas de contribution.`, sources }
  const csaPeriod = `${y + 1}-${CSA_DSN_MONTH}`
  const dsn = dsnOf(csaPeriod, headcount, input.paidInSameMonth)
  const lines = [`Contribution de ${formatPercent(law.ratePercent)} sur ${formatEuros(law.declaredBaseCents)}\u00a0: ${formatEuros(law.declaredContributionCents)}.`]
  const dated: AnnualObligation['deadlines'] = []
  if (dsn) {
    const label = `Contribution supplémentaire à l’apprentissage de ${y} (${dsnName(csaPeriod)})`
    dated.push({ date: dsn.deadline, label })
    lines.push(`À déclarer dans la ${dsnName(csaPeriod)}, au plus tard le ${formatLawDay(dsn.deadline)}.`)
    deadlines.push({ key: String(y), ruleId: 'paie-csa', legalDate: dsn.dueDate, label, form: 'DSN (CSA)', note: `Montant\u00a0: ${formatEuros(law.declaredContributionCents)}. Kledg ne dépose rien.` })
  }
  return { ...base, applies: true, reason: `${quota}, sous le quota de 5\u00a0%.`, lines, amountCents: law.declaredContributionCents, deadlines: dated, sources }
}

function foreignWorkers(input: AnnualPayrollInput, deadlines: AnnualPayrollDeadline[]): AnnualObligation {
  const base = { id: 'foreign-worker-tax' as const, title: ANNUAL_OBLIGATION_TITLES['foreign-worker-tax'] }
  const workers = input.facts.foreignWorkers
  if (workers.length === 0) return { ...base, applies: false, reason: `Aucun travailleur étranger embauché ou autorisé à travailler en ${input.year} saisi.`, lines: [], amountCents: null, deadlines: [], sources: [] }
  const lines: string[] = []
  const dated: AnnualObligation['deadlines'] = []
  const byDeadline = new Map<string, { cents: number; names: string[] }>()
  let total = 0
  let sources: TextSource[] = []
  let unknown = false
  for (const w of workers) {
    const asOf = w.taxableEventOn ?? w.firstWorkDay
    const wage = minimumWage(asOf)
    if (!wage || wage.monthlyCents === null) {
      lines.push(`${w.employeeName}\u00a0: ${noRule('du SMIC', asOf)}`)
      unknown = true
      continue
    }
    if (!textInForce(Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_l436_10, asOf)) {
      lines.push(`${w.employeeName}\u00a0: ${noRule('de la taxe sur l’emploi de travailleurs étrangers', asOf)}`)
      unknown = true
      continue
    }
    const t = Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_l436_10.taxe({
      dateAppreciationIn: date(asOf),
      dureeMoisIn: quantity(w.contractMonths, 'contractMonths'),
      saisonnierIn: w.seasonal,
      moisActiviteSaisonniereIn: integer(w.seasonalMonths ?? 0, 'seasonalMonths'),
      jeuneProfessionnelIn: w.youngProfessional,
      assistantDeLangueIn: w.languageAssistant,
      employeurExonereIn: w.exempt,
      salaireBrutMensuelIn: money(w.monthlyGrossCents, 'monthlyGrossCents'),
      smicBrutMensuelIn: money(wage.monthlyCents, 'monthlyMinimumWageCents'),
      premierJourActiviteIn: date(w.firstWorkDay),
    })
    const tax = {
      taxCents: cents(t.taxe),
      sources: textSources(asOf, [
        ['CESEDA, art. L436-10', Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_l436_10],
        ['CESEDA, art. D436-1', Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_1],
      ]),
    }
    total += tax.taxCents
    const filing = foreignWorkerTaxFilingOf(t.exigibiliteFixee ? isoDate(t.dateExigibilite) : asOf, input.vatRegime)
    sources = sourcesOf(sources, tax.sources, filing ? filing.sources : [])
    const deadline = filing ? (filing.filingDeadline ?? filing.paymentDeadline) : null
    const when = !filing
      ? ''
      : filing.returnPeriodStart
        ? `, à déclarer et payer avec la déclaration de TVA de la période qui commence le ${formatLawDay(filing.returnPeriodStart)} (${input.vatRegime === 'simplified' ? 'CA12' : 'annexe 3310-A de la CA3'}), à son échéance`
        : deadline
          ? `, à déclarer et payer au plus tard le ${formatLawDay(deadline)}`
          : ''
    lines.push(`${w.employeeName}\u00a0: taxe de ${formatEuros(tax.taxCents)}${when}.`)
    if (deadline && tax.taxCents > 0) {
      const entry = byDeadline.get(deadline) ?? { cents: 0, names: [] }
      entry.cents += tax.taxCents
      entry.names.push(w.employeeName)
      byDeadline.set(deadline, entry)
    }
  }
  for (const [date, e] of byDeadline) {
    const label = `Taxe sur l’emploi de travailleurs étrangers (${e.names.join(', ')})`
    dated.push({ date, label })
    deadlines.push({ key: date, ruleId: 'paie-taxe-etrangers', legalDate: date, label, form: input.vatRegime === 'other' ? 'Taxe travailleurs étrangers' : '3310-A ou CA12', note: `Montant\u00a0: ${formatEuros(e.cents)}. Kledg ne dépose ni ne paie rien.` })
  }
  return { ...base, applies: unknown && total === 0 ? null : true, reason: `${workers.length} travailleur${workers.length >= 2 ? 's' : ''} étranger${workers.length >= 2 ? 's' : ''} saisi${workers.length >= 2 ? 's' : ''} pour ${input.year}.`, lines, amountCents: total, deadlines: dated, sources }
}

/** The VAT regime of the employer, as CESEDA art. D436-2 tells them apart (`RegimeTva`). */
export type VatRegime = keyof typeof VAT_REGIMES

const VAT_REGIMES = {
  normal: Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2.RegimeTva.ReelNormal(UNIT),
  simplified: Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2.RegimeTva.ReelSimplifie(UNIT),
  other: Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2.RegimeTva.AutreCas(UNIT),
}

/**
 * Payment and filing of the tax on foreign workers (CESEDA art. D436-2), `asOf` the day the tax fell due (before
 * 24 February 2023: the day of the documents or work permit).
 */
function foreignWorkerTaxFilingOf(asOf: string, vatRegime: VatRegime) {
  const text = textInForce(Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2, asOf)
  if (!text) return null
  const r = Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2.declaration({ dateAppreciationIn: date(asOf), regimeIn: VAT_REGIMES[vatRegime] })
  // LAW-IN-KLEDG: which outputs of the scope stand for the version of the day: the payment deadline under the version
  // of 2021 only, the VAT return period from 2023 and for a company at a VAT regime only (CESEDA art. D436-2).
  const before2023 = text.version === 'Entreeetdusejourdesetrangersetdudroitdasiled4362_2021_05_01'
  return {
    paymentDeadline: before2023 ? isoDate(r.dateLimitePaiement) : null,
    returnPeriodStart: before2023 || vatRegime === 'other' ? null : isoDate(r.periodeDeclaration),
    filingDeadline: r.dateLimiteDepotConnue ? isoDate(r.dateLimiteDepot) : null,
    sources: textSources(asOf, [['CESEDA, art. D436-2', Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2]]),
  }
}

function c2p(input: AnnualPayrollInput, deadlines: AnnualPayrollDeadline[]): AnnualObligation {
  const y = input.year
  const asOf = `${y}-12-31`
  const base = { id: 'c2p' as const, title: ANNUAL_OBLIGATION_TITLES.c2p, amountCents: null }
  const exposures = input.facts.riskExposures
  if (exposures.length === 0) return { ...base, applies: false, reason: `Aucune exposition aux facteurs de risques professionnels saisie pour ${y}.`, lines: [], deadlines: [], sources: [] }
  const headcount = avg(input, y - 1) ?? 0
  // The DSN of the employer is due on the 5th or the 15th (CSS art. R133-14), as dsnDeadline gives it for December.
  const december = dsnOf(`${y}-12`, headcount, input.paidInSameMonth)
  const dsnDueOnThe5th = december ? december.dueDate.endsWith('-05') : false
  // The exposures to declare, by the DSN of the pay that carries them (C. trav. art. R4163-8).
  const byPeriod = new Map<string, { names: string[]; correctionDeadline: string }>()
  const notDue: string[] = []
  let sources: TextSource[] = []
  for (const e of exposures) {
    const { employeeName, contractEnd, shortContract, ...hours } = e
    if (!textInForce(Travail_d4163_2, asOf)) return { ...base, applies: null, reason: noRule('des seuils du compte professionnel de prévention', asOf), lines: [], deadlines: [], sources: [] }
    const r = Travail_d4163_2.exposition({
      dateAppreciationIn: date(asOf),
      interventionsHyperbaresIn: integer(hours.hyperbaricInterventions ?? 0, 'hyperbaricInterventions'),
      heuresTemperaturesExtremesIn: quantity(hours.extremeTemperatureHours ?? 0, 'extremeTemperatureHours'),
      heuresBruitIn: quantity(hours.noiseHours ?? 0, 'noiseHours'),
      cretesBruitIn: integer(hours.noisePeaks ?? 0, 'noisePeaks'),
      nuitsTravailDeNuitIn: integer(hours.nightWorkNights ?? 0, 'nightWorkNights'),
      nuitsEquipesAlternantesIn: integer(hours.alternatingShiftNights ?? 0, 'alternatingShiftNights'),
      heuresTravailRepetitifIn: quantity(hours.repetitiveWorkHours ?? 0, 'repetitiveWorkHours'),
    })
    const law = { hyperbaric: r.hyperbare, temperatures: r.temperatures, noise: r.bruit, nightWork: r.travailDeNuit, alternatingShifts: r.equipesAlternantes, repetitiveWork: r.travailRepetitif }
    sources = sourcesOf(sources, textSources(asOf, [['Code du travail, art. D4163-2', Travail_d4163_2]]))
    if (!r.aDeclarer) continue
    const ended = contractEnd && contractEnd >= `${y}-01-01` && contractEnd < `${y}-12-31` ? contractEnd : null
    const declarationDay = ended ?? asOf
    if (!textInForce(Travail_r4163_8, declarationDay)) return { ...base, applies: null, reason: noRule('de la déclaration des expositions (C. trav., art. R4163-8)', asOf), lines: [], deadlines: [], sources }
    const d = Travail_r4163_8.declaration({
      dateAppreciationIn: date(declarationDay),
      anneeIn: integer(y, 'year'),
      contratEnCoursFinAnneeIn: ended === null,
      finDuContratIn: date(ended ?? `${y}-12-31`),
      dureeAuMoinsUnMoisIn: ended === null || shortContract !== true,
      echeanceLe5In: dsnDueOnThe5th,
    })
    const declaration = { due: d.declarationDue, latestPayPeriod: isoDate(d.paieAuPlusTard).slice(0, 7), correctionDeadline: isoDate(d.rectificationJusquAu) }
    sources = sourcesOf(sources, textSources(declarationDay, [['Code du travail, art. R4163-8', Travail_r4163_8]]))
    const factors = [law.nightWork && 'travail de nuit', law.alternatingShifts && 'travail en équipes alternantes', law.repetitiveWork && 'travail répétitif', law.noise && 'bruit', law.temperatures && 'températures extrêmes', law.hyperbaric && 'milieu hyperbare'].filter(Boolean)
    const who = `${employeeName} (${factors.join(', ')})`
    if (!declaration.due) {
      notDue.push(who)
      continue
    }
    const entry = byPeriod.get(declaration.latestPayPeriod) ?? { names: [], correctionDeadline: declaration.correctionDeadline }
    entry.names.push(who)
    byPeriod.set(declaration.latestPayPeriod, entry)
  }
  const declared = [...byPeriod.values()].flatMap((p) => p.names)
  if (declared.length === 0 && notDue.length === 0) return { ...base, applies: false, reason: `Aucune exposition saisie ne dépasse les seuils de ${y} (C. trav., art. D4163-2).`, lines: [], deadlines: [], sources }
  const lines: string[] = []
  const dated: AnnualObligation['deadlines'] = []
  for (const [period, p] of [...byPeriod.entries()].sort(([x], [y2]) => x.localeCompare(y2))) {
    const dsn = dsnOf(period, headcount, input.paidInSameMonth)
    lines.push(`À déclarer au plus tard dans la ${dsnName(period)}${dsn ? `, due le ${formatLawDay(dsn.deadline)}` : ''}\u00a0: ${p.names.join('\u00a0; ')}. Correction possible jusqu’au ${formatLawDay(p.correctionDeadline)} (C. trav., art. R4163-8).`)
    if (!dsn) continue
    const label = `Expositions aux facteurs de risques professionnels de ${y} (${dsnName(period)})`
    dated.push({ date: dsn.deadline, label })
    deadlines.push({ key: period === `${y}-12` ? String(y) : period, ruleId: 'paie-c2p', legalDate: dsn.dueDate, label, form: 'DSN (C2P)', note: `${p.names.length} salarié${p.names.length >= 2 ? 's' : ''} à déclarer, correction possible jusqu’au ${formatLawDay(p.correctionDeadline)}. Kledg ne dépose rien.` })
    sources = sourcesOf(sources, dsn.sources)
  }
  if (notDue.length) lines.push(`Contrat de moins d’un mois terminé en ${y}, pas de déclaration (C. trav., art. R4163-8, II)\u00a0: ${notDue.join('\u00a0; ')}.`)
  if (declared.length === 0) return { ...base, applies: false, reason: `${people(notDue.length)} exposé${notDue.length >= 2 ? 's' : ''} au-delà des seuils, sur un contrat de moins d’un mois\u00a0: rien à déclarer.`, lines, deadlines: [], sources }
  return { ...base, applies: true, reason: `${people(declared.length)} exposé${declared.length >= 2 ? 's' : ''} au-delà des seuils (C. trav., art. D4163-2).`, lines, deadlines: dated, sources }
}

function paidLeaveFund(input: AnnualPayrollInput): AnnualObligation {
  const asOf = `${input.year}-12-31`
  const base = { id: 'paid-leave-fund' as const, title: ANNUAL_OBLIGATION_TITLES['paid-leave-fund'], amountCents: null, deadlines: [] }
  const f = input.facts
  if (!textInForce(Travail_d3141_12, asOf)) return { ...base, applies: null, reason: noRule('des caisses de congés payés', asOf), lines: [], sources: [] }
  const r = Travail_d3141_12.caisse({ dateAppreciationIn: date(asOf), activiteBtpIn: f.constructionActivity, activitePrincipaleAutreConventionIn: f.mainActivityOtherAgreement, accordD3141_15In: f.d3141_15Agreement })
  const law = { mustJoin: r.affiliationObligatoire, mayPayItself: r.serviceParLEntreprisePossible, sources: textSources(asOf, [['Code du travail, art. D3141-12', Travail_d3141_12]]) }
  if (!f.constructionActivity) return { ...base, applies: false, reason: 'Activité hors du bâtiment et des travaux publics.', lines: [], sources: law.sources }
  if (!law.mustJoin) return { ...base, applies: false, reason: `Activité principale relevant d’une autre convention nationale avec un accord de l’article D3141-15\u00a0: la société${law.mayPayItself ? ' peut payer elle-même' : ' paie'} les congés de ses salariés.`, lines: [], sources: law.sources }
  return { ...base, applies: true, reason: 'Activité du bâtiment et des travaux publics.', lines: ['Adhérez à la caisse de congés payés du BTP dès le premier salarié\u00a0: elle verse les congés, la paie de Kledg ne les calcule pas dans ce cas.'], sources: law.sources }
}

function apprenticeContracts(input: AnnualPayrollInput, deadlines: AnnualPayrollDeadline[]): AnnualObligation {
  const base = { id: 'apprentice-contract' as const, title: ANNUAL_OBLIGATION_TITLES['apprentice-contract'], amountCents: null }
  const contracts = input.facts.apprenticeContracts
  if (contracts.length === 0) return { ...base, applies: false, reason: `Aucun contrat d’apprentissage saisi pour ${input.year}.`, lines: [], deadlines: [], sources: [] }
  const lines: string[] = []
  const dated: AnnualObligation['deadlines'] = []
  let sources: TextSource[] = []
  for (const c of contracts) {
    if (!textInForce(Travail_d6224_1, c.startDate)) {
      lines.push(`${c.employeeName}\u00a0: ${noRule('du dépôt du contrat d’apprentissage', c.startDate)}`)
      continue
    }
    const law = {
      deadline: isoDate(Travail_d6224_1.transmission({ dateAppreciationIn: date(c.startDate) }).dateLimite),
      sources: textSources(c.startDate, [
        ['Code du travail, art. D6224-1', Travail_d6224_1],
        ['Code du travail, art. L3133-1', Travail_l3133_1],
      ]),
    }
    sources = sourcesOf(sources, law.sources)
    const label = `Transmission à l’OPCO du contrat d’apprentissage de ${c.employeeName}`
    dated.push({ date: law.deadline, label })
    lines.push(`${c.employeeName}, contrat commencé le ${formatLawDay(c.startDate)}\u00a0: à transmettre à l’OPCO au plus tard le ${formatLawDay(law.deadline)}.`)
    deadlines.push({ key: `${c.startDate}:${c.employeeName}`, ruleId: 'paie-contrat-apprentissage', legalDate: law.deadline, label, form: 'Contrat d’apprentissage (Cerfa FA13)', note: 'Avec la convention de formation. Kledg ne transmet rien.' })
  }
  return { ...base, applies: true, reason: `${contracts.length} contrat${contracts.length >= 2 ? 's' : ''} d’apprentissage saisi${contracts.length >= 2 ? 's' : ''} pour ${input.year}.`, lines, deadlines: dated, sources }
}

/** The obligations of the year, each from @kledg/law; `needs` tells the loader which exercise data to load before computing again. */
export function annualPayrollObligations(input: AnnualPayrollInput): AnnualPayrollResult {
  const deadlines: AnnualPayrollDeadline[] = []
  const needs = { participationFinancials: false, valueSharingProfits: false, payrollTax: false }
  const part = participation(input, needs)
  const obligations = [oeth(input, deadlines), part, valueSharing(input, part.applies === true, needs), peec(input, deadlines, needs), csa(input, deadlines), foreignWorkers(input, deadlines), c2p(input, deadlines), paidLeaveFund(input), apprenticeContracts(input, deadlines)]
  const headcounts = []
  for (let y = input.year; y >= input.year - 6; y--) headcounts.push({ year: y, value: input.headcounts[y]?.value ?? null, from: input.headcounts[y]?.from ?? null })
  return { year: input.year, headcounts, obligations, deadlines, needs }
}
