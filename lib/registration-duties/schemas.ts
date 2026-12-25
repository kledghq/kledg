/**
 * The facts of a registration the books and the registers do not hold
 * (share_movements.registrationFacts, fixed_assets.registrationFacts,
 * company_changes.details.registrableAct): what @kledg/law asks of
 * Cgi_726.droitDeCession, Cgi_635.enregistrement, Cgi_639.declarationDeCession, Cgi_722_bis.tauxReduit, Cgi_719.droitDeMutation, Cgi_1595.taxeAdditionnelle and Cgi_638_a.declarationDOperation, Cgi_810.apport.
 * Client-safe: the forms and the MCP tools read the same lists.
 */

import { z } from 'zod'

/** The cases of CGI art. 726, II (and the 'taxable' default) of shareTransferDuty. */
export const SHARE_TRANSFER_CASES = ['taxable', 'repo', 'buyback-for-savings-plan-or-increase', 'safeguard-or-receivership', 'same-group', 'financial-transactions-tax'] as const
export type ShareTransferCaseFact = (typeof SHARE_TRANSFER_CASES)[number]

export const SHARE_TRANSFER_CASE_LABELS: Record<ShareTransferCaseFact, string> = {
  taxable: 'Cession taxable',
  repo: 'Pension de titres (CMF, art. L211-27)',
  'buyback-for-savings-plan-or-increase': 'Rachat par la société pour un plan d’épargne ou une augmentation de capital',
  'safeguard-or-receivership': 'Acquisition dans une procédure de sauvegarde ou de redressement judiciaire',
  'same-group': 'Cession entre sociétés d’un même groupe (CGI, art. 223 A ou 145)',
  'financial-transactions-tax': 'Soumise à la taxe sur les transactions financières (CGI, art. 235 ter ZD)',
}

export const ShareRegistrationFactsSchema = z
  .object({
    case: z.enum(SHARE_TRANSFER_CASES, { error: 'Cas de cession inconnu' }).default('taxable'),
    /** The company's assets are mainly French real estate (CGI art. 726, I, 2°): 5 % without allowance. */
    realEstateCompany: z.boolean().default(false),
  })
  .strict()
export type ShareRegistrationFacts = z.infer<typeof ShareRegistrationFactsSchema>

/** The zones of CGI art. 722 bis of businessPurchaseDuty. */
export const BUSINESS_ZONES = ['zfu', 'zrr', 'frr'] as const
export const BUSINESS_ZONE_LABELS: Record<(typeof BUSINESS_ZONES)[number], string> = {
  zfu: 'Zone franche urbaine (ZFU-TE)',
  zrr: 'Zone de revitalisation rurale (ZRR)',
  frr: 'France ruralités revitalisation (FRR)',
}

export const BusinessRegistrationFactsSchema = z
  .object({
    /** The business is in a commune of more than 5 000 inhabitants or a classified tourist resort (CGI art. 1584; else art. 1595 bis). */
    communeOver5000: z.boolean().default(true),
    zone: z.enum(BUSINESS_ZONES, { error: 'Zone inconnue' }).nullable().default(null),
    /** The buyer undertakes to keep the business five years (CGI art. 722 bis). */
    fiveYearUndertaking: z.boolean().default(false),
    /** The de minimis ceiling of the aids is respected (CGI art. 722 bis). */
    deMinimisRespected: z.boolean().default(false),
  })
  .strict()
export type BusinessRegistrationFacts = z.infer<typeof BusinessRegistrationFactsSchema>

/** The acts of corporateActRegistration a change recorded as « Autre modification des statuts » can be. */
export const REGISTRABLE_ACTS = ['transformation', 'capital-increase-in-kind', 'capital-increase-reserves'] as const
export type RegistrableAct = (typeof REGISTRABLE_ACTS)[number]
export const REGISTRABLE_ACT_LABELS: Record<RegistrableAct, string> = {
  transformation: 'Transformation de la société',
  'capital-increase-in-kind': 'Augmentation de capital par apport en nature',
  'capital-increase-reserves': 'Augmentation de capital par incorporation de réserves',
}

export const ARTICLE_809_OBJECTS = ['business', 'building-with-activity', 'building', 'other'] as const
export const ARTICLE_809_OBJECT_LABELS: Record<(typeof ARTICLE_809_OBJECTS)[number], string> = {
  business: 'Un fonds de commerce, une clientèle, un droit au bail',
  'building-with-activity': 'Un immeuble avec l’activité qui l’utilise',
  building: 'Un immeuble seul',
  other: 'Autre bien',
}

/** A contribution of CGI art. 809 (by a person not at IS) among the contributions in kind; null: none. */
export const Article809Schema = z
  .object({
    object: z.enum(ARTICLE_809_OBJECTS, { error: 'Nature de l’apport inconnue' }),
    threeYearHolding: z.boolean().default(false),
    vatBuilding: z.boolean().default(false),
  })
  .strict()
export type Article809 = z.infer<typeof Article809Schema>

/** Reads a stored JSON as the facts of a share transfer; null when absent or not readable. */
export function shareRegistrationFactsOf(raw: unknown): ShareRegistrationFacts | null {
  const r = ShareRegistrationFactsSchema.safeParse(raw)
  return raw != null && r.success ? r.data : null
}

export function businessRegistrationFactsOf(raw: unknown): BusinessRegistrationFacts | null {
  const r = BusinessRegistrationFactsSchema.safeParse(raw)
  return raw != null && r.success ? r.data : null
}
