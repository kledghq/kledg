/**
 * Official sources of the taxe sur les salaires (docs/organisme-de-formation.md).
 * Verified on 5 October 2026 against Legifrance, BOFiP and the 2025 and
 * 2026 notices of forms 2501 and 2502; the articles of the CGI checked
 * again on 13 December 2026 against the Catala rules of @kledg/law, which
 * quote each version with its LEGIARTI id. Articles 231 and 1679 A are
 * rewritten each year with the amounts of the year: `payrollTaxSources`
 * links the version that holds the amounts of the year shown, with the
 * rates, limits, franchise and décote that @kledg/law gives for it
 * (articles 231, 231 A and 1679 linked to the version the law cites).
 */

import { payrollTaxRelief, payrollTaxVatGroupExemption } from '@kledg/law'
import { payrollTaxRates, payrollTaxYearRules } from './rules'

export interface PayrollTaxSource {
  label: string
  url: string
}

const BOFIP = 'https://bofip.impots.gouv.fr/bofip/'
const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

export const PAYROLL_TAX_SOURCES = {
  /** Version in force from 1 July 2026 to 31 December 2026 (limits of 2026: 9 229 € and 18 423 €). */
  cgi231: { label: 'CGI, art. 231 (redevables, assiette, taux)', url: `${LEGIFRANCE}LEGIARTI000054370158` },
  cgi231A: { label: 'CGI, art. 231 A (exonération des rémunérations versées par le membre d’un assujetti unique, depuis le 16 février 2025)', url: `${LEGIFRANCE}LEGIARTI000051203013` },
  cgi256C: { label: 'CGI, art. 256 C, III, 7 (l’assujetti unique est sans incidence sur les autres impôts de ses membres : le membre non exonéré est redevable sur son propre rapport)', url: `${LEGIFRANCE}LEGIARTI000046872949` },
  bofipVatGroup: { label: 'BOI-TVA-AU-30 §80 (taxe sur les salaires du membre d’un assujetti unique : opérations internes sans droit à déduction)', url: `${BOFIP}13463-PGP.html/identifiant=BOI-TVA-AU-30-20221025` },
  cgi1679: { label: 'CGI, art. 1679 (franchise et décote)', url: `${LEGIFRANCE}LEGIARTI000026950015` },
  /** Version in force from 1 July 2026 (abattement of 2026: 24 256 €). */
  cgi1679A: { label: 'CGI, art. 1679 A (abattement des associations)', url: `${LEGIFRANCE}LEGIARTI000054373070` },
  cgiAnn3_369: { label: 'CGI, annexe III, art. 369 (relevés, déclaration annuelle, délais après une cession, une cessation ou un décès)', url: `${LEGIFRANCE}LEGIARTI000026848794` },
  bofipRatio: { label: 'BOI-TPS-TS-20-30 (rapport d’assujettissement, arrondi à l’unité inférieure, tableau de 10 à 20 %)', url: `${BOFIP}6693-PGP.html/identifiant=BOI-TPS-TS-20-30-20220330` },
  bofipLiquidation: { label: 'BOI-TPS-TS-30 (liquidation, abattement après franchise et décote)', url: `${BOFIP}6686-PGP.html/identifiant=BOI-TPS-TS-30-20200624` },
  bofipFiling: { label: 'BOI-TPS-TS-40 (déclaration et paiement)', url: `${BOFIP}6683-PGP.html/identifiant=BOI-TPS-TS-40-20200624` },
  notice2501: { label: 'Notice 2501-SD 2026 (relevé de versement provisionnel, seuils mensuels et trimestriels)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2501-sd/2026/2501-sd_5272.pdf' },
  notice2501of2025: { label: 'Notice 2501-SD 2025', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2501-sd/2025/2501-sd_4914.pdf' },
  notice2502: { label: 'Notice 2502-SD (déclaration annuelle des salaires 2025, calcul par tranches puis rapport)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2502-sd/2025/2502-sd_5241.pdf' },
  faq: { label: 'impots.gouv.fr : comment déclarer et payer ma taxe sur les salaires', url: 'https://www.impots.gouv.fr/professionnel/questions/comment-declarer-et-payer-ma-taxe-sur-les-salaires-ts' },
  pcg: { label: 'PCG, liste des comptes (6311 Taxe sur les salaires, 447 Autres impôts, taxes et versements assimilés)', url: 'https://www.anc.gouv.fr/files/anc/files/1_Normes_fran%C3%A7aises/Plans%20comptables/Plan-de-comptes-PCG-2025.pdf' },
} as const satisfies Record<string, PayrollTaxSource>

const euros = (cents: number) => `${Math.round(cents / 100).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} €`
const percent = (hundredths: number) => `${(hundredths / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`

/**
 * Franchise and limit of the décote of art. 1679 on `asOf`, from @kledg/law
 * (`payrollTaxRelief`): the largest annual tax under the franchise and the
 * largest one with a décote, each found by halving. Null when the law holds
 * no version that day.
 */
export function reliefAmounts(asOf: string): { franchiseCents: number; decoteLimitCents: number; url: string } | null {
  const at = (annualTaxCents: number) => payrollTaxRelief({ asOf, annualTaxCents })
  const first = at(0)
  if (!first.applicable) return null
  // The largest tax from `from` for which `holds` is true (it is true up to a point, then false)
  const largest = (from: number, holds: (taxCents: number) => boolean) => {
    let low = from
    let high = 100_000_000
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (holds(mid)) low = mid
      else high = mid - 1
    }
    return low
  }
  const franchiseCents = largest(0, (tax) => {
    const r = at(tax)
    return r.applicable && r.franchise
  })
  const decoteLimitCents = largest(franchiseCents, (tax) => {
    const r = at(tax)
    return r.applicable && (r.franchise || r.decoteCents > 0)
  })
  return { franchiseCents, decoteLimitCents, url: first.sources[0].url }
}

/**
 * The sources of the taxe sur les salaires of `year`: articles 231, 231 A,
 * 1679 and 1679 A in the version @kledg/law reads for that year, labelled
 * with its rates, limits, franchise, décote and abattement; the labels
 * without amounts when the law holds no amount for the year.
 */
export function payrollTaxSources(year: number): PayrollTaxSource[] {
  const asOf = `${year}-12-31`
  const rules = payrollTaxYearRules(year)
  const article231 = rules?.sources.find((s) => s.label.includes('231'))
  const article1679A = rules?.sources.find((s) => s.label.includes('1679 A'))
  const mainland = payrollTaxRates(year, 'mainland')
  const antilles = payrollTaxRates(year, 'guadeloupe_martinique_reunion')
  const guyane = payrollTaxRates(year, 'guyane_mayotte')
  const relief = reliefAmounts(asOf)
  const vatGroup = payrollTaxVatGroupExemption({ asOf, liableOnItsOwn: false, deductibleTurnoverCents: 0, taxableTurnoverCents: 0 })
  return Object.entries(PAYROLL_TAX_SOURCES).map(([key, source]) => {
    if (key === 'cgi231' && rules && article231 && mainland && antilles && guyane) {
      const rates = `taux de ${percent(mainland.base)}, ${percent(mainland.base + mainland.first)} et ${percent(mainland.base + mainland.second)} ; ${percent(antilles.base)} et ${percent(guyane.base)} outre-mer, sans taux majorés`
      return { label: `CGI, art. 231 (redevables, assiette, ${rates}) ; seuils de ${year} : ${euros(rules.lowerCents)} et ${euros(rules.upperCents)}`, url: article231.url }
    }
    if (key === 'cgi231' && article231) return { label: 'CGI, art. 231 (redevables, assiette, taux)', url: article231.url }
    if (key === 'cgi231A' && vatGroup.applicable) return { ...source, url: vatGroup.sources[0].url }
    if (key === 'cgi1679' && relief) return { label: `CGI, art. 1679 (franchise de ${euros(relief.franchiseCents)}, décote jusqu’à ${euros(relief.decoteLimitCents)})`, url: relief.url }
    if (key === 'cgi1679A' && rules && article1679A) return { label: `CGI, art. 1679 A (abattement des associations, ${euros(rules.associationAbatementCents)} en ${year})`, url: article1679A.url }
    if (key === 'cgi231') return { label: 'CGI, art. 231 (redevables, assiette, taux)', url: source.url }
    if (key === 'cgi1679') return { label: 'CGI, art. 1679 (franchise et décote)', url: source.url }
    return source
  })
}
