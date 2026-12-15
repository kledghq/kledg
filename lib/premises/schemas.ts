/**
 * Inputs of the premises and of the DECLOYER (lib/premises): a premises the
 * company occupies, the year of filing of the page and of the worksheet.
 */

import { z } from 'zod'
import { calendarDay, centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { OCCUPANCIES } from './law-missing'

const year = z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide')

export const PremisesQuerySchema = z.object({ year: year.optional() })
export type PremisesQuery = z.infer<typeof PremisesQuerySchema>

export const PremisesExportQuerySchema = z.object({ year })
export type PremisesExportQuery = z.infer<typeof PremisesExportQuerySchema>

const area = z.number({ error: 'Surface invalide' }).int('Surface en mètres carrés entiers').min(0, 'Surface invalide').max(1_000_000, 'Surface invalide').optional()

/**
 * The area of a premises by use, m² (1447-C-SD and 1447-M-SD, cadre C lines
 * 8 to 15): professional, industrial, commercial and dwelling areas, whose
 * sum is the total area (line 7), and the use of the professional area:
 * shop, warehouse, offices, other, whose sum is the professional area.
 */
export const AreaByUseSchema = z.object({
  professional: area,
  industrial: area,
  commercial: area,
  dwelling: area,
  shop: area,
  warehouse: area,
  offices: area,
  other: area,
})
export type AreaByUse = z.infer<typeof AreaByUseSchema>

/** The area by use stored with a premises, null when it is not a valid one. */
export function areaByUseOf(json: unknown): AreaByUse | null {
  const parsed = AreaByUseSchema.safeParse(json)
  return parsed.success && Object.values(parsed.data).some((v) => v !== undefined) ? parsed.data : null
}

const text = (max: number, message: string) => z.string({ error: message }).trim().min(1, message).max(max, `${max} caractères au maximum`)

export const PremisesBodySchema = z
  .object({
    label: text(120, 'Donnez un nom au local (Bureau de Paris...)'),
    street: text(300, 'L’adresse du local est requise'),
    postalCode: z.string({ error: 'Code postal invalide' }).trim().regex(/^\d{5}$/, 'Code postal invalide : cinq chiffres'),
    city: text(120, 'La commune est requise'),
    occupancy: z.enum(OCCUPANCIES, { error: 'Indiquez comment la société occupe le local' }),
    lessorName: optionalText(200),
    localId: z
      .string()
      .trim()
      .regex(/^[0-9A-Za-z]{10}$/, 'Identifiant du local invalide : dix caractères (numéro invariant)')
      .nullable()
      .optional()
      .transform((v) => (v ? v.toUpperCase() : null)),
    surfaceM2: z.number({ error: 'Surface invalide' }).int('Surface en mètres carrés entiers').min(1, 'Surface invalide').max(1_000_000, 'Surface invalide').nullable().optional().transform((v) => v ?? null),
    /** Cadre C of the 1447 (lines 8 to 15): the area by use; null: not given. */
    areaByUse: AreaByUseSchema.nullable().optional().transform((v) => (v && Object.values(v).some((x) => x !== undefined) ? v : null)),
    startOn: calendarDay('Date d’entrée invalide : utilisez le format AAAA-MM-JJ'),
    endOn: optionalCalendarDay('Date de sortie invalide').transform((v) => v ?? null),
    annualRentCents: centsField({ min: 0 }).nullable().optional(),
    rentAccountCode: z
      .string()
      .trim()
      .regex(/^6\d{2,9}$/, 'Compte de loyer invalide : un compte de charges (6132...)')
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
    note: optionalText(1_000),
  })
  .refine((b) => !b.endOn || b.endOn >= b.startOn, { message: 'La date de sortie précède la date d’entrée', path: ['endOn'] })
export type PremisesBody = z.infer<typeof PremisesBodySchema>
