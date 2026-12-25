/**
 * From a simple mode category to the counterpart lines of the entry that
 * books a bank transaction. Pure: the page previews what the server writes,
 * the server recomputes it from the database (docs/categories-simples.md).
 *
 * 1. The category's question, when it applies, decides the account and the
 *    VAT rule (resolvePosting). The durable equipment question applies only
 *    above 500 € HT (BOI-BIC-CHG-20-30-10); below, the purchase is expensed.
 * 2. The VAT included in the amount is the VAT the bank read on the receipt
 *    when it can be trusted (lib/banking/bank-vat.ts: at most 20 % of the
 *    base, CGI art. 278; zero only with a rate of 0 %), else the category's rate applied to the amount (TTC x rate / (1 + rate),
 *    rounded half up, lib/expense-reports/vat-recovery.ts).
 * 3. Expenses: the recoverable part follows the category's rule
 *    (recoverableVatByRule: passenger transport and staff lodging nothing,
 *    fuel 80 %, gifts up to 73 € TTC, passenger vehicles nothing, CGI ann. II
 *    art. 206, IV, 2). A company under VAT exemption recovers the share given
 *    by its provisional coefficient de déduction (lib/vat-deduction/coefficient.ts:
 *    nothing for a franchise, CGI art. 293 B). The recoverable VAT goes to 44562 for
 *    a fixed asset, 44566 otherwise (PCG art. 1214-44); the rest stays in the
 *    charge or the asset.
 * 4. Income: the collected VAT goes to 44571, unless the company is under
 *    the franchise (CGI art. 293 B). A partly exempt company (coefficient de
 *    déduction) collects VAT on its taxed sales like any other: the
 *    coefficient limits what it deducts, never what it collects; an exempt
 *    sale is the answer "Sans TVA".
 *    A refund of an expense (money in) takes back what the expense booked:
 *    the same lines on the credit side, the recovered VAT included.
 * 5. Movements that are not taxed operations (taxes paid, loans, transfers,
 *    salaries) and categories without VAT: one line for the whole amount.
 *    Bank fees and payment commissions (rule `detected`, exempt unless the
 *    bank opted, CGI art. 261 C, 1° and 260 B): the VAT the bank read is
 *    deducted, none otherwise.
 *    A service of a supplier established outside France (rule
 *    `self-assessed`, CGI art. 259, 1° and 283, 2 until 2026-12-31, CIBS
 *    art. L211-92 and L215-5 from 2027-01-01): the amount paid is the
 *    price without VAT; the VAT at the category's rate is due on 4452 and
 *    deducted on 44566, as the rules library templates book it. That VAT
 *    is due when the service is performed, or on an advance payment (CGI
 *    art. 269, 2, b bis; CIBS art. L214-7 from 2027): when the user gives
 *    the day of the service (serviceDay) and it falls in an earlier month
 *    than the payment, the VAT lines leave the bank entry for an entry of
 *    their own dated on that day (vatDueLines, booked on vatDueDay), so the
 *    VAT return of that period reads them.
 *
 * 6. A meal alone of the exploitant at a company taxed at the impôt sur le
 *    revenu (answer "alone" of the meal question, exploitantMeal set by the
 *    caller): the charge is split, the deductible part (the frais
 *    supplémentaires) on 6256, the rest on 62568 to add back
 *    (lib/expense-reports/exploitant-meals.ts, BOI-BNC-BASE-40-60-60). The
 *    VAT is unchanged.
 *
 * Counterpart lines carry the opposite of the bank line (money out: debits),
 * so they sum exactly to the transaction amount. Amounts are integer cents.
 */

import * as Cgian2206 from '@kledg/law/Cgian2_206'
import * as Cgi278 from '@kledg/law/Cgi_278'
import * as CibsL213151 from '@kledg/law/Cibs_l213_151'
import { date, textInForce, UNIT, money, optional } from '@kledg/law/valeurs'
import { bienDeFaibleValeur, NatureDuBien } from '@kledg/law/Pcg_212_6'
import { compteDeTaxe, Taxe } from '@kledg/law/Pcg_1214_44'
import { classDigit } from '@/lib/accounting/pcg-labels'
import { SELF_ASSESSED_DUE_ACCOUNTS } from '@/lib/invoices/self-assessed-accounts'
import { trustedBankVatCents } from '@/lib/banking/bank-vat'
import { vatOnBaseCents } from '@/lib/invoices/amounts'
import { vatCitation } from '@/lib/invoices/vat-citations'
import { formatIsoDateFr } from '@/lib/utils/date'
import { deductibleVatCents, selfAssessedSplit } from '@/lib/vat-deduction/share'
import { wholePercentOf } from '@/lib/utils/money'
import { recoverableVatByRule, vatIncludedCents, RECOVERY_LABELS } from '@/lib/expense-reports/vat-recovery'
import { NON_DEDUCTIBLE_MEALS_ACCOUNT, splitExploitantMeal, type MealSplit } from '@/lib/expense-reports/exploitant-meals'
import { EXPLOITANT_MEAL_ANSWER, LOW_VALUE_EXPENSED_ANSWER, type CategoryKind, type Posting, type Question, type SimpleCategory } from './categories'

export type Side = 'debit' | 'credit'
export type Answers = Record<string, string>

export type Resolution =
  | { status: 'pending'; question: Question }
  | { status: 'invalid'; question: Question; message: string }
  | { status: 'ready'; posting: Posting; answers: Answers; question: Question | null; kind: CategoryKind }

/** The subdivision `Pcg_1214_44.compteDeTaxe` of @kledg/law names (PCG art. 1214-44 and list of accounts art. 1121-1). */
const vatSubdivision = (kind: 'DeductibleSurImmobilisations' | 'DeductibleSurAutresBiensEtServices' | 'Collectee'): string => {
  const accounts = compteDeTaxe({ taxeIn: Taxe[kind](UNIT) })
  return String(optional(accounts.subdivision) ?? accounts.compte)
}

/** Deductible VAT on fixed assets (44562) and on other goods and services (44566), collected VAT (44571). */
export const VAT_ON_ASSETS = vatSubdivision('DeductibleSurImmobilisations')
export const VAT_DEDUCTIBLE = vatSubdivision('DeductibleSurAutresBiensEtServices')
export const VAT_COLLECTED = vatSubdivision('Collectee')

/** The VAT of a fixed asset (class 2) goes to 44562, of other goods and services to 44566 (PCG art. 1214-44). */
function deductibleVatAccountOf(account: string): string {
  // The class is the first digit (PCG art. 1111-1)
  return classDigit(account) === 2 ? VAT_ON_ASSETS : VAT_DEDUCTIBLE
}

/** Amount excluding VAT at a rate: what the low-value threshold compares (@kledg/law Pcg_212_6.bienDeFaibleValeur). */
export function exclTaxCents(amountCents: number, rateBp: number, bankVatCents?: number | null, asOf?: string): number {
  if (rateBp <= 0) return amountCents
  const vat = plausibleBankVat(amountCents, bankVatCents, asOf) ?? vatIncludedCents(amountCents, rateBp)
  return amountCents - vat
}

/**
 * The answer a question takes when the user gives none. The durable
 * equipment question: expensed when @kledg/law `Pcg_212_6.bienDeFaibleValeur` (BOI-BIC-
 * CHG-20-30-10) lets the unit value excluding VAT be expensed on `asOf` (the
 * day of the purchase; today when not given), none above (the user
 * answers); none when the doctrine holds no rule that day.
 */
export function defaultAnswerOf(category: SimpleCategory, amountCents: number, bankVatCents?: number | null, asOf?: string): string | undefined {
  const question = category.question
  if (!question) return undefined
  if (question.lowValueAsset === undefined) return question.defaultAnswerId
  const day = asOf ?? new Date().toISOString().slice(0, 10)
  const law = bienDeFaibleValeur({
    dateAppreciationIn: date(day),
    natureIn: NatureDuBien[question.lowValueAsset](UNIT),
    valeurUnitaireHorsTaxesIn: money(exclTaxCents(amountCents, category.posting.vatRateBp, bankVatCents, day), 'unitValueExclTaxCents'),
    objetMemeDeLActiviteIn: false,
    equipementInitialOuRenouvellementCompletIn: false,
    valeurDeLEnsembleHorsTaxesIn: money(0),
  })
  return law.applicable && law.enCharges ? LOW_VALUE_EXPENSED_ANSWER : undefined
}

/**
 * The posting of a category once its question is answered. `pending` when
 * the question applies and has neither an answer nor a default; `invalid`
 * when the answer is not one of the question's.
 */
export function resolvePosting(category: SimpleCategory, answers: Answers, amountCents: number, bankVatCents?: number | null, asOf?: string): Resolution {
  const question = category.question
  if (!question) {
    return { status: 'ready', posting: { ...category.posting }, answers: {}, question: null, kind: category.kind }
  }
  const answerId = answers[question.id] ?? defaultAnswerOf(category, amountCents, bankVatCents, asOf)
  if (!answerId) return { status: 'pending', question }
  const answer = question.answers.find((a) => a.id === answerId)
  if (!answer) {
    return { status: 'invalid', question, message: `Réponse inconnue à la question « ${question.text} » : choisissez l'une des réponses proposées.` }
  }
  return { status: 'ready', posting: { ...category.posting, ...answer.posting }, answers: { [question.id]: answer.id }, question, kind: answer.kind ?? category.kind }
}

/**
 * The VAT the bank read, as bankVatCentsOf gives it (lib/banking/bank-vat.ts,
 * the one plausibility rule): 0 when the receipt shows no VAT, a positive
 * amount below the amount and at most the highest rate of `asOf` on the
 * base (one cent of rounding), null otherwise.
 */
export function plausibleBankVat(amountCents: number, bankVatCents: number | null | undefined, asOf: string = new Date().toISOString().slice(0, 10)): number | null {
  return trustedBankVatCents(amountCents, bankVatCents == null ? null : { amountCents: bankVatCents, ratePercent: bankVatCents === 0 ? 0 : null }, asOf)
}

export interface CounterpartLine {
  accountCode: string
  debitCents: number
  creditCents: number
  /** The charge, product or movement, the VAT, or the non-deductible part of a meal of the exploitant. */
  role: 'base' | 'vat' | 'non-deductible'
}

export interface PostingPlan {
  lines: CounterpartLine[]
  /** VAT included in the amount (0 without VAT). */
  vatCents: number
  /** Part of it booked to a VAT account. */
  vatBookedCents: number
  /** Plain French explanation of the VAT, for the accountant. */
  vatNote: string
  /** Split of a meal of the exploitant (exploitantMeal), null otherwise. */
  mealSplit?: MealSplit | null
  /**
   * Self-assessed VAT booked apart, on PostingInput.vatDueDay: the VAT due
   * (4452), its deductible part and, for a partly exempt company, the part
   * that stays in the charge. Balanced on their own; absent when the VAT is
   * in `lines`.
   */
  vatDueLines?: CounterpartLine[]
}

export interface PostingInput {
  category: SimpleCategory
  posting: Posting
  /** What the money is once the question is answered (resolvePosting); the category's kind by default. */
  kind?: CategoryKind
  side: Side
  /** Absolute amount of the transaction, VAT included. */
  amountCents: number
  /** VAT read by the bank on the receipt (Qonto), in cents, as bankVatCentsOf trusts it: 0 when the receipt shows no VAT. */
  bankVatCents?: number | null
  /**
   * The company is exempt from VAT (franchise or exempt activity) or partly
   * exempt and recovers this share of its deductible VAT (0 to 1, its
   * provisional coefficient de déduction, lib/vat-deduction/coefficient.ts).
   * Null: subject to VAT, full recovery.
   */
  recoveryRatio: number | null
  /**
   * The company is under the franchise en base (CGI art. 293 B): no VAT
   * collected on its sales. Absent: it collects VAT on its taxed sales,
   * whatever its coefficient de déduction.
   */
  franchise?: boolean
  /**
   * The operation is a meal alone of the exploitant of a company taxed at
   * the impôt sur le revenu, in this calendar year: the charge is split
   * (isExploitantMeal tells when). Null or absent: no split.
   */
  exploitantMeal?: { year: number } | null
  /** Day of the bank payment (yyyy-mm-dd): the notes cite the text in force that day. Absent: a preview, today's text. */
  day?: string
  /** Day the service of a supplier established outside France was performed (rule `self-assessed`), when the user knows it. */
  serviceDay?: string | null
  /**
   * Day the self-assessed VAT is booked apart: the day of the service when
   * it falls in an earlier month than the payment and an entry can still be
   * written on it (the caller checks). Null or absent: with the payment.
   */
  vatDueDay?: string | null
}

/** Whether a resolved meal answer is the meal alone of the exploitant (the caller checks the company is at IR). */
export function isExploitantMeal(answers: Answers): boolean {
  return answers[EXPLOITANT_MEAL_ANSWER.questionId] === EXPLOITANT_MEAL_ANSWER.answerId
}

/** Replaces the charge line of an expense by its deductible and non-deductible parts. */
function withMealSplit(plan: PostingPlan, amountCents: number, year: number): PostingPlan {
  const base = plan.lines.find((l) => l.role === 'base')
  if (!base || base.debitCents <= 0) return plan
  const split = splitExploitantMeal({ amountInclTaxCents: amountCents, chargeCents: base.debitCents, year })
  if (split.nonDeductibleCents <= 0) return { ...plan, mealSplit: split }
  const parts: CounterpartLine[] = [
    ...(split.deductibleCents > 0 ? [{ ...base, debitCents: split.deductibleCents }] : []),
    { accountCode: NON_DEDUCTIBLE_MEALS_ACCOUNT.root, debitCents: split.nonDeductibleCents, creditCents: 0, role: 'non-deductible' },
  ]
  return { ...plan, lines: plan.lines.flatMap((l) => (l === base ? parts : [l])), mealSplit: split }
}

/** The counterpart lines of the entry, with the split of a meal of the exploitant when asked. */
export function buildPostingLines(input: PostingInput): PostingPlan {
  const plan = buildPlainPostingLines(input)
  const kind = input.kind ?? input.category.kind
  return input.exploitantMeal && kind === 'expense' && input.side === 'debit' ? withMealSplit(plan, input.amountCents, input.exploitantMeal.year) : plan
}


/**
 * Self-assessed VAT due on a service of a supplier established outside
 * France (PCG art. 1214-44, lib/invoices/self-assessed-accounts.ts): 4452,
 * the account of an intra-Community service. A bank line does not tell
 * whether the supplier is established in another member state or outside
 * the Union (44572): the suppliers simple mode knows bill French
 * businesses from Ireland for most of them. The user moves the VAT of a
 * supplier established outside the Union to 44572 in the entry.
 */
export const VAT_SELF_ASSESSED = SELF_ASSESSED_DUE_ACCOUNTS.intraCommunity.code

const DETECTED_NONE_NOTE = 'Opération exonérée (CGI art. 261 C, 1°)\u00a0: aucune TVA lue sur la facture'
/**
 * Note of a self-assessed service, with the text in force on the day of
 * the payment (lib/invoices/vat-citations.ts). The entry is dated on the
 * bank payment, while this VAT is due when the service is performed, or on
 * an advance payment (CGI art. 269, 2, b bis,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044983827;
 * CIBS art. L214-7 from 2027-01-01,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525645): a
 * payment in advance or on the spot (a card subscription) is on the right
 * day, a service paid after it was performed in an earlier period is not.
 * Kledg does not know the day of the service: the note says so, for the
 * accountant who validates the entry.
 */
function selfAssessedNote(day: string | undefined, serviceDay?: string | null, vatDueDay?: string | null): string {
  // Without a day (a preview): the text in force today
  const on = day ?? new Date().toISOString().slice(0, 10)
  const opening = `TVA autoliquidée\u00a0: fournisseur établi hors de France (${vatCitation('servicePlace', on)} et ${vatCitation('customerLiable', on).replace(/^(CGI|CIBS) art\. /, '')})`
  if (serviceDay) {
    // The text in force on the day the VAT was due
    const due = vatCitation('reverseChargedServiceDue', vatDueDay ?? serviceDay)
    if (vatDueDay) return `${opening}. Prestation réalisée le ${formatIsoDateFr(serviceDay)}\u00a0: sa TVA, exigible à cette date (${due}), est comptabilisée ce jour-là dans une écriture à part et se déclare sur cette période`
    if (serviceDay.slice(0, 7) < on.slice(0, 7)) {
      return `${opening}. Prestation réalisée le ${formatIsoDateFr(serviceDay)}\u00a0: sa TVA était exigible à cette date (${due}), mais aucune écriture ne peut plus être passée ce jour-là (exercice absent ou clôturé, période verrouillée). Elle est datée du paiement\u00a0: régularisez-la sur la déclaration de TVA`
    }
    return `${opening}. Prestation réalisée le ${formatIsoDateFr(serviceDay)}\u00a0: sa TVA est exigible sur la période du paiement (${vatCitation('reverseChargedServiceDue', on)})`
  }
  return `TVA autoliquidée\u00a0: fournisseur établi hors de France (${vatCitation('servicePlace', on)} et ${vatCitation('customerLiable', on).replace(/^(CGI|CIBS) art\. /, '')}). Datée du paiement\u00a0: si la prestation a été réalisée sur une période antérieure, sa TVA était exigible à cette date (${vatCitation('reverseChargedServiceDue', on)}) et se déclare sur cette période`
}

const coefficientNote = (ratio: number) => `Coefficient de déduction provisoire\u00a0: ${wholePercentOf(ratio)} % de la TVA récupérable (CGI ann. II art. 206)`

/**
 * A service of a supplier established outside France: the amount paid is
 * the price without VAT; the VAT at the category's rate on it is due on 4452
 * and deducted on 44566 (the share of a coefficient de déduction, the rest
 * in the charge), as the rules library books it (selfAssessedLine). The
 * lines still sum to the amount paid.
 */
function selfAssessedPlan(input: PostingInput, line: (accountCode: string, cents: number, role: CounterpartLine['role']) => CounterpartLine): PostingPlan {
  const { posting, side, amountCents } = input
  const vatCents = vatOnBaseCents(amountCents, posting.vatRateBp > 0 ? posting.vatRateBp : selfAssessedRateBp(input.day))
  // Due in full, deducted at the coefficient, the rest in the charge (lib/vat-deduction/share.ts)
  const split = selfAssessedSplit(vatCents, input.recoveryRatio, input.day ?? new Date().toISOString().slice(0, 10))
  const recoverable = split.deductibleCents
  const separate = !!input.vatDueDay && !!input.serviceDay
  const note = selfAssessedNote(input.day, input.serviceDay, separate ? input.vatDueDay : null)
  const vatNote = input.recoveryRatio !== null ? `${note}. ${coefficientNote(input.recoveryRatio)}` : note
  const due: CounterpartLine =
    side === 'debit'
      ? { accountCode: VAT_SELF_ASSESSED, debitCents: 0, creditCents: split.dueCents, role: 'vat' }
      : { accountCode: VAT_SELF_ASSESSED, debitCents: split.dueCents, creditCents: 0, role: 'vat' }
  const vatAccount = deductibleVatAccountOf(posting.account)
  if (separate) {
    // The bank entry keeps the price; the VAT due, its deductible part and the part left in the charge go to the entry of the service day
    return {
      lines: [line(posting.account, amountCents, 'base')],
      vatDueLines: [...(vatCents - recoverable > 0 ? [line(posting.account, vatCents - recoverable, 'base')] : []), ...(recoverable > 0 ? [line(vatAccount, recoverable, 'vat')] : []), due],
      vatCents,
      vatBookedCents: vatCents,
      vatNote,
    }
  }
  return {
    lines: [line(posting.account, amountCents + vatCents - recoverable, 'base'), ...(recoverable > 0 ? [line(vatAccount, recoverable, 'vat')] : []), due],
    vatCents,
    vatBookedCents: vatCents,
    vatNote,
  }
}

/** The normal VAT rate of mainland France on `day`, basis points; null on a day no rule is held for. */
function normalRateBp(day: string): number | null {
  const d = date(day)
  // LAW-IN-KLEDG: the normal rate of mainland France, CIBS art. L213-151 from 2027, CGI art. 278 until 2026.
  const rate = textInForce(CibsL213151, d) ? CibsL213151.niveauxTaux({ dateAppreciationIn: d, territoireIn: CibsL213151.Territoire.Metropole(UNIT) }).normal : textInForce(Cgi278, d) ? Cgi278.taux({ dateAppreciationIn: d }).taux : null
  return rate === null ? null : Number((rate.num * BigInt(10000)) / rate.den)
}

/**
 * Normal rate self-assessed when the category has none (CGI art. 278, CIBS
 * from 2027) in mainland France on the day of the payment (today for a
 * preview).
 */
function selfAssessedRateBp(day: string | undefined): number {
  const on = day ?? new Date().toISOString().slice(0, 10)
  const bp = normalRateBp(on)
  if (bp === null) throw new RangeError(`No VAT rates on ${on}`)
  return bp
}

/**
 * The rental, leasing or upkeep of a passenger car (the categories of rule
 * passenger-vehicle): a service for a vehicle of art. 206, IV, 2, 6°,
 * excluded under 10° (@kledg/law Cgian2_206.admissionNulle). A day the law holds
 * no wording for: no VAT recovered, with a notice.
 */
function passengerVehicleExclusion(day: string | undefined): { excluded: boolean; note: string } {
  const on = day ?? new Date().toISOString().slice(0, 10)
  const d = date(on)
  if (!textInForce(Cgian2206, d)) return { excluded: true, note: RECOVERY_LABELS['unknown-rule'] }
  const exclusionCase = Number(
    Cgian2206.admissionNulle({ dateAppreciationIn: d, depenseIn: Cgian2206.Depense.VehiculeTransportDePersonnes(Cgian2206.ExceptionVehicule.AucuneException(UNIT)), serviceAfferentIn: true }).cas,
  )
  return { excluded: exclusionCase > 0, note: `Véhicule de tourisme\u00a0: TVA non récupérable (CGI ann. II art. 206, IV, 2, ${exclusionCase}°)` }
}

/** The counterpart lines of the entry, summing to the amount on the side opposite to the bank line. */
function buildPlainPostingLines(input: PostingInput): PostingPlan {
  const { category, posting, side, amountCents } = input
  const kind = input.kind ?? category.kind
  const line = (accountCode: string, cents: number, role: CounterpartLine['role']): CounterpartLine =>
    side === 'debit' ? { accountCode, debitCents: cents, creditCents: 0, role } : { accountCode, debitCents: 0, creditCents: cents, role }
  const single = (vatNote: string): PostingPlan => ({ lines: [line(posting.account, amountCents, 'base')], vatCents: 0, vatBookedCents: 0, vatNote })

  if (posting.vatRule === 'none' || kind === 'other') return single(RECOVERY_LABELS['no-vat'])
  if (posting.vatRule === 'self-assessed') return selfAssessedPlan(input, line)

  // Detected: only the VAT the bank read (an exempt operation taxed on option); otherwise the category's rate
  const vatCents =
    posting.vatRule === 'detected'
      ? (plausibleBankVat(amountCents, input.bankVatCents, input.day) ?? 0)
      : posting.vatRateBp <= 0
        ? 0
        : (plausibleBankVat(amountCents, input.bankVatCents, input.day) ?? vatIncludedCents(amountCents, posting.vatRateBp))
  if (vatCents <= 0) return single(posting.vatRule === 'detected' ? (category.detectedNoneNote ?? DETECTED_NONE_NOTE) : RECOVERY_LABELS['no-vat'])

  if (kind === 'income') {
    if (input.franchise) return { ...single('Franchise en base de TVA : pas de TVA collectée (CGI art. 293 B)'), vatCents }
    return {
      lines: [line(posting.account, amountCents - vatCents, 'base'), line(VAT_COLLECTED, vatCents, 'vat')],
      vatCents,
      vatBookedCents: vatCents,
      vatNote: 'TVA collectée',
    }
  }

  let recoverable: number
  let vatNote: string
  const vehicle = posting.vatRule === 'passenger-vehicle' ? passengerVehicleExclusion(input.day) : null
  if (vehicle?.excluded) {
    recoverable = 0
    vatNote = vehicle.note
  } else {
    // The receipt is taken as an invoice to the company: the accountant checks it when validating.
    const rule = posting.vatRule === 'detected' || posting.vatRule === 'passenger-vehicle' ? 'standard' : posting.vatRule
    const recovery = recoverableVatByRule(rule, { receiptKind: 'INVOICE', amountInclTaxCents: amountCents, vatCents, vatExempt: false })
    recoverable = recovery.recoverableVatCents
    vatNote = RECOVERY_LABELS[recovery.reason]
  }
  if (input.recoveryRatio !== null && recoverable > 0) {
    recoverable = deductibleVatCents(recoverable, input.recoveryRatio, input.day ?? new Date().toISOString().slice(0, 10))
    vatNote = coefficientNote(input.recoveryRatio)
  }
  if (recoverable <= 0) return { ...single(vatNote), vatCents }
  const vatAccount = deductibleVatAccountOf(posting.account)
  return {
    lines: [line(posting.account, amountCents - recoverable, 'base'), line(vatAccount, recoverable, 'vat')],
    vatCents,
    vatBookedCents: recoverable,
    vatNote,
  }
}
