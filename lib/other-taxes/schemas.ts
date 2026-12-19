/**
 * Inputs of the other taxes (lib/other-taxes, docs/taxes-diverses.md): the
 * facts the books do not hold, stored with the company
 * (companies.otherTaxFacts), and the year of the page.
 *
 * - crypto: for an exercice (its last day), the crypto-asset accounts or
 *   wallets opened, held, used or closed with providers established abroad
 *   (form 3916-bis, CGI art. 1649 bis C), the omissions found, the highest
 *   value reached and whether they were declared with the return;
 * - insurers: for a supplier established abroad whose premiums are booked
 *   on 616, the kind of contract (the rate of CGI art. 1001) and whether the
 *   insurer, its representative or an intermediary pays the tax instead of
 *   the company (CGI ann. III art. 385 to 388).
 */

import { z } from 'zod'
import { calendarDay, centsField } from '@/lib/api/zod-fields'
import { INSURANCE_CATEGORIES } from './kinds'

export { INSURANCE_CATEGORIES }

const year = z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide')

export const OtherTaxesQuerySchema = z.object({ year: year.optional() })
export type OtherTaxesQuery = z.infer<typeof OtherTaxesQuerySchema>


export const CryptoAccountsSchema = z.object({
  exerciceEnd: calendarDay('Date de clôture invalide'),
  foreignAccounts: z.number({ error: 'Nombre de comptes invalide' }).int('Nombre de comptes invalide').min(0, 'Nombre de comptes invalide').max(1_000, 'Nombre de comptes invalide'),
  omissions: z.number().int().min(0).max(1_000).optional(),
  highestValueCents: centsField({ min: 0 }).nullable().optional(),
  declared: z.boolean(),
})
export type CryptoAccounts = z.infer<typeof CryptoAccountsSchema>

export const ForeignInsurerSchema = z.object({
  tiersId: z.string().trim().min(1).max(64),
  category: z.enum(INSURANCE_CATEGORIES, { error: 'Nature du contrat invalide' }),
  /** The insurer, or its tax representative in France, pays the tax (CGI ann. III art. 385 to 387). */
  insurerPays: z.boolean(),
  /** An intermediary pays it for the period (CGI ann. III art. 388). */
  intermediaryPays: z.boolean().optional(),
})
export type ForeignInsurer = z.infer<typeof ForeignInsurerSchema>

export const OtherTaxFactsSchema = z.object({
  crypto: z.array(CryptoAccountsSchema).max(50, '50 exercices au maximum').optional(),
  insurers: z.array(ForeignInsurerSchema).max(100, '100 assureurs au maximum').optional(),
})
export type OtherTaxFacts = z.infer<typeof OtherTaxFactsSchema>

/** The body of PUT /api/companies/[id]/other-taxes: the facts sent replace those stored, a list left out is kept. */
export const OtherTaxFactsBodySchema = OtherTaxFactsSchema
export type OtherTaxFactsBody = z.infer<typeof OtherTaxFactsBodySchema>

/** The facts stored with a company, empty lists when none are valid. */
export function otherTaxFactsOf(json: unknown): { crypto: CryptoAccounts[]; insurers: ForeignInsurer[] } {
  const parsed = OtherTaxFactsSchema.safeParse(json)
  return { crypto: parsed.success ? (parsed.data.crypto ?? []) : [], insurers: parsed.success ? (parsed.data.insurers ?? []) : [] }
}
