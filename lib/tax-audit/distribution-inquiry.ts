/**
 * The answer to a request of CGI art. 117 (pure, server and client): the
 * administration found distributed income beyond the distributions the
 * company declared (CGI 116) and invites it to name, within thirty days,
 * the beneficiaries of the excess. In the simple case of a SASU the excess
 * is the sums put at the associé's disposal, presumed distributed (CGI
 * 111, a): the associés' current accounts (455) in debit.
 *
 * For each exercice the request may cover (those that started on or before
 * the day it was received, at most the last four), the debit balance of
 * each current account at the closing (or on the day of receipt for the
 * exercice in progress). Each account is attributed to an associé of the
 * share register: the one whose name its label holds, else the associé
 * unique; otherwise it stays "à attribuer". A beneficiary's amount is the
 * largest of those balances (a balance carried from one closing to the next
 * is the same sums, not new ones). The excess the administration stated
 * and not explained by the accounts is shown "à attribuer" too.
 *
 * Sources: CGI art. 111, a; 116; 117; 1759 (@kledg/law:
 * Cgi_117.excedentDeDistribution, Cgi_1759.amende).
 */

import * as Cgi_117 from '@kledg/law/Cgi_117'
import * as Cgi_1759 from '@kledg/law/Cgi_1759'
import { cents, date, isoDate, money, textInForce } from '@kledg/law/valeurs'
import { ValidationError } from '@/lib/accounting/errors'
import { isoDaysBetween } from '@/lib/utils/date'
import { bpRound } from '@/lib/law/numbers'

export type InquiryStatus = 'open' | 'late' | 'answered'

export const INQUIRY_STATUS_LABELS: Record<InquiryStatus, string> = { open: 'À répondre', late: 'En retard', answered: 'Répondu' }

export interface InquiryHolder {
  id: string
  name: string
  address: string | null
  kind: 'natural' | 'legal'
}

/** The debit balance of a current account (455) at the end of an exercice (positive: debit). */
export interface CurrentAccountClosing {
  year: number
  /** Closing day, or the day of receipt for the exercice in progress. */
  asOf: string
  code: string
  label: string
  debitCents: number
}

export interface InquiryBeneficiary {
  /** Shareholder id; null: sums not attributed to an associé. */
  holderId: string | null
  name: string
  address: string | null
  amountCents: number
  /** The accounts and closings the amount comes from. */
  details: Array<{ year: number; asOf: string; code: string; label: string; debitCents: number }>
}

export interface InquiryFigures {
  dueOn: string
  status: InquiryStatus
  beneficiaries: InquiryBeneficiary[]
  attributedCents: number
  /** Sums not attributed: accounts no associé matches, and the excess stated beyond the accounts. */
  unattributedCents: number
  /** The fine of CGI 1759 if the beneficiaries are not named (on all the sums at stake). */
  fineAtStakeCents: number
  fineRateBp: number
}

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** The associé an account label names (last word of the name, 3 letters at least), else the associé unique. */
export function holderOfAccount(label: string, holders: readonly InquiryHolder[]): InquiryHolder | null {
  const text = ` ${normalize(label)} `
  const named = holders.filter((h) => {
    const words = normalize(h.name).split(' ').filter((w) => w.length >= 3)
    return words.length > 0 && words.some((w) => text.includes(` ${w} `))
  })
  if (named.length === 1) return named[0]
  if (named.length === 0 && holders.length === 1) return holders[0]
  return null
}

/** The last day to answer a request received on `receivedOn` (CGI 117, `Cgi_117.excedentDeDistribution`). */
export function dueOnOf(receivedOn: string): string {
  if (!textInForce(Cgi_117, receivedOn)) throw new ValidationError(`Kledg ne connaît pas le délai de réponse en vigueur le ${receivedOn}.`)
  const day = date(receivedOn)
  return isoDate(Cgi_117.excedentDeDistribution({ dateAppreciationIn: day, receptionDeLInvitationIn: day, dateDeReponseIn: day, refusIn: false, sommesNonDesigneesIn: money(0), declareesSpontanementIn: false }).dateLimite)
}

export function inquiryStatus(input: { dueOn: string; answeredOn: string | null; today: string }): InquiryStatus {
  if (input.answeredOn) return 'answered'
  return input.today > input.dueOn ? 'late' : 'open'
}

export function inquiryFigures(input: {
  dueOn: string
  answeredOn: string | null
  today: string
  statedCents: number | null
  holders: readonly InquiryHolder[]
  closings: readonly CurrentAccountClosing[]
}): InquiryFigures {
  const byHolder = new Map<string, InquiryBeneficiary>()
  for (const c of input.closings) {
    if (c.debitCents <= 0) continue
    const holder = holderOfAccount(c.label, input.holders)
    const key = holder ? holder.id : `account:${c.code}`
    const row = byHolder.get(key) ?? { holderId: holder?.id ?? null, name: holder?.name ?? `À attribuer (compte ${c.code} ${c.label})`, address: holder?.address ?? null, amountCents: 0, details: [] }
    row.details.push({ year: c.year, asOf: c.asOf, code: c.code, label: c.label, debitCents: c.debitCents })
    byHolder.set(key, row)
  }
  const rows = [...byHolder.values()].map((b) => {
    // The largest closing balance of each account, added up across the accounts of the beneficiary
    const perAccount = new Map<string, number>()
    for (const d of b.details) perAccount.set(d.code, Math.max(perAccount.get(d.code) ?? 0, d.debitCents))
    return { ...b, amountCents: [...perAccount.values()].reduce((sum, v) => sum + v, 0), details: b.details.sort((x, y) => x.year - y.year || x.code.localeCompare(y.code)) }
  })
  const attributed = rows.filter((b) => b.holderId !== null)
  const attributedCents = attributed.reduce((sum, b) => sum + b.amountCents, 0)
  const unexplainedCents = input.statedCents !== null ? Math.max(0, input.statedCents - rows.reduce((sum, b) => sum + b.amountCents, 0)) : 0
  const beneficiaries = [...attributed, ...rows.filter((b) => b.holderId === null)]
  if (unexplainedCents > 0) beneficiaries.push({ holderId: null, name: 'À attribuer (excédent constaté par l’administration, non expliqué par les comptes courants)', address: null, amountCents: unexplainedCents, details: [] })
  const unattributedCents = beneficiaries.filter((b) => b.holderId === null).reduce((sum, b) => sum + b.amountCents, 0)
  const totalCents = Math.max(input.statedCents ?? 0, attributedCents + unattributedCents)
  // The fine of CGI 1759 as it stands on the last day to answer
  if (!textInForce(Cgi_1759, input.dueOn)) throw new ValidationError(`Kledg ne connaît pas l’amende de l’article 1759 du CGI en vigueur le ${input.dueOn}.`)
  if (totalCents < 0) throw new RangeError(`sumsCents must be zero or more, got ${totalCents}`)
  const fine = Cgi_1759.amende({ dateAppreciationIn: date(input.dueOn), sommesIn: money(totalCents), declareesSpontanementIn: false })
  return {
    dueOn: input.dueOn,
    status: inquiryStatus(input),
    beneficiaries,
    attributedCents,
    unattributedCents,
    fineAtStakeCents: cents(fine.amende),
    fineRateBp: bpRound(fine.taux),
  }
}

/** Days to answer a request received on `receivedOn` (CGI 117), for the copy. */
export const answerDays = (receivedOn: string) => isoDaysBetween(receivedOn, dueOnOf(receivedOn))
