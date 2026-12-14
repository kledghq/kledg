/**
 * The one source of a company's legal identity mentions: what its invoices,
 * credit notes, order forms, price lists, letters and website state about it
 * (C. com. R123-237 and R123-238), built from the company record, with the
 * list of what is missing. Every document Kledg generates for a third party
 * takes its identity from here (the e-invoice of a sales invoice, its
 * Factur-X PDF, the annual accounts); the Mentions légales page shows the
 * texts to copy elsewhere. Pure and client-safe.
 *
 * The mentions of an invoice under the VAT (CGI ann. II art. 242 nonies A:
 * the VAT number, the numbering, the rates, the exemptions, the payment
 * terms) are built by lib/e-invoicing; here only the VAT number is checked,
 * since it is the company's.
 */

import { legalFormMention, MENTION_SOURCES, REGISTRY_MENTION, WEBSITE_PUBLISHER_NOTICE } from './law-missing'
import type { LawSource } from '@kledg/law'
import { parseCents } from '@/lib/utils/money'

export interface LegalMentionsAddress {
  street: string
  street2: string | null
  postalCode: string
  city: string
  country: string | null
}

export interface LegalMentionsInput {
  name: string
  legalType: string | null
  /** Share capital in cents, null when not given. */
  shareCapitalCents: number | null
  siren: string | null
  rcsCity: string | null
  /** The registered seat (headquarters address, else the company address). */
  seat: LegalMentionsAddress | null
  vatNumber: string | null
  /** Under the franchise en base: no VAT number on its invoices. */
  franchise: boolean
}

export type MentionField = 'name' | 'legalType' | 'shareCapital' | 'siren' | 'rcsCity' | 'seat' | 'vatNumber'

export interface MissingMention {
  field: MentionField
  /** In French, what is missing. */
  label: string
  /** Which documents need it. */
  usedOn: 'all' | 'invoices'
  source: LawSource
}

export interface LegalMentions {
  name: string
  /** "SAS", null when the form is unknown. */
  legalForm: string | null
  legalFormWords: string | null
  /** "au capital de 1 000 €", null when not required or not given. */
  capital: string | null
  /** "123 456 789", null without a valid SIREN. */
  siren: string | null
  /** "RCS Paris", null without the city of the greffe. */
  registry: string | null
  /** "12 rue de la Paix, 75002 Paris". */
  seat: string | null
  vatNumber: string | null
  /** BT-33 of an e-invoice and the line under the name on a document: "SAS au capital de 1 000 €, 123 456 789 RCS Paris". */
  legalInfo: string | null
  /** The texts to copy, one line per mention. */
  texts: {
    /** Invoices, order forms, price lists, advertising, letters, receipts (R123-237, R123-238), and the website, which states the same (R123-237, last paragraph). */
    documents: string
    /** Added on invoices (CGI ann. II art. 242 nonies A, I, 2°). */
    invoices: string
  }
  websitePublisherNotice: string
  missing: MissingMention[]
  /** "Mentions légales incomplètes : ..." in French, null when complete. */
  warning: string | null
  complete: boolean
  sources: LawSource[]
}

const SIREN = /^\d{9}$/

const formatSiren = (siren: string) => `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)}`

/** Whole euros, rounded down as R123-238, 4°, b allows ("1 000 €"); with cents for a SARL, whose 3° does not allow it. */
function capitalText(cents: number, roundDown: boolean): string {
  const euros = Math.trunc(cents / 100)
  const whole = String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  const rest = cents % 100
  return roundDown || rest === 0 ? `${whole} €` : `${whole},${String(rest).padStart(2, '0')} €`
}

function seatText(seat: LegalMentionsAddress): string {
  const country = seat.country && seat.country !== 'FR' ? `, ${seat.country}` : ''
  return [seat.street, seat.street2].filter((s): s is string => !!s && !!s.trim()).join(', ') + `, ${seat.postalCode} ${seat.city}${country}`
}

const trimmed = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null)

export function legalMentions(input: LegalMentionsInput): LegalMentions {
  const form = legalFormMention(input.legalType)
  const name = input.name.trim()
  const siren = input.siren && SIREN.test(input.siren) ? formatSiren(input.siren) : null
  const rcsCity = trimmed(input.rcsCity)
  const registry = rcsCity ? `${REGISTRY_MENTION} ${rcsCity}` : null
  const roundDown = input.legalType !== 'SARL' && input.legalType !== 'EURL' && input.legalType !== 'SELARL'
  const capital = form.capitalRequired && input.shareCapitalCents !== null && input.shareCapitalCents > 0 ? `au capital de ${capitalText(input.shareCapitalCents, roundDown)}` : null
  const seat = input.seat && trimmed(input.seat.street) && trimmed(input.seat.postalCode) && trimmed(input.seat.city) ? seatText(input.seat) : null
  const vatNumber = trimmed(input.vatNumber)

  const missing: MissingMention[] = []
  const miss = (field: MentionField, label: string, source: LawSource, usedOn: MissingMention['usedOn'] = 'all') => missing.push({ field, label, usedOn, source })
  if (!name) miss('name', 'la dénomination sociale', MENTION_SOURCES.R123_238)
  if (!form.initials) miss('legalType', 'la forme juridique', MENTION_SOURCES.R123_238)
  if (form.capitalRequired && !capital) miss('shareCapital', 'le montant du capital social', MENTION_SOURCES.R123_238)
  if (!siren) miss('siren', 'le numéro SIREN', MENTION_SOURCES.R123_237)
  if (!registry) miss('rcsCity', 'la ville du greffe d’immatriculation (RCS)', MENTION_SOURCES.R123_237)
  if (!seat) miss('seat', 'l’adresse du siège social', MENTION_SOURCES.R123_237)
  if (!input.franchise && !vatNumber) miss('vatNumber', 'le numéro de TVA intracommunautaire', MENTION_SOURCES.CGI_242_NONIES_A, 'invoices')

  const formAndCapital = [form.initials, capital].filter(Boolean).join(' ') || null
  // "930 000 120 RCS Paris" (R123-237, 1° and 2°); the SIREN named as such while the city is missing
  const registration = siren ? (registry ? `${siren} ${registry}` : `SIREN ${siren}`) : null
  const legalInfo = [formAndCapital, registration].filter(Boolean).join(', ') || null

  const identity = [name, formAndCapital].filter(Boolean).join(', ')
  const placeholder = (text: string | null, what: string) => text ?? `[${what}]`
  const documents = [
    identity || placeholder(null, 'dénomination sociale'),
    form.initials ? null : placeholder(null, 'forme juridique'),
    form.capitalRequired && !capital ? placeholder(null, 'capital social') : null,
    `${placeholder(siren, 'SIREN')} ${placeholder(registry, 'RCS et ville du greffe')}`,
    `Siège social : ${placeholder(seat, 'adresse du siège social')}`,
  ].filter((l): l is string => l !== null)
  const invoices = input.franchise ? 'TVA non applicable (franchise en base) : pas de numéro de TVA à indiquer.' : `N° de TVA intracommunautaire : ${placeholder(vatNumber, 'numéro de TVA')}`

  return {
    name,
    legalForm: form.initials,
    legalFormWords: form.words,
    capital,
    siren,
    registry,
    seat,
    vatNumber,
    legalInfo,
    texts: { documents: documents.join('\n'), invoices },
    websitePublisherNotice: WEBSITE_PUBLISHER_NOTICE,
    missing,
    warning: missing.length ? `Mentions légales incomplètes : renseignez ${joinFr(missing.map((m) => m.label))}.` : null,
    complete: missing.length === 0,
    sources: [MENTION_SOURCES.R123_237, MENTION_SOURCES.R123_238, MENTION_SOURCES.D123_235, MENTION_SOURCES.CGI_242_NONIES_A],
  }
}

/** "a, b et c". */
function joinFr(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`
}

/** The input of legalMentions from a company row (Prisma Decimal share capital, addresses). */
export function legalMentionsInputOf(company: {
  name: string
  legalType: string | null
  shareCapital: { toString(): string } | null
  siren: string | null
  rcsCity: string | null
  vatNumber: string | null
  headquartersAddress: LegalMentionsAddress | null
  address: LegalMentionsAddress | null
}, franchise: boolean): LegalMentionsInput {
  return {
    name: company.name,
    legalType: company.legalType,
    shareCapitalCents: company.shareCapital === null ? null : parseCents(company.shareCapital),
    siren: company.siren,
    rcsCity: company.rcsCity,
    seat: company.headquartersAddress ?? company.address,
    vatNumber: company.vatNumber,
    franchise,
  }
}
