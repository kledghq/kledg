/**
 * Acomptes of the impôt sur les sociétés (relevés 2571-SD) of the fiscal
 * year that follows a worksheet, and the balance (relevé de solde 2572-SD)
 * of the worksheet's own year. Pure.
 *
 * Rules (CGI art. 1668; CGI, annexe III, art. 359; BOI-IS-DECLA-20-10):
 * - each acompte is a quarter of the IS of the reference profit, the profit
 *   of the last exercice whose return was due, "rapporté à une période de
 *   douze mois", taxed at the rates of art. 219, I (15 % up to 42 500 €
 *   when the company had the reduced rate, 25 % above), rounded to the
 *   euro (§ 60 and 110). The profit brought to twelve months is rounded to
 *   the euro before the rates, as art. 219, I does for any taxable profit
 *   ("le bénéfice imposable est arrondi à l'euro le plus proche");
 * - the relevé 2571-SD computes the acompte line by line, each rounded to
 *   the euro (notice n° 2571-NOT-SD): A01, the profit at the normal rate
 *   x 6,25 %; A02, the profit at the reduced rate x 3,75 %; A04 their sum.
 *   The amount scheduled is that sum, the one the user types: it may differ
 *   by 1 € from a quarter of the annual tax;
 * - contribution sociale (CGI art. 1668 D; line B03 of the 2571-SD): four
 *   versements anticipés of 0,825 % (a quarter of 3,3 %) of the reference
 *   IS above the allowance of 763 000 €; none when the company is exempt
 *   from the contribution or when it does not exceed 3 000 € (notice);
 * - contribution sur les revenus locatifs (line B01): 2,5 % of the rents
 *   subject to it received during the exercice before, no acompte at 100 €
 *   or less, one single acompte paid with the last acompte of IS (notice
 *   n° 2571-NOT-SD, line B01). Kledg does not know which rents are subject:
 *   the user types them on the worksheet (manual line "rental-income");
 * - credits set off on a relevé (lines A07 to A16; A17 their total, each
 *   rounded to the euro; A18 = A06 - A17, not below zero): typed by the
 *   user line by line. Kledg sets them off on the acomptes in the order of
 *   their dates, what an acompte cannot absorb going to the next one; line
 *   A16 (the excess of the exercice before, box 13 of its relevé de solde)
 *   "ne concerne que le 1er acompte" (form 2571-SD): it is set off on the
 *   first acompte before the other lines, and what that acompte cannot
 *   absorb of it is not carried further;
 * - last acompte of a company whose chiffre d'affaires of the last
 *   exercice closed, brought to twelve months, is of 250 M€ or more (CGI
 *   art. 1668, 1, a and b): at least 95 % (98 % above 1 Md€) of the IS
 *   estimated for the exercice less the acomptes paid (lastAcompteFloor of
 *   rules.ts); the schedule flags it, the estimate is the company's;
 * - no acompte for an organism of art. 206, 1 bis with a chiffre
 *   d'affaires under 84 000 € or a body taxed at the rate of art. 219 bis
 *   (art. 1668, 1), and a company may stop paying once the acomptes paid
 *   reach the IS it expects for the exercice (4 bis);
 * - the first acompte falls before the return of the last exercice is due:
 *   it is computed on the exercice before (§ 120 to 130) and regularised
 *   with the second, which brings the first two to half of the IS of the
 *   last exercice. A new company (the year after its first exercice) does
 *   not pay that first acompte and regularises on the second
 *   (BOI-IS-DECLA-20-30);
 * - no acompte when the IS of the reference profit does not exceed 3 000 €,
 *   judged at each due date (§ 360 and 370);
 * - an exercice pays as many acomptes as it holds quarterly dates (the
 *   dates come from the deadline calendar, lib/deadlines/engine.ts).
 * Not covered: the estimate of the IS of the exercice in progress (it is
 * the company's), the adjustments of the first acompte typed on lines A05
 * and B04 (Kledg regularises on the second acompte instead), patent income
 * (A03), the exceptional contributions (B07 to B11) and the SIIC lines (C).
 * __tests__/acomptes-law.test.ts compares these rules with @kledg/law
 * (corporateTaxInstalment, isInstalment2571, socialContributionInstalments,
 * lastInstalmentMinimum, instalmentExemption).
 */

import {
  ACOMPTE_EXEMPTION_CENTS,
  annualize,
  applyRate,
  lastAcompteFloor,
  mulDivRound,
  REDUCED_RATE_PROFIT_CEILING_CENTS,
  roundToEuro,
  SOCIAL_CONTRIBUTION_ALLOWANCE_CENTS,
  SOCIAL_CONTRIBUTION_RATE_BP,
  taxAtRates,
  type FiscalYearDuration,
} from './rules'

/** What an exercice says for the acomptes it is the reference of. */
export interface AcompteReference {
  /** "exercice 2026". */
  label: string
  /** Taxable profit after deficits, for the year (not annualized). */
  profitCents: number
  duration: FiscalYearDuration
  reducedRate: boolean
  /** Figures of a filed return (true) or of the worksheet (false). */
  filed: boolean
}

/** The figures of a filed return an acompte rests on (profit after deficits, duration, rate). */
export type FiledReference = Pick<AcompteReference, 'profitCents' | 'duration' | 'reducedRate'>

/** The reference profit brought to twelve months, rounded to the euro (CGI ann. III, art. 359, 1; art. 219, I), split between the two rates. */
function referenceBases(reference: FiledReference) {
  const annual = roundToEuro(annualize(Math.max(reference.profitCents, 0), reference.duration))
  return taxAtRates(annual, reference.reducedRate, REDUCED_RATE_PROFIT_CEILING_CENTS)
}

/** IS of a reference profit brought to twelve months (BOI-IS-DECLA-20-10 § 60). */
export function referenceTax(reference: FiledReference): number {
  return referenceBases(reference).taxCents
}

/** A quarter of an IS, rounded to the euro (CGI art. 1668, 1; § 110). */
export function quarterOf(taxCents: number): number {
  return roundToEuro(mulDivRound(taxCents, 1, 4))
}

/** Lines A01, A02 and A04 of the aide au calcul of the relevé 2571-SD: each base and each amount in whole euros. */
export interface AcompteFormLines {
  normalBaseCents: number
  reducedBaseCents: number
  /** A01: the profit at the normal rate x 6,25 %. */
  a01Cents: number
  /** A02: the profit at the reduced rate x 3,75 %. */
  a02Cents: number
  /** A04: A01 + A02 (Kledg has no line A03, patent income). */
  a04Cents: number
}

const A01_RATE_BP = 625
const A02_RATE_BP = 375

export function acompteFormLines(reference: FiledReference): AcompteFormLines {
  const bases = referenceBases(reference)
  const a01Cents = roundToEuro(applyRate(bases.normalBaseCents, A01_RATE_BP))
  const a02Cents = roundToEuro(applyRate(bases.reducedBaseCents, A02_RATE_BP))
  return { normalBaseCents: bases.normalBaseCents, reducedBaseCents: bases.reducedBaseCents, a01Cents, a02Cents, a04Cents: a01Cents + a02Cents }
}

/** Versements anticipés of the contribution sociale on a reference exercice (CGI art. 1668 D; 2571-SD line B03). */
export interface SocialContributionAcompte {
  /** Reference IS above the allowance of 763 000 €. */
  baseCents: number
  /** 3,3 % of the base: the four versements together. */
  annualCents: number
  /** One versement: 0,825 % of the base, rounded to the euro. */
  instalmentCents: number
  /** Nothing to pay: the company is exempt from the contribution, or it does not exceed 3 000 €. */
  exempt: boolean
}

const SOCIAL_INSTALMENT_RATE_PER_100_000 = 825
const SOCIAL_INSTALMENT_EXEMPTION_CENTS = 300_000

export function socialContributionAcompte(referenceTaxCents: number, contributionExempt: boolean): SocialContributionAcompte {
  const baseCents = contributionExempt ? 0 : Math.max(referenceTaxCents - SOCIAL_CONTRIBUTION_ALLOWANCE_CENTS, 0)
  const annualCents = applyRate(baseCents, SOCIAL_CONTRIBUTION_RATE_BP)
  const exempt = contributionExempt || annualCents <= SOCIAL_INSTALMENT_EXEMPTION_CENTS
  return { baseCents, annualCents, instalmentCents: exempt ? 0 : roundToEuro(mulDivRound(roundToEuro(baseCents), SOCIAL_INSTALMENT_RATE_PER_100_000, 100_000)), exempt }
}

const RENTAL_CONTRIBUTION_RATE_BP = 250
const RENTAL_CONTRIBUTION_MIN_CENTS = 10_000

/** Acompte of the contribution sur les revenus locatifs (2571-SD line B01): 2,5 % of the rents subject to it, nothing at 100 € or less. */
export function rentalContributionAcompte(rentsCents: number): { grossCents: number; payableCents: number } {
  const grossCents = roundToEuro(applyRate(roundToEuro(Math.max(rentsCents, 0)), RENTAL_CONTRIBUTION_RATE_BP))
  return { grossCents, payableCents: grossCents > RENTAL_CONTRIBUTION_MIN_CENTS ? grossCents : 0 }
}

export interface AcompteDue {
  number: number
  /** Due day after the postponement of a weekend or holiday. */
  date: string
  legalDate: string
  /** Id of the deadline in the calendar (lib/deadlines). */
  deadlineId: string
}

/** A credit set off on a relevé d'acompte, by its line of the 2571-SD (A07 to A16). */
export interface AcompteCredit {
  line: string
  cents: number
}

export interface ScheduledAcompte extends AcompteDue {
  /** The acompte due (line A06). Null when the reference is unknown (the previous return not recorded). */
  amountCents: number | null
  /** Credits set off on this relevé (line A17), by line. */
  credits: AcompteCredit[]
  creditsCents: number
  /** What is paid (line A18: A06 - A17, not below zero); null when the amount is not known. */
  payableCents: number | null
  reference: 'current' | 'previous' | 'none'
  exempt: boolean
  note: string
}

export interface AcompteSchedule {
  /** IS of the worksheet's year brought to twelve months: the reference of the acomptes. */
  referenceTaxCents: number
  /** The worksheet's IS does not exceed 3 000 €: no acompte on it. */
  exempt: boolean
  items: ScheduledAcompte[]
  /** Sum of the known amounts. */
  totalCents: number
  /** Lines of the relevé 2571-SD on the worksheet's year (a regular acompte is its line A04). */
  form: AcompteFormLines
  /** Versements anticipés of the contribution sociale, due with each acompte (CGI art. 1668 D). */
  socialContribution: SocialContributionAcompte
  /** Large company (chiffre d'affaires of 250 M€ or more): the floor of the last acompte, in percent of the IS estimated for the exercice; null below. */
  lastAcompteFloorPercent: 95 | 98 | null
  /** Acompte of the contribution sur les revenus locatifs (line B01), paid with the last acompte; null when no rent is typed. */
  rentalContribution: { rentsCents: number; grossCents: number; payableCents: number; number: number | null } | null
  /** Part of the credits typed that no acompte could absorb. */
  creditsLeftCents: number
}

export interface ScheduleInput {
  dues: AcompteDue[]
  /** The worksheet's year. */
  current: AcompteReference
  /** The year before it: a reference, 'none' when there is no such exercice, null when it is not known. */
  previous: AcompteReference | 'none' | null
  /** The first due date falls before the return of the worksheet's year is due. */
  firstOnPrevious: boolean
  /** The worksheet's year is exempt from the contribution sociale (CGI art. 235 ter ZC); absent: taken as not exempt. */
  socialContributionExempt?: boolean
  /** Chiffre d'affaires of the worksheet's year brought to twelve months (the last exercice closed when the acomptes fall). */
  turnoverTwelveMonthsCents?: number
  /** Rents of the worksheet's year subject to the contribution sur les revenus locatifs; null or absent: none typed. */
  rentalIncomeCents?: number | null
  /** Credits to set off on the acomptes (2571-SD lines A07 to A16). */
  credits?: AcompteCredit[]
}

/** Line of the 2571-SD that holds the excess of the exercice before: first acompte only. */
const FIRST_ACOMPTE_ONLY_LINE = 'A16'

/**
 * Sets the credits off on the acomptes in the order of their dates (lines
 * A07 to A17 of each relevé), each credit rounded to the euro; A18 is what
 * stays to pay. An acompte whose amount is not known absorbs nothing.
 */
function setOffCredits(items: Array<Omit<ScheduledAcompte, 'credits' | 'creditsCents' | 'payableCents'>>, credits: readonly AcompteCredit[]): { items: ScheduledAcompte[]; leftCents: number } {
  const left = credits.map((credit) => ({ line: credit.line, cents: roundToEuro(Math.max(credit.cents, 0)) })).filter((credit) => credit.cents > 0)
  const out = items.map((item, index) => {
    if (item.amountCents === null) return { ...item, credits: [], creditsCents: 0, payableCents: null }
    let room = item.amountCents
    const used: AcompteCredit[] = []
    // A16 can go on the first acompte only: it is set off there before the other lines.
    const order = index === 0 ? [...left.filter((c) => c.line === FIRST_ACOMPTE_ONLY_LINE), ...left.filter((c) => c.line !== FIRST_ACOMPTE_ONLY_LINE)] : left
    for (const credit of order) {
      if (credit.line === FIRST_ACOMPTE_ONLY_LINE && index > 0) continue
      const part = Math.min(credit.cents, room)
      if (part <= 0) continue
      used.push({ line: credit.line, cents: part })
      credit.cents -= part
      room -= part
    }
    const creditsCents = used.reduce((s, credit) => s + credit.cents, 0)
    return { ...item, credits: used, creditsCents, payableCents: item.amountCents - creditsCents }
  })
  return { items: out, leftCents: left.reduce((s, credit) => s + credit.cents, 0) }
}

const exemptTax = (taxCents: number) => taxCents <= ACOMPTE_EXEMPTION_CENTS

export function scheduleAcomptes(input: ScheduleInput): AcompteSchedule {
  const referenceTaxCents = referenceTax(input.current)
  const exempt = exemptTax(referenceTaxCents)
  const form = acompteFormLines(input.current)
  // The amount of the 2571-SD: A01 + A02, each rounded to the euro.
  const quarter = exempt ? 0 : form.a04Cents
  const socialContribution = socialContributionAcompte(referenceTaxCents, input.socialContributionExempt ?? false)
  const floorPercent = lastAcompteFloor(input.turnoverTwelveMonthsCents ?? 0, 0, 0).percent
  const lastAcompteFloorPercent = floorPercent === 0 ? null : floorPercent
  const items: Array<Omit<ScheduledAcompte, 'credits' | 'creditsCents' | 'payableCents'>> = []
  // What the first acompte paid beyond its definitive amount, imputed on the next ones.
  let carry = 0
  let firstPaid: number | null = null
  const regularise = input.firstOnPrevious && input.dues.length > 1

  input.dues.forEach((due, index) => {
    if (index === 0 && input.firstOnPrevious) {
      const previous = input.previous
      if (previous === 'none') {
        firstPaid = 0
        items.push({ ...due, amountCents: 0, reference: 'none', exempt: false, note: 'Pas d’exercice de référence à cette date : rien à verser, le deuxième acompte régularise.' })
        return
      }
      if (previous === null) {
        items.push({ ...due, amountCents: null, reference: 'previous', exempt: false, note: 'Calculé sur l’exercice précédent, dont le dépôt n’est pas enregistré dans Kledg : un quart de son impôt, sans acompte s’il ne dépassait pas 3 000 €.' })
        return
      }
      const tax = referenceTax(previous)
      const amount = exemptTax(tax) ? 0 : acompteFormLines(previous).a04Cents
      firstPaid = amount
      items.push({
        ...due,
        amountCents: amount,
        reference: 'previous',
        exempt: exemptTax(tax),
        note: exemptTax(tax)
          ? `Impôt de référence de l’${previous.label} inférieur ou égal à 3 000 € : pas d’acompte.`
          : `Un quart de l’impôt de l’${previous.label}, la déclaration de l’exercice suivant n’étant pas encore due.`,
      })
      return
    }
    if (index === 1 && regularise) {
      if (firstPaid === null) {
        items.push({ ...due, amountCents: null, reference: 'current', exempt, note: 'La moitié de l’impôt de référence, moins le premier acompte versé.' })
        return
      }
      const definitive = 2 * quarter
      const amount = Math.max(definitive - firstPaid, 0)
      carry = Math.max(firstPaid - definitive, 0)
      items.push({
        ...due,
        amountCents: amount,
        reference: 'current',
        exempt,
        note: exempt
          ? 'Impôt de référence inférieur ou égal à 3 000 € : pas d’acompte.'
          : `Régularisation : la moitié de l’impôt de référence (${(definitive / 100).toLocaleString('fr-FR')} €), moins le premier acompte.`,
      })
      return
    }
    const amount = Math.max(quarter - carry, 0)
    carry = Math.max(carry - quarter, 0)
    items.push({
      ...due,
      amountCents: amount,
      reference: 'current',
      exempt,
      note: exempt ? 'Impôt de référence inférieur ou égal à 3 000 € : pas d’acompte.' : 'Un quart de l’impôt de référence.',
    })
  })

  if (lastAcompteFloorPercent !== null && items.length > 0) {
    const last = items[items.length - 1]
    last.note = `${last.note} Chiffre d’affaires de 250 M€ ou plus : ce dernier acompte ne peut être inférieur à ${lastAcompteFloorPercent} % de l’impôt estimé pour l’exercice, moins les acomptes déjà versés (CGI, art. 1668, 1).`
  }
  const rental = input.rentalIncomeCents === null || input.rentalIncomeCents === undefined ? null : rentalContributionAcompte(input.rentalIncomeCents)
  const rentalContribution = rental ? { rentsCents: roundToEuro(Math.max(input.rentalIncomeCents ?? 0, 0)), ...rental, number: items.length > 0 ? items[items.length - 1].number : null } : null
  const setOff = setOffCredits(items, input.credits ?? [])
  return { referenceTaxCents, exempt, items: setOff.items, totalCents: items.reduce((s, i) => s + (i.amountCents ?? 0), 0), form, socialContribution, lastAcompteFloorPercent, rentalContribution, creditsLeftCents: setOff.leftCents }
}

export interface AcomptePaid {
  number: number
  paidOn: string
  amountCents: number
}

export interface AcompteExemptionInput {
  /** The acomptes of the exercice, with the legal day of each. */
  dues: Array<Pick<AcompteDue, 'number' | 'legalDate'>>
  /** The exercice before theirs, as filed; null when its return is not recorded. */
  previous: FiledReference | null
  /** The exercice before that one, as filed; 'none' when the previous one was the company's first; null when not recorded. */
  beforePrevious: FiledReference | 'none' | null
  /** Day the return of the previous exercice is due (liasseLegalDate): a first acompte falling before it rests on the exercice before. */
  previousReturnDue: string
  /**
   * Bodies that pay no acompte at all (CGI art. 1668, 1, fourth paragraph):
   * an organism of art. 206, 1 bis whose chiffre d'affaires of the last
   * exercice closed is under 84 000 €, or one taxed at the rate of art. 219 bis.
   */
  body?: { nonProfit?: boolean; lastTurnoverCents?: number; article219bis?: boolean }
}

/** Chiffre d'affaires under which an organism of art. 206, 1 bis pays no acompte (CGI art. 1668, 1). */
export const NON_PROFIT_ACOMPTE_TURNOVER_CENTS = 8_400_000

/** Whether a body pays no acompte at all (CGI art. 1668, 1, fourth paragraph). */
export function bodyExemptFromAcomptes(body: AcompteExemptionInput['body']): boolean {
  if (!body) return false
  return body.article219bis === true || (body.nonProfit === true && body.lastTurnoverCents !== undefined && body.lastTurnoverCents < NON_PROFIT_ACOMPTE_TURNOVER_CENTS)
}

/**
 * The company may stop paying acomptes once those paid for the exercice
 * reach the IS it expects for it, before credits (CGI art. 1668, 4 bis).
 */
export function mayStopAcomptes(paidCents: number, expectedTaxCents: number): boolean {
  return paidCents > 0 && paidCents >= Math.max(expectedTaxCents, 0)
}

/**
 * The acomptes of an exercice known not to be due, from filed returns only
 * (CGI art. 1668, 1; BOI-IS-DECLA-20-10 § 360 and 370: no acompte when the
 * IS of the reference exercice, brought to twelve months, does not exceed
 * 3 000 €). The reference is the exercice before theirs, except the first
 * acompte when it falls before that exercice's return is due: it then
 * rests on the exercice before (§ 120), and nothing is due on it when that
 * one was the company's first (BOI-IS-DECLA-20-30). A reference not
 * recorded decides nothing: the deadline stays due until the user says
 * otherwise. The worksheet of an unfiled year is never a reference here,
 * its figures are provisional. A body of art. 206, 1 bis under 84 000 € of
 * chiffre d'affaires, or taxed at the rate of art. 219 bis, pays none.
 */
export function acomptesNotDue(input: AcompteExemptionInput): number[] {
  if (bodyExemptFromAcomptes(input.body)) return input.dues.map((due) => due.number)
  const exemptReference = (reference: FiledReference | 'none' | null) => reference !== null && reference !== 'none' && exemptTax(referenceTax(reference))
  const previousExempt = exemptReference(input.previous)
  return input.dues
    .filter((due) => {
      const onBeforePrevious = due.number === 1 && due.legalDate < input.previousReturnDue
      if (!onBeforePrevious) return previousExempt
      return input.beforePrevious === 'none' || exemptReference(input.beforePrevious)
    })
    .map((due) => due.number)
}

/** The relevé de solde (2572-SD): the tax of the year less the acomptes paid; negative, an excess to claim back. */
export function balanceOf(totalCents: number, paid: readonly AcomptePaid[]): { paidCents: number; balanceCents: number } {
  const paidCents = paid.reduce((s, p) => s + p.amountCents, 0)
  return { paidCents, balanceCents: totalCents - paidCents }
}
