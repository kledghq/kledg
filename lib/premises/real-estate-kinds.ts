/**
 * The kinds the real-estate facts of a premises take (lib/premises/schemas.ts
 * RealEstateSchema), client-safe: the rights of CGI art. 1400, the taxes by
 * roll of an avis (CGI art. 1730), the categories of CGI art. 231 ter.
 */

import type { IdfPremisesCategory, PropertyRight } from '@kledg/law'

/** The right the company has on owned premises (CGI art. 1400; @kledg/law `PropertyRight`). */
export const PROPERTY_RIGHTS = ['owner', 'bareOwner', 'usufructuary', 'lessorUnderRealRightLease', 'lesseeUnderRealRightLease', 'coownershipCompanyMember', 'coownershipCompany', 'trustSettlor', 'trustee'] as const satisfies readonly PropertyRight[]

/** The taxes assessed by roll an avis of the premises can carry (CGI art. 1730): taxe foncière, taxe d'habitation on a secondary residence, tax on vacant dwellings. */
export const ROLL_NOTICE_TAXES = ['propertyTax', 'housingTax', 'vacancyTax'] as const
export type RollNoticeTax = (typeof ROLL_NOTICE_TAXES)[number]

/** The surfaces of the premises in Île-de-France by category of CGI art. 231 ter, III. */
export const IDF_CATEGORIES: Array<{ key: 'offices' | 'shops' | 'storage' | 'parking'; category: IdfPremisesCategory }> = [
  { key: 'offices', category: 'offices' },
  { key: 'shops', category: 'shops' },
  { key: 'storage', category: 'storage' },
  { key: 'parking', category: 'parking' },
]
