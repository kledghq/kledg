/**
 * The mentions a company carries on its website that @kledg/law does not
 * give (0.19.0): the identification of the publisher under the LCEN. Pure
 * and client-safe. The mentions of the business papers and of the website
 * of C. com. R123-237 and R123-238 come from businessPapersMentions of
 * @kledg/law (lib/legal-mentions/mentions.ts).
 *
 * Texts read (local LEGI extract of DILA, in force on 2026-12-14):
 * - C. com. art. D123-235 (LEGIARTI000046078791): the numéro unique
 *   d'identification is the SIREN;
 * - CGI, annexe II, art. 242 nonies A: the VAT number on the invoices.
 * Not held locally: loi n° 2004-575 (LCEN), whose identification of the
 * publisher of a website is only pointed to, never written by Kledg.
 */

import type { LawSource } from '@kledg/law'

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const article = (label: string, id: string): LawSource => ({ label, url: `${ARTICLE}${id}` })

/** Articles the page cites besides those of @kledg/law. */
export const MENTION_SOURCES = {
  D123_235: article('C. com., art. D123-235', 'LEGIARTI000046078791'),
  CGI_242_NONIES_A: article('CGI, annexe II, art. 242 nonies A', 'LEGIARTI000050811276'),
} as const satisfies Record<string, LawSource>

/**
 * The publisher of a website also identifies itself under the LCEN (loi
 * n° 2004-575 du 21 juin 2004): contact details, director of the
 * publication, host. Kledg does not hold the text: the page names the
 * obligation without writing it.
 */
// LAW-MISSING: the identification of the publisher and of the host of a website (loi n° 2004-575, LCEN; text not held locally): provisional, a pointer only, no wording
export const WEBSITE_PUBLISHER_NOTICE =
  'La loi pour la confiance dans l’économie numérique (loi n° 2004-575 du 21 juin 2004) demande aussi d’identifier sur le site l’éditeur (coordonnées), le directeur de la publication et l’hébergeur. Kledg ne tient pas ces informations : ajoutez-les.'
