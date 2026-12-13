/**
 * Official sources of the taxe sur les salaires (docs/organisme-de-formation.md).
 * Verified on 5 October 2026 against Legifrance, BOFiP and the 2025 and
 * 2026 notices of forms 2501 and 2502; the articles of the CGI checked
 * again on 13 December 2026 against the Catala rules of @kledg/law, which
 * quote each version with its LEGIARTI id. Articles 231 and 1679 A are
 * rewritten each year with the amounts of the year: `payrollTaxSources`
 * links the version that holds the amounts of the year shown. Pure data;
 * server side (rules.ts reads @kledg/law).
 */

import { payrollTaxYearRules } from './rules'

export interface PayrollTaxSource {
  label: string
  url: string
}

const BOFIP = 'https://bofip.impots.gouv.fr/bofip/'
const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

export const PAYROLL_TAX_SOURCES = {
  /** Version in force from 1 July 2026 to 31 December 2026 (limits of 2026: 9 229 € and 18 423 €). */
  cgi231: { label: 'CGI, art. 231 (redevables, assiette, taux de 4,25 %, 8,50 % et 13,60 % ; 2,95 % et 2,55 % outre-mer, sans taux majorés)', url: `${LEGIFRANCE}LEGIARTI000054370158` },
  cgi231A: { label: 'CGI, art. 231 A (exonération des rémunérations versées par le membre d’un assujetti unique, depuis le 16 février 2025)', url: `${LEGIFRANCE}LEGIARTI000051203013` },
  cgi256C: { label: 'CGI, art. 256 C, III, 7 (l’assujetti unique est sans incidence sur les autres impôts de ses membres : le membre non exonéré est redevable sur son propre rapport)', url: `${LEGIFRANCE}LEGIARTI000046872949` },
  bofipVatGroup: { label: 'BOI-TVA-AU-30 §80 (taxe sur les salaires du membre d’un assujetti unique : opérations internes sans droit à déduction)', url: `${BOFIP}13463-PGP.html/identifiant=BOI-TVA-AU-30-20221025` },
  cgi1679: { label: 'CGI, art. 1679 (franchise de 1 200 €, décote jusqu’à 2 040 €)', url: `${LEGIFRANCE}LEGIARTI000026950015` },
  /** Version in force from 1 July 2026 (abattement of 2026: 24 256 €). */
  cgi1679A: { label: 'CGI, art. 1679 A (abattement des associations)', url: `${LEGIFRANCE}LEGIARTI000054373070` },
  cgiAnn3_369: { label: 'CGI, annexe III, art. 369 (relevés, déclaration annuelle au 15 janvier ; soixante jours après une cession ou cessation, six mois après un décès)', url: `${LEGIFRANCE}LEGIARTI000026848794` },
  bofipRatio: { label: 'BOI-TPS-TS-20-30 (rapport d’assujettissement, arrondi à l’unité inférieure, tableau de 10 à 20 %)', url: `${BOFIP}6693-PGP.html/identifiant=BOI-TPS-TS-20-30-20220330` },
  bofipLiquidation: { label: 'BOI-TPS-TS-30 (liquidation, abattement après franchise et décote)', url: `${BOFIP}6686-PGP.html/identifiant=BOI-TPS-TS-30-20200624` },
  bofipFiling: { label: 'BOI-TPS-TS-40 (déclaration et paiement)', url: `${BOFIP}6683-PGP.html/identifiant=BOI-TPS-TS-40-20200624` },
  notice2501: { label: 'Notice 2501-SD 2026 (relevé de versement provisionnel, seuils mensuels et trimestriels)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2501-sd/2026/2501-sd_5272.pdf' },
  notice2501of2025: { label: 'Notice 2501-SD 2025', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2501-sd/2025/2501-sd_4914.pdf' },
  notice2502: { label: 'Notice 2502-SD (déclaration annuelle des salaires 2025, calcul par tranches puis rapport)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2502-sd/2025/2502-sd_5241.pdf' },
  faq: { label: 'impots.gouv.fr : comment déclarer et payer ma taxe sur les salaires', url: 'https://www.impots.gouv.fr/professionnel/questions/comment-declarer-et-payer-ma-taxe-sur-les-salaires-ts' },
  pcg: { label: 'PCG, liste des comptes (6311 Taxe sur les salaires, 447 Autres impôts, taxes et versements assimilés)', url: 'https://www.anc.gouv.fr/files/anc/files/1_Normes_fran%C3%A7aises/Plans%20comptables/Plan-de-comptes-PCG-2025.pdf' },
} as const satisfies Record<string, PayrollTaxSource>

const euros = (cents: number) => `${Math.round(cents / 100).toLocaleString('fr-FR').replace(/[  ]/g, ' ')} €`

/**
 * The sources of the taxe sur les salaires of `year`: articles 231 and
 * 1679 A in the version that holds the limits and the abattement of that
 * year, labelled with them; the versions of 2026 when the year is not
 * covered.
 */
export function payrollTaxSources(year: number): PayrollTaxSource[] {
  const rules = payrollTaxYearRules(year)
  const article231 = rules?.sources.find((s) => s.label.includes('231'))
  const article1679A = rules?.sources.find((s) => s.label.includes('1679 A'))
  return Object.entries(PAYROLL_TAX_SOURCES).map(([key, source]) => {
    if (key === 'cgi231' && rules && article231) return { label: `${source.label} ; seuils de ${year} : ${euros(rules.lowerCents)} et ${euros(rules.upperCents)}`, url: article231.url }
    if (key === 'cgi1679A' && rules && article1679A) return { label: `CGI, art. 1679 A (abattement des associations, ${euros(rules.associationAbatementCents)} en ${year})`, url: article1679A.url }
    return source
  })
}
