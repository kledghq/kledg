/**
 * Import of Stripe invoices (Stripe Billing and Invoicing) into the sales
 * invoices, their customers into the tiers, and the booking of their
 * Stripe payments (#189). Read only on Stripe's side, with the restricted
 * key of the Stripe connection (lib/banking/providers/stripe/client.ts for
 * the endpoints, stripe-mapping.ts for the amounts, stripe-payments.service.ts
 * for the payments).
 *
 * Invariants owned here:
 * - Stripe is called with the company's own stored key only;
 * - idempotent: a customer is found again by its Stripe id (unique per
 *   company and kind), an invoice by its Stripe id (unique per company and
 *   source); running the import twice creates nothing twice;
 * - no duplicate of an invoice issued in Kledg: an invoice whose number is
 *   already in the sales register is refused and reported;
 * - numbers stay as Stripe gives them (origin STRIPE), outside Kledg's
 *   numbering series;
 * - an imported invoice already posted keeps its amounts (its entry is the
 *   books); only its Stripe status and payments are refreshed;
 * - an invoice whose amounts do not add up is not imported, and reported.
 */

import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { calendarDay } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { dayToDate } from '@/lib/accounting/entry-date'
import { openCredentials, requireEncryptionKey } from '@/lib/banking/credentials'
import { BankAuthorizationError } from '@/lib/banking/errors'
import { limitBankCalls } from '@/lib/banking/guard'
import { isStripeAppCredentials, stripeAppAccessToken } from '@/lib/banking/stripe-app-token'
import { StripeClient, stripeIdOf, type StripeInvoice, type StripeTaxRate } from '@/lib/banking/providers/stripe/client'
import { getPaymentTerms } from '@/lib/companies/payment-terms.service'
import { logger } from '@/lib/logger'
import { createTiers, termsOfTiers } from '@/lib/tiers/manage-tiers.service'
import { centsToDecimal } from '@/lib/utils/money'
import { identityOf } from './import-qonto-invoices.service'
import { defaultLineNature } from './line-nature'
import type { MappedInvoice } from './qonto-mapping'
import { defaultDueDate } from './status'
import { balanceAppliedOf, balanceCreditedOf, mapStripeCreditNote, mapStripeInvoice, stripeCustomerOf, taxRateIdsOf, type StripeCustomerSnapshot } from './stripe-mapping'
import { bookStripeInvoicePayments, type StripePaymentsResult } from './stripe-payments.service'

/** Body of POST /api/invoices/import-stripe. */
export const ImportStripeBodySchema = z
  .object({
    since: calendarDay('Date de début invalide').optional(),
  })
  .optional()
  .default({})

export interface ImportStripeResult {
  tiers: { created: number; updated: number }
  invoices: { created: number; updated: number; unchanged: number }
  /** Credit notes (381) of the imported invoices, tied to the credited invoice's customer. */
  creditNotes: { created: number; updated: number; unchanged: number }
  /** Why the credit notes were not read (the key lacks the right); the invoices are imported all the same. */
  creditNotesSkipped?: string
  /** Invoices Stripe holds that Kledg leaves aside on purpose (drafts, void). */
  ignored: number
  /** Invoices not imported, with the French reason. */
  refused: Array<{ reference: string; reason: string }>
  /** The Stripe payments of the imported invoices. */
  payments: StripePaymentsResult
}

export const STRIPE_NOT_CONNECTED_MESSAGE = "Stripe n'est pas connecté pour cette société\u00a0: connectez-le depuis la page Banque."
const UNREADABLE_MESSAGE = 'La clé Stripe enregistrée ne peut plus être lue\u00a0: saisissez-la de nouveau depuis la page Banque.'

/** A Stripe client with the company's stored restricted key, or the access token of the Stripe app. */
export async function stripeClientFor(companyId: string, options: { fetch?: typeof fetch } = {}): Promise<StripeClient> {
  const integration = await prisma.integration.findFirst({
    where: { companyId, provider: 'STRIPE', status: 'active', type: 'BANKING' },
    select: { id: true, provider: true, credentials: true, credentialsEncrypted: true },
  })
  if (!integration) throw new NotFoundError(STRIPE_NOT_CONNECTED_MESSAGE)
  let credentials: Record<string, unknown>
  try {
    credentials = openCredentials(integration.provider, integration.credentials, integration.credentialsEncrypted, requireEncryptionKey(), companyId)
  } catch (error) {
    logger.error('[Stripe] Stored key unreadable', error)
    throw new ValidationError(UNREADABLE_MESSAGE)
  }
  // Connected through the Stripe app (#188): its access token, renewed when it expires
  if (isStripeAppCredentials(credentials)) {
    return new StripeClient({ secretKey: () => stripeAppAccessToken(integration.id, companyId, { fetch: options.fetch }), fetch: options.fetch })
  }
  const secretKey = credentials.secretKey
  if (typeof secretKey !== 'string' || !secretKey.trim()) throw new ValidationError(UNREADABLE_MESSAGE)
  return new StripeClient({ secretKey: secretKey.trim(), fetch: options.fetch })
}

type Counters = Omit<ImportStripeResult, 'payments'>

async function upsertCustomer(companyId: string, customer: StripeCustomerSnapshot, counters: Counters): Promise<string> {
  const existing = await prisma.tiers.findFirst({ where: { companyId, kind: 'CUSTOMER', stripeId: customer.id }, select: { id: true, name: true, email: true } })
  if (existing) {
    if (existing.name !== customer.name || (customer.email && existing.email !== customer.email)) {
      await prisma.tiers.update({ where: { id: existing.id }, data: { name: customer.name, ...(customer.email ? { email: customer.email } : {}) } })
      counters.tiers.updated += 1
    }
    return existing.id
  }
  const identity = identityOf(null, customer.vatNumber)
  const created = await createTiers(
    companyId,
    { kind: 'CUSTOMER', name: customer.name, ...identity, email: customer.email, address: customer.address, stripeId: customer.id },
    { source: 'stripe' },
  )
  counters.tiers.created += 1
  return created.id
}

/** The ids of the charges that paid an invoice (ch_...), read from its invoice payments. */
async function chargesOf(stripe: StripeClient, invoice: StripeInvoice): Promise<string[]> {
  if (!invoice.amount_paid) return []
  const charges = new Set<string>()
  for (const payment of await stripe.listInvoicePayments(invoice.id)) {
    if (payment.status !== 'paid' || !payment.payment) continue
    const direct = stripeIdOf(payment.payment.charge)
    if (direct) charges.add(direct)
    const intent = stripeIdOf(payment.payment.payment_intent)
    if (intent) {
      for (const charge of await stripe.listChargesOfPaymentIntent(intent)) {
        if (charge.status === 'succeeded' || charge.paid) charges.add(charge.id)
      }
    }
  }
  return [...charges].sort()
}

const sameRefs = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((ref, i) => ref === b[i])

async function saveInvoice(
  companyId: string,
  tiersId: string,
  mapped: MappedInvoice,
  paymentRefs: string[],
  company: { siren: string; vatNumber: string | null; activityCode: string | null },
  counters: Counters,
  /** A credit note: the invoice it credits (its label, and the link to letter them together). */
  credited: { id: string; number: string | null } | undefined,
  /** The Stripe customer balance the document used (invoice) or credited (credit note), in cents. */
  customerBalanceCents: number,
) {
  const bucket = mapped.typeCode === '381' ? counters.creditNotes : counters.invoices
  const existing = await prisma.invoice.findFirst({
    where: { companyId, source: 'STRIPE', externalId: mapped.externalId },
    select: { id: true, entryId: true, externalStatus: true, externalPaymentRefs: true, customerBalanceCents: true },
  })
  if (existing?.entryId) {
    // A credit note imported before its link was kept (Invoice.creditedInvoiceId)
    if (credited) await prisma.invoice.updateMany({ where: { id: existing.id, creditedInvoiceId: null }, data: { creditedInvoiceId: credited.id } })
    if (existing.externalStatus !== mapped.status || !sameRefs(existing.externalPaymentRefs, paymentRefs) || existing.customerBalanceCents !== customerBalanceCents) {
      await prisma.invoice.update({ where: { id: existing.id }, data: { externalStatus: mapped.status, externalPaymentRefs: paymentRefs, customerBalanceCents } })
      bucket.updated += 1
    } else bucket.unchanged += 1
    return
  }
  const clash = await prisma.invoice.findFirst({
    where: { companyId, direction: 'SALE', number: mapped.number, ...(existing ? { id: { not: existing.id } } : {}) },
    select: { id: true },
  })
  if (clash) {
    counters.refused.push({ reference: mapped.number, reason: 'une facture de même numéro est déjà enregistrée dans Kledg' })
    return
  }
  const tiers = await prisma.tiers.findUniqueOrThrow({ where: { id: tiersId }, select: { siren: true, vatNumber: true, paymentTermsDays: true, paymentTermsEndOfMonth: true, defaultAccountCode: true } })
  // Stripe says nothing of goods or services: the tiers' account, else the company's activity (#132)
  const nature = defaultLineNature({ tiersAccountCode: tiers.defaultAccountCode, activityCode: company.activityCode })
  const dueDate = mapped.dueDate ?? defaultDueDate(mapped.issueDate, termsOfTiers(tiers) ?? (await getPaymentTerms(companyId)))
  const data = {
    tiersId,
    typeCode: mapped.typeCode ?? '380',
    ...(credited ? { label: `Avoir sur la facture n° ${credited.number ?? ''}`, creditedInvoiceId: credited.id } : {}),
    number: mapped.number,
    issueDate: dayToDate(mapped.issueDate),
    dueDate: dayToDate(dueDate < mapped.issueDate ? mapped.issueDate : dueDate),
    externalStatus: mapped.status,
    externalPaymentRefs: paymentRefs,
    customerBalanceCents,
    sellerSiren: company.siren,
    sellerVatNumber: company.vatNumber,
    buyerSiren: tiers.siren,
    buyerVatNumber: tiers.vatNumber,
    // Another member state's VAT, declared through the one-stop shop (oss.ts)
    vatCountry: mapped.vatCountry ?? null,
    totalExclTax: centsToDecimal(mapped.totals.totalExclTaxCents),
    totalVat: centsToDecimal(mapped.totals.totalVatCents),
    totalInclTax: centsToDecimal(mapped.totals.totalInclTaxCents),
    lines: {
      create: mapped.lines.map((line, i) => ({
        position: i + 1,
        label: line.label,
        quantity: new Prisma.Decimal(line.quantityThousandths).div(1000),
        unitPrice: centsToDecimal(line.unitPriceCents),
        vatRateBp: line.vatRateBp,
        totalExclTax: centsToDecimal(line.totalExclTaxCents),
        nature,
      })),
    },
    vatBreakdown: {
      create: mapped.totals.breakdown.map((row) => ({ vatRateBp: row.vatRateBp, baseAmount: centsToDecimal(row.baseCents), vatAmount: centsToDecimal(row.vatCents) })),
    },
  }
  await prisma.$transaction(async (tx) => {
    if (existing) {
      // Not posted (checked above, again under the row lock): replace its lines with the document's.
      const locked = await tx.$queryRaw<Array<{ entryId: string | null }>>`SELECT "entryId" FROM "invoices" WHERE "id" = ${existing.id} FOR UPDATE`
      if (locked[0]?.entryId) return
      // The accounts and natures chosen in Kledg stay on the lines when the document keeps its shape.
      const kept = await tx.invoiceLine.findMany({ where: { invoiceId: existing.id }, orderBy: { position: 'asc' }, select: { accountCode: true, nature: true, fixedAsset: true } })
      const lines =
        kept.length === mapped.lines.length
          ? { create: data.lines.create.map((line, i) => ({ ...line, accountCode: kept[i].accountCode, nature: kept[i].nature, fixedAsset: kept[i].fixedAsset })) }
          : data.lines
      await tx.invoiceLine.deleteMany({ where: { invoiceId: existing.id } })
      await tx.invoiceVatBreakdown.deleteMany({ where: { invoiceId: existing.id } })
      await tx.invoice.update({ where: { id: existing.id }, data: { ...data, lines } })
    } else {
      await tx.invoice.create({ data: { ...data, companyId, direction: 'SALE', source: 'STRIPE', origin: 'STRIPE', externalId: mapped.externalId } })
    }
  })
  if (existing) bucket.updated += 1
  else bucket.created += 1
}

export async function importStripeInvoices(companyId: string, input: { since?: string } = {}, options: { fetch?: typeof fetch } = {}): Promise<ImportStripeResult> {
  await limitBankCalls(companyId)
  const stripe = await stripeClientFor(companyId, options)
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { siren: true, vatNumber: true, activityCode: true } })
  const counters: Counters = {
    tiers: { created: 0, updated: 0 },
    invoices: { created: 0, updated: 0, unchanged: 0 },
    creditNotes: { created: 0, updated: 0, unchanged: 0 },
    ignored: 0,
    refused: [],
  }

  const invoices = await stripe.listInvoices(input.since ? dayToDate(input.since) : undefined)
  // Tax rates are few and shared by many invoices: each is read once per import.
  const taxRates = new Map<string, StripeTaxRate>()
  // Oldest first: a customer's tiers takes the name of its latest invoice.
  for (const invoice of [...invoices].reverse()) {
    const lines = invoice.lines?.has_more ? await stripe.listInvoiceLines(invoice.id) : (invoice.lines?.data ?? [])
    if (invoice.status !== 'draft' && invoice.status !== 'void') {
      for (const id of taxRateIdsOf(lines)) if (!taxRates.has(id)) taxRates.set(id, await stripe.getTaxRate(id))
    }
    const mapped = mapStripeInvoice(invoice, lines, taxRates)
    if (mapped.kind === 'ignored') {
      counters.ignored += 1
      continue
    }
    if (mapped.kind === 'refused') {
      counters.refused.push({ reference: invoice.number || invoice.id, reason: mapped.reason })
      continue
    }
    const customer = stripeCustomerOf(invoice)
    if (!customer) {
      counters.refused.push({ reference: mapped.invoice.number, reason: 'client absent' })
      continue
    }
    const tiersId = await upsertCustomer(companyId, customer, counters)
    await saveInvoice(companyId, tiersId, mapped.invoice, await chargesOf(stripe, invoice), company, counters, undefined, balanceAppliedOf(invoice))
  }

  // Then the credit notes, once the invoices they credit are in Kledg
  try {
    await importCreditNotes(companyId, stripe, input.since ? dayToDate(input.since) : undefined, taxRates, company, counters)
  } catch (error) {
    if (!(error instanceof BankAuthorizationError)) throw error
    counters.creditNotesSkipped = error.message
  }

  // The tax of the payments a payout line sums, read before the line is booked
  const { bookStripeTaxPayments } = await import('./stripe-tax-payments.service')
  await bookStripeTaxPayments(companyId, stripe)
  const payments = await bookStripeInvoicePayments(companyId)
  await writeAuditLog('info', 'Stripe invoices imported', {
    action: 'IMPORT_STRIPE_INVOICES',
    companyId,
    metadata: {
      tiers: counters.tiers,
      invoices: counters.invoices,
      creditNotes: counters.creditNotes,
      ignored: counters.ignored,
      refused: counters.refused.length,
      payments: { booked: payments.booked, alreadyBooked: payments.alreadyBooked.length, failed: payments.failed.length },
    },
  })
  return { ...counters, payments }
}

/**
 * The Stripe credit notes, as sales credit notes (381) of the customer of
 * the invoice they credit (mapStripeCreditNote). A credit note whose invoice
 * is not in Kledg is refused: import or enter that invoice first. Its
 * payments are its refunds (refunds[].refund, re_...): bookStripeInvoicePayments
 * books them against the customer account, as it books the charges of an
 * invoice.
 */
async function importCreditNotes(
  companyId: string,
  stripe: StripeClient,
  since: Date | undefined,
  taxRates: Map<string, StripeTaxRate>,
  company: { siren: string; vatNumber: string | null; activityCode: string | null },
  counters: Counters,
) {
  const creditNotes = await stripe.listCreditNotes(since)
  for (const creditNote of [...creditNotes].reverse()) {
    const reference = creditNote.number || creditNote.id
    if (creditNote.status !== 'issued') {
      counters.ignored += 1
      continue
    }
    const invoiceId = stripeIdOf(creditNote.invoice)
    const credited = invoiceId
      ? await prisma.invoice.findFirst({
          where: { companyId, source: 'STRIPE', externalId: invoiceId, typeCode: '380' },
          select: { id: true, number: true, tiersId: true, tiers: { select: { address: { select: { country: true } } } } },
        })
      : null
    if (!credited) {
      counters.refused.push({ reference, reason: 'la facture qu’il crédite n’est pas dans Kledg\u00a0: importez-la d’abord' })
      continue
    }
    const lines = creditNote.lines?.has_more ? await stripe.listCreditNoteLines(creditNote.id) : (creditNote.lines?.data ?? [])
    for (const id of taxRateIdsOf(lines)) if (!taxRates.has(id)) taxRates.set(id, await stripe.getTaxRate(id))
    const mapped = mapStripeCreditNote(creditNote, lines, taxRates, credited.tiers.address?.country ?? null)
    if (mapped.kind === 'ignored') {
      counters.ignored += 1
      continue
    }
    if (mapped.kind === 'refused') {
      counters.refused.push({ reference, reason: mapped.reason })
      continue
    }
    const refunds = [...new Set((creditNote.refunds ?? []).map((r) => stripeIdOf(r.refund)).filter((id): id is string => Boolean(id)))].sort()
    await saveInvoice(companyId, credited.tiersId, mapped.invoice, refunds, company, counters, credited, balanceCreditedOf(creditNote))
  }
}
