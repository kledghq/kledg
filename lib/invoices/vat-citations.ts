/**
 * VAT articles that move on 1 January 2027 from the code général des
 * impôts to the code des impositions sur les biens et services (ordonnance
 * n° 2025-1247 du 17 décembre 2025, art. 9 and 49): a note cites the text
 * in force on the day of the operation (vatCitation) and a text without a
 * day names both (vatCitationBoth). The articles are the sources of the
 * rules of @kledg/law on that day, written as Kledg writes them
 * ("CGI art. 283, 2").
 *
 * CGI art. 269, 2, c (VAT of services due on receipt of the price) is not
 * here: its first paragraph stays in force after 2027 (same ordonnance,
 * art. 15), next to CIBS art. L214-6.
 */

import * as Cgi_272 from '@kledg/law/Cgi_272'
import * as Cibs_l211_31 from '@kledg/law/Cibs_l211_31'
import * as Cibs_l215_5 from '@kledg/law/Cibs_l215_5'
import * as Cibs_l224_2 from '@kledg/law/Cibs_l224_2'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import { UNIT, date, isoDate, money, textInForce, type CDate } from '@kledg/law/valeurs'
import { formatLawDay, lawToday } from '@/lib/utils/law-format'

/**
 * First day of the CIBS articles on VAT: the entry into force of ordonnance
 * n° 2025-1247 by the wording of its art. 49 in force today
 * (Ordonnance_2025_1247_49.entreeEnVigueur).
 */
export const CIBS_VAT_FROM: string = (() => {
  const today = date(lawToday())
  if (!textInForce(Ordonnance_2025_1247_49, today)) throw new Error(`Ordonnance n° 2025-1247, art. 49: no rule of @kledg/law on ${lawToday()}`)
  return isoDate(Ordonnance_2025_1247_49.entreeEnVigueur({ dateAppreciationIn: today }).dateDEntreeEnVigueur)
})()

/** Last day of the CGI articles, the day before: cited when the law holds no rule on the day asked. */
const LAST_CGI_DAY = new Date(Date.parse(`${CIBS_VAT_FROM}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

/** The articles to cite on a day ("CGI, art. 283, 2"), null when the law holds no rule for one of them. */
type Articles = (day: CDate) => string[] | null

/** The scope's code on the day: the CIBS articles, the CGI ones, or null when no code holds the rule. */
const byCode = (code: Ordonnance_2025_1247_49.CodeApplicable, cibs: string[], cgi: string[]): string[] | null =>
  code.tag === 'AucunCode' ? null : code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? cibs : cgi

const unpaid = (d: CDate, evenementIn: Cgi_272.Evenement) => Ordonnance_2025_1247_49.recuperationTaxeImpaye({ dateAppreciationIn: d, evenementIn, factureRectifieeIn: true, accordDesPartiesIn: true, constatDuJugeIn: false, taxeIn: money(0) }).code

/** For each citation, the articles of the rules of @kledg/law in force on the day (Ordonnance_2025_1247_49 gives the code). */
const RULES = {
  /** A service between taxable persons is taxed where the customer is established. */
  servicePlace: (d) =>
    byCode(Ordonnance_2025_1247_49.lieuPrestationAUnAssujetti({ dateAppreciationIn: d, siegeIn: Cibs_l211_31.Implantation.SurLeTerritoireDeTaxation(UNIT), etablissementStableIn: Cibs_l211_31.Implantation.Aucune(UNIT), residenceSurLeTerritoireIn: false }).code, ['CIBS, art. L211-92'], ['CGI, art. 259, 1°']),
  /** The customer owes the VAT of a supplier not established in France. */
  customerLiable: (d) => {
    const r = Ordonnance_2025_1247_49.redevableFournisseurNonEtabli({ dateAppreciationIn: d, operationIn: Ordonnance_2025_1247_49.OperationFournieDeLEtranger.PrestationDeServices(UNIT), destinataireIn: Cibs_l215_5.Destinataire.Assujetti(UNIT), destinataireIdentifieEnFranceIn: true })
    return byCode(r.code, ['CIBS, art. L215-5'], [`CGI, art. 283, ${r.destinataireRedevable ? '2' : '1'}`])
  },
  /** When the VAT the customer owes on such a service is due: its performance, or an advance payment. */
  reverseChargedServiceDue: (d) => byCode(Ordonnance_2025_1247_49.exigibilite({ dateAppreciationIn: d, operationIn: Ordonnance_2025_1247_49.OperationExigibilite.PrestationDueParLePreneur(UNIT), optionDebitsIn: false }).code, ['CIBS, art. L214-7'], ['CGI, art. 269, 2, b bis']),
  /** VAT of a supply of goods: due on delivery, and on advance payments. */
  goodsDue: (d) => byCode(Ordonnance_2025_1247_49.exigibilite({ dateAppreciationIn: d, operationIn: Ordonnance_2025_1247_49.OperationExigibilite.Livraison(UNIT), optionDebitsIn: false }).code, ['CIBS, art. L214-2'], ['CGI, art. 269, 2, a']),
  /** VAT of an intra-Community acquisition: due on the 15th of the next month, or on the invoice. */
  intraEuAcquisitionDue: (d) =>
    byCode(Ordonnance_2025_1247_49.exigibiliteIntracommunautaire({ dateAppreciationIn: d, dateFaitGenerateurIn: d, factureDelivreeIn: false, dateFactureIn: d, factureAcompteIn: false, transfertIn: false }).code, ['CIBS, art. L214-3'], ['CGI, art. 269, 2, d']),
  /** The right to deduct arises when the tax is due at the supplier (from 2027: and is due once the invoice is held, L224-2, a rule the law has not before). */
  deductionBirth: (d) =>
    byCode(
      Ordonnance_2025_1247_49.naissanceDroitDeduction({ dateAppreciationIn: d, operationIn: Ordonnance_2025_1247_49.OperationExigibilite.Prestation(UNIT), optionDebitsDuFournisseurIn: false }).code,
      ['CIBS, art. L222-2', ...(textInForce(Cibs_l224_2, d) ? ['CIBS, art. L224-2'] : [])],
      ['CGI, art. 271, I, 2'],
    ),
  /** VAT of a cancelled sale taken back. */
  cancelledSale: (d) => byCode(unpaid(d, Cgi_272.Evenement.VenteResilieeOuAnnulee(UNIT)), ['CIBS, art. L214-12'], ['CGI, art. 272, 1']),
  /** VAT of an irrecoverable receivable taken back. */
  irrecoverableReceivable: (d) => byCode(unpaid(d, Cgi_272.Evenement.CreanceDefinitivementIrrecouvrable(UNIT)), ['CIBS, art. L214-14'], ['CGI, art. 272, 1']),
  /** The 10 000 EUR threshold of sales to consumers of other member states: the place of the sale and the threshold. */
  distanceSalesThreshold: (d) => {
    const r = Ordonnance_2025_1247_49.venteADistance({ dateAppreciationIn: d, natureIn: Ordonnance_2025_1247_49.NatureVenteADistance.Biens(UNIT), etabliDansUnSeulEtatMembreIn: true, valeurAnneePrecedenteIn: money(0), valeurAnneeEnCoursIn: money(0), optionIn: false })
    return r.seuilPrevu ? byCode(r.code, ['CIBS, art. L232-18', 'CIBS, art. L232-16'], ['CGI, art. 258 A', 'CGI, art. 259 D']) : null
  },
  /** Press publications at 2,1 % (1,05 % in Guadeloupe, Martinique and La Réunion). */
  pressRate: (d) => byCode(Ordonnance_2025_1247_49.tauxPresse({ dateAppreciationIn: d, territoireIn: Ordonnance_2025_1247_49.TerritoireDesTaux.Metropole(UNIT), conditionsRempliesIn: true }).code, ['CIBS, art. L213-212'], ['CGI, art. 298 septies']),
} satisfies Record<string, Articles>

export type VatCitationKey = keyof typeof RULES

/** The articles the rules cite on a day ("CGI art. 259 D"), or null when one of them holds no rule that day. */
function articlesOn(key: VatCitationKey, day: string): string[] | null {
  const labels = RULES[key](date(day))
  if (!labels || labels.length === 0) return null
  return [...new Set(labels.map((label) => label.replace(/^(CGI|CIBS), art\. /, '$1 art. ')))]
}

/** "CIBS art. L232-16" and "CIBS art. L232-18" give "CIBS art. L232-16 et L232-18"; articles of one code. */
function joined(articles: readonly string[]): string {
  const code = articles[0].slice(0, articles[0].indexOf(' art. '))
  const numbers = articles.map((a) => a.slice(a.indexOf(' art. ') + 6))
  if (articles.every((a) => a.startsWith(`${code} art. `)) && articles.length > 1) {
    return `${code} art. ${[...numbers].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })).join(' et ')}`
  }
  return articles.join(' et ')
}

/**
 * The article in force on a day (yyyy-mm-dd), in French. A day the law
 * holds no rule for gets the CGI article of 31 December 2026, saying so.
 */
export function vatCitation(key: VatCitationKey, day: string): string {
  const articles = articlesOn(key, day)
  if (articles) return joined(articles)
  const last = articlesOn(key, day >= CIBS_VAT_FROM ? CIBS_VAT_FROM : LAST_CGI_DAY)
  if (!last) throw new Error(`@kledg/law holds no rule for the VAT citation ${key}`)
  const [y, m, d] = (day >= CIBS_VAT_FROM ? CIBS_VAT_FROM : LAST_CGI_DAY).split('-')
  return `${joined(last)}, dans sa rédaction du ${d}/${m}/${y}`
}

/** Both articles, for a text that is not about one day: "CGI art. 283, 2 jusqu’au 31 décembre 2026, CIBS art. L215-5 ensuite". */
export function vatCitationBoth(key: VatCitationKey): string {
  return `${vatCitation(key, LAST_CGI_DAY)} jusqu’au ${formatLawDay(LAST_CGI_DAY)}, ${vatCitation(key, CIBS_VAT_FROM)} ensuite`
}
