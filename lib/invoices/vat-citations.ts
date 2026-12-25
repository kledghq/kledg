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

import * as Cgi258A from '@kledg/law/Cgi_258_a'
import * as Cgi259 from '@kledg/law/Cgi_259'
import * as Cgi259D from '@kledg/law/Cgi_259_d'
import * as Cgi269 from '@kledg/law/Cgi_269'
import * as Cgi271 from '@kledg/law/Cgi_271'
import * as Cgi272 from '@kledg/law/Cgi_272'
import * as Cgi283 from '@kledg/law/Cgi_283'
import * as Cgi298Septies from '@kledg/law/Cgi_298_septies'
import * as CibsL21192 from '@kledg/law/Cibs_l211_92'
import * as CibsL213212 from '@kledg/law/Cibs_l213_212'
import * as CibsL2142 from '@kledg/law/Cibs_l214_2'
import * as CibsL21412 from '@kledg/law/Cibs_l214_12'
import * as CibsL21414 from '@kledg/law/Cibs_l214_14'
import * as CibsL2143 from '@kledg/law/Cibs_l214_3'
import * as CibsL2146 from '@kledg/law/Cibs_l214_6'
import * as CibsL2147 from '@kledg/law/Cibs_l214_7'
import * as CibsL2155 from '@kledg/law/Cibs_l215_5'
import * as CibsL23216 from '@kledg/law/Cibs_l232_16'
import * as CibsL23218 from '@kledg/law/Cibs_l232_18'
import * as CibsL2242 from '@kledg/law/Cibs_l224_2'
import * as Ordonnance2025124749 from '@kledg/law/Ordonnance_2025_1247_49'
import { UNIT, date, isoDate, money, textInForce, type CDate } from '@kledg/law/valeurs'
import { formatLawDay, lawToday } from '@/lib/utils/law-format'

/**
 * First day of the CIBS articles on VAT: the entry into force of ordonnance
 * n° 2025-1247 by the wording of its art. 49 in force today
 * (Ordonnance_2025_1247_49.entreeEnVigueur).
 */
export const CIBS_VAT_FROM: string = (() => {
  const today = date(lawToday())
  if (!textInForce(Ordonnance2025124749, today)) throw new Error(`Ordonnance n° 2025-1247, art. 49: no rule of @kledg/law on ${lawToday()}`)
  return isoDate(Ordonnance2025124749.entreeEnVigueur({ dateAppreciationIn: today }).dateDEntreeEnVigueur)
})()

/** Last day of the CGI articles, the day before: cited when the law holds no rule on the day asked. */
const LAST_CGI_DAY = new Date(Date.parse(`${CIBS_VAT_FROM}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

/** The articles to cite on a day ("CGI, art. 283, 2"), null when the law holds no rule for one of them. */
type Articles = (day: CDate) => string[] | null

/** The CIBS article when its text is in force on the day, else the CGI one, else null. */
const cibsOrCgi =
  (cibs: Parameters<typeof textInForce>[0], cibsLabel: string, cgi: Parameters<typeof textInForce>[0], cgiLabel: string): Articles =>
  (d) =>
    textInForce(cibs, d) ? [cibsLabel] : textInForce(cgi, d) ? [cgiLabel] : null

// LAW-IN-KLEDG: the article cited for each rule on a day, CGI art. 258 A, 259, 259 D, 269, 271, 272, 283 and 298 septies until 2026, CIBS art. L211-92, L213-212, L214-2 to L214-14, L215-5, L222-2, L224-2, L232-16 and L232-18 from 2027.
/** For each citation, the articles of the rules of @kledg/law in force on the day. */
const RULES = {
  /** A service between taxable persons is taxed where the customer is established. */
  servicePlace: cibsOrCgi(CibsL21192, 'CIBS, art. L211-92', Cgi259, 'CGI, art. 259, 1°'),
  /** The customer owes the VAT of a supplier not established in France. */
  customerLiable: (d) => {
    if (textInForce(CibsL2155, d)) return ['CIBS, art. L215-5']
    if (!textInForce(Cgi283, d)) return null
    const r = Cgi283.redevable({ dateAppreciationIn: d, operationIn: Cgi283.Operation.PrestationArticle259_1(UNIT), fournisseurEtabliEnFranceIn: false, destinataireAssujettiIn: true, destinataireIdentifieEnFranceIn: true, destinataireEtabliEnFranceIn: true })
    return r.enVigueur ? [`CGI, art. 283, ${r.destinataireRedevable ? '2' : '1'}`] : null
  },
  /** When the VAT the customer owes on such a service is due: its performance, or an advance payment. */
  reverseChargedServiceDue: cibsOrCgi(CibsL2147, 'CIBS, art. L214-7', Cgi269, 'CGI, art. 269, 2, b bis'),
  /** VAT of a supply of goods: due on delivery, and on advance payments. */
  goodsDue: cibsOrCgi(CibsL2142, 'CIBS, art. L214-2', Cgi269, 'CGI, art. 269, 2, a'),
  /** VAT of an intra-Community acquisition: due on the 15th of the next month, or on the invoice. */
  intraEuAcquisitionDue: cibsOrCgi(CibsL2143, 'CIBS, art. L214-3', Cgi269, 'CGI, art. 269, 2, d'),
  /** The right to deduct arises when the tax is due at the supplier (from 2027: and is due once the invoice is held, L224-2, a rule the law has not before). */
  deductionBirth: (d) => {
    // CIBS art. L222-2 is not a module of @kledg/law: it follows the rule of L214-6
    const birth = textInForce(CibsL2146, d) ? ['CIBS, art. L222-2'] : textInForce(Cgi271, d) && textInForce(Cgi269, d) ? ['CGI, art. 271, I, 2'] : null
    return birth && [...birth, ...(textInForce(CibsL2242, d) ? ['CIBS, art. L224-2'] : [])]
  },
  /** VAT of a cancelled sale taken back. */
  cancelledSale: cibsOrCgi(CibsL21412, 'CIBS, art. L214-12', Cgi272, 'CGI, art. 272, 1'),
  /** VAT of an irrecoverable receivable taken back. */
  irrecoverableReceivable: cibsOrCgi(CibsL21414, 'CIBS, art. L214-14', Cgi272, 'CGI, art. 272, 1'),
  /** The 10 000 EUR threshold of sales to consumers of other member states: the place of the sale and the threshold. */
  distanceSalesThreshold: (d) => {
    const place = textInForce(CibsL23218, d) ? ['CIBS, art. L232-18', 'CIBS, art. L232-16'] : textInForce(Cgi258A, d) ? ['CGI, art. 258 A'] : null
    const threshold = textInForce(CibsL23216, d)
      ? ['CIBS, art. L232-16']
      : textInForce(Cgi259D, d) && Cgi259D.seuil({ dateAppreciationIn: d, valeurAnneePrecedenteIn: money(0), valeurAnneeEnCoursIn: money(0) }).prevu
        ? ['CGI, art. 259 D']
        : null
    return place && threshold && [...place, ...threshold]
  },
  /** Press publications at 2,1 % (1,05 % in Guadeloupe, Martinique and La Réunion). */
  pressRate: cibsOrCgi(CibsL213212, 'CIBS, art. L213-212', Cgi298Septies, 'CGI, art. 298 septies'),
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
