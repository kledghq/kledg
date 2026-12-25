/**
 * What the declarations tracker needs and @kledg/law (0.24.0) does not
 * give: which returns of the calendar a company at the corporate tax files
 * online and which taxes it pays by télérèglement or direct debit. The
 * surcharge for not doing so is Cgi_1738.majorationTeleprocedure of @kledg/law
 * (CGI art. 1738, 1). Article ids in force on 2026-12-14; VAT moves to the
 * CIBS on 2027-01-01. Pure and client-safe.
 */

import type { TextSource } from '@/lib/law/text-source'

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

export const ELECTRONIC_MEANS_SOURCES: TextSource[] = [
  { label: 'CGI, art. 1649 quater B quater', url: `${ARTICLE}LEGIARTI000051764508` },
  { label: 'CGI, art. 1681 septies', url: `${ARTICLE}LEGIARTI000051764486` },
  { label: 'CGI, art. 1695 quater', url: `${ARTICLE}LEGIARTI000025170086` },
]

// LAW-MISSING: the returns a company at the corporate tax files online (CGI art. 1649 quater B quater; expected from kledghq/law as "electronicFilingRequired"): provisional, the DGFiP returns of the calendar (VAT, results, 2067, 2062, DAS2, DECLOYER, CVAE, taxe sur les salaires, 2777, IFU)
export const ELECTRONIC_FILING_RULES: ReadonlySet<string> = new Set([
  'tva-ca3',
  'tva-ca12',
  'liasse',
  'is-cessation',
  '2067',
  '2062',
  'das2',
  'decloyer',
  'cvae',
  'cvae-solde',
  'ts-releve',
  'ts-2502',
  'dividendes-2777',
  'dividendes-ifu',
])

// LAW-MISSING: the taxes a company at the corporate tax pays by télérèglement or direct debit (CGI art. 1681 septies, 1695 quater, 1681 sexies; expected from kledghq/law as "electronicPaymentRequired"): provisional, VAT, IS, CVAE, CFE, taxe sur les salaires, prélèvement 2777
export const ELECTRONIC_PAYMENT_RULES: ReadonlySet<string> = new Set([
  'tva-ca3',
  'tva-ca12',
  'tva-acompte',
  'is-acompte',
  'is-solde',
  'cvae-acompte',
  'cvae-solde',
  'cfe-acompte',
  'cfe',
  'ts-releve',
  'ts-2502',
  'dividendes-2777',
])
