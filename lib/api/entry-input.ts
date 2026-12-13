/**
 * Request bodies of the entry routes. Amounts stay as sent (numbers or
 * decimal strings): the entry services convert them to exact cents and
 * refuse a third decimal; dates are checked by the services too
 * (lib/accounting/entry-date.ts), with French messages.
 */

import { z } from 'zod'
import type { EntryLineInput } from '@/lib/accounting/services'
import { EntryLineAnalyticsSchema } from '@/lib/analytics/set-entry-analytics.service'

const optionalText = z.string({ error: 'Texte attendu' }).nullish()
const amount = z.union([z.number(), z.string()], { error: 'Montant attendu (nombre ou texte décimal)' }).nullish()

const present = (value: unknown) => value !== undefined && value !== null && value !== ''

export const EntryLineBody = z
  .object({
    accountId: z.string({ error: 'Chaque ligne doit indiquer son compte' }),
    debit: amount,
    credit: amount,
    description: optionalText,
    auxiliaryAccountNumber: optionalText,
    auxiliaryAccountLabel: optionalText,
    /**
     * Operation in a foreign currency: the amount in that currency and its ISO 4217 code (FEC Montantdevise and
     * Idevise, LPF art. A47 A-1), both or none. Debit and credit stay in euros. Receivables, debts and cash
     * carrying them are converted at the closing rate (PCG art. 420-5, 420-7, lib/year-end/foreign-currency.ts).
     */
    currencyAmount: amount,
    currencyCode: z
      .string({ error: 'Texte attendu' })
      .trim()
      .regex(/^(?:[A-Za-z]{3})?$/, 'Devise invalide\u00a0: le code à trois lettres de la devise, par exemple USD')
      .nullish(),
    /** Class 6 and 7 lines: per axis, a tag or a key ({ axisId } alone removes the tags of the axis). Needs entries:update. */
    analytics: EntryLineAnalyticsSchema.nullish(),
  })
  .refine((line) => present(line.currencyAmount) === present(line.currencyCode), {
    path: ['currencyCode'],
    message: 'Le montant en devise et sa devise vont ensemble\u00a0: indiquez les deux, ou aucun',
  })

const EntryLinesBody = z.array(EntryLineBody, { error: 'Les lignes doivent être une liste' })

const status = z.enum(['draft', 'validated'], { error: 'Le statut doit être "draft" ou "validated"' })

export const CreateEntryBody = z.object({
  journalId: z.string({ error: 'Le journal est requis' }),
  date: z.string({ error: "La date de l'écriture est requise" }),
  description: optionalText,
  reference: optionalText,
  pieceDate: optionalText,
  status: status.nullish(),
  fiscalYearId: optionalText,
  lines: EntryLinesBody.nullish(),
})

export const UpdateEntryBody = z.object({
  journalId: optionalText,
  date: optionalText,
  description: optionalText,
  reference: optionalText,
  pieceDate: optionalText,
  status: status.optional(),
  lines: EntryLinesBody.nullish(),
})

/** Lines in the shape of the entry services (absent optional fields become null). */
export function entryLines(lines: z.infer<typeof EntryLineBody>[] | null | undefined): EntryLineInput[] {
  return (lines ?? []).map((line) => ({
    accountId: line.accountId,
    debit: line.debit,
    credit: line.credit,
    description: line.description ?? null,
    auxiliaryAccountNumber: line.auxiliaryAccountNumber ?? null,
    auxiliaryAccountLabel: line.auxiliaryAccountLabel ?? null,
    ...(present(line.currencyAmount) && present(line.currencyCode) && { currencyAmount: line.currencyAmount, currencyCode: (line.currencyCode as string).toUpperCase() }),
    ...(line.analytics?.length && { analytics: line.analytics }),
  }))
}

/** Ids of the entries a bulk action applies to; ids that are not strings are reported one by one. */
export const EntryIdsBody = z.object({
  entryIds: z.array(z.unknown(), { error: 'entryIds doit être une liste' }).min(1, 'Sélectionnez au moins une écriture'),
})
