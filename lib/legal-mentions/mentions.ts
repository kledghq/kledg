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
 *
 * Which mentions, the words or initials of the form, whether the capital is
 * stated and rounded down, and the word "RCS" come from
 * businessPapersMentions of @kledg/law (R123-237 from 2022-05-15,
 * R123-238).
 */

import { businessPapersMentions, type BusinessPaperMention, type LawSource, type PapersLegalForm } from '@kledg/law'
import { legalFormName, legalFormTag } from '@/lib/companies/legal-forms'
import { inForce, lawToday } from '@/lib/utils/law-format'
import { parseCents } from '@/lib/utils/money'
import { MENTION_SOURCES, WEBSITE_PUBLISHER_NOTICE } from './law-missing'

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
  /** Day of the law read (yyyy-mm-dd); today in France by default. */
  asOf?: string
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
    /** Invoices, order forms, price lists, advertising, letters, receipts (R123-237, R123-238). */
    documents: string
    /** The website: "RCS" and the city of the greffe with the SIREN, and the seat (R123-237, last but one paragraph). */
    website: string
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

/**
 * The form of R123-238 a company's documents follow: the forms the article
 * names (an SASU is an SAS, an EURL a SARL); a société d'exercice libéral
 * takes the rules of its commercial model (SELARL a SARL, SELAS an SAS) and
 * a société civile none, outside the article and the simple case.
 */
const PAPERS_FORMS: Record<string, PapersLegalForm> = { SAS: 'SAS', SASU: 'SASU', SARL: 'SARL', EURL: 'EURL', SA: 'SA', SCA: 'SCA', SNC: 'SNC', SCS: 'SCS', SELARL: 'SARL', SELAS: 'SAS' }
/** Forms the article does not name: their own tag next to the name (Kledg's, lib/companies/legal-forms). */
const OUTSIDE_ARTICLE = new Set(['SELARL', 'SELAS', 'SCI'])

function formOf(legalType: string | null, law: { legalForm: { words: string; initials: string } | null }): { initials: string | null; words: string | null } {
  if (legalType && OUTSIDE_ARTICLE.has(legalType)) return { initials: legalFormTag(legalType), words: legalFormName(legalType)?.toLowerCase() ?? null }
  return { initials: law.legalForm?.initials ?? null, words: law.legalForm?.words ?? null }
}

export function legalMentions(input: LegalMentionsInput): LegalMentions {
  const asOf = input.asOf ?? lawToday()
  const capitalCents = input.shareCapitalCents !== null && input.shareCapitalCents > 0 ? input.shareCapitalCents : undefined
  const law = inForce(businessPapersMentions({ asOf, form: (input.legalType && PAPERS_FORMS[input.legalType]) || 'other', capitalCents }), 'Mentions des papiers d’affaires (C. com., art. R123-237 et R123-238)')
  const R123_237 = law.sources.find((s) => s.label.includes('R123-237')) as LawSource
  const R123_238 = law.sources.find((s) => s.label.includes('R123-238')) as LawSource
  const form = { ...formOf(input.legalType, law), capitalRequired: law.capitalRequired }
  const name = input.name.trim()
  const siren = input.siren && SIREN.test(input.siren) ? formatSiren(input.siren) : null
  const rcsCity = trimmed(input.rcsCity)
  const registry = rcsCity ? `${law.registryWord} ${rcsCity}` : null
  const capital = law.capitalStatedCents !== null && law.capitalStatedCents > 0 ? `au capital de ${capitalText(law.capitalStatedCents, law.capitalRoundingDownAllowed)}` : null
  const seat = input.seat && trimmed(input.seat.street) && trimmed(input.seat.postalCode) && trimmed(input.seat.city) ? seatText(input.seat) : null
  const vatNumber = trimmed(input.vatNumber)

  const missing: MissingMention[] = []
  const miss = (field: MentionField, label: string, source: LawSource, usedOn: MissingMention['usedOn'] = 'all') => missing.push({ field, label, usedOn, source })
  if (!name) miss('name', 'la dénomination sociale', R123_238)
  if (!form.initials) miss('legalType', 'la forme juridique', R123_238)
  if (form.capitalRequired && !capital) miss('shareCapital', 'le montant du capital social', R123_238)
  if (law.documents.includes('siren') && !siren) miss('siren', 'le numéro SIREN', R123_237)
  if (law.documents.includes('rcs') && !registry) miss('rcsCity', 'la ville du greffe d’immatriculation (RCS)', R123_237)
  if (law.documents.includes('seat') && !seat) miss('seat', 'l’adresse du siège social', R123_237)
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
  // The website: "RCS" and the city with the SIREN (R123-237, 1° and 2°), and the seat (3°); the 5°, 8° and 9° concern foreign companies, EIRL and EI
  const websiteLine: Partial<Record<BusinessPaperMention, string>> = {
    siren: `${placeholder(siren, 'SIREN')} ${placeholder(registry, 'RCS et ville du greffe')}`,
    seat: `Siège social : ${placeholder(seat, 'adresse du siège social')}`,
  }
  const website = [name || placeholder(null, 'dénomination sociale'), ...law.website.flatMap((m) => (websiteLine[m] ? [websiteLine[m]] : []))]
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
    texts: { documents: documents.join('\n'), website: website.join('\n'), invoices },
    websitePublisherNotice: WEBSITE_PUBLISHER_NOTICE,
    missing,
    warning: missing.length ? `Mentions légales incomplètes : renseignez ${joinFr(missing.map((m) => m.label))}.` : null,
    complete: missing.length === 0,
    sources: [R123_237, R123_238, MENTION_SOURCES.D123_235, MENTION_SOURCES.CGI_242_NONIES_A],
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
