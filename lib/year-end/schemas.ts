/**
 * Query and body schemas of the year-end routes (provisions, impairments,
 * investment grants, foreign currencies and their year-end entries): the fiscal year of the
 * closing, checked against the company by the services.
 */

import { z } from 'zod'

/** ?fiscalYearId= */
export const FiscalYearQuerySchema = z.object({ fiscalYearId: z.string({ error: "L'exercice est requis" }).min(1, "L'exercice est requis").max(64) })

/** { companyId, fiscalYearId } */
export const PrepareYearEndBodySchema = z.object({
  companyId: z.string(),
  fiscalYearId: z.string({ error: "L'exercice est requis" }).min(1, "L'exercice est requis").max(64),
  /** Closing rate per foreign currency (ISO 4217 code): euros for one unit, "0.925" or "0,925" (PCG art. 420-5, 420-7). */
  closingRates: z
    .record(
      z.string().regex(/^[A-Za-z]{3}$/, 'Code de devise invalide (trois lettres, par exemple USD)'),
      z.string().trim().regex(/^\d{1,9}(?:[.,]\d{1,10})?$/, "Cours de clôture invalide\u00a0: indiquez le nombre d'euros pour une unité de la devise, par exemple 0,925"),
    )
    .optional(),
})
