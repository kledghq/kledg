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

import * as Cgi_231_a from '@kledg/law/Cgi_231_a'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { textInForce, UNIT } from '@kledg/law/valeurs'
import * as Ts2502_declaration from '@kledg/law/Ts2502_declaration'
import { chartLabel, listed, pcgCitation } from '@/lib/accounting/pcg-labels'
import { firstDayInForce, formatLawDay } from '@/lib/utils/law-format'
import { payrollTaxRates, payrollTaxYearRules, reliefAmounts } from './rules'
import * as Cgi_1679 from '@kledg/law/Cgi_1679'
import * as Cgi_1679_a from '@kledg/law/Cgi_1679_a'
import * as Cgi_231 from '@kledg/law/Cgi_231'
import * as Cgian3_369 from '@kledg/law/Cgian3_369'
import { cite, lawText, textSource, type Citation, type TextSource } from '@/lib/law/text-source'
import { LEGIFRANCE } from '@/lib/law/unheld-texts'

/** The forms cited, of the millésime of each (`formulaires` of the form-level modules). */
const form2502of2025 = Ts2502_declaration.formulaires[2025]

export type PayrollTaxSource = TextSource

const BOFIP = 'https://bofip.impots.gouv.fr/bofip/'
/** The charge and the debt of the tax (PCG art. 1214-44 and list of art. 1121-1, @kledg/law `Pcg_1214_44.autresImpots`): 6311 and 447. */
const PAYROLL_TAX = Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.TaxeSurLesSalaires(UNIT) })
const PAYROLL_TAX_ACCOUNTS = { charge: listed(PAYROLL_TAX.compteDeCharge), credit: listed(PAYROLL_TAX.compteCredite) }
const accountText = (ref: { number: string; label: string }) => `${ref.number} ${chartLabel(ref.label)}`

export const PAYROLL_TAX_SOURCES = {
  /** Version in force from 1 July 2026 to 31 December 2026 (limits of 2026: 9 229 € and 18 423 €). */
  cgi231: lawText('CGI, art. 231 (redevables, assiette, taux)', Cgi_231),
  /** The day the article applies from is added by payrollTaxSources (vatGroupExemptionStart). */
  cgi231A: lawText('CGI, art. 231 A (exonération des rémunérations versées par le membre d’un assujetti unique)', Cgi_231_a),
  cgi256C: { label: 'CGI, art. 256 C, III, 7 (l’assujetti unique est sans incidence sur les autres impôts de ses membres : le membre non exonéré est redevable sur son propre rapport)', url: LEGIFRANCE.cgi256C },
  bofipVatGroup: { label: 'BOI-TVA-AU-30 §80 (taxe sur les salaires du membre d’un assujetti unique : opérations internes sans droit à déduction)', url: `${BOFIP}13463-PGP.html/identifiant=BOI-TVA-AU-30-20221025` },
  cgi1679: lawText('CGI, art. 1679 (franchise et décote)', Cgi_1679),
  /** Version in force from 1 July 2026 (abattement of 2026: 24 256 €). */
  cgi1679A: lawText('CGI, art. 1679 A (abattement des associations)', Cgi_1679_a),
  cgiAnn3_369: lawText('CGI, annexe III, art. 369 (relevés, déclaration annuelle, délais après une cession, une cessation ou un décès)', Cgian3_369),
  // LAW-MISSING (doctrine): the rapport rounded down to the unit and the table of 10 to 20 %, BOI-TPS-TS-20-30; @kledg/law Cgi_231.assujettissement, Cgi_231.rapportAdmis holds it, to be called by appliedRatio of rules.ts (another agent's file)
  bofipRatio: { label: 'BOI-TPS-TS-20-30 (rapport d’assujettissement, arrondi à l’unité inférieure, tableau de 10 à 20 %)', url: `${BOFIP}6693-PGP.html/identifiant=BOI-TPS-TS-20-30-20220330` },
  bofipLiquidation: { label: 'BOI-TPS-TS-30 (liquidation, abattement après franchise et décote)', url: `${BOFIP}6686-PGP.html/identifiant=BOI-TPS-TS-30-20200624` },
  bofipFiling: { label: 'BOI-TPS-TS-40 (déclaration et paiement)', url: `${BOFIP}6683-PGP.html/identifiant=BOI-TPS-TS-40-20200624` },
  notice2501: { label: 'Notice 2501-SD 2026 (relevé de versement provisionnel, seuils mensuels et trimestriels)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2501-sd/2026/2501-sd_5272.pdf' },
  notice2501of2025: { label: 'Notice 2501-SD 2025', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2501-sd/2025/2501-sd_4914.pdf' },
  notice2502: { label: 'Notice 2502-SD (déclaration annuelle des salaires 2025, calcul par tranches puis rapport)', url: form2502of2025.noticeUrl },
  faq: { label: 'impots.gouv.fr : comment déclarer et payer ma taxe sur les salaires', url: 'https://www.impots.gouv.fr/professionnel/questions/comment-declarer-et-payer-ma-taxe-sur-les-salaires-ts' },
  pcg: { label: `PCG, liste des comptes (${accountText(PAYROLL_TAX_ACCOUNTS.charge)}, ${accountText(PAYROLL_TAX_ACCOUNTS.credit)})`, url: pcgCitation('1121-1', 133).url },
} as const satisfies Record<string, Citation>

/**
 * The first day CGI art. 231 A applies (loi de finances pour 2025): the first day Cgi_231_a of
 * @kledg/law holds a version, up to `asOf`; null when it does not apply on that day.
 */
export function vatGroupExemptionStart(asOf: string): string | null {
  const answers = (day: string) => textInForce(Cgi_231_a, day) !== null
  return firstDayInForce(answers, '2000-01-01', asOf)
}

const euros = (cents: number) => `${Math.round(cents / 100).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} €`
const percent = (hundredths: number) => `${(hundredths / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`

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
  const vatGroupUrl = textSource('CGI, art. 231 A', Cgi_231_a, asOf)?.url ?? null
  const sources = Object.entries(PAYROLL_TAX_SOURCES).map(([key, entry]): PayrollTaxSource | null => {
    const source = cite(entry, asOf)
    if (!source) return null
    if (key === 'cgi231' && rules && article231 && mainland && antilles && guyane) {
      const rates = `taux de ${percent(mainland.base)}, ${percent(mainland.base + mainland.first)} et ${percent(mainland.base + mainland.second)} ; ${percent(antilles.base)} et ${percent(guyane.base)} outre-mer, sans taux majorés`
      return { label: `CGI, art. 231 (redevables, assiette, ${rates}) ; seuils de ${year} : ${euros(rules.lowerCents)} et ${euros(rules.upperCents)}`, url: article231.url }
    }
    if (key === 'cgi231' && article231) return { label: 'CGI, art. 231 (redevables, assiette, taux)', url: article231.url }
    if (key === 'cgi231A' && vatGroupUrl) {
      const start = vatGroupExemptionStart(asOf)
      return { label: start ? source.label.replace(/\)$/, `, depuis le ${formatLawDay(start)})`) : source.label, url: vatGroupUrl }
    }
    if (key === 'cgi1679' && relief) return { label: `CGI, art. 1679 (franchise de ${euros(relief.franchiseCents)}, décote jusqu’à ${euros(relief.decoteLimitCents)})`, url: relief.url }
    if (key === 'cgi1679A' && rules && article1679A) return { label: `CGI, art. 1679 A (abattement des associations, ${euros(rules.associationAbatementCents)} en ${year})`, url: article1679A.url }
    if (key === 'cgi231') return { label: 'CGI, art. 231 (redevables, assiette, taux)', url: source.url }
    if (key === 'cgi1679') return { label: 'CGI, art. 1679 (franchise et décote)', url: source.url }
    return source
  })
  return sources.filter((s) => s !== null)
}
