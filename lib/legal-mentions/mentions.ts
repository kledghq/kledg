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
 * stated and rounded down come from Ccom_r123_237.mentions and
 * Ccom_r123_238.mentionDeLaForme of @kledg/law (R123-237 from 2022-05-15,
 * R123-238). What the publisher of the company's website shows (LCEN, art.
 * 1-1) comes from Loi_2004_575_1_1.mentionsDeLEditeur of @kledg/law: the values Kledg
 * holds (name, seat, phone, registration, capital) are filled in, the
 * others (director of the publication, host) are left between brackets.
 */

import * as Ccom_r123_237 from '@kledg/law/Ccom_r123_237'
import * as Ccom_r123_238 from '@kledg/law/Ccom_r123_238'
import * as Loi_2004_575_1_1 from '@kledg/law/Loi_2004_575_1_1'
import { cents, date, money, UNIT } from '@kledg/law/valeurs'
import { legalFormName, legalFormTag } from '@/lib/companies/legal-forms'
import { textSource, type TextSource } from '@/lib/law/text-source'
import { lawToday } from '@/lib/utils/law-format'
import { parseCents } from '@/lib/utils/money'
import { calendarDayOf } from '@/lib/utils/date'
import { LIQUIDATION_MENTION, MENTION_SOURCES } from './law-missing'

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
  /** The company's phone number, for the publisher notice of its website; null when not given. */
  phone?: string | null
  /** Under the franchise en base: no VAT number on its invoices. */
  franchise: boolean
  /** Day the company entered liquidation (yyyy-mm-dd); null or absent: not in liquidation. From that day its papers say so (R123-237, 4°). */
  liquidationStartedOn?: string | null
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
  /** BT-33 of an e-invoice and the line under the name on a document: "SAS au capital de 1 000 €, 123 456 789 RCS Paris", then ", société en liquidation" while in liquidation. */
  legalInfo: string | null
  /** "société en liquidation" while the company is in liquidation (C. com. R123-237, 4°), null otherwise. */
  liquidation: string | null
  /** The texts to copy, one line per mention. */
  texts: {
    /** Invoices, order forms, price lists, advertising, letters, receipts (R123-237, R123-238). */
    documents: string
    /** The website: "RCS" and the city of the greffe with the SIREN, and the seat (R123-237, last but one paragraph). */
    website: string
    /** Added on invoices (CGI ann. II art. 242 nonies A, I, 2°). */
    invoices: string
    /** The publisher of the website, its director of publication and its host (LCEN, art. 1-1, Loi_2004_575_1_1.mentionsDeLEditeur of @kledg/law); null before the text held. */
    publisher: string | null
  }
  missing: MissingMention[]
  /** "Mentions légales incomplètes : ..." in French, null when complete. */
  warning: string | null
  complete: boolean
  sources: LawSource[]
}

type LawSource = TextSource
type PaperMention = Ccom_r123_237.Mention['tag']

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
const F = Ccom_r123_238.FormeDeSociete
// LAW-IN-KLEDG: the words and initials R123-238, 1° to 4°, a, puts next to the name (the module says only that the form is stated), C. com. R123-238
const PAPERS_FORMS: Record<string, { forme: Ccom_r123_238.FormeDeSociete; words: string; initials: string }> = {
  SAS: { forme: F.SocieteParActionsSimplifiee(UNIT), words: 'société par actions simplifiées', initials: 'SAS' },
  SASU: { forme: F.SocieteParActionsSimplifiee(UNIT), words: 'société par actions simplifiées', initials: 'SAS' },
  SARL: { forme: F.SocieteAResponsabiliteLimitee(UNIT), words: 'société à responsabilité limitée', initials: 'SARL' },
  EURL: { forme: F.SocieteAResponsabiliteLimitee(UNIT), words: 'société à responsabilité limitée', initials: 'SARL' },
  SA: { forme: F.SocieteAnonyme(UNIT), words: 'société anonyme', initials: 'SA' },
  SCA: { forme: F.SocieteEnCommanditeParActions(UNIT), words: 'société en commandite par action', initials: 'SCA' },
  SNC: { forme: F.SocieteEnNomCollectif(UNIT), words: 'société en nom collectif', initials: 'SNC' },
  SCS: { forme: F.SocieteEnCommanditeSimple(UNIT), words: 'société en commandite simple', initials: 'SCS' },
  SELARL: { forme: F.SocieteAResponsabiliteLimitee(UNIT), words: 'société à responsabilité limitée', initials: 'SARL' },
  SELAS: { forme: F.SocieteParActionsSimplifiee(UNIT), words: 'société par actions simplifiées', initials: 'SAS' },
}

/** The mentions of R123-237 of a company, in liquidation or not, on `asOf`; null on a day the law holds no version of. */
function paperMentions(asOf: string, inLiquidation: boolean): Ccom_r123_237.Mentions | null {
  const m = Ccom_r123_237.mentions({
    dateAppreciationIn: date(asOf),
    enLiquidationIn: inLiquidation,
    societeCommercialeSiegeALEtrangerIn: false,
    locataireGerantOuGerantMandataireIn: false,
    contratDAppuiIn: false,
    patrimoineAffecteIn: false,
    entrepreneurIndividuelIn: false,
  })
  return m.applicable ? m : null
}

const has = (mentions: readonly Ccom_r123_237.Mention[], tag: PaperMention) => mentions.some((m) => m.tag === tag)
/** Forms the article does not name: their own tag next to the name (Kledg's, lib/companies/legal-forms). */
const OUTSIDE_ARTICLE = new Set(['SELARL', 'SELAS', 'SCI'])

function formOf(legalType: string | null, law: { legalForm: { words: string; initials: string } | null }): { initials: string | null; words: string | null } {
  if (legalType && OUTSIDE_ARTICLE.has(legalType)) return { initials: legalFormTag(legalType), words: legalFormName(legalType)?.toLowerCase() ?? null }
  return { initials: law.legalForm?.initials ?? null, words: law.legalForm?.words ?? null }
}

export function legalMentions(input: LegalMentionsInput): LegalMentions {
  const asOf = input.asOf ?? lawToday()
  const capitalCents = input.shareCapitalCents !== null && input.shareCapitalCents > 0 ? input.shareCapitalCents : undefined
  const inLiquidation = Boolean(input.liquidationStartedOn && input.liquidationStartedOn <= asOf)
  const papersForm = input.legalType && Object.hasOwn(PAPERS_FORMS, input.legalType) ? PAPERS_FORMS[input.legalType] : null
  const mentions = paperMentions(asOf, inLiquidation)
  const formMention = Ccom_r123_238.mentionDeLaForme({ dateAppreciationIn: date(asOf), formeIn: papersForm?.forme ?? F.AutreForme(UNIT), capitalSocialIn: money(capitalCents ?? 0, 'capitalCents') })
  const R123_237 = textSource('C. com., art. R123-237', Ccom_r123_237, asOf)
  const R123_238 = textSource('C. com., art. R123-238', Ccom_r123_238, asOf)
  if (!mentions || !formMention.applicable || !R123_237 || !R123_238) throw new Error(`Mentions des papiers d’affaires (C. com., art. R123-237 et R123-238): aucune règle de @kledg/law au ${asOf}`)
  const law = {
    documents: mentions.documents,
    website: mentions.siteInternet,
    legalForm: formMention.formeIndiquee && papersForm ? { words: papersForm.words, initials: papersForm.initials } : null,
    capitalRoundingDownAllowed: formMention.arrondiALEuroInferieurPermis,
    capitalStatedCents: formMention.capitalEnonce && capitalCents !== undefined ? cents(formMention.capitalArrondi) : null,
  }
  const form = { ...formOf(input.legalType, law), capitalRequired: formMention.capitalEnonce }
  const name = input.name.trim()
  const siren = input.siren && SIREN.test(input.siren) ? formatSiren(input.siren) : null
  const rcsCity = trimmed(input.rcsCity)
  // R123-237, 2°: "RCS" followed by the city of the greffe
  const registry = rcsCity ? `RCS ${rcsCity}` : null
  const capital = law.capitalStatedCents !== null && law.capitalStatedCents > 0 ? `au capital de ${capitalText(law.capitalStatedCents, law.capitalRoundingDownAllowed)}` : null
  const seat = input.seat && trimmed(input.seat.street) && trimmed(input.seat.postalCode) && trimmed(input.seat.city) ? seatText(input.seat) : null
  const vatNumber = trimmed(input.vatNumber)

  const missing: MissingMention[] = []
  const miss = (field: MentionField, label: string, source: LawSource, usedOn: MissingMention['usedOn'] = 'all') => missing.push({ field, label, usedOn, source })
  if (!name) miss('name', 'la dénomination sociale', R123_238)
  if (!form.initials) miss('legalType', 'la forme juridique', R123_238)
  if (form.capitalRequired && !capital) miss('shareCapital', 'le montant du capital social', R123_238)
  if (has(law.documents, 'NumeroUniqueDIdentification') && !siren) miss('siren', 'le numéro SIREN', R123_237)
  if (has(law.documents, 'RcsEtVilleDuGreffe') && !registry) miss('rcsCity', 'la ville du greffe d’immatriculation (RCS)', R123_237)
  if (has(law.documents, 'LieuDuSiegeSocial') && !seat) miss('seat', 'l’adresse du siège social', R123_237)
  if (!input.franchise && !vatNumber) miss('vatNumber', 'le numéro de TVA intracommunautaire', MENTION_SOURCES.CGI_242_NONIES_A, 'invoices')

  const formAndCapital = [form.initials, capital].filter(Boolean).join(' ') || null
  // "930 000 120 RCS Paris" (R123-237, 1° and 2°); the SIREN named as such while the city is missing
  const registration = siren ? (registry ? `${siren} ${registry}` : `SIREN ${siren}`) : null
  // R123-237, 4°: the company in liquidation says so on every paper
  const liquidation = has(law.documents, 'EnLiquidation') ? LIQUIDATION_MENTION : null
  const legalInfo = [formAndCapital, registration, liquidation].filter(Boolean).join(', ') || null

  const identity = [name, formAndCapital].filter(Boolean).join(', ')
  const placeholder = (text: string | null, what: string) => text ?? `[${what}]`
  const documents = [
    identity || placeholder(null, 'dénomination sociale'),
    form.initials ? null : placeholder(null, 'forme juridique'),
    form.capitalRequired && !capital ? placeholder(null, 'capital social') : null,
    `${placeholder(siren, 'SIREN')} ${placeholder(registry, 'RCS et ville du greffe')}`,
    `Siège social : ${placeholder(seat, 'adresse du siège social')}`,
    liquidation ? capitalise(liquidation) : null,
  ].filter((l): l is string => l !== null)
  // The website: "RCS" and the city with the SIREN (R123-237, 1° and 2°), and the seat (3°); the 5°, 8° and 9° concern foreign companies, EIRL and EI
  const websiteLine: Partial<Record<PaperMention, string>> = {
    NumeroUniqueDIdentification: `${placeholder(siren, 'SIREN')} ${placeholder(registry, 'RCS et ville du greffe')}`,
    LieuDuSiegeSocial: `Siège social : ${placeholder(seat, 'adresse du siège social')}`,
  }
  const website = [name || placeholder(null, 'dénomination sociale'), ...law.website.flatMap((m) => websiteLine[m.tag] ?? [])]
  const publisher = publisherNotice(asOf, { name, seat, phone: trimmed(input.phone), registration, capital: capitalCents === undefined ? null : capitalText(capitalCents, false), placeholder })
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
    liquidation,
    texts: { documents: documents.join('\n'), website: website.join('\n'), invoices, publisher: publisher?.text ?? null },
    missing,
    warning: missing.length ? `Mentions légales incomplètes : renseignez ${joinFr(missing.map((m) => m.label))}.` : null,
    complete: missing.length === 0,
    sources: [R123_237, R123_238, MENTION_SOURCES.D123_235, MENTION_SOURCES.CGI_242_NONIES_A, ...(publisher?.sources ?? [])],
  }
}

/**
 * The publisher notice of a company's website (LCEN, art. 1-1, I, 2° to 4°,
 * from Loi_2004_575_1_1.mentionsDeLEditeur of @kledg/law): a legal person registered at
 * the RCS shows its name, seat, phone, registration number and share
 * capital, the director of the publication and its host's name, address and
 * phone. One line per item, in the order of the law; a value Kledg does not
 * hold stays between brackets. The editor in chief and the providers storing
 * data for the site are optional (no such fact in Kledg): left out.
 */
function publisherNotice(
  asOf: string,
  v: { name: string; seat: string | null; phone: string | null; registration: string | null; capital: string | null; placeholder: (text: string | null, what: string) => string },
): { text: string; sources: LawSource[] } | null {
  const law = Loi_2004_575_1_1.mentionsDeLEditeur({
    dateAppreciationIn: date(asOf),
    personneMoraleIn: true,
    inscriptionAuRegistreIn: true,
    responsableDeLaRedactionIn: false,
    stockageParDesTiersIn: false,
    anonymatNonProfessionnelIn: false,
  })
  const source = textSource('Loi n° 2004-575 du 21 juin 2004 (LCEN), art. 1-1', Loi_2004_575_1_1, asOf)
  if (!law.applicable) return null
  const p = v.placeholder
  const line: Record<Loi_2004_575_1_1.Mention['tag'], string> = {
    Nom: `Nom : ${p(null, 'nom')}`,
    Prenoms: `Prénoms : ${p(null, 'prénoms')}`,
    Domicile: `Domicile : ${p(null, 'domicile')}`,
    DenominationOuRaisonSociale: `Éditeur : ${p(v.name || null, 'dénomination sociale')}`,
    AdresseDuSiegeSocial: `Siège social : ${p(v.seat, 'adresse du siège social')}`,
    NumeroDeTelephone: `Téléphone : ${p(v.phone, 'numéro de téléphone')}`,
    NumeroDInscription: `Immatriculation : ${p(v.registration, 'SIREN et RCS')}`,
    CapitalSocial: `Capital social : ${p(v.capital, 'montant du capital social')}`,
    DirecteurDeLaPublication: `Directeur de la publication : ${p(null, 'nom du directeur de la publication')}`,
    ResponsableDeLaRedaction: `Responsable de la rédaction : ${p(null, 'nom du responsable de la rédaction')}`,
    HebergeurNomOuDenomination: `Hébergeur : ${p(null, 'nom ou dénomination de l’hébergeur')}`,
    HebergeurAdresse: `Adresse de l’hébergeur : ${p(null, 'adresse de l’hébergeur')}`,
    HebergeurTelephone: `Téléphone de l’hébergeur : ${p(null, 'numéro de téléphone de l’hébergeur')}`,
    StockageNomOuDenomination: `Stockage des données : ${p(null, 'nom ou dénomination du prestataire')}`,
    StockageAdresse: `Adresse du prestataire de stockage : ${p(null, 'adresse du prestataire')}`,
  }
  return { text: law.mentions.map((item) => line[item.tag]).join('\n'), sources: source ? [source] : [] }
}

/**
 * The liquidation mention of R123-237, 4° on `asOf` for a company that
 * entered liquidation on `startedOn` (through Ccom_r123_237.mentions of
 * @kledg/law), for the documents that build their header themselves (the
 * late payment reminder); null when not in liquidation that day.
 */
export function liquidationMention(startedOn: Date | string | null | undefined, asOf: string): string | null {
  const day = startedOn instanceof Date ? calendarDayOf(startedOn) : startedOn
  if (!day || day > asOf) return null
  const law = paperMentions(asOf, true)
  return law && has(law.documents, 'EnLiquidation') ? LIQUIDATION_MENTION : null
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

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
  phone?: string | null
  liquidationStartedOn?: Date | null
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
    phone: company.phone ?? null,
    liquidationStartedOn: company.liquidationStartedOn ? calendarDayOf(company.liquidationStartedOn) : null,
    franchise,
  }
}
