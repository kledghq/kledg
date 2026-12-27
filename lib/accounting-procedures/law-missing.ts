/**
 * What the description of the accounting procedures needs and @kledg/law
 * does not give yet: what the doctrine expects it to cover
 * for a computerised accounting (BOI-BIC-DECLA-30-10-20-40, § 270 to 350).
 * Each rule is a function shaped like the law function expected from
 * kledghq/law, with a LAW-MISSING note: swapping it for the law is a change
 * of this file only. Pure and client-safe.
 *
 * When the document is due and how long it is kept (C. com. art. R123-172,
 * `Ccom_r123_172.documentDesProcedures`) and the retention periods come from @kledg/law
 * (Ccom_l123_22.conservation, Lpf_l102_b.conservation, and the transition
 * of loi n° 2026-534, art. 36, Loi_2026_534_36.conservation): see
 * retention.ts.
 */

import type { TextSource } from '@/lib/law/text-source'
import * as Ccom_r123_172 from '@kledg/law/Ccom_r123_172'
import { date } from '@kledg/law/valeurs'

export const R123_172: TextSource = { label: 'C. com., art. R123-172', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006257926' }
export const BOI_COMPUTERISED: TextSource = {
  label: 'BOI-BIC-DECLA-30-10-20-40, § 270 à 350',
  url: 'https://bofip.impots.gouv.fr/bofip/2899-PGP.html/identifiant=BOI-BIC-DECLA-30-10-20-40-20180720',
}

/**
 * "Un document décrivant les procédures et l'organisation comptables est
 * établi par le commerçant dès lors que le document est nécessaire à la
 * compréhension du système de traitement et à la réalisation des contrôles.
 * Ce document est conservé aussi longtemps qu'est exigée la présentation des
 * documents comptables auxquels il se rapporte." (R123-172, version of
 * 2007-03-27; `Ccom_r123_172.documentDesProcedures`). A computerised
 * accounting is understood and audited through it: Kledg reads it as
 * needed for every company whose books it keeps.
 */
// PRODUCT: a computerised accounting needs the document to be understood and audited (necessaireIn of Ccom_r123_172.documentDesProcedures), Kledg's reading
export function proceduresDocument(input: { asOf: string; computerised: boolean }): { required: boolean; keptWithBooks: boolean; sources: TextSource[] } {
  const r = Ccom_r123_172.documentDesProcedures({ dateAppreciationIn: date(input.asOf), necessaireIn: input.computerised, finPresentationDesDocumentsIn: date(input.asOf) })
  return { required: r.applicable && r.documentEtabli, keptWithBooks: r.applicable && r.conserveJusquAu.tag === 'Present', sources: [R123_172] }
}

/**
 * The topics the documentation of a computerised accounting covers, as the
 * doctrine lists them for the right of control (BOI-BIC-DECLA-30-10-20-40,
 * § 270 to 350: organisation, the processing of the data from the entry to
 * the books, the closing procedures, the archiving and the restitution of
 * the data), in the order the document follows.
 */
// DOCTRINE: the content of the documentation of a computerised accounting (BOI-BIC-DECLA-30-10-20-40, § 270 to 350; C. com. art. R123-172 sets no list): provisional, Kledg's reading of the doctrine
export function proceduresTopics(): Array<{ id: string; title: string }> {
  return [
    { id: 'organisation', title: 'Organisation et intervenants' },
    { id: 'system', title: 'Système de traitement' },
    { id: 'journals', title: 'Journaux et numérotation' },
    { id: 'sources', title: 'Origine des écritures' },
    { id: 'validation', title: 'Validation et intangibilité des écritures' },
    { id: 'periods', title: 'Clôture des périodes et des exercices' },
    { id: 'retention', title: 'Pièces justificatives et conservation' },
    { id: 'restitution', title: 'Restitution des données (FEC)' },
    { id: 'processing', title: 'Documentation des traitements informatisés' },
  ]
}
