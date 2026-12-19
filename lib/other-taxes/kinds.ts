/**
 * Constants of the other taxes the client also needs (no server import):
 * the categories of insurance contract of CGI art. 1001, where the risk is,
 * and the environmental qualification of a vehicle of the fleet tax (CIBS
 * art. L421-132-5).
 */

import type { InsuranceCategory } from '@kledg/law'

/** The categories of contract of CGI art. 1001 (@kledg/law `InsuranceCategory`). */
export const INSURANCE_CATEGORIES = [
  'other',
  'fireIndustrialCommercialCraftProperty',
  'fireOtherProfessionalProperty',
  'fireOther',
  'businessInterruptionIndustrialCommercialCraft',
  'businessInterruptionOtherProfessional',
  'legalProtection',
  'motorVehiclesOptionalCover',
  'motorLiabilityHeavyUtility',
  'motorLiabilityOther',
  'pleasureBoats',
  'fireAgricultural',
  'businessInterruptionAgricultural',
  'fireDepartmentalFund',
  'firePublicAdministrativeBuildings',
] as const satisfies readonly InsuranceCategory[]

/** Where the insured risk is (CGI art. 1001, @kledg/law `InsurancePremiumTaxInput.riskLocation`): in France, abroad, or with no certain location. */
export const RISK_LOCATIONS = ['france', 'abroad', 'uncertain'] as const

/**
 * The environmental qualification of a light vehicle of the fleet tax (CIBS art. L421-132-4 and L421-132-5): low
 * emission, low carbon footprint (a low-emission vehicle eligible for the ecological bonus), or neither.
 */
export const FLEET_QUALIFICATIONS = ['low-emission', 'low-carbon', 'other'] as const
export type FleetQualification = (typeof FLEET_QUALIFICATIONS)[number]
