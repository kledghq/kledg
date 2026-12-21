/**
 * Inputs of the other taxes (lib/other-taxes, docs/taxes-diverses.md): the
 * facts the books do not hold, stored with the company
 * (companies.otherTaxFacts), and the year of the page.
 *
 * - crypto: for an exercice (its last day), the crypto-asset accounts or
 *   wallets opened, held, used or closed with providers established abroad
 *   (form 3916-bis, CGI art. 1649 bis C), the omissions found, the highest
 *   value reached and whether they were declared with the return;
 * - insurers: for a supplier established abroad whose premiums are booked
 *   on 616, the kind of contract (the rate of CGI art. 1001) and whether the
 *   insurer, its representative or an intermediary pays the tax instead of
 *   the company (CGI ann. III art. 385 to 388), where the risk is, and, for
 *   a supplier whose country Kledg cannot read (no address, no VAT number),
 *   that it is established abroad;
 * - fleetVehicles: for a passenger car of the vehicle register, the facts
 *   of the fleet tax the register does not hold (a low carbon footprint, a
 *   lease or loan of less than a year, CIBS art. L421-132-5 and L421-132-6,
 *   pollutants within the limit of C. env. art. L224-6-2);
 * - fleetVans: the light vehicles of the fleet that are not passenger cars
 *   (vans), which the register does not hold: their days of use, their
 *   qualification and a lease of less than a year.
 */

import { z } from 'zod'
import { calendarDay, centsField } from '@/lib/api/zod-fields'
import { FLEET_QUALIFICATIONS, INSURANCE_CATEGORIES, RISK_LOCATIONS } from './kinds'

export { FLEET_QUALIFICATIONS, INSURANCE_CATEGORIES, RISK_LOCATIONS }

const year = z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide')

export const OtherTaxesQuerySchema = z.object({ year: year.optional() })
export type OtherTaxesQuery = z.infer<typeof OtherTaxesQuerySchema>


export const CryptoAccountsSchema = z.object({
  exerciceEnd: calendarDay('Date de clôture invalide'),
  foreignAccounts: z.number({ error: 'Nombre de comptes invalide' }).int('Nombre de comptes invalide').min(0, 'Nombre de comptes invalide').max(1_000, 'Nombre de comptes invalide'),
  omissions: z.number().int().min(0).max(1_000).optional(),
  highestValueCents: centsField({ min: 0 }).nullable().optional(),
  declared: z.boolean(),
})
export type CryptoAccounts = z.infer<typeof CryptoAccountsSchema>

export const ForeignInsurerSchema = z.object({
  tiersId: z.string().trim().min(1).max(64),
  category: z.enum(INSURANCE_CATEGORIES, { error: 'Nature du contrat invalide' }),
  /** The insurer, or its tax representative in France, pays the tax (CGI ann. III art. 385 to 387). */
  insurerPays: z.boolean(),
  /** An intermediary pays it for the period (CGI ann. III art. 388). */
  intermediaryPays: z.boolean().optional(),
  /** Where the risk is (CGI art. 1001); France when not given. */
  riskLocation: z.enum(RISK_LOCATIONS, { error: 'Situation du risque invalide' }).optional(),
  /** A supplier without an address or a VAT number: the company says it is established abroad. */
  establishedAbroad: z.boolean().optional(),
})
export type ForeignInsurer = z.infer<typeof ForeignInsurerSchema>

export const FleetVehicleFactSchema = z.object({
  vehicleId: z.string().trim().min(1).max(64),
  /** Low carbon footprint (CIBS art. L421-132-5): a low-emission car eligible for the ecological bonus. */
  lowCarbon: z.boolean(),
  /** Leased or made available for less than a year (CIBS art. L421-132-6, 1°, b). */
  shortLease: z.boolean(),
  /** Each pollutant at most 80 % of the strictest limit on the certificate of conformity (C. env. art. L224-6-2, 1° and 2°); absent: not said. */
  pollutantsWithin80Percent: z.boolean().optional(),
})
export type FleetVehicleFact = z.infer<typeof FleetVehicleFactSchema>

export const FleetVanSchema = z
  .object({
    registration: z.string({ error: 'Indiquez l’immatriculation' }).trim().min(1, 'Indiquez l’immatriculation').max(20, 'Immatriculation trop longue'),
    usedFrom: calendarDay('Date de début invalide'),
    usedTo: calendarDay('Date de fin invalide').nullable(),
    qualification: z.enum(FLEET_QUALIFICATIONS, { error: 'Qualification invalide' }),
    shortLease: z.boolean(),
  })
  .refine((v) => v.usedTo === null || v.usedTo >= v.usedFrom, { message: 'La fin d’utilisation précède son début', path: ['usedTo'] })
export type FleetVan = z.infer<typeof FleetVanSchema>

export const OtherTaxFactsSchema = z.object({
  crypto: z.array(CryptoAccountsSchema).max(50, '50 exercices au maximum').optional(),
  insurers: z.array(ForeignInsurerSchema).max(100, '100 assureurs au maximum').optional(),
  fleetVehicles: z.array(FleetVehicleFactSchema).max(2_000, '2 000 véhicules au maximum').optional(),
  fleetVans: z.array(FleetVanSchema).max(2_000, '2 000 camionnettes au maximum').optional(),
})
export type OtherTaxFacts = z.infer<typeof OtherTaxFactsSchema>

/** The body of PUT /api/companies/[id]/other-taxes: the facts sent replace those stored, a list left out is kept. */
export const OtherTaxFactsBodySchema = OtherTaxFactsSchema
export type OtherTaxFactsBody = z.infer<typeof OtherTaxFactsBodySchema>

export interface StoredOtherTaxFacts {
  crypto: CryptoAccounts[]
  insurers: ForeignInsurer[]
  fleetVehicles: FleetVehicleFact[]
  fleetVans: FleetVan[]
}

/** The facts stored with a company, empty lists when none are valid. */
export function otherTaxFactsOf(json: unknown): StoredOtherTaxFacts {
  const parsed = OtherTaxFactsSchema.safeParse(json)
  const d = parsed.success ? parsed.data : {}
  return { crypto: d.crypto ?? [], insurers: d.insurers ?? [], fleetVehicles: d.fleetVehicles ?? [], fleetVans: d.fleetVans ?? [] }
}
