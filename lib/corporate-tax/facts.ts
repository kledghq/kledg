/**
 * What the user says of the exercice that the books cannot tell, for the
 * rules of the impôt sur les sociétés Kledg applies through @kledg/law
 * (CorporateTaxReturn.facts, CorporateTaxFactsSchema):
 *
 * - researchSize: the size of the company in the sense of annex I of
 *   regulation (EU) No 651/2014 (`researchTaxCredit` size: innovation
 *   credit of CGI art. 244 quater B, II, k, for small and medium companies
 *   only). Kledg does not hold the size of the partner and linked
 *   enterprises the regulation adds up, so the user answers;
 * - activityOperation: an activity added, given up or transferred during
 *   the exercice, or none (`activityChange`, CGI art. 221, 5, b);
 * - foreignExpenses: the interest, royalties and service fees paid to
 *   payees established abroad under a privileged tax regime or in a
 *   non-cooperative State, and payments to accounts there
 *   (`foreignExpenseDeductibility`, CGI art. 238 A; `returnStatements`, the
 *   relevé of art. 54 quater);
 * - exceptionalEstimate: the estimate of the contribution exceptionnelle of
 *   large companies on which the advance payment was made
 *   (`exceptionalContributionPayment`, loi n° 2025-127, art. 48, VIII).
 *
 * Every field is optional: absent, Kledg says what it lacks. Pure,
 * client-safe.
 */

import { z } from 'zod'
import * as Cgi_238_a from '@kledg/law/Cgi_238_a'
import { money, UNIT } from '@kledg/law/valeurs'
import { MAX_AMOUNT_CENTS } from '@/lib/utils/money'

/** Size of the company in the sense of regulation (EU) No 651/2014, annex I, for the research and innovation credit (CGI art. 244 quater B). */
export type ResearchCompanySize = 'small' | 'medium' | 'other'

/** Nature of an expense paid abroad (CGI art. 238 A, first paragraph; the payment on an account, third paragraph). */
export type ForeignExpenseKind = 'interest' | 'royalties' | 'services' | 'accountPayment' | 'other'

/** An expense paid to a payee established abroad, as CGI art. 238 A and 54 quater read it. */
export interface ForeignExpense {
  kind: ForeignExpenseKind
  amountCents: number
  /** The payee (or the financial body) is in a non-cooperative State or territory (CGI art. 238-0 A). */
  nonCooperativeState: boolean
  /** The payee is not taxable there. */
  notTaxable: boolean
  /** Profit or income tax the payee bears there, and what it would have paid in France. Default 0. */
  taxPaidCents?: number
  frenchTaxCents?: number
  /** Interest on a loan concluded before 2010-03-01, or assimilated. Default false. */
  loanBeforeMarch2010?: boolean
  /** The payer proves the operations are real and not abnormal or excessive. */
  realOperationsProven: boolean
  /** The payer shows the operations' main object and effect are not to locate the expense in the non-cooperative State. */
  mainPurposeProven: boolean
}

export const RESEARCH_SIZES = ['small', 'medium', 'other'] as const satisfies readonly ResearchCompanySize[]
export const ACTIVITY_OPERATIONS = ['none', 'added', 'given-up'] as const
export type ActivityOperation = (typeof ACTIVITY_OPERATIONS)[number]
export const FOREIGN_EXPENSE_KINDS = ['interest', 'royalties', 'services', 'accountPayment', 'other'] as const satisfies readonly ForeignExpenseKind[]

const cents = (what: string) =>
  z
    .number({ error: `${what} invalide` })
    .int(`${what} en centimes entiers`)
    .min(0, `${what} ne peut pas être négatif`)
    .max(MAX_AMOUNT_CENTS, `${what} trop élevé`)

export const ForeignExpenseFactSchema = z.object({
  label: z.string({ error: 'Libellé requis' }).trim().min(1, 'Libellé requis').max(200, '200 caractères au maximum'),
  kind: z.enum(FOREIGN_EXPENSE_KINDS, { error: 'Nature inconnue' }),
  amountCents: cents('Le montant'),
  /** The payee, or the financial body of the account, is in a non-cooperative State or territory (CGI art. 238-0 A). */
  nonCooperativeState: z.boolean().optional(),
  /** The payee is not taxable where it is established. */
  notTaxable: z.boolean().optional(),
  /** Profit tax the payee bears there, and the tax it would have paid in France on the same income. */
  taxPaidCents: cents('L’impôt payé').optional(),
  frenchTaxCents: cents('L’impôt français').optional(),
  loanBeforeMarch2010: z.boolean().optional(),
  /** The company holds the proof that the operations are real and not abnormal or excessive. */
  realOperationsProven: z.boolean().optional(),
  /** The company shows the main object and effect are not to locate the expense in the non-cooperative State. */
  mainPurposeProven: z.boolean().optional(),
})
export type ForeignExpenseFact = z.infer<typeof ForeignExpenseFactSchema>

export const CorporateTaxFactsSchema = z.object({
  researchSize: z.enum(RESEARCH_SIZES, { error: 'Taille inconnue' }).optional(),
  activityOperation: z.enum(ACTIVITY_OPERATIONS, { error: 'Réponse inconnue' }).optional(),
  foreignExpenses: z.array(ForeignExpenseFactSchema).max(50, 'Au plus 50 dépenses').optional(),
  exceptionalEstimate: z
    .object({
      estimatedCents: cents('L’estimation'),
      /** The estimate comes from the compte de résultat prévisionnel revised within four months of the second half-year (C. com. art. L. 232-2). */
      fromForecastAccounts: z.boolean().optional(),
    })
    .optional(),
})
export type CorporateTaxFacts = z.infer<typeof CorporateTaxFactsSchema>

/** The stored facts, or none when the JSON is not valid (an older shape): never a guess. */
export function parseCorporateTaxFacts(value: unknown): CorporateTaxFacts {
  const parsed = CorporateTaxFactsSchema.safeParse(value ?? {})
  return parsed.success ? parsed.data : {}
}

/** A foreign expense typed, as CGI art. 238 A and 54 quater take it: an unanswered proof is not held. */
export function toLawForeignExpense(e: ForeignExpenseFact): ForeignExpense {
  return {
    kind: e.kind,
    amountCents: e.amountCents,
    nonCooperativeState: e.nonCooperativeState ?? false,
    notTaxable: e.notTaxable ?? false,
    ...(e.taxPaidCents !== undefined ? { taxPaidCents: e.taxPaidCents } : {}),
    ...(e.frenchTaxCents !== undefined ? { frenchTaxCents: e.frenchTaxCents } : {}),
    ...(e.loanBeforeMarch2010 !== undefined ? { loanBeforeMarch2010: e.loanBeforeMarch2010 } : {}),
    realOperationsProven: e.realOperationsProven ?? false,
    mainPurposeProven: e.mainPurposeProven ?? false,
  }
}

const NATURES: Record<ForeignExpenseKind, () => Cgi_238_a.NatureDepense> = {
  interest: () => Cgi_238_a.NatureDepense.InteretsEtProduitsDeCreances(UNIT),
  royalties: () => Cgi_238_a.NatureDepense.Redevances(UNIT),
  services: () => Cgi_238_a.NatureDepense.RemunerationsDeServices(UNIT),
  accountPayment: () => Cgi_238_a.NatureDepense.VersementSurUnCompte(UNIT),
  other: () => Cgi_238_a.NatureDepense.AutreDepense(UNIT),
}

const positiveMoney = (cts: number, name: string) => {
  if (cts < 0) throw new RangeError(`${name} must not be negative, got ${cts}`)
  return money(cts, name)
}

/** A foreign expense as the Catala of CGI art. 238 A reads it (Cgi_238_a.Depense, also the input of Cgi_54_quater.relevesAFournir). */
export function depenseOf(e: ForeignExpense): Cgi_238_a.Depense {
  return {
    nature: NATURES[e.kind](),
    montant: positiveMoney(e.amountCents, 'amountCents'),
    etatNonCooperatif: e.nonCooperativeState,
    nonImposable: e.notTaxable,
    impotAcquitte: positiveMoney(e.taxPaidCents ?? 0, 'taxPaidCents'),
    impotEnFrance: positiveMoney(e.frenchTaxCents ?? 0, 'frenchTaxCents'),
    empruntAnterieurAu1erMars2010: e.loanBeforeMarch2010 ?? false,
    preuveOperationsReelles: e.realOperationsProven,
    preuveObjetPrincipal: e.mainPurposeProven,
  }
}
