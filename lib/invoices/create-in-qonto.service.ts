/**
 * Sales invoices created in Qonto first (Qonto-first, a company setting):
 * Kledg's form stays the same; on submit Kledg creates the client invoice in
 * Qonto (Qonto numbers it and makes the PDF), keeps Qonto's number and
 * document, and the invoice is posted in Kledg as any other. Endpoints and
 * what an API key may do: lib/integrations/providers/qonto/invoicing.ts.
 *
 * Invariants owned here:
 * - an invoice is never created twice in Qonto: Kledg records it (origin
 *   QONTO, qontoRequestedAt, no Qonto id yet) before sending it. Qonto
 *   refuses (4xx): nothing exists there, the record is deleted. Qonto does
 *   not answer (timeout, 5xx): the record stays pending and a retry
 *   (resumeQontoInvoice) first looks among the invoices created at Qonto
 *   since the request for the same client, date, total and number of lines,
 *   and adopts it instead of creating another one; a retry claims the record
 *   first (qontoRequestedAt moves forward), so two retries at once never
 *   both send it. Kledg's checks and the Qonto client come before the
 *   record: a failure there leaves nothing behind;
 * - the invoice keeps Qonto's number and amounts (Qonto issued the
 *   document), mapped like the import (qonto-mapping.ts); the accounts and
 *   natures typed in Kledg stay on the lines;
 * - once created in Qonto the invoice follows Qonto's rules: its amounts do
 *   not change in Kledg and it is not deleted (a credit note cancels it);
 * - Qonto refusing the connection (401, 403) is recorded on the company
 *   (qontoInvoicingRefusal): Kledg then numbers the invoices itself until the
 *   setting is saved again;
 * - credit notes are not created in Qonto (Create a credit note is not in
 *   the endpoints open to an API key, invoicing.ts); they follow Kledg's
 *   numbering;
 * - an invoice may be created as a draft in Qonto (qontoStatus "draft",
 *   stored as qontoDraft): it stays a draft in Kledg, without number and not
 *   postable, until it is finalized in Qonto; the import then finds it by
 *   its Qonto id and completes its number and document.
 */

import * as Cgi293E from '@kledg/law/Cgi_293_e'
import * as Cgian2242NoniesA from '@kledg/law/Cgian2_242_nonies_a'
import * as CibsL23321 from '@kledg/law/Cibs_l233_21'
import { date, UNIT, cents as centsOf } from '@kledg/law/valeurs'
import * as Ccom_d441_5 from '@kledg/law/Ccom_d441_5'
import * as Ccom_l441_9 from '@kledg/law/Ccom_l441_9'
import { Prisma, type Tiers } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, ExternalServiceError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { zeroRatedMention, zeroRatedOperationsOf, type ZeroRatedOperation } from './zero-rated'
import { writeAuditLog } from '@/lib/audit'
import { limitBankCalls } from '@/lib/banking/guard'
import { getQontoCredentials, QONTO_NOT_CONNECTED_MESSAGE } from '@/lib/integrations/providers/qonto/get-credentials'
import { QontoInvoicing, type QontoClientInvoice, type QontoCreateOutcome, type QontoNewClientInvoice } from '@/lib/integrations/providers/qonto/invoicing'
import { vatRegimeOn } from '@/lib/companies/vat-regime-on'
import { franchiseEndedOn } from '@/lib/vat-returns/franchise-check.service'
import { calendarDayOf } from '@/lib/utils/date'
import { centsToDecimal, parseCents, toCents } from '@/lib/utils/money'
import { createInvoice, getInvoice, lockInvoice, originOfNewInvoice, type CreateInvoiceInput, type InvoiceDetail } from './manage-invoices.service'
import { loadNumberingSettings } from './numbering/series'
import { mapClientInvoice } from './qonto-mapping'
import { invoiceExemptionMentions, isVatExemption, type VatExemption } from './vat-exemptions'
import { supplierInOtherMemberState } from './self-assessed-accounts'
import { euCustomerOwesServiceVat } from './reverse-charge'

const cents = (value: { toString(): string }) => parseCents(value) ?? 0

/** Seconds a request stays Qonto's to answer before a retry may claim it (above the 20 s timeout of a bank call). */
const CLAIM_AFTER_MS = 60_000
/** A retry looks at invoices created at Qonto from this long before the first request. */
const LOOKBACK_MS = 2 * 60_000

export const QONTO_REFUSED_PREFIX = 'Qonto refuse la création de factures avec cette connexion'

export interface QontoInvoicingCapability {
  /** A Qonto API key is stored for the company. */
  connected: boolean
  /** Why Qonto refused to create an invoice with it (null: never refused). */
  refusal: string | null
  /** Kledg may create client invoices in Qonto. */
  canCreate: boolean
}

/** Whether the company's Qonto connection can create client invoices (the API key may: see invoicing.ts), without calling Qonto. */
export async function qontoInvoicingCapability(companyId: string, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<QontoInvoicingCapability> {
  const [connection, integration, company] = await Promise.all([
    db.bankConnection.findUnique({ where: { companyId_provider: { companyId, provider: 'QONTO' } }, select: { secretKeyEncrypted: true } }),
    db.integration.findFirst({ where: { companyId, provider: 'QONTO', status: 'active', type: 'BANKING' }, select: { id: true } }),
    db.company.findUnique({ where: { id: companyId }, select: { qontoInvoicingRefusal: true } }),
  ])
  const connected = Boolean(connection?.secretKeyEncrypted) || Boolean(integration)
  const refusal = company?.qontoInvoicingRefusal ?? null
  return { connected, refusal, canCreate: connected && refusal === null }
}

/** Whether a new sales invoice goes to Qonto first: the setting (on by default) and a connection that can. */
export async function qontoFirstActive(companyId: string): Promise<boolean> {
  const [settings, capability] = await Promise.all([loadNumberingSettings(prisma, companyId), qontoInvoicingCapability(companyId)])
  return (settings.qontoFirst ?? true) && capability.canCreate
}

/**
 * Records a new invoice the way its numbering says: created in Qonto first
 * (choice qonto, or the company's default for a sales invoice), else in
 * Kledg (Kledg's series, typed, or already issued elsewhere). The entry
 * point of the API route and the MCP tool.
 */
export async function issueInvoice(companyId: string, input: CreateInvoiceInput, options: { source?: string } = {}): Promise<InvoiceDetail> {
  let choice = input.numbering
  if (input.qontoStatus && choice && choice !== 'qonto') {
    throw new ValidationError('Le statut dans Qonto (brouillon ou finalisée) ne vaut que pour une facture créée dans Qonto.')
  }
  if (!choice && input.qontoStatus) choice = 'qonto'
  if (!choice && input.direction === 'SALE' && input.typeCode === '380' && !input.number && (await qontoFirstActive(companyId))) choice = 'qonto'
  if (choice === 'qonto') return createInvoiceInQonto(companyId, input, options)
  return createInvoice(companyId, input, { source: options.source, origin: await originOfNewInvoice(prisma, companyId, input.direction, choice) })
}

function refusalMessage(outcome: Extract<QontoCreateOutcome<unknown>, { kind: 'refused' }>, what: 'invoice' | 'client', name: string): string {
  const has = (text: string) => outcome.codes.some((c) => c.includes(text)) || outcome.pointers.some((p) => p.includes(text))
  if (outcome.status === 401 || outcome.status === 403) {
    return `${QONTO_REFUSED_PREFIX} : la clé API enregistrée n’a pas ce droit (erreur ${outcome.status}). Kledg numérote vos factures en attendant ; vérifiez la clé API dans Qonto (Intégrations et partenariats), puis réactivez « Créer les factures dans Qonto » dans Informations.`
  }
  if (outcome.status === 429) return 'Qonto limite le nombre de requêtes : réessayez dans quelques minutes.'
  if (what === 'client') return `Qonto a refusé de créer le client « ${name} » (erreur ${outcome.status}) : vérifiez son adresse, son SIREN et son numéro de TVA, puis réessayez.`
  if (has('invoice_number_already_exists')) return 'Qonto signale que ce numéro de facture existe déjà dans Qonto : vérifiez la numérotation de Qonto, puis réessayez.'
  if (has('currency')) return `Le client « ${name} » n’a pas de devise dans Qonto : renseignez-la (EUR) sur sa fiche client dans Qonto, puis réessayez.`
  if (has('/number') || has('number')) {
    return 'La numérotation automatique est désactivée dans Qonto, qui exige alors un numéro : activez-la dans les paramètres de facturation de Qonto, ou créez la facture dans Kledg.'
  }
  if (has('iban')) return 'Qonto refuse l’IBAN du compte principal pour cette facture : vérifiez le compte dans Qonto, puis réessayez.'
  return `Qonto a refusé la facture (erreur ${outcome.status}) : vérifiez le client (adresse, devise) et les lignes, puis réessayez.`
}

const UNCERTAIN_MESSAGE =
  'Qonto n’a pas confirmé la création de la facture. Elle reste en attente dans Kledg : reprenez sa création depuis la facture, Kledg vérifiera d’abord si Qonto l’a créée, pour ne jamais la créer deux fois.'

async function qontoFor(companyId: string) {
  const { login, secretKey } = await getQontoCredentials(companyId)
  return new QontoInvoicing(login, secretKey)
}

/**
 * Deletes in Qonto the draft a Kledg invoice was created as, before Kledg
 * deletes its own copy: both stay in step. Already gone in Qonto: nothing
 * to do. Finalized in Qonto meanwhile, or no clear answer: refused, the
 * Kledg copy stays.
 */
export async function deleteQontoDraft(companyId: string, externalId: string): Promise<void> {
  const outcome = await (await qontoFor(companyId)).deleteClientInvoice(externalId)
  if (outcome === 'deleted' || outcome === 'gone') return
  if (outcome === 'not-draft') {
    throw new ConflictError('Cette facture a été finalisée dans Qonto : elle ne peut plus être supprimée. Importez les factures Qonto pour reprendre son numéro, puis annulez-la par un avoir.')
  }
  throw new ConflictError('Qonto n’a pas confirmé la suppression du brouillon : réessayez dans un instant, la facture reste dans Kledg tant que Qonto la garde.')
}

async function recordRefusal(companyId: string, message: string) {
  await prisma.company.update({ where: { id: companyId }, data: { qontoInvoicingRefusal: message.slice(0, 500) } })
  await writeAuditLog('warn', 'Qonto refused to create client invoices', { action: 'QONTO_INVOICING_REFUSED', companyId })
}

type TiersForQonto = Pick<Tiers, 'id' | 'name' | 'siren' | 'siret' | 'vatNumber' | 'email' | 'qontoId'> & {
  address: { street: string; street2: string | null; postalCode: string; city: string; country: string } | null
}

/** The Qonto client of a customer: its stored Qonto id, else found by SIRET, SIREN, VAT number or exact name, else created. */
async function ensureQontoClient(companyId: string, qonto: QontoInvoicing, tiers: TiersForQonto): Promise<string> {
  if (tiers.qontoId) return tiers.qontoId
  let found: string | null = null
  const lookups: Array<['tax_identification_number' | 'vat_number' | 'name', string | null]> = [
    ['tax_identification_number', tiers.siret],
    ['tax_identification_number', tiers.siren],
    ['vat_number', tiers.vatNumber],
    ['name', tiers.name.length >= 2 ? tiers.name : null],
  ]
  for (const [filter, value] of lookups) {
    if (!value || found) continue
    const clients = await qonto.findClients(filter, value)
    const exact = clients.filter((c) => filter !== 'name' || (c.name ?? '').trim().toLowerCase() === value.trim().toLowerCase())
    if (exact.length === 1) found = exact[0].id
  }
  if (!found) {
    if (!tiers.address) {
      throw new ValidationError(`Renseignez l’adresse du client « ${tiers.name} » : Qonto l’exige pour créer une facture.`)
    }
    const outcome = await qonto.createClient({
      kind: 'company',
      name: tiers.name.slice(0, 250),
      currency: 'EUR',
      locale: 'fr',
      ...(tiers.email ? { email: tiers.email } : {}),
      ...(tiers.vatNumber ? { vat_number: tiers.vatNumber } : {}),
      ...(tiers.siret || tiers.siren ? { tax_identification_number: (tiers.siret ?? tiers.siren) as string } : {}),
      billing_address: {
        street_address: [tiers.address.street, tiers.address.street2].filter(Boolean).join(', ').slice(0, 250),
        city: tiers.address.city,
        zip_code: tiers.address.postalCode,
        country_code: tiers.address.country,
      },
    })
    if (outcome.kind === 'uncertain') {
      throw new ExternalServiceError(`Qonto n’a pas confirmé la création du client « ${tiers.name} » : réessayez, Kledg le retrouvera par son SIREN, son numéro de TVA ou son nom.`)
    }
    if (outcome.kind === 'refused') {
      const message = refusalMessage(outcome, 'client', tiers.name)
      if (outcome.status === 401 || outcome.status === 403) await recordRefusal(companyId, message)
      throw new ExternalServiceError(message)
    }
    found = outcome.value.id
  }
  // Remember it: the next invoice of this customer goes to the same Qonto client (unless another tiers already holds it).
  const holder = await prisma.tiers.findFirst({ where: { companyId, kind: 'CUSTOMER', qontoId: found }, select: { id: true } })
  if (!holder) await prisma.tiers.update({ where: { id: tiers.id }, data: { qontoId: found } })
  return found
}

const TIERS_SELECT = {
  id: true,
  name: true,
  siren: true,
  siret: true,
  vatNumber: true,
  email: true,
  qontoId: true,
  address: { select: { street: true, street2: true, postalCode: true, city: true, country: true } },
} satisfies Prisma.TiersSelect

/** Decimal quantity as Qonto reads it ("1.5"). */
function quantityText(quantity: { toString(): string }): string {
  const text = quantity.toString()
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text
}

/** Euros of cents as a decimal string ("1234.50"). */
const euros = (amountCents: number) => `${amountCents < 0 ? '-' : ''}${Math.floor(Math.abs(amountCents) / 100)}.${String(Math.abs(amountCents) % 100).padStart(2, '0')}`

async function loadForQonto(companyId: string, invoiceId: string) {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, companyId },
    select: {
      id: true,
      origin: true,
      externalId: true,
      qontoRequestedAt: true,
      qontoDraft: true,
      createdAt: true,
      issueDate: true,
      dueDate: true,
      deliveryDate: true,
      totalInclTax: true,
      tiers: { select: { name: true, siren: true, vatNumber: true, address: { select: { country: true } } } },
      company: { select: { vatExemptionMention: true } },
      lines: { orderBy: { position: 'asc' }, select: { position: true, label: true, quantity: true, unitPrice: true, vatRateBp: true, vatExemption: true, nature: true } },
    },
  })
  if (!invoice) throw new NotFoundError('Facture introuvable')
  return invoice
}

type LoadedInvoice = Awaited<ReturnType<typeof loadForQonto>>

/** Qonto's code of the legal basis of an exempt line (items[].vat_exemption_reason): training is CGI art. 261, 4, 4° a. */
const QONTO_EXEMPTION_REASON: Record<VatExemption, 'S261'> = { training: 'S261' }
/** Length Qonto accepts for terms_and_conditions. */
const QONTO_TERMS_MAX = 525

/**
 * The mention of the franchise en base an invoice carries: from 2027 the
 * derogatory exemption of CIBS art. L233-21 (Cibs_l233_21.operationFranchisee
 * of @kledg/law); before, the wording of CGI art. 293 E, II
 * (Cgi_293_e.consequencesFranchise, "TVA non applicable, article 293 B du CGI").
 */
export function franchiseMention(day: string): string {
  const dateAppreciationIn = date(day)
  // LAW-IN-KLEDG: the mention of the franchise en base, CIBS art. L233-21 from 2027, CGI art. 293 E, II until 2026
  if (CibsL23321.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte' && CibsL23321.operationFranchisee({ dateAppreciationIn, soumiseALaFranchiseFrancaiseIn: true }).exonerationDerogatoire) {
    return 'TVA non applicable, article L. 233-21 du CIBS'
  }
  const mention = Cgi293E.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte' ? null : FRANCHISE_MENTIONS[Cgi293E.consequencesFranchise({ dateAppreciationIn, baseIn: Cgi293E.BaseDeLaFranchise.Article293B(UNIT) }).mention.tag]
  if (mention === null) throw new ValidationError(`Kledg ne connaît pas la mention de la franchise en base de TVA en vigueur le ${day}.`)
  return mention
}

/** The words of the mentions of CGI art. 293 E, II. */
const FRANCHISE_MENTIONS: Record<Cgi293E.Mention['tag'], string | null> = {
  AucuneMention: null,
  TvaNonApplicableArticle293B: 'TVA non applicable, article 293 B du CGI',
  TvaNonApplicableArticle293BBis: 'TVA non applicable, article 293 B bis du CGI',
}

/**
 * The fixed indemnity for recovery costs an invoice to a professional
 * customer mentions (Ccom_l441_9.mentionsDeReglement and
 * Ccom_d441_5.indemniteForfaitaire of @kledg/law, C. com. L441-9, I and
 * D441-5). The penalty rate is the one of the Qonto organization's settings,
 * which Qonto prints: Kledg does not hold it. Null when not required.
 */
export function recoveryIndemnityMention(day: string): string | null {
  const asOf = date(day)
  const law = Ccom_l441_9.mentionsDeReglement({ dateAppreciationIn: asOf, activiteProfessionnelleIn: true, bonDeCommandeEtabliIn: false, personneMoraleIn: true, reiterationIn: false })
  if (!law.applicable) throw new ValidationError(`Kledg ne connaît pas la rédaction de l’article L. 441-9 du Code de commerce en vigueur le ${day}.`)
  if (!(law.dateDeReglement && law.tauxDesPenalites && law.indemniteForfaitaire && law.conditionsDEscompte)) return null
  const indemnityCents = centsOf(Ccom_d441_5.indemniteForfaitaire({ dateAppreciationIn: asOf }).montant)
  const euros = indemnityCents % 100 === 0 ? String(indemnityCents / 100) : (indemnityCents / 100).toFixed(2).replace('.', ',')
  return `Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement\u00a0: ${euros}\u00a0€ (C. com. art. L. 441-10 et D. 441-5).`
}

/** The mention "Autoliquidation" of an invoice whose customer owes the VAT (CGI ann. II art. 242 nonies A, I, 13°, Cgian2_242_nonies_a.mentionAutoliquidation of @kledg/law). */
function selfAssessmentMention(day: string): string {
  const dateAppreciationIn = date(day)
  const due = Cgian2242NoniesA.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte' && Cgian2242NoniesA.mentionAutoliquidation({ dateAppreciationIn, acquereurRedevableIn: true }).mentionAutoliquidation
  if (!due) throw new ValidationError(`Kledg ne connaît pas la rédaction de l'article 242 nonies A de l'annexe II au CGI en vigueur le ${day}.`)
  return 'Autoliquidation'
}

/**
 * Whether the customer owes the VAT of a service the invoice bills
 * (CGI ann. II art. 242 nonies A, I, 13°: the invoice then bears
 * "Autoliquidation"): a service line at 0 % that is not an exempt supply,
 * to a customer identified for VAT in another member state, treated as a
 * taxable person there (CGI art. 259-0) where the service is located
 * (euCustomerOwesServiceVat: Cgi_259_0.preneurAssujetti and
 * Cibs_l211_92.lieuPrestation, Cibs_l211_93.lieuPrestation, Cgi_259.lieuPrestation of @kledg/law, CGI art. 259, 1° under the general rule; Kledg
 * does not hold the exceptions of 259 A to 259 D). Goods at 0 % to such a
 * customer are an exempt intra-Community supply, not a reverse charge.
 */
export function customerSelfAssesses(invoice: { lines: ReadonlyArray<{ vatRateBp: number; vatExemption: string | null; nature: string }>; tiers: { vatNumber: string | null } | null }, day: string): boolean {
  if (!invoice.tiers?.vatNumber || !supplierInOtherMemberState({ vatNumber: invoice.tiers.vatNumber })) return false
  if (!invoice.lines.some((line) => line.nature === 'SERVICES' && line.vatRateBp === 0 && !isVatExemption(line.vatExemption))) return false
  const owes = euCustomerOwesServiceVat({ vatNumber: invoice.tiers.vatNumber }, day)
  if (owes === null) throw new ValidationError(`Kledg ne connaît pas la règle du lieu des prestations de services en vigueur le ${day}.`)
  return owes
}

/** Facts of the invoice date the payload depends on: the franchise en base of the company, whether the customer is a professional (it has a SIREN or a VAT number), whether it self-assesses the VAT (customerSelfAssesses) and the zero-rated operations of its lines (zeroRatedOperationsOf). */
export interface QontoPayloadFacts {
  franchise: boolean
  professionalCustomer: boolean
  customerSelfAssesses?: boolean
  zeroRated?: ZeroRatedOperation[]
}


/**
 * What Kledg sends to Qonto (GAPS 148, 166): with the lines, the legal basis
 * of each exempt line and the mention of the exemption (CGI ann. II art. 242
 * nonies A, I, 12°) in the notes, the mention of the franchise en base, the
 * fixed recovery indemnity for a professional customer, and the date of the
 * delivery or of the end of the service when it differs from the invoice
 * date (same article, 10°), "Autoliquidation" when the customer owes
 * the VAT (13°, customerSelfAssesses), and the reference of the exemption of
 * an intra-Community supply or an export (12°, Cgian2_242_nonies_a.referenceDeLExoneration of
 * @kledg/law through zeroRatedMention).
 */
export function payloadOf(
  invoice: Pick<LoadedInvoice, 'issueDate' | 'dueDate' | 'deliveryDate' | 'qontoDraft' | 'lines' | 'company'>,
  clientId: string,
  iban: string,
  facts: QontoPayloadFacts = { franchise: false, professionalCustomer: false },
): QontoNewClientInvoice {
  const issueDay = calendarDayOf(invoice.issueDate) as string
  const deliveryDay = calendarDayOf(invoice.deliveryDate)
  // The operation date is printed when it is determined and differs from the issue date (I, 10°, Cgian2_242_nonies_a.mentionsDeLaFacture of @kledg/law)
  const issueDate = date(issueDay)
  const lawHeld = Cgian2242NoniesA.texteApplicable({ dateAppreciationIn: issueDate }).texte.tag !== 'AucunTexte'
  const operationDate = deliveryDay && lawHeld ? Cgian2242NoniesA.mentionsDeLaFacture({ dateAppreciationIn: issueDate, lignesIn: [], dateOperationDetermineeIn: true, dateOperationIn: date(deliveryDay) }) : null
  if (deliveryDay && !lawHeld) throw new ValidationError(`Kledg ne connaît pas la rédaction de l'article 242 nonies A de l'annexe II au CGI en vigueur le ${issueDay}.`)
  const mentions = [
    ...invoiceExemptionMentions(invoice.lines, invoice.company.vatExemptionMention, issueDay).map((m) => m.text),
    ...(facts.franchise ? [franchiseMention(issueDay)] : []),
    ...(facts.zeroRated ?? []).flatMap((operation) => zeroRatedMention(operation, issueDay) ?? []),
    ...(facts.customerSelfAssesses ? [selfAssessmentMention(issueDay)] : []),
    ...(facts.professionalCustomer ? [recoveryIndemnityMention(issueDay)].filter((m): m is string => m !== null) : []),
  ].join('\n')
  return {
    client_id: clientId,
    issue_date: issueDay,
    due_date: calendarDayOf(invoice.dueDate) as string,
    currency: 'EUR',
    // Finalized (numbered by Qonto) unless the user asked for a draft in Qonto.
    status: invoice.qontoDraft ? ('draft' as const) : ('unpaid' as const),
    payment_methods: { iban },
    ...(deliveryDay && operationDate?.dateOperationAMentionner ? { performance_start_date: deliveryDay } : {}),
    ...(mentions ? { terms_and_conditions: mentions.slice(0, QONTO_TERMS_MAX) } : {}),
    items: invoice.lines.map((line) => ({
      // Qonto: title at most 40 characters, the full label in the description (1800).
      title: line.label.slice(0, 40),
      ...(line.label.length > 40 ? { description: line.label.slice(0, 1800) } : {}),
      quantity: quantityText(line.quantity),
      unit_price: { value: euros(cents(line.unitPrice)), currency: 'EUR' },
      vat_rate: String(line.vatRateBp / 10000),
      ...(isVatExemption(line.vatExemption) ? { vat_exemption_reason: QONTO_EXEMPTION_REASON[line.vatExemption] } : {}),
    })),
  }
}

/** The invoice a lost answer may have created: same client, date, total and number of items, not linked to another invoice. */
async function findCreated(companyId: string, qonto: QontoInvoicing, invoice: LoadedInvoice, clientId: string): Promise<QontoClientInvoice | null> {
  // From the moment Kledg recorded the invoice (before its first request): a retry moves qontoRequestedAt, not createdAt.
  const since = new Date(invoice.createdAt.getTime() - LOOKBACK_MS).toISOString()
  const { items } = await qonto.listClientInvoicesCreatedSince(since)
  const day = calendarDayOf(invoice.issueDate) as string
  const total = cents(invoice.totalInclTax)
  const candidates = items.filter(
    (q) =>
      (q.client?.id ?? null) === clientId &&
      (q.issue_date ?? '').startsWith(day) &&
      q.total_amount !== null &&
      q.total_amount !== undefined &&
      toCents(q.total_amount.value) === total &&
      (q.items ?? []).length === invoice.lines.length &&
      q.status !== 'canceled',
  )
  if (candidates.length === 0) return null
  const linked = await prisma.invoice.findMany({ where: { companyId, source: 'QONTO', externalId: { in: candidates.map((c) => c.id) } }, select: { externalId: true } })
  const taken = new Set(linked.map((l) => l.externalId))
  return candidates.find((c) => !taken.has(c.id)) ?? null
}

/** Stores what Qonto created on the pending invoice: Qonto's id, number, status, PDF and, when they differ, its amounts. */
async function adopt(companyId: string, invoiceId: string, created: QontoClientInvoice): Promise<void> {
  const mapped = mapClientInvoice({ ...created, client: created.client ?? null })
  await prisma.$transaction(async (tx) => {
    const locked = await lockInvoice(tx, companyId, invoiceId)
    if (locked.externalId) return
    // A draft in Qonto stays without number in Kledg until it is finalized there (the import completes it).
    const number = created.status === 'draft' ? null : created.number?.trim() || null
    if (number) {
      const clash = await tx.invoice.findFirst({ where: { companyId, direction: 'SALE', number, id: { not: invoiceId } }, select: { id: true } })
      if (clash) {
        throw new ConflictError(
          `Qonto a créé la facture sous le n° ${number}, déjà porté par une autre facture de vente dans Kledg : corrigez la numérotation dans Qonto ou le numéro de l’autre facture, puis reprenez la création.`,
        )
      }
    }
    const data: Prisma.InvoiceUpdateInput = {
      externalId: created.id,
      number,
      externalStatus: created.status ?? null,
      externalAttachmentId: created.attachment_id ?? null,
      qontoDraft: created.status === 'draft',
    }
    if (mapped.kind === 'ok') {
      const current = await tx.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
        select: { totalInclTax: true, lines: { orderBy: { position: 'asc' }, select: { accountCode: true, nature: true, fixedAsset: true } } },
      })
      const doc = mapped.invoice
      if (doc.totals.totalInclTaxCents !== cents(current.totalInclTax) && doc.lines.length === current.lines.length) {
        // Qonto rounds its own way: the document's amounts are the invoice; Kledg's accounts stay on the lines.
        await tx.invoiceLine.deleteMany({ where: { invoiceId } })
        await tx.invoiceVatBreakdown.deleteMany({ where: { invoiceId } })
        data.totalExclTax = centsToDecimal(doc.totals.totalExclTaxCents)
        data.totalVat = centsToDecimal(doc.totals.totalVatCents)
        data.totalInclTax = centsToDecimal(doc.totals.totalInclTaxCents)
        data.lines = {
          create: doc.lines.map((line, i) => ({
            position: i + 1,
            label: line.label,
            quantity: new Prisma.Decimal(line.quantityThousandths).div(1000),
            unitPrice: centsToDecimal(line.unitPriceCents),
            vatRateBp: line.vatRateBp,
            totalExclTax: centsToDecimal(line.totalExclTaxCents),
            accountCode: current.lines[i].accountCode,
            nature: current.lines[i].nature,
            fixedAsset: current.lines[i].fixedAsset,
          })),
        }
        data.vatBreakdown = { create: doc.totals.breakdown.map((row) => ({ vatRateBp: row.vatRateBp, baseAmount: centsToDecimal(row.baseCents), vatAmount: centsToDecimal(row.vatCents) })) }
      }
    }
    await tx.invoice.update({ where: { id: invoiceId }, data })
  })
  await writeAuditLog('info', `Invoice created in Qonto: ${created.number ?? created.id}`, {
    action: 'CREATE_INVOICE_IN_QONTO',
    companyId,
    metadata: { invoiceId, qontoId: created.id },
  })
}

/** The Qonto client of the customer and the IBAN to print: everything Qonto needs before the invoice is sent. */
async function prerequisites(companyId: string, qonto: QontoInvoicing, tiersId: string) {
  const tiers = await prisma.tiers.findFirst({ where: { id: tiersId, companyId }, select: TIERS_SELECT })
  if (!tiers) throw new NotFoundError('Tiers introuvable')
  const clientId = await ensureQontoClient(companyId, qonto, tiers)
  const iban = await qonto.mainIban()
  if (!iban) throw new ValidationError('Aucun compte Qonto avec un IBAN : Qonto imprime l’IBAN du compte principal sur la facture.')
  return { clientId, iban }
}

/** Sends a pending invoice to Qonto (after looking for it there when `lookFirst`), then stores Qonto's answer. */
async function send(companyId: string, invoiceId: string, qonto: QontoInvoicing, target: { clientId: string; iban: string }, lookFirst: boolean): Promise<InvoiceDetail> {
  const invoice = await loadForQonto(companyId, invoiceId)
  const { clientId, iban } = target
  if (lookFirst) {
    const existing = await findCreated(companyId, qonto, invoice, clientId)
    if (existing) {
      await adopt(companyId, invoiceId, existing)
      return getInvoice(companyId, invoiceId)
    }
  }
  const issueDay = calendarDayOf(invoice.issueDate) as string
  // Under the franchise unless a ceiling was exceeded on or before the issue day (franchiseEndedOn): no franchise mention then
  const franchise = (await vatRegimeOn(companyId, issueDay)).franchise && (await franchiseEndedOn(companyId, issueDay)) === null
  const professionalCustomer = Boolean(invoice.tiers?.siren || invoice.tiers?.vatNumber)
  const outcome = await qonto.createClientInvoice(payloadOf(invoice, clientId, iban, { franchise, professionalCustomer, customerSelfAssesses: customerSelfAssesses(invoice, issueDay), zeroRated: franchise ? [] : zeroRatedOperationsOf(invoice) }))
  if (outcome.kind === 'created') {
    await adopt(companyId, invoiceId, outcome.value)
    return getInvoice(companyId, invoiceId)
  }
  if (outcome.kind === 'uncertain') throw new ExternalServiceError(UNCERTAIN_MESSAGE)
  // Refused: nothing exists at Qonto (looked for first on a retry), the pending record goes.
  const message = refusalMessage(outcome, 'invoice', invoice.tiers.name)
  await prisma.invoice.deleteMany({ where: { id: invoiceId, companyId, externalId: null, entryId: null } })
  if (outcome.status === 401 || outcome.status === 403) await recordRefusal(companyId, message)
  throw new ExternalServiceError(message)
}

/** Creates a sales invoice in Qonto first, then keeps it in Kledg as a draft to post (see the module header). */
export async function createInvoiceInQonto(companyId: string, input: CreateInvoiceInput, options: { source?: string } = {}): Promise<InvoiceDetail> {
  if (input.direction !== 'SALE') throw new ValidationError('Seule une facture de vente se crée dans Qonto.')
  if (input.typeCode === '381') {
    throw new ValidationError('Qonto n’ouvre pas la création d’avoirs à la clé API enregistrée par Kledg : numérotez l’avoir dans Kledg, ou créez-le dans Qonto puis importez-le.')
  }
  if (input.number) throw new ValidationError('Qonto donne le numéro de la facture : laissez le numéro vide, ou choisissez « Enregistrer une facture déjà émise ».')
  const capability = await qontoInvoicingCapability(companyId)
  if (!capability.connected) throw new ValidationError(QONTO_NOT_CONNECTED_MESSAGE)
  if (capability.refusal) throw new ValidationError(capability.refusal.startsWith(QONTO_REFUSED_PREFIX) ? capability.refusal : `${QONTO_REFUSED_PREFIX} : ${capability.refusal}`)
  await limitBankCalls(companyId)
  const qonto = await qontoFor(companyId)
  const target = await prerequisites(companyId, qonto, input.tiersId)
  // Recorded before it is sent (checked like any invoice: tiers, lines, VAT, due date), so a lost answer is found again.
  const draft = await createInvoice(companyId, { ...input, number: null }, { source: options.source, origin: 'QONTO', qontoRequestedAt: new Date(), qontoDraft: input.qontoStatus === 'draft' })
  return send(companyId, draft.id, qonto, target, false)
}

/**
 * Resumes the creation in Qonto of an invoice whose answer was lost: looks
 * for it at Qonto first, else sends it again. Claimed first (an
 * optimistic update of qontoRequestedAt), so two retries never both send it.
 */
export async function resumeQontoInvoice(companyId: string, invoiceId: string): Promise<InvoiceDetail> {
  const invoice = await prisma.invoice.findFirst({ where: { id: invoiceId, companyId }, select: { origin: true, externalId: true, qontoRequestedAt: true, tiersId: true } })
  if (!invoice) throw new NotFoundError('Facture introuvable')
  if (invoice.origin !== 'QONTO' || !invoice.qontoRequestedAt || invoice.externalId) {
    throw new ConflictError('Cette facture n’attend pas de réponse de Qonto.')
  }
  if (Date.now() - invoice.qontoRequestedAt.getTime() < CLAIM_AFTER_MS) {
    throw new ConflictError('Kledg attend encore la réponse de Qonto pour cette facture : réessayez dans une minute.')
  }
  await limitBankCalls(companyId)
  // Claimed under the invoice lock, which also checks an approved MCP action's invoice (KLEDG-R3-MCP-01)
  const claimed = await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, companyId, invoiceId)
    return tx.invoice.updateMany({
      where: { id: invoiceId, companyId, externalId: null, qontoRequestedAt: invoice.qontoRequestedAt },
      data: { qontoRequestedAt: new Date() },
    })
  })
  if (claimed.count === 0) throw new ConflictError('La création de cette facture dans Qonto est déjà reprise : actualisez la page.')
  const qonto = await qontoFor(companyId)
  return send(companyId, invoiceId, qonto, await prerequisites(companyId, qonto, invoice.tiersId), true)
}
