/**
 * What a tax audit asks of the books, from @kledg/law (named imports),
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

import {
  auditCopiesDeadline,
  communicationRefusalFine,
  computerisedAccountsAudit,
  fecAtAuditStart,
  fecFine,
  invoiceStorageIntegrity,
  remoteAuditDeadlines,
  type LawSource,
} from '@kledg/law'
import { isoDaysBetween } from '@/lib/utils/date'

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
  sources: LawSource[]
}

const notHeld = (what: string, asOf: string) => new Error(`Kledg ne connaît pas ${what} en vigueur le ${asOf} : @kledg/law n’en tient pas de version à cette date.`)

const monthsBetween = (from: string, to: string) => Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7)) - (Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)))

/** Duties large enough for the rate of CGI 1729 D, I to beat its amount (above 2^31 cents). */
const PROBE_DUTIES_CENTS = 10_000_000_000

/** The rules of a tax audit on `asOf`; throws when @kledg/law holds no version of one of them that day. */
export function auditRules(asOf: string): AuditRules {
  const start = fecAtAuditStart({ asOf, computerisedAccounts: true })
  if (!start.applicable) throw notHeld('l’article L47 A du LPF', asOf)
  const copies = auditCopiesDeadline({ asOf, option: 'by-the-company', from: asOf })
  if (!copies.applicable) throw notHeld('l’article L47 A du LPF', asOf)
  const remote = remoteAuditDeadlines({ asOf, noticeReceived: asOf, copyReceived: asOf })
  if (!remote.applicable) throw notHeld('l’article L47 AA du LPF', asOf)
  const presentation = fecFine({ asOf, failure: 'presentation', reassessment: false, dutiesCents: 0 })
  const withDuties = fecFine({ asOf, failure: 'presentation', reassessment: true, dutiesCents: PROBE_DUTIES_CENTS })
  const transmission = fecFine({ asOf, failure: 'transmission', reassessment: false, dutiesCents: 0 })
  if (!presentation.applicable || !withDuties.applicable || !transmission.applicable) throw notHeld('l’article 1729 D du CGI', asOf)
  const computerised = computerisedAccountsAudit({ asOf, computerisedAccounts: true })
  if (!computerised.applicable) throw notHeld('l’article L13 du LPF', asOf)
  const communication = communicationRefusalFine({ asOf, unansweredRequests: 1, documentsNotKept: false })
  if (!communication.applicable) throw notHeld('l’article 1734 du CGI', asOf)
  return {
    asOf,
    fecAtAuditStart: start.required,
    copiesDays: copies.days,
    remote: { sendFecDays: isoDaysBetween(asOf, remote.sendFecBy), answerMonths: monthsBetween(asOf, remote.answerBy) },
    fecFine: {
      presentationCents: presentation.fineCents,
      reassessmentRatePercent: Math.round((withDuties.fineCents * 100) / PROBE_DUTIES_CENTS),
      transmissionCents: transmission.fineCents,
    },
    processingDocumentationRequired: computerised.processingDocumentationRequired,
    communicationFineCents: communication.perRequestCents,
    sources: [...start.sources, ...remote.sources, ...presentation.sources, ...computerised.sources, ...communication.sources],
  }
}

/**
 * The day LPF L102 B bis enters into force: invoiceStorageIntegrity answers
 * day by day (not applicable before it) and gives no first day.
 */
// LAW-MISSING: the first day of LPF art. L102 B bis (LEGIARTI000054566884, in force 2027-01-01): invoiceStorageIntegrity is not applicable before it but does not give the day; provisional, 2027-01-01
export const INVOICE_INTEGRITY_FROM = '2027-01-01'

/**
 * LPF L102 B bis on `asOf`, from what Kledg checks: each posted invoice
 * sealed at posting (origin, through a reliable audit trail), its seal and
 * the SHA-256 of each received file still matching (integrity), every
 * received file readable (legibility). `required: false` before the
 * article is in force.
 */
export function invoiceIntegrityRule(input: { asOf: string; unsealed: number; alteredInvoices: number; alteredFiles: number }): { required: boolean; requiredFrom: string; compliant: boolean | null; sources: LawSource[] } {
  const law = invoiceStorageIntegrity({
    asOf: input.asOf,
    authenticOrigin: input.unsealed === 0,
    contentIntegrity: input.alteredInvoices === 0 && input.alteredFiles === 0,
    legibility: input.alteredFiles === 0,
  })
  if (!law.applicable) return { required: false, requiredFrom: INVOICE_INTEGRITY_FROM, compliant: null, sources: [] }
  return { required: true, requiredFrom: INVOICE_INTEGRITY_FROM, compliant: law.compliant, sources: law.sources }
}
