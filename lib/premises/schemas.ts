/**
 * Inputs of the premises and of the DECLOYER (lib/premises): a premises the
 * company occupies, the year of filing of the page and of the worksheet.
 */

import { z } from 'zod'
import { calendarDay, centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { OCCUPANCIES } from './law-missing'
import { PROPERTY_RIGHTS, RENTAL_INCOME_EXEMPTIONS, ROLL_NOTICE_TAXES } from './real-estate-kinds'

export { IDF_CATEGORIES, PROPERTY_RIGHTS, RENTAL_INCOME_EXEMPTIONS, ROLL_NOTICE_TAXES, type RollNoticeTax } from './real-estate-kinds'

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

const squareMeters = z.number({ error: 'Surface invalide' }).int('Surface en mètres carrés entiers').min(0, 'Surface invalide').max(1_000_000, 'Surface invalide')

/** An avis d'imposition by roll received for the premises: the year, the tax, the amount, the date of mise en recouvrement printed on it, the day it was paid. */
export const RollNoticeSchema = z.object({
  year,
  tax: z.enum(ROLL_NOTICE_TAXES, { error: 'Impôt de l’avis invalide' }),
  amountCents: centsField({ min: 0 }),
  assessedOn: calendarDay('Date de mise en recouvrement invalide'),
  paidOn: optionalCalendarDay('Date de paiement invalide').transform((v) => v ?? null),
})
export type RollNotice = z.infer<typeof RollNoticeSchema>

/** A construction, enlargement, demolition or change of use of the premises (CGI art. 1406): its final completion and the day the declaration (H1, H2, IL, 6660-REV) was filed. */
export const PropertyChangeSchema = z.object({
  label: z.string({ error: 'Décrivez les travaux ou le changement' }).trim().min(1, 'Décrivez les travaux ou le changement').max(200, '200 caractères au maximum'),
  completedOn: calendarDay('Date d’achèvement invalide'),
  filedOn: optionalCalendarDay('Date de dépôt invalide').transform((v) => v ?? null),
  /** Omissions or inaccuracies the administration found in the declaration (CGI art. 1729 C). */
  omissions: z.number().int().min(0).max(100).optional(),
})
export type PropertyChange = z.infer<typeof PropertyChangeSchema>

/**
 * The premises in Île-de-France of the yearly tax on offices, shops,
 * storage and parking (CGI art. 231 ter): the tariff district of the
 * commune, whether it is eligible to both the DSU-CS and the FSRIF, the
 * reduced office tariff, and the surface of each category, m².
 */
export const IdfPremisesSchema = z.object({
  district: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)], { error: 'Circonscription invalide : 1, 2, 3 ou 4' }),
  dsuAndFsrif: z.boolean().optional(),
  reducedOfficeRate: z.boolean().optional(),
  offices: squareMeters.optional(),
  shops: squareMeters.optional(),
  storage: squareMeters.optional(),
  parking: squareMeters.optional(),
})
export type IdfPremises = z.infer<typeof IdfPremisesSchema>

/**
 * Owned premises the company lets to others, for the contribution sur les
 * revenus locatifs (CGI art. 234 nonies to 234 quindecies;
 * lib/corporate-tax/rental-income.ts): the day the building was completed,
 * whether the rent is subject to VAT, the income account the rent is booked
 * to (read from the books for each exercice) or the yearly rent when the
 * account holds other rents, and another ground of exemption of art. 234
 * nonies, II.
 */
export const LettingSchema = z.object({
  buildingCompletedOn: calendarDay('Date d’achèvement de l’immeuble invalide'),
  subjectToVat: z.boolean(),
  incomeAccountCode: z
    .string()
    .trim()
    .regex(/^7\d{2,9}$/, 'Compte de loyers invalide : un compte de produits (752...)')
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  annualRentCents: centsField({ min: 0 }).nullable().optional(),
  exemption: z.enum(RENTAL_INCOME_EXEMPTIONS, { error: 'Motif d’exonération invalide' }).nullable().optional(),
})
export type Letting = z.infer<typeof LettingSchema>

/**
 * What the real-estate taxes need of a premises (lib/premises/rules.ts,
 * realEstateYear): the right on owned premises (taxe foncière, CGI art.
 * 1400), its market value on 1 January and whether the company uses it for
 * its own business (3 % tax, CGI art. 990 D and 990 E), a dwelling and its
 * occupation (CGI art. 1418, 232), a furnished dwelling nobody has as main
 * residence (CGI art. 1407), the premises in Île-de-France (CGI art. 231
 * ter), the avis received and the works (CGI art. 1406).
 */
export const RealEstateSchema = z.object({
  right: z.enum(PROPERTY_RIGHTS, { error: 'Droit sur le local invalide' }).optional(),
  marketValueCents: centsField({ min: 0 }).nullable().optional(),
  ownBusinessUse: z.boolean().optional(),
  dwelling: z.boolean().optional(),
  furnishedNotMainResidence: z.boolean().optional(),
  occupancyChangedOn: optionalCalendarDay('Date du changement d’occupation invalide'),
  occupancyDeclaredOn: optionalCalendarDay('Date de la déclaration d’occupation invalide'),
  vacantSince: optionalCalendarDay('Date de début de vacance invalide'),
  vacancyTaxInstituted: z.boolean().optional(),
  vacancyInvoluntary: z.boolean().optional(),
  vacancyFirstTaxedYear: year.nullable().optional(),
  rentalValueCents: centsField({ min: 0 }).nullable().optional(),
  idf: IdfPremisesSchema.nullable().optional(),
  notices: z.array(RollNoticeSchema).max(30, '30 avis au maximum').optional(),
  changes: z.array(PropertyChangeSchema).max(30, '30 changements au maximum').optional(),
  /** The premises is let to others (contribution sur les revenus locatifs); null or absent: not let. */
  letting: LettingSchema.nullable().optional(),
})
export type RealEstate = z.infer<typeof RealEstateSchema>

/** The real-estate facts stored with a premises, null when none are valid. */
export function realEstateOf(json: unknown): RealEstate | null {
  const parsed = RealEstateSchema.safeParse(json)
  return parsed.success && Object.values(parsed.data).some((v) => v !== undefined && v !== null) ? parsed.data : null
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
    /** Real-estate taxes (owned premises, dwellings, Île-de-France, avis, works); null: none. */
    realEstate: RealEstateSchema.nullable().optional().transform((v) => (v && Object.values(v).some((x) => x !== undefined && x !== null) ? v : null)),
  })
  .refine((b) => !b.endOn || b.endOn >= b.startOn, { message: 'La date de sortie précède la date d’entrée', path: ['endOn'] })
export type PremisesBody = z.infer<typeof PremisesBodySchema>
