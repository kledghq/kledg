/**
 * Inputs of the obligation of vigilance (lib/vigilance): what the user says
 * of a supplier, and the fields of a document handed over (its file comes
 * as a multipart upload, or base64 from an assistant).
 */

import { z } from 'zod'
import { calendarDay, optionalText } from '@/lib/api/zod-fields'
import { VIGILANCE_DOCUMENT_KINDS } from './law-missing'

export const SupplierVigilanceBodySchema = z.object({
  notConcerned: z.boolean({ error: 'Indiquez si le fournisseur est concerné' }).optional(),
  registrationNotRequired: z.boolean({ error: 'Indiquez si le fournisseur doit être immatriculé' }).optional(),
  note: optionalText(500),
})
export type SupplierVigilanceBody = z.infer<typeof SupplierVigilanceBodySchema>

export const VigilanceDocumentFieldsSchema = z.object({
  tiersId: z.string({ error: 'Le fournisseur est requis' }).trim().min(1, 'Le fournisseur est requis').max(64, 'Fournisseur invalide'),
  kind: z.enum(VIGILANCE_DOCUMENT_KINDS, { error: 'Indiquez le document : attestation URSSAF ou preuve d’immatriculation' }),
  issuedOn: calendarDay('Date du document invalide : utilisez le format AAAA-MM-JJ'),
  note: optionalText(500),
})
export type VigilanceDocumentFields = z.infer<typeof VigilanceDocumentFieldsSchema>
