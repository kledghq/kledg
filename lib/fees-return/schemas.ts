/**
 * Inputs of the declaration of fees (lib/fees-return): the year of the
 * page and of the exports, and what the user enters for a beneficiary.
 */

import { z } from 'zod'
import { optionalText } from '@/lib/api/zod-fields'

const year = z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide')

export const FeesReturnQuerySchema = z.object({ year: year.optional() })
export type FeesReturnQuery = z.infer<typeof FeesReturnQuerySchema>

export const FEES_RETURN_FORMATS = ['pdf', 'csv'] as const

export const FeesReturnExportQuerySchema = z.object({
  year,
  format: z.enum(FEES_RETURN_FORMATS, { error: 'Format inconnu : pdf ou csv' }).default('pdf'),
})
export type FeesReturnExportQuery = z.infer<typeof FeesReturnExportQuerySchema>

export const FeesBeneficiaryBodySchema = z.object({
  profession: optionalText(120),
  excluded: z.boolean({ error: 'Indiquez si le bénéficiaire est exclu de la déclaration' }).optional(),
  note: optionalText(500),
})
export type FeesBeneficiaryBody = z.infer<typeof FeesBeneficiaryBodySchema>
