/**
 * The rules of the mentions a company carries on its business papers and
 * its website that @kledg/law does not give yet (0.14.0 holds the invoice
 * mentions of the VAT and of the payment terms, nothing of C. com. R123-237
 * or R123-238). Each one is isolated here, behind a function shaped like the
 * law function expected from kledghq/law, with a LAW-MISSING note: swapping a
 * provisional value for the law is a change of this file only. Pure and
 * client-safe.
 *
 * Texts read (local LEGI extract of DILA, in force on 2026-12-14):
 * - C. com. art. R123-237 (LEGIARTI000045710304, version of décret
 *   n° 2022-725): the SIREN, "RCS" and the city of the greffe, the seat, on
 *   invoices, order forms, price lists, advertising, letters and receipts;
 *   on the website "RCS" and the city, the SIREN and the seat;
 * - C. com. art. R123-238 (LEGIARTI000006259054): the name preceded or
 *   followed by the legal form, and for a SARL or a société par actions the
 *   share capital, which may be rounded down to the euro (4°, b);
 * - C. com. art. D123-235 (LEGIARTI000046078791): the numéro unique
 *   d'identification is the SIREN;
 * - C. com. art. L227-1 (LEGIARTI000048535177): an SASU is an SAS with an
 *   associé unique, so its form reads "SAS" (R123-238, 4°, a).
 * Not held locally: loi n° 2004-575 (LCEN), whose identification of the
 * publisher of a website is only pointed to, never written by Kledg.
 */

import type { LawSource } from '@kledg/law'

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const article = (label: string, id: string): LawSource => ({ label, url: `${ARTICLE}${id}` })

export const MENTION_SOURCES = {
  R123_237: article('C. com., art. R123-237', 'LEGIARTI000045710304'),
  R123_238: article('C. com., art. R123-238', 'LEGIARTI000006259054'),
  D123_235: article('C. com., art. D123-235', 'LEGIARTI000046078791'),
  CGI_242_NONIES_A: article('CGI, annexe II, art. 242 nonies A', 'LEGIARTI000050811276'),
} as const satisfies Record<string, LawSource>

export interface LegalFormMention {
  /** The initials the article allows ("SAS"), null when Kledg does not hold the form's mention. */
  initials: string | null
  /** The words the article gives ("société par actions simplifiée"). */
  words: string | null
  /** The share capital is stated (R123-238, 3° and 4°, b). */
  capitalRequired: boolean
}

/**
 * The legal form a company's documents state next to its name, and whether
 * they state its share capital (C. com. R123-238): SNC and SCS their form
 * only (1°, 2°); a SARL, and so an EURL, "SARL" and its capital (3°); a
 * société par actions, SA, SAS (an SASU included, L227-1) or SCA, its form
 * and its capital (4°). The sociétés d'exercice libéral and the sociétés
 * civiles are outside the article and the simple case: their tag, with the
 * capital of their commercial model (SELARL like a SARL, SELAS like an SAS).
 */
// LAW-MISSING: the mention of the legal form and of the share capital on business papers by legal form (expected from kledghq/law as "businessPapersMentions", C. com. R123-238): provisional table below, from the words of the article
export function legalFormMention(legalType: string | null): LegalFormMention {
  switch (legalType) {
    case 'SAS':
    case 'SASU':
      return { initials: 'SAS', words: 'société par actions simplifiée', capitalRequired: true }
    case 'SARL':
    case 'EURL':
      return { initials: 'SARL', words: 'société à responsabilité limitée', capitalRequired: true }
    case 'SA':
      return { initials: 'SA', words: 'société anonyme', capitalRequired: true }
    case 'SCA':
      return { initials: 'SCA', words: 'société en commandite par actions', capitalRequired: true }
    case 'SNC':
      return { initials: 'SNC', words: 'société en nom collectif', capitalRequired: false }
    case 'SCS':
      return { initials: 'SCS', words: 'société en commandite simple', capitalRequired: false }
    case 'SELARL':
      return { initials: 'SELARL', words: 'société d’exercice libéral à responsabilité limitée', capitalRequired: true }
    case 'SELAS':
      return { initials: 'SELAS', words: 'société d’exercice libéral par actions simplifiée', capitalRequired: true }
    case 'SCI':
      return { initials: 'SCI', words: 'société civile immobilière', capitalRequired: false }
    default:
      return { initials: null, words: null, capitalRequired: false }
  }
}

/** The words before the city of the greffe (R123-237, 2°). */
// LAW-MISSING: the wording of the registration mention, "RCS" followed by the city of the greffe (expected from kledghq/law as "businessPapersMentions", C. com. R123-237, 2°): provisional, the word of the article
export const REGISTRY_MENTION = 'RCS'

/**
 * What the website of a registered company states (R123-237, last
 * paragraph): "RCS" and the city of the greffe, the SIREN (1°) and the seat
 * (3°); 5°, 8° and 9° concern foreign companies, EIRL and EI, outside the
 * simple case. The name and the legal form with the capital follow from
 * R123-238 ("annonces et publications diverses").
 */
// LAW-MISSING: the list of the mentions of a website (expected from kledghq/law as "businessPapersMentions", C. com. R123-237, last paragraph): provisional, SIREN, RCS and city, seat, with the name, form and capital of R123-238
export const WEBSITE_MENTIONS = ['siren', 'rcs', 'seat', 'name', 'legalForm', 'capital'] as const

/**
 * The publisher of a website also identifies itself under the LCEN (loi
 * n° 2004-575 du 21 juin 2004): contact details, director of the
 * publication, host. Kledg does not hold the text: the page names the
 * obligation without writing it.
 */
// LAW-MISSING: the identification of the publisher and of the host of a website (loi n° 2004-575, LCEN; text not held locally): provisional, a pointer only, no wording
export const WEBSITE_PUBLISHER_NOTICE =
  'La loi pour la confiance dans l’économie numérique (loi n° 2004-575 du 21 juin 2004) demande aussi d’identifier sur le site l’éditeur (coordonnées), le directeur de la publication et l’hébergeur. Kledg ne tient pas ces informations : ajoutez-les.'
