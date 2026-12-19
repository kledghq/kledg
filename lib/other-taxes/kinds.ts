/**
 * Constants of the other taxes the client also needs (no server import):
 * the categories of insurance contract of CGI art. 1001.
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
