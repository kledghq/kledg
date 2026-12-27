/**
 * Relevé détaillé des frais généraux (form 2067-SD) of an exercice
 * (docs/frais-generaux.md): whether it is due with the return of results
 * and what it holds, from facts the service reads in the books and the
 * payroll. Pure and client-safe: amounts in cents, days as yyyy-mm-dd.
 *
 * CGI art. 54 quater: the relevé of the categories of art. 39, 5 goes with
 * the return when they exceed the amounts of ann. IV art. 4 J; it holds the
 * figures of the exercice and those of the previous one (ann. II art. 36).
 * Whether a category exceeds its threshold (strictly), the thresholds of
 * the version in force at the closing and the number of best-paid persons
 * come from @kledg/law (Cgian4_4_j.releveDesFraisGeneraux); Kledg reads the amounts
 * and says how sure they are. Which relevés go with the return is
 * Cgi_54_quater.relevesAFournir (CGI art. 54 quater): the 2067 when a category is
 * certainly above its threshold, and the second relevé of the expenses of
 * art. 238 A, third paragraph (payees in a non-cooperative State), on the
 * expenses paid abroad the user types on the IS page (facts.foreignExpenses
 * of the CorporateTaxReturn, lib/corporate-tax/facts.ts).
 *
 * - 1° pay: the 5 or 10 persons best paid in the exercice, ranked by their direct and indirect pay (ann.
 *   IV art. 4 K, a: the pay, the benefits in kind, the allowances and the
 *   reimbursements not tied to a management act). Kledg reads each
 *   person's pay from the payslips of the exercice: gross less benefits in
 *   kind, and the benefits in kind. Pay booked on 641 with no payslip in
 *   Kledg cannot be given to a person: it is shown apart, and the relevé is
 *   "to check" when it could change the answer.
 * - 2° travel of these persons, 4° gifts, 5° reception: the balances of
 *   their accounts in the exercice, unless the user enters the amount
 *   (advertising objects left out of the gifts, travel of other persons).
 *   When more persons are paid than the best-paid ones, the travel of the
 *   accounts is an upper bound: an excess read from it is "to check".
 * - 3° vehicles and property: entered by the user, no account says it.
 *
 * The form itself (columns 1 to 10 of the best-paid persons, their totals,
 * cadre C with the previous exercice prorated) is @kledg/law
 * `releveDeFraisGeneraux` of the millésime the relevé is filed with; Kledg gives it
 * the pay and benefits in kind of the payslips, the gifts and reception
 * costs, and the taxable result of the corporate tax worksheet. Per person,
 * Kledg holds no allowances, reimbursements, travel, vehicles or buildings:
 * those columns stay at zero.
 */

import * as Cgian4_4_j from '@kledg/law/Cgian4_4_j'
import { textSources, type TextSource } from '@/lib/law/text-source'
import * as Releve2067_releve from '@kledg/law/Releve2067_releve'
import { cents, date, int, integer, money, textInForce } from '@kledg/law/valeurs'
import * as Cgi_54_quater from '@kledg/law/Cgi_54_quater'
import { depenseOf, type ForeignExpense } from '@/lib/corporate-tax/facts'
import { formatEuros } from '@/lib/utils/law-format'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { formulaireOf, holdsMillesime, millesimeIn } from '@/lib/law/millesime'

/** The 2067-SD of the millésime and its notice (`formulaires` of Releve2067_releve); empty when it is not held. */
function form2067Sources(millesime: number): TextSource[] {
  const form = formulaireOf(Releve2067_releve.formulaires, millesime)
  if (!form) return []
  return [
    { label: `Formulaire ${form.form} (cerfa n° ${form.cerfa})`, url: form.url },
    { label: `Notice ${form.form} (n° ${form.notice}), page 2 du formulaire`, url: form.noticeUrl },
  ]
}
import { CGI_ANN4_4K, generalExpensesFrames, type GeneralExpensesCategory } from './law-missing'

/** The thresholds of CGI ann. IV art. 4 J in force at the closing, as @kledg/law gives them (Cgian4_4_j.releveDesFraisGeneraux). */
export interface GeneralExpensesThresholds {
  /** Number of best-paid persons: 5, or 10 above 200 employees. */
  persons: number
  /** 1°: all the pay of the best-paid persons together. */
  totalPayCents: number
  /** 1°: the pay of one of them. */
  individualPayCents: number
  /** 2°: their travel costs. */
  travelCents: number
  /** 3°: vehicles and other property they use outside the premises, and buildings not used for the business. */
  vehiclesAndPropertyCents: number
  /** 4°: gifts, advertising objects excluded. */
  giftsCents: number
  /** 4°: unit value of the advertising objects left out of the gifts. */
  advertisingObjectUnitCents: number
  /** 5°: reception costs, restaurants and shows included. */
  receptionCents: number
  sources: TextSource[]
}

/** A person paid in the exercice, from the payslips. */
export interface PaidPerson {
  /** Employee id. */
  id: string
  name: string
  jobTitle: string | null
  /** Gross pay less benefits in kind (what the payroll books on 6411). */
  directPayCents: number
  benefitsInKindCents: number
}

/** What the user enters for an exercice (general_expenses_statements.inputs); null: not entered, the books give it. */
export interface GeneralExpensesInputs {
  vehiclesAndPropertyCents: number | null
  travelCents: number | null
  giftsCents: number | null
  receptionCents: number | null
  note: string | null
}

export const EMPTY_INPUTS: GeneralExpensesInputs = { vehiclesAndPropertyCents: null, travelCents: null, giftsCents: null, receptionCents: null, note: null }

export interface GeneralExpensesFacts {
  /** Closing day of the exercice: the version of the law read. */
  closing: string
  /** Headcount of the exercice (more than 200: ten persons). */
  employees: number
  persons: PaidPerson[]
  /** Balance of 641 in the exercice. */
  booksPayCents: number
  /** Balances of the accounts of each category in the exercice. */
  books: { travelCents: number; giftsCents: number; receptionCents: number }
  inputs: GeneralExpensesInputs
  /** The millésime of the 2067-SD filed for this exercice (the year of the return of results). */
  millesime?: number
  /** Length of the exercice in months (null: not whole months). */
  months?: number | null
  /** The taxable result of the corporate tax worksheet (notice 9): null when it cannot be computed. */
  taxResult?: { resultCents: number; priorDeficitsSetOffCents: number } | null
  /** Cadre C of the previous exercice, from its own relevé, when the form of its millésime is held. */
  previous?: { expensesCents: number; profitCents: number; months: number | null } | null
  /** The expenses paid abroad typed on the IS page (CGI art. 238 A, lib/corporate-tax/facts.ts), for the second relevé of art. 54 quater. */
  foreignExpenses?: ForeignExpense[]
}

export interface BestPaidPerson extends PaidPerson {
  rank: number
  totalCents: number
}

/** Where the amount of a category comes from. */
export type CategoryOrigin = 'payslips' | 'books' | 'entered' | 'not-entered'

export interface CategoryLine {
  category: GeneralExpensesCategory
  frame: string
  title: string
  amountCents: number
  thresholdCents: number
  /** 1° only: the threshold for one person, and the highest pay of one. */
  individual: { thresholdCents: number; highestCents: number } | null
  exceeded: boolean
  /** The amount is an upper bound (travel of every person paid): an excess is to check, not certain. */
  upperBound: boolean
  origin: CategoryOrigin
}

export type StatementStatus = 'required' | 'not-required' | 'to-check' | 'not-held'

/** A line of cadre A of the 2067-SD: columns 1 to 9 in whole euros, as `releveDeFraisGeneraux` of the Releve2067 module gives them, with the person. */
export interface Form2067PersonLine {
  id: string
  name: string
  jobTitle: string | null
  columns: [number, number, number, number, number, number, number, number, number]
}

/** The 2067-SD of the millésime, from `releveDeFraisGeneraux` of the Releve2067 module (whole euros). */
export interface Form2067View {
  /** The millésime filled: the one of the closing (`requestedMillesime`), else the nearest one held (lib/forms/millesime.ts). */
  millesime: number
  requestedMillesime: number
  lines: Form2067PersonLine[]
  totals: [number, number, number, number, number, number, number, number, number]
  gifts: number
  reception: number
  column10: number
  /** Cadre C. The taxable profits are null when Kledg cannot compute the taxable result, the previous ones when the relevé of the previous exercice is not held. */
  expenses: number
  previousExpenses: number | null
  taxableProfit: number | null
  previousTaxableProfit: number | null
  sources: TextSource[]
}

export interface GeneralExpensesStatement {
  status: StatementStatus
  thresholds: GeneralExpensesThresholds | null
  bestPaid: BestPaidPerson[]
  /** The form of the millésime; null when @kledg/law holds no 2067-SD of that millésime. */
  form: Form2067View | null
  /** Pay booked on 641 beyond the payslips of the exercice: no person to give it to. */
  unattributedPayCents: number
  categories: CategoryLine[]
  /** Why the relevé is due or to check, in French. */
  reasons: string[]
  /** The relevés filed with the return of results (Cgi_54_quater.relevesAFournir); null when @kledg/law holds no rule. */
  returnStatements: { generalExpenses: boolean; nonCooperativeState: boolean; sources: TextSource[] } | null
}

const euros = (amountCents: number) => formatEuros(Math.round(amountCents / 100) * 100)

/**
 * The best-paid persons of CGI ann. IV art. 4 J, 1° (`Cgian4_4_j.releveDesFraisGeneraux`, `classement`): highest total
 * first, ties in the order given, the persons with pay in the order of their name (`payRanking`). Used when @kledg/law
 * holds no 2067-SD of the millésime; otherwise the form ranks them (`releveDeFraisGeneraux`, by column 5).
 */
export function bestPaidPersons(ranked: readonly (PaidPerson & { totalCents: number })[], classement: readonly Cgian4_4_j.PersonneClassee[]): BestPaidPerson[] {
  return [...classement].sort((a, b) => int(a.place) - int(b.place)).map((c) => ({ ...ranked[int(c.rang)], rank: int(c.place) }))
}

/** The persons with pay, by name: the order of `rang` in `Cgian4_4_j.releveDesFraisGeneraux` (ties broken by name), their total direct pay and benefits in kind. */
export function payRanking(persons: readonly PaidPerson[]): Array<PaidPerson & { totalCents: number }> {
  return persons
    .map((p) => ({ ...p, totalCents: p.directPayCents + p.benefitsInKindCents }))
    .filter((p) => p.totalCents > 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}

const pick = (entered: number | null, books: number) => (entered !== null ? { cents: entered, origin: 'entered' as const } : { cents: books, origin: 'books' as const })

export function generalExpensesStatement(facts: GeneralExpensesFacts): GeneralExpensesStatement {
  const titles = new Map(generalExpensesFrames().map((f) => [f.category, f]))
  const travel = pick(facts.inputs.travelCents, facts.books.travelCents)
  const gifts = pick(facts.inputs.giftsCents, facts.books.giftsCents)
  const reception = pick(facts.inputs.receptionCents, facts.books.receptionCents)
  const vehicles = facts.inputs.vehiclesAndPropertyCents
  const ranked = payRanking(facts.persons)
  const notHeld: GeneralExpensesStatement = { status: 'not-held', thresholds: null, bestPaid: [], form: null, unattributedPayCents: 0, categories: [], reasons: [], returnStatements: null }
  if (!textInForce(Cgian4_4_j, facts.closing)) return notHeld
  const r = Cgian4_4_j.releveDesFraisGeneraux({
    dateAppreciationIn: date(facts.closing),
    entrepriseConcerneeIn: true,
    effectifIn: integer(Math.max(0, Math.trunc(facts.employees)), 'employees'),
    remunerationsIn: ranked.map((p, i) => ({ rang: integer(i), montant: money(p.totalCents, `payCents[${i}]`) })),
    fraisDeVoyageIn: money(travel.cents, 'travelCents'),
    vehiculesEtImmeublesIn: money(vehicles ?? 0, 'vehiclesAndPremisesCents'),
    cadeauxIn: money(gifts.cents, 'giftsCents'),
    fraisDeReceptionIn: money(reception.cents, 'receptionCents'),
  })
  if (!r.applicable) return notHeld
  const law = {
    exceeded: { bestPaidTotal: r.depassementEnsemble, individualPay: r.depassementIndividuel, travel: r.depassementVoyage, vehiclesAndPremises: r.depassementVehiculesEtImmeubles, gifts: r.depassementCadeaux, reception: r.depassementReception },
  }
  const thresholds: GeneralExpensesThresholds = {
    persons: int(r.nombreDePersonnes),
    totalPayCents: cents(r.seuilEnsemble),
    individualPayCents: cents(r.seuilIndividuel),
    travelCents: cents(r.seuilVoyage),
    vehiclesAndPropertyCents: cents(r.seuilVehiculesEtImmeubles),
    giftsCents: cents(r.seuilCadeaux),
    advertisingObjectUnitCents: cents(r.valeurUnitaireObjetsPublicitaires),
    receptionCents: cents(r.seuilReception),
    sources: [...textSources(facts.closing, [['CGI, ann. IV, art. 4 J', Cgian4_4_j], ['CGI, art. 54 quater', Cgi_54_quater]]), CGI_ANN4_4K],
  }

  const form = form2067Of(facts, gifts.cents, reception.cents)
  const bestPaid = form ? bestPaidOfForm(facts.persons, form) : bestPaidPersons(ranked, r.classement)
  const totalPay = cents(r.totalMieuxRemunerees)
  const highest = bestPaid[0]?.totalCents ?? 0
  const payslipDirect = facts.persons.reduce((sum, p) => sum + p.directPayCents, 0)
  const unattributedPayCents = Math.max(0, facts.booksPayCents - payslipDirect)
  const paidCount = ranked.length

  const line = (category: GeneralExpensesCategory, amountCents: number, thresholdCents: number, exceeded: boolean, origin: CategoryOrigin, upperBound = false): CategoryLine => {
    const frame = titles.get(category)
    return { category, frame: frame?.frame ?? '', title: frame?.title ?? category, amountCents, thresholdCents, individual: null, exceeded, upperBound, origin }
  }

  const pay: CategoryLine = {
    ...line('pay', totalPay, thresholds.totalPayCents, law.exceeded.bestPaidTotal || law.exceeded.individualPay, 'payslips'),
    individual: { thresholdCents: thresholds.individualPayCents, highestCents: highest },
  }
  const categories: CategoryLine[] = [
    pay,
    line('travel', travel.cents, thresholds.travelCents, law.exceeded.travel, travel.origin, travel.origin === 'books' && paidCount > thresholds.persons),
    line('vehiclesAndProperty', vehicles ?? 0, thresholds.vehiclesAndPropertyCents, law.exceeded.vehiclesAndPremises, vehicles === null ? 'not-entered' : 'entered'),
    line('gifts', gifts.cents, thresholds.giftsCents, law.exceeded.gifts, gifts.origin),
    line('reception', reception.cents, thresholds.receptionCents, law.exceeded.reception, reception.origin),
  ]

  const reasons: string[] = []
  for (const c of categories) {
    if (!c.exceeded) continue
    if (c.category === 'pay') {
      if (law.exceeded.bestPaidTotal) reasons.push(`Les ${thresholds.persons} personnes les mieux rémunérées ont reçu ${euros(totalPay)}, plus que ${euros(thresholds.totalPayCents)}.`)
      if (law.exceeded.individualPay) reasons.push(`${bestPaid[0]?.name ?? 'Une personne'} a reçu ${euros(highest)}, plus que ${euros(thresholds.individualPayCents)}.`)
    } else {
      reasons.push(`${c.title} (cadre ${c.frame}) : ${euros(c.amountCents)}, plus que ${euros(c.thresholdCents)}${c.upperBound ? ' (tous les frais de voyage des comptes, pas seulement ceux des personnes les mieux rémunérées)' : ''}.`)
    }
  }
  const certain = categories.some((c) => c.exceeded && !c.upperBound)
  const uncertain = categories.some((c) => c.exceeded && c.upperBound)
  const unattributedMatters = unattributedPayCents > 0 && (unattributedPayCents > thresholds.individualPayCents || totalPay + unattributedPayCents > thresholds.totalPayCents)
  if (!certain && unattributedMatters) {
    reasons.push(`${euros(unattributedPayCents)} de rémunérations sont comptabilisées au compte 641 sans bulletin de paie dans Kledg : si une personne en a reçu plus de ${euros(thresholds.individualPayCents)}, le relevé est dû.`)
  }
  // The relevés of art. 54 quater: the 2067 when a category is certainly above its threshold, the relevé of the expenses of art. 238 A typed on the IS page
  const text54 = textInForce(Cgi_54_quater, facts.closing)
  const statements = text54 ? Cgi_54_quater.relevesAFournir({ dateAppreciationIn: date(facts.closing), fraisGenerauxAuDelaDuSeuilIn: certain, depensesIn: (facts.foreignExpenses ?? []).map(depenseOf) }) : null
  const filed = statements && text54 ? { generalExpenses: statements.releveDesFraisGeneraux, nonCooperativeState: statements.secondReleve, sources: text54.text?.url ? [{ label: 'CGI, art. 54 quater', url: text54.text.url }] : [] } : null
  if (filed?.nonCooperativeState && statements) {
    reasons.push(`Le second relevé de l’article 54 quater est aussi à joindre à la déclaration de résultat : ${euros(cents(statements.montantAuSecondReleve))} de dépenses déduites payées à un bénéficiaire ou sur un compte dans un État ou territoire non coopératif (CGI, art. 238 A, troisième alinéa), indiquées sur la page de l’impôt sur les sociétés.`)
  }
  const required = filed ? filed.generalExpenses : certain
  const status: StatementStatus = required ? 'required' : uncertain || unattributedMatters ? 'to-check' : 'not-required'
  return { status, thresholds, bestPaid, form: form?.view ?? null, unattributedPayCents, categories, reasons, returnStatements: filed }
}

/** The 2067-SD of the millésime from `releveDeFraisGeneraux` of the Releve2067 module, with the persons of its lines (indexes into the paid persons). */
function form2067Of(facts: GeneralExpensesFacts, giftsCents: number, receptionCents: number): { view: Form2067View; order: number[] } | null {
  if (facts.millesime === undefined) return null
  const paid = facts.persons.filter((p) => p.directPayCents + p.benefitsInKindCents > 0)
  // The form of the closing's millésime, else the nearest one held: the 2067-SD of a year comes out in its spring
  const held = nearestHeldMillesime(facts.millesime, (millesime) => holdsMillesime(Releve2067_releve, millesime))
  if (!held) return null
  const zero = money(0)
  const r = Releve2067_releve.releveDeFraisGeneraux({
    millesimeIn: millesimeIn(Releve2067_releve, held.millesime, '2067-SD'),
    dateClotureIn: date(facts.closing),
    entrepriseConcerneeIn: true,
    effectifIn: integer(Math.max(0, Math.trunc(facts.employees)), 'employees'),
    personnesIn: paid.map((p, i) => ({
      ordre: integer(i),
      remunerations: money(p.directPayCents, 'directPayCents'),
      indemnites: zero,
      avantagesEnNature: money(p.benefitsInKindCents, 'benefitsInKindCents'),
      remboursements: zero,
      fraisDeVoyage: zero,
      vehicules: zero,
      immeubles: zero,
    })),
    cadeauxIn: money(giftsCents, 'giftsCents'),
    fraisDeReceptionIn: money(receptionCents, 'receptionCents'),
    resultatFiscalIn: money(facts.taxResult?.resultCents ?? 0, 'taxableResultCents'),
    plusValuesDeCessionIn: zero,
    moinsValuesDeCessionIn: zero,
    deficitsAnterieursImputesIn: money(facts.taxResult?.priorDeficitsSetOffCents ?? 0, 'priorDeficitsSetOffCents'),
    depensesExercicePrecedentIn: money(facts.previous?.expensesCents ?? 0, 'previousExpensesCents'),
    beneficeExercicePrecedentIn: money(facts.previous?.profitCents ?? 0, 'previousProfitCents'),
    dureeExerciceIn: integer(facts.months ? facts.months : 12, 'months'),
    dureeExercicePrecedentIn: integer(facts.previous?.months ? facts.previous.months : 12, 'previousMonths'),
  })
  const euros = (m: Parameters<typeof cents>[0]) => cents(m) / 100
  const law = {
    lines: r.lignes.map((l) => ({
      person: int(l.ordre),
      column1: euros(l.colonne1), column2: euros(l.colonne2), column3: euros(l.colonne3), column4: euros(l.colonne4), column5: euros(l.colonne5),
      column6: euros(l.colonne6), column7: euros(l.colonne7), column8: euros(l.colonne8), column9: euros(l.colonne9),
    })),
  }
  // The persons the form keeps, highest column 5 first (then by name)
  const kept = [...law.lines].sort((a, b) => b.column5 - a.column5 || paid[a.person].name.localeCompare(paid[b.person].name, 'fr'))
  const lines = kept.map((l) => {
    const p = paid[l.person]
    return { id: p.id, name: p.name, jobTitle: p.jobTitle, columns: [l.column1, l.column2, l.column3, l.column4, l.column5, l.column6, l.column7, l.column8, l.column9] as Form2067PersonLine['columns'] }
  })
  const view: Form2067View = {
    ...held,
    lines,
    totals: [
      euros(r.totalColonne1), euros(r.totalColonne2), euros(r.totalColonne3), euros(r.totalColonne4), euros(r.totalColonne5),
      euros(r.totalColonne6), euros(r.totalColonne7), euros(r.totalColonne8), euros(r.totalColonne9),
    ],
    gifts: euros(r.cadeauxArrondis),
    reception: euros(r.fraisDeReceptionArrondis),
    column10: euros(r.colonne10),
    expenses: euros(r.totalDesDepensesDeLExercice),
    previousExpenses: facts.previous ? euros(r.totalDesDepensesDeLExercicePrecedent) : null,
    taxableProfit: facts.taxResult ? euros(r.beneficesImposablesDeLExercice) : null,
    previousTaxableProfit: facts.previous ? euros(r.beneficesImposablesDeLExercicePrecedent) : null,
    sources: form2067Sources(held.millesime),
  }
  return { view, order: kept.map((l) => facts.persons.indexOf(paid[l.person])) }
}

/** The best-paid persons in the order of the form. */
function bestPaidOfForm(persons: PaidPerson[], form: { order: number[] }): BestPaidPerson[] {
  return form.order.map((index, i) => {
    const p = persons[index]
    return { ...p, totalCents: p.directPayCents + p.benefitsInKindCents, rank: i + 1 }
  })
}
