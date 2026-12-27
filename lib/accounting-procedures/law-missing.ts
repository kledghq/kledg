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
 * (Ccom_l123_22.conservation, Lpf_l102_b.conservation): see retention.ts. The
 * transition of the ten years of LPF L102 B to documents still kept on
 * 2027-01-01 is here (taxRetentionWithTransition).
 */

import type { TextSource } from '@/lib/law/text-source'
import * as Ccom_r123_172 from '@kledg/law/Ccom_r123_172'
import * as Lpf_l102_b from '@kledg/law/Lpf_l102_b'
import { date, int, isoDate, textInForce } from '@kledg/law/valeurs'
import { addIsoMonths } from '@/lib/utils/date'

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

/** Retention of a document dated `asOf` under LPF art. L102 B, I (Lpf_l102_b.conservation), with the version read that day. */
export interface TaxRetention {
  version: string
  sources: TextSource[]
  years: number
  keepUntil: string
  electronicFormUntil: string
  registersKeepUntil: string
}

/** Lpf_l102_b.conservation on `asOf`, and the article in the version of that day ("version 2023-2026" until the current one); null before the first version held. */
export function taxRetentionOn(asOf: string): TaxRetention | null {
  const held = textInForce(Lpf_l102_b, asOf)
  if (!held) return null
  const { from, to, url } = held.text ?? {}
  const lastYear = to ? (to.endsWith('-01-01') ? Number(to.slice(0, 4)) - 1 : Number(to.slice(0, 4))) : null
  const label = lastYear === null || !from ? 'LPF, art. L102 B, I' : `LPF, art. L102 B, I (version ${from.slice(0, 4)}-${lastYear})`
  const r = Lpf_l102_b.conservation({ dateAppreciationIn: date(asOf) })
  return {
    version: held.version,
    sources: url ? [{ label, url }] : [],
    years: int(r.dureeAnnees),
    keepUntil: isoDate(r.finDeConservation),
    electronicFormUntil: isoDate(r.finDeFormeInformatique),
    registersKeepUntil: isoDate(r.finDeConservationDesRegistres),
  }
}

export const LAW_2026_534_ART_36: TextSource = { label: 'Loi n° 2026-534 du 25 juin 2026, art. 36, II', url: 'https://www.legifrance.gouv.fr/jorf/article_jo/LEGIARTI000054312311' }
const TEN_YEARS_FROM = '2027-01-01'

/**
 * Retention under LPF art. L102 B of a document dated `asOf`, with the
 * transition of the version of 2027-01-01: Lpf_l102_b.conservation reads the
 * version in force on `asOf` and leaves open whether the ten years reach
 * earlier documents; art. 36, II of the loi n° 2026-534 applies them to
 * every document whose period expires after 2027-01-01. Such a document
 * keeps its starting day and takes the length of the new version.
 */
// LAW-MISSING: the ten years of LPF L102 B (version of 2027-01-01) apply to documents whose six-year period expires after 2027-01-01 (loi n° 2026-534 du 25 juin 2026, art. 36, II, LEGIARTI000054312311: "Le présent article s'applique aux documents et aux pièces dont le délai de conservation expire après le 1er janvier 2027."): provisional, until Lpf_l102_b.conservation takes the transition
export function taxRetentionWithTransition(input: { asOf: string }): TaxRetention | null {
  const own = taxRetentionOn(input.asOf)
  if (!own || input.asOf >= TEN_YEARS_FROM || own.keepUntil <= TEN_YEARS_FROM) return own
  const later = taxRetentionOn(TEN_YEARS_FROM)
  if (!later || later.years <= own.years) return own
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
