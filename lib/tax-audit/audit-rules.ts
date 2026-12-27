/**
 * What a tax audit asks of the books, from the modules of @kledg/law,
 * read on one day: the FEC handed over at the start of a vérification de
 * comptabilité and the fifteen days for the copies under options b and c
 * (LPF L47 A), the FEC sent within fifteen days of the notice of an examen
 * de comptabilité and the six months of the answer (LPF L47 AA), the FEC
 * fine (CGI 1729 D), the audit of the data, processing and documentation of
 * a computerised accounting (LPF L13, IV), the fine for refusing the right
 * of communication (CGI 1734), and the proof of origin, integrity and
 * legibility of invoices kept (LPF L102 B bis). Kledg keeps the books on a
 * computer system, so every company has them. Pure and client-safe.
 */

import * as Cgi_1729_d from '@kledg/law/Cgi_1729_d'
import * as Cgi_1734 from '@kledg/law/Cgi_1734'
import * as Lpf_l102_b_bis from '@kledg/law/Lpf_l102_b_bis'
import * as Lpf_l13 from '@kledg/law/Lpf_l13'
import * as Lpf_l47_a from '@kledg/law/Lpf_l47_a'
import * as Lpf_l47_aa from '@kledg/law/Lpf_l47_aa'
import { UNIT, cents, date, integer, isoDate, money, textInForce, type Versioned } from '@kledg/law/valeurs'
import { isoDaysBetween } from '@/lib/utils/date'
import type { TextSource } from '@/lib/law/text-source'

export interface AuditRules {
  asOf: string
  /** The FEC is handed over at the start of a vérification de comptabilité (LPF L47 A, I). */
  fecAtAuditStart: boolean
  /** Days to hand over the copies when the auditors plan computer processing, options b and c (LPF L47 A, II). */
  copiesDays: number
  /** Examen de comptabilité: days to send the FEC from the notice, months the administration has to answer (LPF L47 AA). */
  remote: { sendFecDays: number; answerMonths: number }
  /** CGI 1729 D: FEC not presented (the larger of the amount and the rate of the reassessed duties), FEC not sent at a remote audit. */
  fecFine: { presentationCents: number; reassessmentRatePercent: number; transmissionCents: number }
  /** LPF L13, IV: the documentation of the analyses, programming and running of the processing is presented. */
  processingDocumentationRequired: boolean
  /** CGI 1734: per request of the right of communication left unanswered, or documents not kept. */
  communicationFineCents: number
  sources: TextSource[]
}

const notHeld = (what: string, asOf: string) => new Error(`Kledg ne connaît pas ${what} en vigueur le ${asOf} : @kledg/law n’en tient pas de version à cette date.`)

const monthsBetween = (from: string, to: string) => Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7)) - (Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)))

/** Duties large enough for the rate of CGI 1729 D, I to beat its amount (above 2^31 cents). */
const PROBE_DUTIES_CENTS = 10_000_000_000

/** The article `label` in the version of `module` in force on `day`, with its page on Légifrance; none before its first version. */
function cite<Tag extends string>(label: string, module: Versioned<Tag>, day: string): TextSource[] {
  const url = textInForce(module, day)?.text?.url
  return url ? [{ label, url }] : []
}

/** The rules of a tax audit on `asOf`; throws when @kledg/law holds no version of one of them that day. */
export function auditRules(asOf: string): AuditRules {
  const day = date(asOf)
  if (!textInForce(Lpf_l47_a, asOf)) throw notHeld('l’article L47 A du LPF', asOf)
  const start = Lpf_l47_a.remiseDesFichiers({ dateAppreciationIn: day, comptabiliteInformatiseeIn: true })
  const copies = Lpf_l47_a.delaiDesCopies({ dateAppreciationIn: day, modaliteIn: Lpf_l47_a.Modalite.ParLeContribuable(UNIT), dateDepartIn: day })
  if (!textInForce(Lpf_l47_aa, asOf)) throw notHeld('l’article L47 AA du LPF', asOf)
  const remote = Lpf_l47_aa.delaiExamen({ dateAppreciationIn: day, receptionDeLAvisIn: day, receptionDeLaCopieIn: day })
  if (!textInForce(Cgi_1729_d, asOf)) throw notHeld('l’article 1729 D du CGI', asOf)
  const fec = (failure: 'presentation' | 'transmission', reassessment: boolean, dutiesCents: number) =>
    cents(
      Cgi_1729_d.amende({
        dateAppreciationIn: day,
        manquementIn: failure === 'presentation' ? Cgi_1729_d.Manquement.DefautDePresentation(UNIT) : Cgi_1729_d.Manquement.DefautDeTransmission(UNIT),
        rectificationIn: reassessment,
        droitsIn: money(dutiesCents),
      }).amende,
    )
  if (!textInForce(Lpf_l13, asOf)) throw notHeld('l’article L13 du LPF', asOf)
  const computerised = Lpf_l13.comptabiliteInformatisee({ dateAppreciationIn: day, comptabiliteInformatiseeIn: true })
  if (!textInForce(Cgi_1734, asOf)) throw notHeld('l’article 1734 du CGI', asOf)
  const communication = Cgi_1734.amendeRefusDeCommunication({ dateAppreciationIn: day, demandesNonSatisfaitesIn: integer(1), documentsNonTenusOuDetruitsIn: false })
  return {
    asOf,
    fecAtAuditStart: start.fichierDesEcrituresAuDebutDuControle,
    copiesDays: Number(copies.delaiJours),
    remote: { sendFecDays: isoDaysBetween(asOf, isoDate(remote.envoiDuFichierAuPlusTard)), answerMonths: monthsBetween(asOf, isoDate(remote.reponseDeLAdministrationAuPlusTard)) },
    fecFine: {
      presentationCents: fec('presentation', false, 0),
      reassessmentRatePercent: Math.round((fec('presentation', true, PROBE_DUTIES_CENTS) * 100) / PROBE_DUTIES_CENTS),
      transmissionCents: fec('transmission', false, 0),
    },
    processingDocumentationRequired: computerised.documentationDesTraitements,
    communicationFineCents: cents(communication.amendeParDemande),
    sources: [
      ...cite('LPF, art. L47 A', Lpf_l47_a, asOf),
      ...cite('LPF, art. L47 AA', Lpf_l47_aa, asOf),
      ...cite('CGI, art. 1729 D', Cgi_1729_d, asOf),
      ...cite('LPF, art. L13, IV', Lpf_l13, asOf),
      ...cite('CGI, art. 1734, premier alinéa', Cgi_1734, asOf),
    ],
  }
}

/**
 * LPF L102 B bis on `asOf` (`Lpf_l102_b_bis.conservationDesFactures`), from
 * what Kledg checks: each posted invoice sealed at posting (origin, through
 * a reliable audit trail), its seal and the SHA-256 of each received file
 * still matching (integrity), every received file readable (legibility).
 * `required: false` before the article is in force; `requiredFrom` is its
 * first day (`premierJour`), with its source before it.
 */
export function invoiceIntegrityRule(input: { asOf: string; unsealed: number; alteredInvoices: number; alteredFiles: number }): { required: boolean; requiredFrom: string; compliant: boolean | null; sources: TextSource[] } {
  const first = isoDate(Lpf_l102_b_bis.premierJour({}).premierJour)
  if (!textInForce(Lpf_l102_b_bis, input.asOf)) return { required: false, requiredFrom: first, compliant: null, sources: cite('LPF, art. L102 B bis', Lpf_l102_b_bis, first) }
  const law = Lpf_l102_b_bis.conservationDesFactures({
    dateAppreciationIn: date(input.asOf),
    authenticiteDeLOrigineIn: input.unsealed === 0,
    integriteDuContenuIn: input.alteredInvoices === 0 && input.alteredFiles === 0,
    lisibiliteIn: input.alteredFiles === 0,
  })
  return { required: true, requiredFrom: first, compliant: law.conforme, sources: cite('LPF, art. L102 B bis', Lpf_l102_b_bis, input.asOf) }
}
