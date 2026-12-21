/**
 * Inputs of the dividends page (lib/dividends): a distribution with the
 * share of each associé, a payment, the draft of a 2777 payment, the
 * exports. The JSON of dividend_distributions.beneficiaries is read back
 * through parseBeneficiaries.
 */

import { z } from 'zod'
import { calendarDay, centsField, optionalText } from '@/lib/api/zod-fields'
import { BENEFICIARY_KINDS, type BeneficiaryKinds, type DividendBeneficiary } from './rules'

/** Associés of one distribution read at most (a SASU has one, a SAS a few dozen at most). */
export const MAX_BENEFICIARIES = 100

const id = (message: string) => z.string({ error: message }).trim().min(1, message).max(64, message)

export const BeneficiarySchema = z.object({
  id: z.string({ error: 'Identifiant de bénéficiaire invalide' }).regex(/^[A-Za-z0-9_-]{1,40}$/, 'Identifiant de bénéficiaire invalide'),
  shareholderId: z.string().trim().min(1).max(64).nullable().default(null),
  name: z.string({ error: 'Le nom du bénéficiaire est requis' }).trim().min(1, 'Le nom du bénéficiaire est requis').max(200, 'Nom trop long (200 caractères au plus)'),
  kind: z.enum(BENEFICIARY_KINDS, { error: 'Indiquez si le bénéficiaire est une personne physique ou morale' }),
  resident: z.boolean({ error: 'Indiquez si le bénéficiaire est domicilié en France' }),
  withholdingExempt: z.boolean().default(false),
  referenceIncomeCents: centsField({ min: 0, negative: 'Le revenu fiscal de référence ne peut pas être négatif' }).nullable().default(null),
  jointTaxation: z.boolean().default(false),
  exemptionRequestedOn: calendarDay('Date de la demande de dispense invalide : utilisez le format AAAA-MM-JJ').nullable().default(null),
  nonCooperativeState: z.boolean().default(false),
  rateOverrideBp: z.number().int('Taux en points de base entiers').min(0, 'Taux invalide').max(10_000, 'Taux invalide').nullable().default(null),
  /** Non-resident with a treaty rate: the company holds the forms 5000 and 5001 (lib/dividends/law-missing.ts, TREATY_FORMS). */
  treatyFormsHeld: z.boolean().default(false),
  grossCents: centsField({ min: 1, negative: 'Le dividende brut doit être positif' }),
})

export const DistributionBodySchema = z
  .object({
    fiscalYearId: id('L’exercice est requis'),
    decidedOn: calendarDay('Date de la décision invalide : utilisez le format AAAA-MM-JJ'),
    beneficiaries: z.array(BeneficiarySchema, { error: 'Indiquez les bénéficiaires' }).min(1, 'Indiquez au moins un bénéficiaire').max(MAX_BENEFICIARIES, `${MAX_BENEFICIARIES} bénéficiaires au plus`),
    note: optionalText(2_000),
  })
  .refine((body) => new Set(body.beneficiaries.map((b) => b.id)).size === body.beneficiaries.length, { message: 'Deux bénéficiaires ont le même identifiant', path: ['beneficiaries'] })
  // The exemption from the prélèvement forfaitaire is granted on the revenu fiscal de référence and the day of the request (CGI art. 242 quater)
  .refine((body) => body.beneficiaries.every((b) => !(b.kind === 'natural' && b.resident && b.withholdingExempt) || (b.referenceIncomeCents !== null && b.exemptionRequestedOn !== null)), {
    message: 'Dispense de prélèvement forfaitaire : indiquez le revenu fiscal de référence et la date de la demande',
    path: ['beneficiaries'],
  })
export type DistributionBody = z.infer<typeof DistributionBodySchema>

export const PaymentBodySchema = z.object({
  distributionId: id('La distribution est requise'),
  beneficiaryId: id('Le bénéficiaire est requis'),
  paidOn: calendarDay('Date du paiement invalide : utilisez le format AAAA-MM-JJ'),
  grossCents: centsField({ min: 1, negative: 'Le montant brut payé doit être positif' }),
})
export type PaymentBody = z.infer<typeof PaymentBodySchema>

const month = z.string({ error: 'Le mois est requis' }).regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois invalide : utilisez le format AAAA-MM')

export const Form2777EntryBodySchema = z.object({ month })
export type Form2777EntryBody = z.infer<typeof Form2777EntryBodySchema>

export const DividendsExportQuerySchema = z.discriminatedUnion(
  'document',
  [
    z.object({ document: z.literal('2777'), month }),
    z.object({
      document: z.literal('ifu'),
      year: z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide'),
      beneficiaryId: z.string().trim().min(1).max(64).optional(),
    }),
  ],
  { error: 'Document inconnu : 2777 ou ifu' },
)
export type DividendsExportQuery = z.infer<typeof DividendsExportQuerySchema>

/** The beneficiaries stored with a distribution; a malformed entry is left out (the database check keeps an array). */
export function parseBeneficiaries(json: unknown): DividendBeneficiary[] {
  if (!Array.isArray(json)) return []
  return json.flatMap((item) => {
    const parsed = BeneficiarySchema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

/** The beneficiaries of the distributions by `${distributionId}:${beneficiaryId}` (form2777Of needs their kind). */
export function beneficiariesByKey(distributions: ReadonlyArray<{ id: string; beneficiaries: unknown }>): BeneficiaryKinds {
  return new Map(distributions.flatMap((d) => parseBeneficiaries(d.beneficiaries).map((b) => [`${d.id}:${b.id}`, b] as const)))
}
