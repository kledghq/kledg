/**
 * What the company tells Kledg for the reform and Kledg cannot read from the
 * books (Company.eInvoicingSettings): its average headcount (the category of
 * loi 2008-776 art. 51 counts persons), the category when the user decides
 * it (a group, a figure Kledg does not hold), membership of an assujetti
 * unique, and the plateforme agréée it chose. Pure and client-safe.
 */

import { z } from 'zod'
import { E_INVOICING_CATEGORIES, type EInvoicingCategory } from './law-missing'

export const EInvoicingSettingsSchema = z.object({
  /** Average headcount of the reference fiscal year; null: not given. */
  headcount: z.number({ error: 'Effectif invalide' }).int('L’effectif est un nombre entier').min(0, 'L’effectif ne peut pas être négatif').max(10_000_000).nullable().default(null),
  /** Category chosen by the user, over the one Kledg proposes; null: Kledg's. */
  category: z.enum(E_INVOICING_CATEGORIES, { error: 'Catégorie inconnue' }).nullable().default(null),
  /** Member of an assujetti unique (CGI art. 256 C): issues from the first date. */
  singleTaxableMember: z.boolean().default(false),
  /** The plateforme agréée the company chose (its name, for the record); null: none yet. */
  platformName: z.string().trim().max(120, '120 caractères au plus').nullable().default(null),
})
export type EInvoicingSettings = z.infer<typeof EInvoicingSettingsSchema>

export const DEFAULT_SETTINGS: EInvoicingSettings = { headcount: null, category: null, singleTaxableMember: false, platformName: null }

/** The stored JSON read back; anything unreadable gives the defaults. */
export function parseEInvoicingSettings(value: unknown): EInvoicingSettings {
  const parsed = EInvoicingSettingsSchema.safeParse(value ?? {})
  return parsed.success ? { ...parsed.data, platformName: parsed.data.platformName || null } : DEFAULT_SETTINGS
}

export const CATEGORY_LABELS: Record<EInvoicingCategory, string> = {
  micro: 'Microentreprise',
  pme: 'Petite ou moyenne entreprise (PME)',
  eti: 'Entreprise de taille intermédiaire (ETI)',
  ge: 'Grande entreprise',
}
