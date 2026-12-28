/**
 * The rules of the declaration of the rents of professional premises
 * (DECLOYER, CGI art. 1498 bis; ann. IV art. 121 quinquies-0 DC) that
 * @kledg/law does not give yet, each with its marker, and the labels of the
 * premises page. Who files, when and for which day come from @kledg/law
 * (`Cgi_1498_bis.declarationDesLoyers`, lib/premises/rules.ts). Pure and
 * client-safe.
 */

import { compteDivisionnaire } from '@kledg/law/Pcg_1131_1'
import { listLabel, subdivisionIn } from '@/lib/accounting/pcg-labels'
import type { TextSource } from '@/lib/law/text-source'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): TextSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const CGI_1498_BIS = source('CGI, art. 1498 bis', 'LEGIARTI000026292383')
export const CGI_ANN4_121_DC = source('CGI, annexe IV, art. 121 quinquies-0 DC', 'LEGIARTI000030479314')
export const BOI_TDFC_DECLOYER: TextSource = { label: 'BOI-BIC-DECLA-30-60-30-10, § 235 (dépôt DECLOYER spécifique, en ligne uniquement)', url: 'https://bofip.impots.gouv.fr/bofip/7692-PGP.html/identifiant=BOI-BIC-DECLA-30-60-30-10-20201014' }
export const BOI_DECLOYER_EXTENSION: TextSource = { label: 'BOI-BIC-DECLA-30-20-10, § 230 (délai supplémentaire de 15 jours applicable à la DECLOYER)', url: 'https://bofip.impots.gouv.fr/bofip/2833-PGP.html/identifiant=BOI-BIC-DECLA-30-20-10-20260819' }

/** How the company occupies the premises. */
export const OCCUPANCIES = ['lease', 'sublease', 'domiciliation', 'owned', 'free', 'lent'] as const
export type Occupancy = (typeof OCCUPANCIES)[number]

export const OCCUPANCY_LABELS: Record<Occupancy, string> = {
  lease: 'Locataire (bail)',
  sublease: 'Sous-locataire',
  domiciliation: 'Domiciliation (contrat de domiciliation)',
  owned: 'Propriétaire',
  free: 'Domiciliation gratuite (domicile du dirigeant, société hébergeante)',
  lent: 'Local mis à disposition gratuitement',
}

/**
 * Which premises the declaration covers: each local of art. 1498 the
 * company rents on 1 January of the year it files (CGI art. 1498 bis), so
 * a lease or a sublease. A domiciliation contract gives an address, not a
 * local rented by the company: Kledg leaves it out and says to check when
 * the contract gives an office of its own. Owned or free premises: no rent.
 */
// PRODUCT: which occupancies are a local rented on 1 January (CGI art. 1498 bis, Cgi_1498_bis.declarationDesLoyers counts them): lease and sublease; a domiciliation, which no text settles, to check
export function declaredOccupancy(occupancy: Occupancy): 'declared' | 'to-check' | 'not-declared' {
  if (occupancy === 'lease' || occupancy === 'sublease') return 'declared'
  return occupancy === 'domiciliation' ? 'to-check' : 'not-declared'
}

/**
 * When: on the return of results (CGI art. 1498 bis,
 * `Cgi_1498_bis.declarationDesLoyers.surLaDeclarationDeResultats`), online
 * only, in a DECLOYER deposit of its own (BOI-BIC-DECLA-30-60-30-10 § 235),
 * with the 15 more days of an online filing (BOI-BIC-DECLA-30-20-10 names
 * the DECLOYER). Kledg dates it with the first return of results due in the
 * year of filing.
 */
// DOCTRINE: the 15 more days of an online filing of the DECLOYER, BOI-BIC-DECLA-30-20-10 § 230
export const DECLOYER_FILING = { onlineExtensionDays: 15, sources: [CGI_1498_BIS, BOI_TDFC_DECLOYER, BOI_DECLOYER_EXTENSION] } as const

/**
 * What the declaration asks of each local (arrêté of art. 1498 bis, ann. IV
 * art. 121 quinquies-0 DC for the rent): its identifier (invariant) and
 * address, the mode of occupancy, the lessor, and the annual rent of the
 * year of filing, charges and taxes excluded.
 */
// LABELS: the fields of the DECLOYER (arrêté of CGI art. 1498 bis, not consolidated locally; ann. IV art. 121 quinquies-0 DC for the rent): provisional list
export function decloyerFields(): string[] {
  return [
    'Identifiant du local (numéro invariant, sur l’avis de CFE ou de taxe foncière)',
    'Adresse du local',
    'Mode d’occupation (location, sous-location)',
    'Nom du propriétaire ou du bailleur',
    'Loyer annuel de l’année du dépôt, hors charges et hors taxes',
  ]
}

/** The account of the rents of premises (PCG art. 932-1: 6132 "Locations immobilières"). */
// PRODUCT: the account of the rent of premises (PCG art. 932-1, 6132; no posting scheme in @kledg/law): provisional 6132
export function rentAccount(asOf: string): { number: string; label: string } {
  const account = compteDivisionnaire(subdivisionIn('6132', asOf))
  return { number: '6132', label: (account.applicable && account.dansLaListe && listLabel('6132')) || '6132' }
}

/**
 * The date of mise en recouvrement of the roll of a tax on the premises
 * before its avis is received: CGI art. 1730, 2, a counts the last day to
 * pay from the date the avis prints, which Kledg does not know before it.
 * The calendar of the DGFiP puts the taxe foncière on the roll of 31
 * August (paid by 15 October), the taxe d'habitation on secondary
 * residences, the tax on vacant dwellings and the tax on commercial
 * wasteland on the roll of 31 October
 * (paid by 15 December). Shown as an estimate until the avis is entered.
 */
// LAW-MISSING: no text gives the date of the roll of the taxe foncière, of the taxe d'habitation, of the tax on vacant dwellings and of the tax on commercial wasteland: the authority sets it (CGI art. 1659), the avis prints it (CGI art. 1730, 2, a), and the yearly calendar of the DGFiP is not a text: provisional 31 August and 31 October until the avis is entered
export function provisionalRollDate(tax: 'propertyTax' | 'housingTax' | 'vacancyTax' | 'wastelandTax', year: number): string {
  return tax === 'propertyTax' ? `${year}-08-31` : `${year}-10-31`
}
