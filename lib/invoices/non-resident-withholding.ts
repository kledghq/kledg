/**
 * The withholding at source a company owes when it buys from a supplier
 * with no establishment in France (CGI art. 182 B: fees, royalties,
 * services used in France; art. 182 A bis: artistic performances), paid
 * with the return n° 2494-SD by the 15th of the month after the quarter,
 * none when the month's withholding for the supplier does not exceed 8 €
 * (CGI art. 1671 A). Scope, base, rate, amount, threshold and due date
 * come from @kledg/law (Cgi_182_b.retenue, Cgi_182_a_bis.retenue,
 * Cgi_1671_a.retenueEtVersement through withholdingPaymentOf). Pure.
 *
 * What Kledg decides, and the user may correct on the supplier's record
 * (Tiers.nonResidentWithholding):
 * - a supplier whose country (its address, else the prefix of its VAT
 *   number) is not France is taken as having no establishment in France;
 * - the kind of each line: an account under 651 (redevances, licences,
 *   solutions informatiques) or 205 (concessions, licences) is a royalty
 *   (182 B, I, b), a line of goods is out of scope, any other line is a
 *   service used in France (182 B, I, c); the supplier's record may say it
 *   is an artist (182 A bis) or a sportsman (182 B, I, d);
 * - a supplier in a member state of the Union, or in another State of the
 *   EEA with a convention of administrative assistance with France
 *   (`Cgi_182_b.etatDuSiege`), is taken as a company there (10 % allowance
 *   of 182 B, I bis);
 * - the treaty: @kledg/law leaves it to the caller. Most treaties set the
 *   withholding aside for services and software; the user says so on the
 *   supplier's record ("convention fiscale: pas de retenue"), and nothing
 *   is shown. Until the record says "withhold", Kledg only warns; once it
 *   does, posting the invoice books the withholding (post-invoice.service.ts);
 * - which purchases bear it: the user may say so on one invoice
 *   (Invoice.nonResidentWithholding): 'withhold' books it whatever the
 *   record says, 'none' sets it aside (a service used outside France,
 *   goods, a treaty for this payment);
 * - a non-cooperative State or territory (CGI art. 238-0 A): Kledg holds no
 *   list of them; the supplier's record says so (Tiers.nonCooperativeState)
 *   and @kledg/law then gives the 75 % (final, not refundable).
 *
 * The account: 442 "Contributions, impôts et taxes recouvrés pour le compte
 * de l'État" (PCG art. 1121-1) holds what the company collects for the
 * State on another's income; Kledg opens its subdivision 4425 (art.
 * 1131-1), credited with the withholding, the supplier's account debited:
 * the supplier is paid the net.
 */

import * as Cgi_1671_a from '@kledg/law/Cgi_1671_a'
import * as Cgi_182_a_bis from '@kledg/law/Cgi_182_a_bis'
import * as Cgi_182_b from '@kledg/law/Cgi_182_b'
import * as Pcg_1131_1 from '@kledg/law/Pcg_1131_1'
import { UNIT, cents, date, isoDate, money, optional, textInForce } from '@kledg/law/valeurs'
import { pcgCitation, subdivisionIn } from '@/lib/accounting/pcg-labels'
import { percentOf4 } from '@/lib/law/numbers'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { formatCentsFr } from '@/lib/utils/money'
import { formatIsoDateFr } from '@/lib/utils/date'
import { openedSubdivision } from './law-accounts'
import { paysOf } from './oss'
import type { NonResidentWithholdingChoice } from '@/lib/tiers/rules'

/** 4425, the subdivision of 442 Kledg credits with the withholding (PCG art. 1121-1 and 1131-1). */
// PRODUCT: the account of the withholding of CGI 182 B and 182 A bis (no posting scheme in @kledg/law): provisional 4425, a subdivision of 442 the PCG list does not name
export const NON_RESIDENT_WITHHOLDING_ACCOUNT = openedSubdivision('4425', '442', 'Retenues à la source sur les sommes versées à des non-résidents')

/**
 * The monthly threshold of CGI art. 1671 A on `asOf` in French ("8 €", with a no-break space),
 * the withholding of a month for a beneficiary at or under it being neither
 * operated nor paid (`Cgi_1671_a.versement.seuilMensuel`); "le seuil" when
 * the article holds none that day.
 */
export function nonResidentThresholdWording(asOf: string): string {
  const seuil = optional(Cgi_1671_a.versement({ dateAppreciationIn: date(asOf), retenuesDuMoisIn: money(0), retenueDeLArticle182BIn: false }).seuilMensuel)
  if (!seuil) return 'le seuil'
  const c = cents(seuil)
  return `${(c / 100).toLocaleString('fr-FR', { minimumFractionDigits: c % 100 === 0 ? 0 : 2 })}\u00a0€`
}

export interface WithholdingPayment {
  /** Withheld and paid: false out of scope, and when the month's withholding for the beneficiary does not exceed 8 €. */
  withheld: boolean
  /** Last day to pay it and file the 2494-SD; null when nothing is withheld or 1671 A is not held that day. */
  dueDate: string | null
  /** From 2026-02-21, paid by transfer to the Treasury account. */
  byTransfer: boolean
  sources: TextSource[]
}

/**
 * Whether a withholding of CGI art. 182 A, 182 A bis, 182 A ter or 182 B
 * in its scope (`inScope`) on a payment of `asOf` is operated, and by when
 * it is paid with its return, `monthWithholdingCents` being the month's
 * withholding for the beneficiary, this one included. Withheld when
 * 1671 A is not held that day (no threshold known).
 */
export function withholdingPaymentOf(asOf: string, inScope: boolean, monthWithholdingCents: number, feeWithholding = false): WithholdingPayment {
  const r = Cgi_1671_a.retenueEtVersement({ dateAppreciationIn: date(asOf), dansLeChampIn: inScope, retenuesDuMoisIn: money(monthWithholdingCents, 'monthWithholdingCents'), retenueDeLArticle182BIn: feeWithholding })
  // 1671 A not held that day: no threshold known, Kledg withholds what is in scope
  if (!r.applicable) return { withheld: inScope, dueDate: null, byTransfer: false, sources: [] }
  const due = optional(r.dateLimite)
  return { withheld: r.operee, dueDate: r.operee && due ? isoDate(due) : null, byTransfer: r.parVirement, sources: textSources(asOf, [['CGI, art. 1671 A', Cgi_1671_a]]) }
}

/**
 * The sum paid, as CGI art. 182 B, I sorts it: `nonCommercialProfession`
 * (a), `royalties` (b), `services` (c), `sports` (d, 15 %), `other` (no
 * withholding).
 */
export type NonResidentFeeKind = 'nonCommercialProfession' | 'royalties' | 'services' | 'sports' | 'other'

/** One withholding of CGI art. 182 B or 182 A bis, as Kledg reads it from @kledg/law. */
export interface NonResidentWithholding {
  inScope: boolean
  /** The gross amount, less the 10 % allowance where it applies, cents. */
  basisCents: number
  ratePercent: number
  withholdingCents: number
  /** At 75 %: final and not refundable. */
  final: boolean
  sources: TextSource[]
}

const FEE_KINDS: Record<NonResidentFeeKind, () => Cgi_182_b.Nature> = {
  nonCommercialProfession: () => Cgi_182_b.Nature.ActiviteNonCommerciale(UNIT),
  royalties: () => Cgi_182_b.Nature.ProduitsDeLaPropriete(UNIT),
  services: () => Cgi_182_b.Nature.Prestations(UNIT),
  sports: () => Cgi_182_b.Nature.PrestationsSportives(UNIT),
  other: () => Cgi_182_b.Nature.AutreSomme(UNIT),
}

/**
 * The withholding of CGI art. 182 B on `grossCents` of fees, royalties or
 * services paid on `asOf` by a company active in France to a beneficiary
 * with no permanent establishment in France; null when the article holds
 * no rule that day.
 */
function feeWithholdingOf(input: { asOf: string; kind: NonResidentFeeKind; grossCents: number; euEeaCompany?: boolean; nonCooperativeState?: boolean }): NonResidentWithholding | null {
  if (!textInForce(Cgi_182_b, input.asOf)) return null
  const euEeaCompany = input.euEeaCompany ?? false
  const r = Cgi_182_b.retenue({
    dateAppreciationIn: date(input.asOf),
    natureIn: FEE_KINDS[input.kind](),
    debiteurExercantEnFranceIn: true,
    sansInstallationPermanenteEnFranceIn: true,
    montantBrutIn: money(input.grossCents, 'grossCents'),
    salaireIn: false,
    personneMoraleNonTransparenteIn: euEeaCompany,
    siegeDansLUnionAvecConventionIn: euEeaCompany,
    territoireIn: (input.nonCooperativeState ? Cgi_182_b.Territoire.NonCooperatif : Cgi_182_b.Territoire.Cooperatif)(UNIT),
    preuveDuDebiteurIn: false,
  })
  if (!r.applicable) return null
  return { inScope: r.dansLeChamp, basisCents: cents(r.base), ratePercent: percentOf4(r.taux), withholdingCents: cents(r.retenue), final: r.liberatoire, sources: textSources(input.asOf, [['CGI, art. 182 B', Cgi_182_b]]) }
}

/** Departments of France with their own ISO code (taxed as France): Guadeloupe, Martinique, Guyane, La Réunion, Mayotte. */
const FRANCE = new Set(['FR', 'GP', 'MQ', 'GF', 'RE', 'YT'])
// DOCTRINE: the States of the EEA outside the Union bound to France by a convention of administrative assistance against tax fraud and evasion (CGI 182 B, I bis), a fact `Cgi_182_b.etatDuSiege` takes as input: Iceland, Liechtenstein and Norway, through their tax conventions (décrets n° 92-549, 81-963, 2010-1539) and the multilateral convention on mutual administrative assistance in tax matters (décret n° 2005-1198), as BOI-RSA-GEO-10-10 § 90 lists them
const EEA_CONVENTION_STATES = new Set(['IS', 'LI', 'NO'])

/**
 * Whether the seat of a beneficiary in `country` on `asOf` opens the 10 %
 * allowance of CGI art. 182 B, I bis: a member state of the Union, or
 * another State of the EEA with a convention of administrative assistance
 * (`Cgi_182_b.etatDuSiege`, `siegeDansLUnionAvecConvention`). False when the
 * article holds no rule that day (no withholding is computed then).
 */
function seatInUnionWithConvention(country: string, asOf: string): boolean {
  if (!textInForce(Cgi_182_b, asOf)) return false
  return Cgi_182_b.etatDuSiege({ dateAppreciationIn: date(asOf), paysIn: paysOf(country), conventionDAssistanceAdministrativeIn: EEA_CONVENTION_STATES.has(country) }).siegeDansLUnionAvecConvention
}

/** The supplier's country: its address, else the prefix of its VAT number; null when neither says. */
export function supplierCountryOf(input: { country?: string | null; vatNumber?: string | null }): string | null {
  const country = input.country?.trim().toUpperCase()
  if (country) return country
  const prefix = input.vatNumber?.trim().slice(0, 2).toUpperCase()
  if (!prefix || !/^[A-Z]{2}$/.test(prefix)) return null
  return prefix === 'EL' ? 'GR' : prefix
}

/** A supplier established outside France (the departments of France count as France). */
export const establishedAbroad = (country: string | null): country is string => country !== null && !FRANCE.has(country)

export interface WithholdingLine {
  totalExclTaxCents: number
  accountCode: string | null
  nature: 'GOODS' | 'SERVICES'
  fixedAsset?: boolean
}

/** What the user says of one purchase (Invoice.nonResidentWithholding): book the withholding, or none on it. */
export const INVOICE_WITHHOLDING_CHOICES = ['withhold', 'none'] as const
export type InvoiceWithholdingChoice = (typeof INVOICE_WITHHOLDING_CHOICES)[number]
export const isInvoiceWithholdingChoice = (value: unknown): value is InvoiceWithholdingChoice => typeof value === 'string' && (INVOICE_WITHHOLDING_CHOICES as readonly string[]).includes(value)

/** The kind of a line under CGI art. 182 B, I: royalties on 651 and 205, nothing on goods, a service otherwise. */
export function feeKindOfLine(line: Pick<WithholdingLine, 'accountCode' | 'nature'>): NonResidentFeeKind {
  const code = line.accountCode ?? ''
  if (code.startsWith('651') || code.startsWith('205')) return 'royalties'
  if (line.nature === 'GOODS') return 'other'
  return 'services'
}

export interface WithholdingPart {
  kind: NonResidentFeeKind | 'artist'
  grossCents: number
  basisCents: number
  ratePercent: number
  withholdingCents: number
  /** At 75 %: final, not refundable. */
  final: boolean
  /** The withholding read from Cgi_182_b or Cgi_182_a_bis, for its line of the 2494-SD (form-2494.ts). */
  law: NonResidentWithholding
}

export type PurchaseWithholding =
  | { status: 'not-held'; country: string; note: string }
  | {
      status: 'due'
      country: string
      choice: NonResidentWithholdingChoice | null
      /** What the user said of this purchase, null when nothing. */
      invoiceChoice: InvoiceWithholdingChoice | null
      /** The supplier's record or the invoice says to withhold: posting books it. */
      booked: boolean
      parts: WithholdingPart[]
      grossCents: number
      withholdingCents: number
      /** False when the month's withholding for the supplier does not exceed the threshold of 1671 A: nothing withheld. */
      withheld: boolean
      /** What the company books and pays: withholdingCents when withheld, else 0. */
      dueCents: number
      /** Last day to pay it with the 2494-SD; null when nothing is withheld or 1671 A is not held that day. */
      dueDate: string | null
      byTransfer: boolean
      account: { root: string; label: string }
      sources: TextSource[]
      note: string
    }

export interface PurchaseWithholdingInput {
  /** Day of the invoice (Kledg takes it for the day of the payment). */
  day: string
  direction: 'PURCHASE' | 'SALE'
  typeCode: string
  supplier: {
    country?: string | null
    vatNumber?: string | null
    choice: NonResidentWithholdingChoice | null
    /** Domiciled or established in a non-cooperative State or territory (CGI art. 238-0 A): the 75 %. Default false. */
    nonCooperativeState?: boolean
  }
  /** What the user said of this purchase (Invoice.nonResidentWithholding); null or absent: the supplier's record decides. */
  invoiceChoice?: InvoiceWithholdingChoice | null
  lines: readonly WithholdingLine[]
  /** Withholding already due on the other invoices of the same supplier in the same month, cents (threshold of 1671 A). */
  otherMonthWithholdingCents?: number
}

const percentFr = (rate: number) => `${rate.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`
const ARTICLE = { artist: 'CGI, art. 182 A bis', fee: 'CGI, art. 182 B' }

/** The withholding of CGI art. 182 A bis on `grossCents` paid on `asOf` for artistic performances in France; null when the article holds no rule that day. */
function artistWithholdingOf(asOf: string, grossCents: number, nonCooperativeState: boolean): NonResidentWithholding | null {
  if (!textInForce(Cgi_182_a_bis, asOf)) return null
  const r = Cgi_182_a_bis.retenue({
    dateAppreciationIn: date(asOf),
    prestationArtistiqueEnFranceIn: true,
    debiteurExercantEnFranceIn: true,
    sansInstallationPermanenteEnFranceIn: true,
    montantBrutIn: money(grossCents, 'grossCents'),
    salaireIn: false,
    etatNonCooperatifIn: nonCooperativeState,
    preuveDuDebiteurIn: false,
  })
  if (!r.applicable) return null
  return { inScope: r.dansLeChamp, basisCents: cents(r.base), ratePercent: percentOf4(r.taux), withholdingCents: cents(r.retenue), final: r.liberatoire, sources: textSources(asOf, [[ARTICLE.artist, Cgi_182_a_bis]]) }
}

/**
 * The withholding on a purchase invoice, null when none can be due: a sale,
 * a credit note, a supplier in France or of unknown country, a purchase
 * the user set aside, a supplier whose record says a treaty sets it aside
 * (unless the invoice says to withhold), or lines out of its scope.
 */
export function purchaseWithholdingOf(input: PurchaseWithholdingInput): PurchaseWithholding | null {
  if (input.direction !== 'PURCHASE' || input.typeCode === '381') return null
  const country = supplierCountryOf(input.supplier)
  if (!establishedAbroad(country)) return null
  const choice = input.supplier.choice
  const invoiceChoice = input.invoiceChoice ?? null
  if (invoiceChoice === 'none') return null
  if (choice === 'treaty' && invoiceChoice !== 'withhold') return null
  const nonCooperativeState = input.supplier.nonCooperativeState ?? false
  const euEeaCompany = seatInUnionWithConvention(country, input.day) && choice !== 'artist'

  // Gross amount by kind: the supplier's record decides for an artist or a sportsman, the line otherwise
  const byKind = new Map<WithholdingPart['kind'], number>()
  for (const line of input.lines) {
    const kind: WithholdingPart['kind'] = choice === 'artist' ? 'artist' : choice === 'sports' ? 'sports' : feeKindOfLine(line)
    byKind.set(kind, (byKind.get(kind) ?? 0) + line.totalExclTaxCents)
  }
  const parts: WithholdingPart[] = []
  const sources: TextSource[] = []
  for (const [kind, grossCents] of byKind) {
    if (grossCents <= 0) continue
    const law = kind === 'artist' ? artistWithholdingOf(input.day, grossCents, nonCooperativeState) : feeWithholdingOf({ asOf: input.day, kind, grossCents, euEeaCompany, nonCooperativeState })
    if (!law) {
      const article = kind === 'artist' ? ARTICLE.artist : ARTICLE.fee
      return {
        status: 'not-held',
        country,
        note: `Fournisseur établi hors de France (${country}) : Kledg ne connaît pas la règle de la retenue à la source (${article}) au ${formatIsoDateFr(input.day)}. Vérifiez si une retenue est due avant de payer.`,
      }
    }
    if (!law.inScope) continue
    parts.push({ kind, grossCents, basisCents: law.basisCents, ratePercent: law.ratePercent, withholdingCents: law.withholdingCents, final: law.final, law })
    for (const s of law.sources) if (!sources.some((o) => o.label === s.label)) sources.push(s)
  }
  if (parts.length === 0) return null

  const withholdingCents = parts.reduce((s, p) => s + p.withholdingCents, 0)
  const grossCents = parts.reduce((s, p) => s + p.grossCents, 0)
  // The threshold and the due date on the month's withholding for the supplier (CGI art. 1671 A)
  const payment = withholdingPaymentOf(input.day, true, withholdingCents + (input.otherMonthWithholdingCents ?? 0))
  const withheld = payment.withheld
  for (const s of payment.sources) if (!sources.some((o) => o.label === s.label)) sources.push(s)
  // 442 under the list of PCG art. 1121-1 and its subdivisions (art. 1131-1), on the day of the invoice
  const account = Pcg_1131_1.compteDivisionnaire(subdivisionIn('442', input.day))
  if (account.applicable) for (const s of [pcgCitation('1121-1', 133), pcgCitation('1131-1', 149)]) if (!sources.some((o) => o.label === s.label)) sources.push(s)
  const booked = invoiceChoice === 'withhold' || choice === 'withhold' || choice === 'artist' || choice === 'sports'
  const base = {
    country,
    choice,
    invoiceChoice,
    booked,
    parts,
    grossCents,
    withholdingCents,
    withheld,
    dueCents: withheld ? withholdingCents : 0,
    dueDate: payment.dueDate,
    byTransfer: payment.byTransfer,
    account: NON_RESIDENT_WITHHOLDING_ACCOUNT,
    sources,
  }
  return { status: 'due', ...base, note: withholdingNote(base, euEeaCompany, input.day) }
}

const KIND_WORDING: Record<WithholdingPart['kind'], string> = {
  nonCommercialProfession: 'honoraires',
  royalties: 'redevances (licences, logiciels)',
  services: 'prestations utilisées en France',
  sports: 'prestations sportives',
  artist: 'prestations artistiques',
  other: 'autres sommes',
}

/** The warning, in French: what to withhold, on what base, at what rate, by when, and what Kledg books. */
function withholdingNote(w: Omit<Extract<PurchaseWithholding, { status: 'due' }>, 'status' | 'note'>, euEeaCompany: boolean, day: string): string {
  const article = w.parts.some((p) => p.kind === 'artist') ? ARTICLE.artist : ARTICLE.fee
  const detail = w.parts
    .map((p) => {
      const allowance = p.basisCents < p.grossCents ? ` (base ${formatCentsFr(p.basisCents)} après l’abattement de 10 %)` : ''
      return `${percentFr(p.ratePercent)} de ${formatCentsFr(p.grossCents)} de ${KIND_WORDING[p.kind]}${allowance}, soit ${formatCentsFr(p.withholdingCents)}${p.final ? ' (libératoire)' : ''}`
    })
    .join(' et ')
  const due = w.dueDate ? `, à verser avec la déclaration 2494-SD au plus tard le ${formatIsoDateFr(w.dueDate)}${w.byTransfer ? ' par virement au Trésor' : ''}` : ''
  const threshold = w.withheld ? '' : ` La retenue du mois pour ce fournisseur ne dépasse pas ${nonResidentThresholdWording(day)} : elle n’est ni opérée ni versée (CGI, art. 1671 A).`
  const company = euEeaCompany && w.parts.some((p) => p.basisCents < p.grossCents) ? ' L’abattement de 10 % suppose une société établie dans l’Union ou l’Espace économique européen.' : ''
  const intro = `Fournisseur établi hors de France (${w.country}), sans établissement en France : `
  const etnc = w.parts.some((p) => p.final)
    ? ' Taux de 75 % : la fiche du fournisseur le dit établi dans un État ou territoire non coopératif (CGI, art. 238-0 A), sauf si la société prouve que ces sommes paient des opérations réelles qui ne visent pas à les y localiser.'
    : ''
  if (w.booked) {
    const booked = w.withheld
      ? ` À la comptabilisation, Kledg crédite ${formatCentsFr(w.withholdingCents)} au compte ${w.account.root} et débite d’autant le compte du fournisseur, qui reçoit ${formatCentsFr(w.grossCents - w.withholdingCents)} au lieu de ${formatCentsFr(w.grossCents)}.`
      : ''
    return `${intro}retenue à la source de ${detail} (${article})${due}.${threshold}${booked}${etnc}${company}`
  }
  return (
    `${intro}sauf convention fiscale, la société retient à la source ${detail} (${article})${due}.${threshold}${etnc}${company}` +
    ' Les conventions fiscales suppriment souvent cette retenue sur les prestations et les logiciels : vérifiez celle du pays du fournisseur, puis indiquez sur sa fiche « Convention fiscale : pas de retenue », ou une retenue pour que Kledg la comptabilise au compte ' +
    `${w.account.root} (le fournisseur ne reçoit alors que le net). Pour cet achat seul, choisissez-le sur la facture.`
  )
}
