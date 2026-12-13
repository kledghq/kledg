/**
 * Query and body schemas of the year-end routes (provisions, impairments,
 * investment grants, foreign currencies and their year-end entries): the fiscal year of the
 * closing, checked against the company by the services.
 */

import { z } from 'zod'

/** ?fiscalYearId= */
export const FiscalYearQuerySchema = z.object({ fiscalYearId: z.string({ error: "L'exercice est requis" }).min(1, "L'exercice est requis").max(64) })

const currencyCode = z.string({ error: 'La devise est requise' }).regex(/^[A-Za-z]{3}$/, 'Code de devise invalide (trois lettres, par exemple USD)')
const closingRate = z
  .string({ error: 'Le cours de clôture est requis' })
  .trim()
  .regex(/^\d{1,9}(?:[.,]\d{1,10})?$/, "Cours de clôture invalide\u00a0: indiquez le nombre d'euros pour une unité de la devise, par exemple 0,925")

/** { companyId, fiscalYearId } */
export const PrepareYearEndBodySchema = z.object({
  companyId: z.string(),
  fiscalYearId: z.string({ error: "L'exercice est requis" }).min(1, "L'exercice est requis").max(64),
  /**
   * Closing rate per foreign currency (ISO 4217 code): euros for one unit, "0.925" or "0,925" (PCG art. 420-5, 420-7).
   * Optional: the rates recorded for the fiscal year are read (PUT /api/year-end/closing-rates); a rate given here is recorded first.
   */
  closingRates: z.record(currencyCode, closingRate).optional(),
})

/** { companyId, fiscalYearId, currency, rate, globalPosition? }: the closing rate of one currency; rate null removes it. */
export const SetClosingRateBodySchema = z.object({
  companyId: z.string(),
  fiscalYearId: z.string({ error: "L'exercice est requis" }).min(1, "L'exercice est requis").max(64),
  currency: currencyCode,
  rate: closingRate.nullable(),
  /** PCG art. 420-6, 3°: limit the provision to the excess of the unrealised losses over the unrealised gains of the currency. */
  globalPosition: z.boolean({ error: 'Position globale de change\u00a0: oui ou non attendu' }).optional(),
})
