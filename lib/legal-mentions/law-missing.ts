/**
 * The articles the Mentions légales page cites besides those of @kledg/law.
 * Pure and client-safe. The mentions of the business papers and of the
 * website (C. com. R123-237 and R123-238) come from Ccom_r123_237.mentions, Ccom_r123_238.mentionDeLaForme
 * of @kledg/law, the publisher notice of the website (LCEN, art. 1-1) from
 * Loi_2004_575_1_1.mentionsDeLEditeur (lib/legal-mentions/mentions.ts); only the words
 * of the liquidation mention (R123-237, 4°) are missing from the law.
 *
 * Texts read (local LEGI extract of DILA, in force on 2026-12-14):
 * - C. com. art. D123-235 (LEGIARTI000046078791): the numéro unique
 *   d'identification is the SIREN;
 * - CGI, annexe II, art. 242 nonies A: the VAT number on the invoices.
 */

import type { TextSource } from '@/lib/law/text-source'

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const article = (label: string, id: string): TextSource => ({ label, url: `${ARTICLE}${id}` })

/** Articles the page cites besides those of @kledg/law. */
export const MENTION_SOURCES = {
  D123_235: article('C. com., art. D123-235', 'LEGIARTI000046078791'),
  CGI_242_NONIES_A: article('CGI, annexe II, art. 242 nonies A', 'LEGIARTI000050811276'),
} as const satisfies Record<string, TextSource>

/**
 * The words of the mention of R123-237, 4°: "le cas échéant, la mention
 * qu'elle est en état de liquidation". Ccom_r123_237.mentions, Ccom_r123_238.mentionDeLaForme of @kledg/law
 * says when it is due ('liquidation') but not its words; Kledg writes
 * "société en liquidation" after the identity.
 */
// LAW-MISSING: the words of the mention of a company in liquidation on its papers (C. com. art. R123-237, 4°, LEGIARTI000045710304; expected from businessPapersMentions as a wording): provisional, "société en liquidation"
export const LIQUIDATION_MENTION = 'société en liquidation'
