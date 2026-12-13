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

import {
  cibsVatEntryIntoForce,
  distanceSalePlace,
  distanceSalesThreshold,
  intraEuVatDueDate,
  pressVatRate,
  servicePlace,
  vatDeductionDue,
  vatDeductionRule,
  vatDueRule,
  vatLiablePerson,
  vatRecoveryOnUnpaidSale,
  type Dated,
} from '@kledg/law'
import { formatLawDay, lawToday } from '@/lib/utils/law-format'

/**
 * First day of the CIBS articles on VAT: the entry into force of ordonnance
 * n° 2025-1247 by the wording of its art. 49 in force today (@kledg/law
 * cibsVatEntryIntoForce).
 */
export const CIBS_VAT_FROM: string = (() => {
  const today = lawToday()
  const law = cibsVatEntryIntoForce(today)
  if (!law.applicable) throw new Error(`Ordonnance n° 2025-1247, art. 49: no rule of @kledg/law on ${today}`)
  return law.entryIntoForce
})()

/** Last day of the CGI articles, the day before: cited when the law holds no rule on the day asked. */
const LAST_CGI_DAY = new Date(Date.parse(`${CIBS_VAT_FROM}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

type Sources = (asOf: string) => Dated<unknown>[]

/** For each citation, the rules of @kledg/law whose sources name the articles; the first source of each rule is cited, unless `all`. */
const RULES = {
  /** A service between taxable persons is taxed where the customer is established. */
  servicePlace: { rules: (asOf) => [servicePlace({ asOf, customerTaxable: true, seat: 'france' })] },
  /** The customer owes the VAT of a supplier not established in France. */
  customerLiable: {
    rules: (asOf) => [vatLiablePerson({ asOf, operation: 'service_b2b', supplierEstablishedInFrance: false, customerTaxable: true, customerIdentifiedInFrance: true })],
  },
  /** When the VAT the customer owes on such a service is due: its performance, or an advance payment. */
  reverseChargedServiceDue: { rules: (asOf) => [vatDueRule({ asOf, operation: 'reverse_charged_services' })] },
  /** VAT of a supply of goods: due on delivery, and on advance payments. */
  goodsDue: { rules: (asOf) => [vatDueRule({ asOf, operation: 'goods' })] },
  /** VAT of an intra-Community acquisition: due on the 15th of the next month, or on the invoice. */
  intraEuAcquisitionDue: { rules: (asOf) => [intraEuVatDueDate({ supplyDate: asOf })] },
  /** The right to deduct arises when the tax is due at the supplier (from 2027: and is due once the invoice is held, L224-2, a rule the law has not before). */
  deductionBirth: {
    rules: (asOf) => {
      const due = vatDeductionDue({ asOf, vatDue: true, documentHeld: true })
      return [vatDeductionRule({ asOf, operation: 'services' }), ...(due.applicable ? [due] : [])]
    },
  },
  /** VAT of a cancelled sale taken back. */
  cancelledSale: { rules: (asOf) => [vatRecoveryOnUnpaidSale({ asOf, event: 'cancelled', invoiceCorrected: true, vatCents: 0 })] },
  /** VAT of an irrecoverable receivable taken back. */
  irrecoverableReceivable: { rules: (asOf) => [vatRecoveryOnUnpaidSale({ asOf, event: 'irrecoverable', invoiceCorrected: true, vatCents: 0 })] },
  /** The 10 000 EUR threshold of sales to consumers of other member states: the place of the sale and the threshold. */
  distanceSalesThreshold: {
    all: true,
    rules: (asOf) => [
      distanceSalePlace({ asOf, previousYearCents: 0, currentYearCents: 0, direction: 'from_france' }),
      distanceSalesThreshold({ asOf, previousYearCents: 0, currentYearCents: 0 }),
    ],
  },
  /** Press publications at 2,1 % (1,05 % in Guadeloupe, Martinique and La Réunion). */
  pressRate: { rules: (asOf) => [pressVatRate({ asOf, territory: 'mainland', conditionsMet: true })] },
} satisfies Record<string, { rules: Sources; all?: boolean }>

export type VatCitationKey = keyof typeof RULES

/** The articles the rules cite on a day ("CGI art. 259 D"), or null when one of them holds no rule that day. */
function articlesOn(key: VatCitationKey, day: string): string[] | null {
  const def: { rules: Sources; all?: boolean } = RULES[key]
  const results = def.rules(day)
  if (results.some((r) => !r.applicable || r.sources.length === 0)) return null
  const labels = results.flatMap((r) => (r.applicable ? (def.all ? r.sources : r.sources.slice(0, 1)).map((s) => s.label) : []))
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
