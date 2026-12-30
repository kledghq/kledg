/**
 * The kinds the real-estate facts of a premises take (lib/premises/schemas.ts
 * RealEstateSchema), client-safe: the rights of CGI art. 1400, the taxes by
 * roll of an avis (CGI art. 1730), the categories of CGI art. 231 ter.
 */

import type { DevelopmentTaxPremises } from './law'

/** The right the company has on owned premises (CGI art. 1400; the cases of `Cgi_1400.Situation`, in their order). */
export const PROPERTY_RIGHTS = ['owner', 'bareOwner', 'usufructuary', 'lessorUnderRealRightLease', 'lesseeUnderRealRightLease', 'coownershipCompanyMember', 'coownershipCompany', 'trustSettlor', 'trustee'] as const
export type PropertyRight = (typeof PROPERTY_RIGHTS)[number]

/** The category of premises of CGI art. 231 ter, III (the cases of `Cgi_231_ter.Categorie`). */
export type IdfPremisesCategory = 'offices' | 'shops' | 'storage' | 'parking'

/** The taxes assessed by roll an avis of the premises can carry (CGI art. 1730): taxe foncière, taxe d'habitation on a secondary residence, tax on vacant dwellings, tax on commercial wasteland (CGI art. 1530, recovered as the taxe foncière). */
export const ROLL_NOTICE_TAXES = ['propertyTax', 'housingTax', 'vacancyTax', 'wastelandTax'] as const
export type RollNoticeTax = (typeof ROLL_NOTICE_TAXES)[number]

/** The surfaces of the premises in Île-de-France by category of CGI art. 231 ter, III. */
export const IDF_CATEGORIES: Array<{ key: 'offices' | 'shops' | 'storage' | 'parking'; category: IdfPremisesCategory }> = [
  { key: 'offices', category: 'offices' },
  { key: 'shops', category: 'shops' },
  { key: 'storage', category: 'storage' },
  { key: 'parking', category: 'parking' },
]

/** The grounds of exemption of the contribution sur les revenus locatifs other than the rent and VAT (CGI art. 234 nonies, II, 2° to 11°; the cases of `Cgi_234_nonies.AutreExoneration` but Aucune, in their order). */
export const RENTAL_INCOME_EXEMPTIONS = ['lease-to-state', 'social-aid', 'life-or-unlimited-lease', 'public-or-hlm-building', 'agricultural-or-buyback', 'mixed-economy-or-mines', 'holiday-village', 'non-profit', 'anah-rehabilitation', 'vacancy-and-agreement'] as const
export type RentalIncomeExemption = (typeof RENTAL_INCOME_EXEMPTIONS)[number]

/** The kinds of construction of the taxe d'aménagement (CGI art. 1635 quater H, `DevelopmentTaxPremises` of lib/premises/law.ts): the 50 % allowance applies to all but `other`. */
export const DEVELOPMENT_TAX_PREMISES = ['other', 'assistedHousing', 'mainResidence', 'industrialWarehouseOrParking', 'convertedHousing'] as const satisfies readonly DevelopmentTaxPremises[]
