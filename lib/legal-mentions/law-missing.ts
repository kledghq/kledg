/**
 * The articles the Mentions légales page cites besides those of @kledg/law.
 * Pure and client-safe. The mentions of the business papers and of the
 * website (C. com. R123-237 and R123-238) come from businessPapersMentions
 * of @kledg/law, the publisher notice of the website (LCEN, art. 1-1) from
 * websitePublisherNotice (lib/legal-mentions/mentions.ts): nothing is
 * missing from the law here any more.
 *
 * Texts read (local LEGI extract of DILA, in force on 2026-12-14):
 * - C. com. art. D123-235 (LEGIARTI000046078791): the numéro unique
 *   d'identification is the SIREN;
 * - CGI, annexe II, art. 242 nonies A: the VAT number on the invoices.
 */

import type { LawSource } from '@kledg/law'

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const article = (label: string, id: string): LawSource => ({ label, url: `${ARTICLE}${id}` })

/** Articles the page cites besides those of @kledg/law. */
export const MENTION_SOURCES = {
  D123_235: article('C. com., art. D123-235', 'LEGIARTI000046078791'),
  CGI_242_NONIES_A: article('CGI, annexe II, art. 242 nonies A', 'LEGIARTI000050811276'),
} as const satisfies Record<string, LawSource>
