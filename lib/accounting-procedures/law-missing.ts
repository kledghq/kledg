/**
 * What the description of the accounting procedures needs and @kledg/law
 * does not give yet (0.16.0): when the document is due and how long it is
 * kept (C. com. art. R123-172), and what the doctrine expects it to cover
 * for a computerised accounting (BOI-BIC-DECLA-30-10-20-40, § 270 to 350).
 * Each rule is a function shaped like the law function expected from
 * kledghq/law, with a LAW-MISSING note: swapping it for the law is a change
 * of this file only. Pure and client-safe.
 *
 * The retention periods themselves come from @kledg/law
 * (accountingRecordsRetention, taxRecordsRetention): see retention.ts. The
 * transition of the ten years of LPF L102 B to documents still kept on
 * 2027-01-01 is here (taxRetentionWithTransition).
 */

import { taxRecordsRetention, type LawSource } from '@kledg/law'
import { addIsoMonths } from '@/lib/utils/date'

export const R123_172: LawSource = { label: 'C. com., art. R123-172', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006257926' }
export const BOI_COMPUTERISED: LawSource = {
  label: 'BOI-BIC-DECLA-30-10-20-40, § 270 à 350',
  url: 'https://bofip.impots.gouv.fr/bofip/2899-PGP.html/identifiant=BOI-BIC-DECLA-30-10-20-40-20180720',
}

/**
 * "Un document décrivant les procédures et l'organisation comptables est
 * établi par le commerçant dès lors que le document est nécessaire à la
 * compréhension du système de traitement et à la réalisation des contrôles.
 * Ce document est conservé aussi longtemps qu'est exigée la présentation des
 * documents comptables auxquels il se rapporte." (R123-172, version of
 * 2007-03-27). A computerised accounting is understood and audited through
 * it: Kledg treats it as due for every company whose books it keeps.
 */
// LAW-MISSING: the description of the accounting procedures, due when needed to understand and audit the processing system, kept as long as the accounting documents it relates to (C. com. art. R123-172, LEGIARTI000006257926): provisional, due for every computerised accounting
export function proceduresDocument(input: { computerised: boolean }): { required: boolean; keptWithBooks: true; sources: LawSource[] } {
  return { required: input.computerised, keptWithBooks: true, sources: [R123_172] }
}

/**
 * The topics the documentation of a computerised accounting covers, as the
 * doctrine lists them for the right of control (BOI-BIC-DECLA-30-10-20-40,
 * § 270 to 350: organisation, the processing of the data from the entry to
 * the books, the closing procedures, the archiving and the restitution of
 * the data), in the order the document follows.
 */
// LAW-MISSING: the content of the documentation of a computerised accounting (BOI-BIC-DECLA-30-10-20-40, § 270 to 350; C. com. art. R123-172 sets no list): provisional, Kledg's reading of the doctrine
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

export const LAW_2026_534_ART_36: LawSource = { label: 'Loi n° 2026-534 du 25 juin 2026, art. 36, II', url: 'https://www.legifrance.gouv.fr/jorf/article_jo/LEGIARTI000054312311' }
const TEN_YEARS_FROM = '2027-01-01'

/**
 * Retention under LPF art. L102 B of a document dated `asOf`, with the
 * transition of the version of 2027-01-01: taxRecordsRetention reads the
 * version in force on `asOf` and leaves open whether the ten years reach
 * earlier documents; art. 36, II of the loi n° 2026-534 applies them to
 * every document whose period expires after 2027-01-01. Such a document
 * keeps its starting day and takes the length of the new version.
 */
// LAW-MISSING: the ten years of LPF L102 B (version of 2027-01-01) apply to documents whose six-year period expires after 2027-01-01 (loi n° 2026-534 du 25 juin 2026, art. 36, II, LEGIARTI000054312311: "Le présent article s'applique aux documents et aux pièces dont le délai de conservation expire après le 1er janvier 2027."): provisional, until taxRecordsRetention takes the transition
export function taxRetentionWithTransition(input: { asOf: string }): ReturnType<typeof taxRecordsRetention> {
  const own = taxRecordsRetention(input)
  if (!own.applicable || input.asOf >= TEN_YEARS_FROM || own.keepUntil <= TEN_YEARS_FROM) return own
  const later = taxRecordsRetention({ asOf: TEN_YEARS_FROM })
  if (!later.applicable || later.years <= own.years) return own
  const keepUntil = addIsoMonths(input.asOf, later.years * 12)
  return {
    ...own,
    version: later.version,
    sources: [...later.sources, LAW_2026_534_ART_36],
    years: later.years,
    keepUntil,
    electronicFormUntil: keepUntil,
    registersKeepUntil: own.registersKeepUntil > keepUntil ? own.registersKeepUntil : keepUntil,
  }
}
