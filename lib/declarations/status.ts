/**
 * Status of a deadline of the calendar (lib/deadlines): à faire, déposée,
 * payée, en retard or non due, from what the user recorded in the tracker
 * (declaration_statuses) and the facts other modules already hold (VAT
 * filing records, corporate tax filings and acomptes paid, the approval of
 * the accounts, a CFE avis of zero). Pure: the Échéances page uses it on
 * the client (one named import of @kledg/law, tree-shaken).
 *
 * Invariant: a fact has one home. A field another module owns (the filing
 * of a VAT return, of the 2065, an IS acompte paid, the approval and the
 * filing of the accounts) is read from it and locked in the tracker, so the
 * same fact is never entered twice and never disagrees.
 */

import * as Cgi1692 from '@kledg/law/Cgi_1692'
import * as CibsL1712 from '@kledg/law/Cibs_l171_2'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'
import type { Deadline } from '@/lib/deadlines/types'

/** What a deadline asks: a return to file, a payment, or both. */
export type DeclarationKind = 'file' | 'pay' | 'file-and-pay'

/** The VAT returns, paid when filed when @kledg/law says so (`vatPaidOnFiling`). */
const VAT_RETURNS = new Set(['tva-ca3', 'tva-ca12'])

/**
 * Kledg's classing of the other deadlines over the articles that set them
 * (IS acomptes CGI art. 1668, CVAE art. 1679 septies, CFE avis, TS...): no
 * single text says which deadline is a return, a payment or both.
 */
const DECLARATION_KINDS: Record<string, DeclarationKind> = {
  'tva-acompte': 'pay',
  'is-acompte': 'pay',
  'is-solde': 'pay',
  'is-cessation': 'file',
  liasse: 'file',
  das2: 'file',
  '2067': 'file',
  '2062': 'file',
  decloyer: 'file',
  vigilance: 'file',
  cvae: 'file',
  'cvae-acompte': 'pay',
  'cvae-solde': 'file-and-pay',
  'cfe-acompte': 'pay',
  cfe: 'pay',
  'cfe-1447c': 'file',
  'cfe-1447m': 'file',
  approbation: 'file',
  'depot-comptes': 'file',
  'ts-releve': 'file-and-pay',
  'ts-2502': 'file-and-pay',
  bpf: 'file',
  'dividendes-paiement': 'pay',
  'dividendes-2777': 'file-and-pay',
  'dividendes-ifu': 'file',
  'retenue-2494': 'file-and-pay',
  'facturation-reception': 'file',
  'facturation-emission': 'file',
  'facturation-e-reporting': 'file',
  'facturation-encaissements': 'file',
  'beneficiaires-effectifs': 'file',
  'modification-societe': 'file',
  'liberation-capital': 'pay',
  // TASCOM: 3350-SD filed with the payment (décret n° 95-85 art. 3); friches: a roll tax (CGI art. 1530, VII); C3S filed and paid together (CSS art. L137-35); 2787 with its payment (CGI ann. III art. 390)
  tascom: 'file-and-pay',
  'taxe-friches': 'pay',
  'taxe-amenagement': 'file',
  c3s: 'file-and-pay',
  'tsca-2787': 'file-and-pay',
  '3916-bis': 'file',
}

/**
 * The day the VAT of a return filed on `filedOn` is paid, when it is paid
 * on filing; null when it is not or when the law holds no rule on `asOf`.
 */
export function vatPaidOnFiling(asOf: string, filedOn: string): string | null {
  // LAW-IN-KLEDG: the payment of the VAT with the return, CIBS art. L171-2 from 2027, CGI art. 1692 until 2026.
  if (textInForce(CibsL1712, asOf)) {
    const r = CibsL1712.paiementDesImpositions({ dateAppreciationIn: date(asOf), dateDepotDeclarationIn: date(filedOn), declarationEnDouaneIn: false })
    return r.paiementAuDepot ? isoDate(r.datePaiement) : null
  }
  if (!textInForce(Cgi1692, asOf)) return null
  const r = Cgi1692.paiementDesTaxes({ dateAppreciationIn: date(asOf), dateDepotDeclarationIn: date(filedOn) })
  return r.paiementAuDepot ? isoDate(r.datePaiement) : null
}

/**
 * What a deadline asks. A CA3 or a CA12 is filed and paid together when the
 * VAT is paid on the day the return is filed (`vatPaidOnFiling`,
 * Cgi_1692 and Cibs_l171_2 of @kledg/law: CGI art. 1692, CIBS art. L171-2 from 2027), read on the day
 * of the deadline; a return on a day the law holds no rule for is a return
 * only.
 */
export function declarationKindOf(deadline: Pick<Deadline, 'ruleId' | 'date'>): DeclarationKind {
  if (VAT_RETURNS.has(deadline.ruleId)) {
    return vatPaidOnFiling(deadline.date, deadline.date) ? 'file-and-pay' : 'file'
  }
  return DECLARATION_KINDS[deadline.ruleId] ?? 'file'
}

export type DeclarationStatusCode = 'todo' | 'filed' | 'paid' | 'overdue' | 'not-due'

export const DECLARATION_STATUS_CODES = ['todo', 'filed', 'paid', 'overdue', 'not-due'] as const satisfies readonly DeclarationStatusCode[]

/** Where a fact comes from. */
export type DeclarationSource = 'vat-return' | 'corporate-tax' | 'approval' | 'local-taxes' | 'dividends' | 'registers' | 'company-changes' | 'tracker'

/** The tracker fields a source owns. */
export type LockedField = 'filedOn' | 'paidOn' | 'notDue'

/** What another module holds about a deadline. */
export interface SourceFacts {
  source: Exclude<DeclarationSource, 'tracker'>
  filedOn?: string | null
  paidOn?: string | null
  amountCents?: number | null
  notDue?: boolean
  /** The fields this module owns, locked in the tracker even when it holds no value yet. */
  locked: LockedField[]
  /** The page where the fact is recorded, relative to the company ("declarations-tva?periode=2026-09"). */
  page: string
  /** French name of that page, for the link ("Déclarations de TVA"). */
  pageLabel: string
}

/** What the user recorded in the tracker (declaration_statuses), days as yyyy-mm-dd. */
export interface TrackerRecord {
  filedOn: string | null
  paidOn: string | null
  amountCents: number | null
  notDue: boolean
  attachmentId: string | null
  attachmentName: string | null
  attachmentReference: string | null
  note: string | null
  updatedAt: string | null
  /** How the return was filed (electronic-means.ts): online, by an EDI partner, or otherwise. */
  filingMethod?: 'online' | 'edi' | 'other' | null
  /** How the tax was paid: télérèglement, direct debit, or otherwise. */
  paymentMethod?: 'online' | 'debit' | 'other' | null
  /** Day a mise en demeure to file was received (lib/late-obligations), yyyy-mm-dd. */
  formalNoticeReceivedOn?: string | null
}

export interface DeadlineStatus {
  status: DeclarationStatusCode
  label: string
  kind: DeclarationKind
  /** Nothing left to do: not due, or filed and paid as the deadline asks. */
  settled: boolean
  filedOn: string | null
  paidOn: string | null
  amountCents: number | null
  notDue: boolean
  /** The day after which the deadline is late: the online filing extension when there is one. */
  lateAfter: string
  /** Where filedOn and paidOn come from. */
  filedFrom: DeclarationSource | null
  paidFrom: DeclarationSource | null
  /** The fields another module owns, with the page where they are recorded. */
  locked: LockedField[]
  sourcePage: { page: string; label: string } | null
  record: TrackerRecord | null
}

const LABELS: Record<DeclarationStatusCode, string> = {
  todo: 'À faire',
  filed: 'Déposée',
  paid: 'Payée',
  overdue: 'En retard',
  'not-due': 'Non due',
}

/** The label of a status, worded for the deadline ("Approuvés" for the approval of the accounts). */
export function statusLabel(status: DeclarationStatusCode, ruleId: string): string {
  if (status === 'filed' && ruleId === 'approbation') return 'Approuvés'
  if (status === 'filed' && ruleId === 'depot-comptes') return 'Déposés'
  return LABELS[status]
}

/**
 * The status of a deadline on `today`:
 * - not due when the user (or a source: a CFE of zero) says so;
 * - complete when filed (a return), paid (a payment), or filed and paid (a
 *   return with a payment; filed alone completes it when the amount filed
 *   is zero): "Payée" when a payment is part of it, else "Déposée";
 * - incomplete after the day (or the online extension): "En retard";
 * - incomplete but filed (payment missing): "Déposée";
 * - otherwise "À faire".
 */
export function deriveStatus(deadline: Pick<Deadline, 'ruleId' | 'date' | 'extendedDate'>, facts: SourceFacts | null, record: TrackerRecord | null, today: string): DeadlineStatus {
  const kind = declarationKindOf(deadline)
  const locked = facts?.locked ?? []
  const pick = <K extends 'filedOn' | 'paidOn'>(field: K): { value: string | null; from: DeclarationSource | null } => {
    const fromSource = facts?.[field] ?? null
    if (fromSource) return { value: fromSource, from: facts?.source ?? null }
    if (locked.includes(field)) return { value: null, from: null }
    const fromRecord = record?.[field] ?? null
    return { value: fromRecord, from: fromRecord ? 'tracker' : null }
  }
  const filed = pick('filedOn')
  const paid = pick('paidOn')
  const amountCents = facts?.amountCents ?? record?.amountCents ?? null
  const notDue = Boolean(facts?.notDue) || (!locked.includes('notDue') && Boolean(record?.notDue))
  const lateAfter = deadline.extendedDate ?? deadline.date

  let status: DeclarationStatusCode
  let settled = notDue
  if (notDue) status = 'not-due'
  else {
    const nothingToPay = amountCents === 0
    const complete =
      kind === 'file' ? filed.value !== null : kind === 'pay' ? paid.value !== null : filed.value !== null && (paid.value !== null || nothingToPay)
    settled = complete
    if (complete) status = kind === 'file' || (kind === 'file-and-pay' && paid.value === null) ? 'filed' : 'paid'
    else if (today > lateAfter) status = 'overdue'
    else if (filed.value !== null) status = 'filed'
    else status = 'todo'
  }

  return {
    status,
    label: statusLabel(status, deadline.ruleId),
    kind,
    settled,
    filedOn: filed.value,
    paidOn: paid.value,
    amountCents,
    notDue,
    lateAfter,
    filedFrom: filed.from,
    paidFrom: paid.from,
    locked,
    sourcePage: facts ? { page: facts.page, label: facts.pageLabel } : null,
    record,
  }
}

/** A deadline of the calendar with its status. */
export type TrackedDeadline = Deadline & { status: DeadlineStatus }
