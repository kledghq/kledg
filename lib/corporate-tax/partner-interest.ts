/**
 * Interest paid to the partners on the sums they leave with the company
 * (account 6615) that is not deductible (CGI art. 39, 1, 3°): the interest
 * is deductible "dans la limite de ceux calculés à un taux égal à la
 * moyenne annuelle des taux effectifs moyens pratiqués par les
 * établissements de crédit et les sociétés de financement pour des prêts à
 * taux variable aux entreprises, d'une durée initiale supérieure à deux
 * ans", and only when the capital is fully paid up (second paragraph).
 * `Cgi_39.interetsComptesAssocies` of @kledg/law. Pure, server side.
 *
 * The average of the sums left with the company over the exercice comes
 * from the books: the credit balance of the partners' current accounts
 * (455, `currentAccountAccounts`, PCG art. 1214-45) day by day, opening
 * included, averaged over the days of the exercice (a debit balance counts
 * as nothing left); the user may type another average. The limit rate of
 * the exercice is partnerInterestLimitRate of @kledg/law (the quarterly
 * average effective rates of the avis on usury, weighted by the months of
 * the exercice, rounded to the hundredth of a percent as the administration
 * publishes it); the user types it only for an exercice the law does not
 * cover (a month before 2019). The interest is the debit balance of 6615. The sums are taken as
 * lent for the whole exercice: its months over twelve, or its days over
 * 365. The capital is the answer of the reduced rate question; when it is
 * not answered the worksheet computes as if it were paid up and says so.
 *
 * The add-back goes on line XZ of the 2058-A-SD ("Charges financières
 * (art. 39-1-3° et 212 bis du CGI)", notice n° 2032) and on line 330 of the
 * 2033-B-SD, box 247 ("Divers, dont intérêts excédentaires").
 *
 * Then the limits of art. 212, I and 212 bis (`Cgi_212.interetsDesPrets` and `Cgi_212_bis.chargesFinancieresNettes` of
 * @kledg/law, which runs `relatedLoanInterest` then `netFinancialChargesCap`)
 * on the financial charges of the books after the add-back above. The
 * accounts are those of art. 212 bis, III, 2 (Cgi_212_bis.comptesFinanciers and
 * comptesFinanciersDuCompte of @kledg/law): charges 661 but 6612, income
 * 7617, 7626, 7627 and 763. The conditional accounts (612, 6272, 665, 666,
 * 6861, 6862; 7621, 764, 765, 766, 768), of which only a part goes there by
 * a fact the number does not tell, are left out and listed for the user.
 * The tax EBITDA of art. 212 bis, II (`Cgi_212_bis.resultatCorrige` of @kledg/law) comes from
 * the tax result before deficits and before the article, the depreciation
 * and the impairment provisions deducted net of their taxable reversals
 * (`EbitdaInputs`, read by the worksheet): above 3 M€ of net charges per
 * twelve months, the cap is the law's and the excess is added back on the
 * line of the 2058-A or 2033-B (`interestLimitsAdjustment`). A company with
 * net financial charges within 3 M€ and no loan from a related or associée
 * enterprise has nothing disallowed: the simple SASU, whose associé is a
 * natural person. The loans of related and associée enterprises come from
 * the loans register, where the user says who the lender is (Loan.lenderLink,
 * related-loans.ts): they are passed to Cgi_212.interetsDUnPret with their
 * interest, sums and market rate, the excess of art. 212, I goes on the line
 * of the excess interest, and a current account of such an enterprise leaves
 * the 6615 and the 455 average of art. 39, 1, 3°. Their average sums, all the
 * loans of the register and the equity at both ends go to the thin
 * capitalisation of art. 212 bis, VII. The carry-forward of disallowed charges and of unused capacity
 * (VIII) is not followed.
 *
 * Not covered: the indexation clauses and the parent companies lending the
 * proceeds of a bond issue (art. 39, 1, 3°, third and fifth paragraphs).
 *
 * Sources: CGI art. 39, 1, 3° https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680;
 * CGI art. 212, 212 bis; notice n° 2032-NOT-SD 2026.
 */

import { partnerInterestLimitRate, type LawSource } from '@kledg/law'
import * as Cgi212 from '@kledg/law/Cgi_212'
import * as Cgi212bis from '@kledg/law/Cgi_212_bis'
import * as Cgi39 from '@kledg/law/Cgi_39'
import { cents, date, decimal, decimalOf, integer, money, textInForce, type Versioned } from '@kledg/law/valeurs'
import { addIsoDays, isoDateToUtc, utcDaysInclusive } from '@/lib/utils/date'
import type { Adjustment } from './compute'
import { liasseLinesOf } from './liasse-lines'
import type { FiscalYearDuration } from './rules'
import { lawRelatedLoans, withinBookedInterest, type RelatedLoanFigures } from './related-loans'

export interface PartnerInterestInput {
  /** First day of the exercice. */
  opening: string
  closing: string
  duration: FiscalYearDuration
  /** Interest booked on 6615 (debit balance). */
  interestPaidCents: number
  /** Average sums left with the company over the exercice; null: not known. */
  averageLoansCents: number | null
  /** Where the average comes from: typed by the user, or the 455 balances of the books. */
  averageFrom?: 'typed' | 'books'
  /** Limit rate typed by the user in hundredths of a percent (477 = 4,77 %), used only when the law gives none; null: not typed. */
  rateBp: number | null
  /** Capital fully paid up; null: not answered. */
  capitalPaidUp: boolean | null
  /** Financial charges of the books for art. 212 and 212 bis (financialChargeBalances: 661 but 6612, the 6615 included), cents; default 0. */
  financialChargesCents?: number
  /** Financial income of the books of art. 212 bis, III (financialChargeBalances: 7617, 7626, 7627, 763), cents; default 0. */
  financialIncomeCents?: number
  /** The balances of the conditional accounts of art. 212 bis, III, left out (financialChargeBalances). */
  conditionalFinancial?: ConditionalFinancialBalances
  /** An associé is a legal person: its interest may fall under art. 212, I. */
  legalPersonAssociate?: boolean
  /** The loans of the register lent by a related or associée enterprise (related-loans.ts), for art. 212, I. */
  relatedLoans?: readonly RelatedLoanFigures[]
  /** Art. 212 bis, VII: average sums of related enterprises and of every lender, equity at the opening and the closing. */
  thinCapitalisation?: ThinCapitalisationInput
  /** Associate loans of the register whose lender is not answered. */
  unansweredLenders?: ReadonlyArray<{ loanId: string; lenderName: string }>
}

export interface ThinCapitalisationInput {
  relatedSumsCents: number
  totalSumsCents: number
  openingEquityCents: number
  closingEquityCents: number
}

/** One loan of a related or associée enterprise as art. 212, I reads it (Cgi_212.interetsDUnPret). */
export interface RelatedLoanLimit {
  loanId: string
  lenderName: string
  lender: 'related' | 'associate'
  interestPaidCents: number
  averageSumsCents: number
  sumsFrom: 'books' | 'register'
  /** Covered by art. 212, I on the closing day (an associée enterprise from 2026-02-21 only). */
  covered: boolean
  /** The higher of the limit rate of art. 39, 1, 3° and the market rate justified, hundredths of a percent. */
  appliedRateBp: number
  interestAtAppliedRateCents: number
  deductibleCents: number
  nonDeductibleCents: number
}

/** What art. 212, I and 212 bis (Cgi_212, Cgi_212_bis) say of the exercice. */
export interface InterestLimits {
  /** Nothing excluded: no covered loan, net financial charges within their cap. */
  nothingDisallowed: boolean
  netChargesCents: number
  /** The higher of 3 M€ (per twelve months) and 30 % of the tax EBITDA, as the law reads it from the inputs Kledg gives. */
  capCents: number
  /** The tax EBITDA of art. 212 bis, II (Cgi_212_bis.resultatCorrige); null before the worksheet gives its inputs. */
  taxEbitdaCents: number | null
  /** Added back on the return: the excess of the net financial charges over their cap; 0 before the tax EBITDA is known. */
  addBackCents: number
  /** The conditional accounts with a balance, left out of the charges and income. */
  conditional: ConditionalFinancialBalances
  /** An associé is a legal person: the interest paid to it may fall under art. 212, I. */
  legalPersonAssociate: boolean
  /** Art. 212, I: the loans of related and associée enterprises recorded in the register, and their interest not deductible (2058-A XZ, 2033-B 330). */
  relatedLoans: RelatedLoanLimit[]
  relatedNonDeductibleCents: number
  /** Art. 212 bis, VII: the related sums exceed one and a half times the equity. */
  thinlyCapitalised: boolean
  /** Associate loans of the register whose lender is not answered: art. 212, I is not applied to them. */
  unansweredLenders: Array<{ loanId: string; lenderName: string }>
  sources: LawSource[]
}

export interface PartnerInterest {
  interestPaidCents: number
  averageLoansCents: number | null
  averageFrom: 'typed' | 'books' | null
  /** Limit rate applied, hundredths of a percent; null when neither the law nor the user gives one. */
  rateBp: number | null
  /** law: partnerInterestLimitRate of @kledg/law; typed: the user's, for an exercice the law does not cover. */
  rateFrom: 'law' | 'typed' | null
  /** The quarters the law weighs, with their months and rates (hundredths of a percent), and its sources; null when the law gives no rate. */
  lawRate: { rateBp: number; quarters: Array<{ quarter: string; months: number; rateBp: number }>; sources: LawSource[] } | null
  /** Null when an input is missing: nothing is computed. */
  result: { interestAtLimitRateCents: number; deductibleCents: number; nonDeductibleCents: number; capitalAssumedPaidUp: boolean } | null
  /** Art. 212, I and 212 bis; null before the first version @kledg/law holds (exercices closed before 2019). */
  limits: InterestLimits | null
  adjustments: Adjustment[]
}

/** The conditional accounts of art. 212 bis, III with a balance: only a part goes to the financial charges or income, which Kledg cannot tell. */
export interface ConditionalFinancialBalances {
  chargesCents: number
  incomeCents: number
  accounts: string[]
}

const NO_CONDITIONAL: ConditionalFinancialBalances = { chargesCents: 0, incomeCents: 0, accounts: [] }

/**
 * The financial charges and income of CGI art. 212 bis, III, 2 in the books
 * on `closing`: each account whose number starts with one of
 * Cgi_212_bis.comptesFinanciers goes to the lines comptesFinanciersDuCompte gives
 * it (a charge in debit, an income in credit); the conditional ones are
 * kept apart. `balances`: the signed balance (debit positive) of each
 * account of the year. Null when @kledg/law holds no version that day.
 */
export function financialChargeBalances(closing: string, balances: ReadonlyArray<{ code: string; balanceCents: number }>): { chargesCents: number; incomeCents: number; conditional: ConditionalFinancialBalances; sources: LawSource[] } | null {
  if (textInForce(Cgi212bis, closing) === null) return null
  const asOf = date(closing)
  const roots = Cgi212bis.comptesFinanciers({ dateAppreciationIn: asOf }).comptes.flatMap((l) => l.comptes.map(String))
  let chargesCents = 0
  let incomeCents = 0
  const conditional = { chargesCents: 0, incomeCents: 0, accounts: [] as string[] }
  for (const { code, balanceCents } of balances) {
    if (balanceCents === 0 || !roots.some((r) => code.startsWith(r))) continue
    const line = Cgi212bis.comptesFinanciersDuCompte({ dateAppreciationIn: asOf, debutsDuNumeroIn: accountStarts(code) }).comptes[0]
    if (!line) continue
    const charge = line.sens.tag === 'ChargeFinanciere'
    const amount = charge ? balanceCents : -balanceCents
    if (line.sousCondition) {
      if (charge) conditional.chargesCents += amount
      else conditional.incomeCents += amount
      conditional.accounts.push(code)
    } else if (charge) chargesCents += amount
    else incomeCents += amount
  }
  return { chargesCents: Math.max(chargesCents, 0), incomeCents: Math.max(incomeCents, 0), conditional, sources: sourceOf('CGI, art. 212 bis', Cgi212bis, closing) }
}

/** The inputs of the tax EBITDA of art. 212 bis, II, from the worksheet (cents). */
export interface EbitdaInputs {
  /** Tax result before deficits and before art. 212 bis (a loss is negative). */
  taxResultCents: number
  /** II, 2°: depreciation deducted, and its taxable reversals. */
  depreciationDeductedCents: number
  depreciationReversalsCents: number
  /** II, 3°: impairment provisions deducted, and their taxable reversals. */
  impairmentProvisionsDeductedCents: number
  impairmentProvisionReversalsCents: number
}

/**
 * Art. 212, I and 212 bis on the financial charges left after the add-back
 * of art. 39, 1, 3° (Cgi_212 and Cgi_212_bis of @kledg/law), with no loan
 * from a related enterprise; with `ebitda`, the cap of 30 % of the tax
 * EBITDA (Cgi_212_bis.resultatCorrige) and the add-back of the excess. Null when the law
 * holds no version that day.
 */
export type InterestLimitsInput = Pick<PartnerInterestInput, 'closing' | 'duration' | 'financialChargesCents' | 'financialIncomeCents' | 'legalPersonAssociate' | 'conditionalFinancial' | 'relatedLoans' | 'thinCapitalisation' | 'unansweredLenders'>

export function interestLimitsOf(input: InterestLimitsInput, partnerNonDeductibleCents: number, limitRate: number | null, ebitda?: EbitdaInputs): InterestLimits | null {
  const financialChargesCents = Math.max((input.financialChargesCents ?? 0) - partnerNonDeductibleCents, 0)
  const financialIncomeCents = Math.max(input.financialIncomeCents ?? 0, 0)
  const related = input.relatedLoans ?? []
  // The interest of the loans of related enterprises is a financial charge of the books Kledg may have left out (a conditional account): at least theirs
  const chargesCents = Math.max(financialChargesCents, related.reduce((s, l) => s + l.interestPaidCents, 0))
  if (textInForce(Cgi212, input.closing) === null || textInForce(Cgi212bis, input.closing) === null) return null
  const asOf = date(input.closing)
  const ebitdaLaw = ebitda
    ? Cgi212bis.resultatCorrige({
        dateAppreciationIn: asOf,
        chargesFinancieresIn: positiveMoney(chargesCents, 'financialChargesCents'),
        produitsFinanciersIn: positiveMoney(financialIncomeCents, 'financialIncomeCents'),
        resultatFiscalIn: money(ebitda.taxResultCents),
        amortissementsDeduitsIn: positiveMoney(ebitda.depreciationDeductedCents, 'depreciationDeductedCents'),
        reprisesDAmortissementsIn: positiveMoney(ebitda.depreciationReversalsCents, 'depreciationReversalsCents'),
        provisionsDeduitesIn: positiveMoney(ebitda.impairmentProvisionsDeductedCents, 'impairmentProvisionsDeductedCents'),
        reprisesDeProvisionsIn: positiveMoney(ebitda.impairmentProvisionReversalsCents, 'impairmentProvisionReversalsCents'),
        plusValuesTauxParticuliersIn: money(0),
      })
    : null
  const thin = input.thinCapitalisation
  // Art. 212, I needs the limit rate of art. 39, 1, 3°: without it the loans are not passed and the worksheet says so
  const loans = limitRate !== null ? lawRelatedLoans(related) : []
  const rate = decimal(limitRate ?? 0)
  const lines = loans.map((pret) => Cgi212.interetsDUnPret({ dateAppreciationIn: asOf, pretIn: pret, tauxArticle39In: rate }))
  const relatedNonDeductible = cents(Cgi212.interetsDesPrets({ dateAppreciationIn: asOf, pretsIn: loans, tauxArticle39In: rate }).interetsNonDeductibles)
  // LAW-IN-KLEDG: art. 212 bis caps the financial charges left after the add-back of art. 212, I (CGI art. 212, I and 212 bis, III, 1)
  const afterI = Math.max(chargesCents - relatedNonDeductible, 0)
  const withThin = thin && thin.relatedSumsCents > 0
  const net = Cgi212bis.chargesFinancieresNettes({
    dateAppreciationIn: asOf,
    membreGroupeFiscalIn: false,
    chargesFinancieresIn: money(afterI),
    produitsFinanciersIn: positiveMoney(financialIncomeCents, 'financialIncomeCents'),
    resultatFiscalIn: money(ebitdaLaw && ebitda ? ebitda.taxResultCents : 0),
    amortissementsNetsIn: money(ebitdaLaw ? cents(ebitdaLaw.amortissementsNets) : 0),
    provisionsNettesIn: money(ebitdaLaw ? cents(ebitdaLaw.provisionsNettes) : 0),
    plusValuesTauxParticuliersIn: money(0),
    dureeExerciceMoisIn: integer(input.duration.months ?? (input.duration.days * 12) / 365, 'exerciceMonths'),
    sommesEntreprisesLieesIn: positiveMoney(withThin ? thin.relatedSumsCents : 0, 'relatedSumsCents'),
    sommesTotalesIn: positiveMoney(withThin ? thin.totalSumsCents : 0, 'totalSumsCents'),
    fondsPropresOuvertureIn: money(withThin ? Math.max(thin.openingEquityCents, 0) : 0),
    fondsPropresClotureIn: money(withThin ? Math.max(thin.closingEquityCents, 0) : 0),
    ratioEndettementGroupeDemontreIn: false,
    membreGroupeConsolideIn: false,
    ratioFondsPropresEntrepriseIn: decimal(0),
    ratioFondsPropresGroupeIn: decimal(0),
    etablissementHorsDeFranceIn: false,
    entrepriseAssocieeIn: false,
    chargesEnReportIn: money(0),
    capaciteInemployeeDisponibleIn: money(0),
  })
  const bp = (rate: number) => Math.round(rate * 10_000)
  return {
    nothingDisallowed: relatedNonDeductible === 0 && net.aucuneLimitation,
    netChargesCents: cents(net.chargesFinancieresNettes),
    capCents: cents(net.plafond),
    taxEbitdaCents: ebitdaLaw ? cents(ebitdaLaw.resultatCorrige) : null,
    // Art. 212 bis only: the excess of art. 212, I is its own line (relatedNonDeductibleCents)
    addBackCents: ebitdaLaw ? cents(net.reintegration) : 0,
    conditional: input.conditionalFinancial ?? NO_CONDITIONAL,
    legalPersonAssociate: input.legalPersonAssociate ?? false,
    relatedLoans: related.map((l, i) => ({
      loanId: l.loanId,
      lenderName: l.lenderName,
      lender: l.lender,
      interestPaidCents: l.interestPaidCents,
      averageSumsCents: l.averageSumsCents,
      sumsFrom: l.sumsFrom,
      covered: lines[i]?.vise ?? false,
      appliedRateBp: lines[i] ? bp(decimalOf(lines[i].tauxRetenu)) : 0,
      interestAtAppliedRateCents: lines[i] ? cents(lines[i].interetsAuTauxRetenu) : 0,
      deductibleCents: lines[i] ? cents(lines[i].interetsDeductibles) : l.interestPaidCents,
      nonDeductibleCents: lines[i] ? cents(lines[i].interetsNonDeductibles) : 0,
    })),
    relatedNonDeductibleCents: limitRate !== null ? relatedNonDeductible : 0,
    thinlyCapitalised: net.sousCapitalisee,
    unansweredLenders: [...(input.unansweredLenders ?? [])],
    sources: [...sourceOf('CGI, art. 212', Cgi212, input.closing), ...sourceOf('CGI, art. 212 bis', Cgi212bis, input.closing)],
  }
}

/**
 * The add-back of art. 212, I: the interest paid to related and associée
 * enterprises above the higher of the limit rate of art. 39, 1, 3° and the
 * market rate the company justifies, on the line of the excess interest
 * (2058-A-SD XZ, 2033-B-SD 330 with « dont » 247, liasseAdjustmentLine).
 */
export function relatedInterestAdjustment(limits: InterestLimits | null, closing: string): Adjustment | null {
  if (!limits || limits.relatedNonDeductibleCents <= 0) return null
  const lines = liasseLinesOf(closing, 'excessCurrentAccountInterest')
  const lenders = limits.relatedLoans.filter((l) => l.nonDeductibleCents > 0)
  return {
    id: 'related-interest',
    kind: 'reintegration',
    origin: 'books',
    label: 'Intérêts versés aux entreprises liées ou associées au-delà du taux admis (CGI, art. 212, I)',
    amountCents: limits.relatedNonDeductibleCents,
    form: lines.form,
    memo: { ...lines.memo, amountCents: limits.relatedNonDeductibleCents, label: 'Dont intérêts excédentaires' },
    source: null,
    hint: `${lenders.map((l) => `${l.lenderName}, taux admis ${percent(l.appliedRateBp)} %`).join(' ; ')}. Les intérêts versés à une entreprise liée ou associée ne sont déductibles qu’au taux de l’article 39, 1, 3° ou, s’il est plus élevé, au taux du marché que la société justifie (prêts du registre des emprunts).`,
  }
}

/**
 * The add-back of art. 212 bis once the tax EBITDA is known: the excess of
 * the net financial charges over their cap, on line XZ of the 2058-A-SD
 * ("Charges financières (art. 39-1-3° et 212 bis du CGI)") or line 330 of
 * the 2033-B-SD. None when nothing is disallowed.
 */
export function interestLimitsAdjustment(limits: InterestLimits | null, closing: string): Adjustment | null {
  if (!limits || limits.addBackCents <= 0) return null
  const lines = liasseLinesOf(closing, 'excessCurrentAccountInterest')
  const euros = (cents: number) => (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return {
    id: 'interest-limits',
    kind: 'reintegration',
    origin: 'books',
    label: 'Charges financières nettes au-delà de leur plafond (CGI, art. 212 bis)',
    amountCents: limits.addBackCents,
    form: lines.form,
    source: null,
    hint: `Charges financières nettes de ${euros(limits.netChargesCents)} € pour un plafond de ${euros(limits.capCents)} €, le plus élevé de 3 millions d’euros et de 30 % de l’EBITDA fiscal (${euros(limits.taxEbitdaCents ?? 0)} €) ; l’excédent n’est pas déductible cet exercice (CGI, art. 212 bis, I et II). Kledg ne suit pas son report sur les exercices suivants (VIII).`,
  }
}

/** One day's movement of the partners' current accounts: credits less debits. */
export interface CurrentAccountMovement {
  date: string
  netCreditCents: number
}

/**
 * The average credit balance of the partners' current accounts over the
 * days of an exercice, in cents: the opening credit balance (`openingCents`,
 * signed, credit positive) moved by each day's movements, a debit balance
 * counting as zero, each day weighted the same. Movements outside the
 * exercice are ignored.
 */
export function averageSumsLeftCents(input: { startDate: string; endDate: string; openingCents: number; movements: readonly CurrentAccountMovement[] }): number {
  const days = utcDaysInclusive(isoDateToUtc(input.startDate), isoDateToUtc(input.endDate))
  if (days <= 0) return 0
  const byDay = new Map<string, number>()
  for (const m of input.movements) {
    if (m.date < input.startDate || m.date > input.endDate) continue
    byDay.set(m.date, (byDay.get(m.date) ?? 0) + m.netCreditCents)
  }
  let balance = input.openingCents
  // Sum of the end-of-day balances (BigInt: a large balance over 366 days passes 2^53 cents only in theory, kept exact)
  let total = BigInt(0)
  let day = input.startDate
  for (let i = 0; i < days; i++) {
    balance += byDay.get(day) ?? 0
    total += BigInt(Math.max(balance, 0))
    day = addIsoDays(day, 1)
  }
  const n = BigInt(days)
  return Number((total * BigInt(2) + n) / (n * BigInt(2)))
}

const positiveMoney = (amountCents: number, name: string) => {
  if (amountCents < 0) throw new RangeError(`${name} must not be negative, got ${amountCents}`)
  return money(amountCents, name)
}

/** The accounts whose number starts the account's: 6, 66, 661, 6611 for 6611 (the input of Cgi_212_bis.comptesFinanciersDuCompte). */
function accountStarts(account: string) {
  if (!/^[1-9]\d{0,17}$/.test(account)) throw new RangeError(`account must be an account number (digits, not starting with 0), got ${account}`)
  return Array.from({ length: account.length }, (_, k) => BigInt(account.slice(0, k + 1)))
}

/** The article in force on `day`, with its Légifrance page from the module's versions. */
function sourceOf<Tag extends string>(label: string, module: Versioned<Tag>, day: string): LawSource[] {
  const url = textInForce(module, day)?.text?.url
  return url ? [{ label, url }] : []
}

const percent = (bp: number) => (bp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** The limit rate of CGI art. 39, 1, 3° for the exercice (partnerInterestLimitRate of @kledg/law); null when the law covers none of it. */
export function lawLimitRate(opening: string, closing: string): PartnerInterest['lawRate'] {
  const law = partnerInterestLimitRate({ openingDate: opening, closingDate: closing })
  if (!law.applicable) return null
  const bp = (rate: number) => Math.round(rate * 10_000)
  return { rateBp: bp(law.roundedRate), quarters: law.quarters.map((q) => ({ quarter: q.quarter, months: q.months, rateBp: bp(q.rate) })), sources: law.sources }
}

export function partnerInterest(given: PartnerInterestInput): PartnerInterest {
  // The current accounts of related or associée enterprises follow art. 212, I: their interest and sums leave those of art. 39, 1, 3°
  // Their interest, read from the terms of the register, never exceeds what 6615 holds: above it, it is brought down to it pro rata
  const relatedLoans = given.relatedLoans ? withinBookedInterest(given.relatedLoans, given.interestPaidCents) : undefined
  const onAccount = (relatedLoans ?? []).filter((l) => l.onCurrentAccount)
  const input: PartnerInterestInput = onAccount.length === 0
    ? given
    : {
        ...given,
        relatedLoans,
        interestPaidCents: Math.max(given.interestPaidCents - onAccount.reduce((s, l) => s + l.interestPaidCents, 0), 0),
        averageLoansCents: given.averageLoansCents === null ? null : Math.max(given.averageLoansCents - onAccount.reduce((s, l) => s + l.averageSumsCents, 0), 0),
      }
  const related = (limits: InterestLimits | null) => {
    const line = relatedInterestAdjustment(limits, input.closing)
    return line ? [line] : []
  }
  const lawRate = lawLimitRate(input.opening, input.closing)
  const rateBp = lawRate?.rateBp ?? input.rateBp
  const rateFrom = lawRate ? ('law' as const) : input.rateBp !== null ? ('typed' as const) : null
  const rate = rateBp === null ? null : rateBp / 10_000
  const base = { interestPaidCents: input.interestPaidCents, averageLoansCents: input.averageLoansCents, averageFrom: input.averageLoansCents === null ? null : (input.averageFrom ?? 'typed'), rateBp, rateFrom, lawRate }
  if (input.interestPaidCents <= 0 || input.averageLoansCents === null || rateBp === null) {
    const limits = interestLimitsOf(input, 0, rate)
    return { ...base, result: null, limits, adjustments: related(limits) }
  }
  const yearFraction = input.duration.months !== null ? input.duration.months / 12 : input.duration.days / 365
  if (textInForce(Cgi39, input.closing) === null) {
    const limits = interestLimitsOf(input, 0, rate)
    return { ...base, result: null, limits, adjustments: related(limits) }
  }
  const law = Cgi39.interetsComptesAssocies({
    dateAppreciationIn: date(input.closing),
    interetsServisIn: positiveMoney(input.interestPaidCents, 'interestPaidCents'),
    sommesMisesADispositionIn: money(Math.max(input.averageLoansCents, 0)),
    tauxLimiteIn: decimal(rateBp / 10_000),
    fractionAnneeIn: decimal(yearFraction),
    capitalEntierementLibereIn: input.capitalPaidUp !== false,
  })
  const rule = { interestAtLimitRateCents: cents(law.interetsAuTauxLimite), deductibleCents: cents(law.interetsDeductibles), nonDeductibleCents: cents(law.interetsNonDeductibles) }
  const result = { ...rule, capitalAssumedPaidUp: input.capitalPaidUp === null }
  const limits = interestLimitsOf(input, rule.nonDeductibleCents, rate)
  if (rule.nonDeductibleCents <= 0) return { ...base, result, limits, adjustments: related(limits) }
  // 2033-B 330 with « dont » 247, 2058-A XZ (liasseAdjustmentLine)
  const lines = liasseLinesOf(input.closing, 'excessCurrentAccountInterest')
  return {
    ...base,
    result,
    limits,
    adjustments: [
      {
        id: 'partner-interest',
        kind: 'reintegration',
        origin: 'books',
        label: 'Intérêts excédentaires des comptes courants d’associés (compte 6615)',
        amountCents: rule.nonDeductibleCents,
        form: lines.form,
        memo: { ...lines.memo, amountCents: rule.nonDeductibleCents, label: 'Dont intérêts excédentaires' },
        source: 'cgi39',
        hint:
          input.capitalPaidUp === false
            ? 'Le capital n’est pas entièrement libéré : aucun intérêt versé aux associés n’est déductible (CGI, art. 39, 1, 3°, deuxième alinéa).'
            : `Intérêts déductibles dans la limite de ${percent(rateBp)} % des sommes laissées par les associés (CGI, art. 39, 1, 3°), soit ${(rule.interestAtLimitRateCents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € pour l’exercice.${input.capitalPaidUp === null ? ' Calcul fait comme si le capital était entièrement libéré : répondez à la question, la déduction en dépend.' : ''}${onAccount.length > 0 ? ' Hors comptes courants des entreprises liées ou associées, qui suivent l’article 212, I.' : ' Les intérêts versés à une entreprise liée ou associée suivent en plus l’article 212, I.'}`,
      },
      ...related(limits),
    ],
  }
}
