/**
 * Inputs of the relevé des frais généraux (lib/general-expenses): the
 * query of the page and of the PDF, the amounts the user enters for an
 * exercice. The JSON of general_expenses_statements.inputs is read back
 * through parseInputs: a value that does not parse counts as not entered.
 */

import { z } from 'zod'
import { centsField, optionalText } from '@/lib/api/zod-fields'
import { EMPTY_INPUTS, type GeneralExpensesInputs } from './rules'

const amount = centsField({ min: 0, negative: 'Le montant ne peut pas être négatif' }).nullable()

export const GeneralExpensesQuerySchema = z.object({
  fiscalYearId: z.string({ error: 'L’exercice est requis' }).trim().min(1, 'L’exercice est requis').max(64, 'Exercice invalide'),
})
export type GeneralExpensesQuery = z.infer<typeof GeneralExpensesQuerySchema>

export const GeneralExpensesInputsSchema = z.object({
  vehiclesAndPropertyCents: amount.default(null),
  travelCents: amount.default(null),
  giftsCents: amount.default(null),
  receptionCents: amount.default(null),
  note: optionalText(2_000).transform((value) => value ?? null),
})

export const GeneralExpensesBodySchema = GeneralExpensesInputsSchema.extend({ fiscalYearId: GeneralExpensesQuerySchema.shape.fiscalYearId })
export type GeneralExpensesBody = z.infer<typeof GeneralExpensesBodySchema>

export function parseInputs(json: unknown): GeneralExpensesInputs {
  const parsed = GeneralExpensesInputsSchema.safeParse(json ?? {})
  return parsed.success ? parsed.data : EMPTY_INPUTS
}
