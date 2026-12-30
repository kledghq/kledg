/**
 * Reads a sales invoice and the company, and gives the record
 * buildOutboundInvoice turns into an e-invoice. Scoped by the company: an
 * invoice of another company, or a purchase, is a 404.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { legalMentions, legalMentionsInputOf, type MissingMention } from '@/lib/legal-mentions/mentions'
import { vatRegimeOn } from '@/lib/companies/vat-regime-on'
import { customerSelfAssesses, franchiseMention, recoveryIndemnityMention } from '@/lib/invoices/create-in-qonto.service'
import { mentionOf, isVatExemption } from '@/lib/invoices/vat-exemptions'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { buildOutboundInvoice, type InvoiceRecord } from './build-document'
import { reformMentions } from './law-missing'
import { parseEInvoicingSettings } from './settings'
import type { OutboundAddress, OutboundInvoice } from './document'

const ADDRESS = { select: { street: true, street2: true, postalCode: true, city: true, country: true } } as const

const INVOICE_SELECT = {
  id: true,
  direction: true,
  number: true,
  typeCode: true,
  issueDate: true,
  dueDate: true,
  deliveryDate: true,
  currency: true,
  deliveryAddress: true,
  purchaseOrderReference: true,
  deliveryNoteReference: true,
  billingAddress: true,
  vatCountry: true,
  buyerSiren: true,
  buyerVatNumber: true,
  creditedInvoice: { select: { number: true, issueDate: true } },
  tiers: { select: { name: true, siren: true, siret: true, vatNumber: true, address: ADDRESS } },
  lines: { orderBy: { position: 'asc' }, select: { position: true, label: true, quantity: true, unitPrice: true, vatRateBp: true, totalExclTax: true, nature: true, vatExemption: true } },
  vatBreakdown: { orderBy: { vatRateBp: 'desc' }, select: { vatRateBp: true, baseAmount: true, vatAmount: true } },
} satisfies Prisma.InvoiceSelect

export const COMPANY_SELECT = {
  name: true,
  siren: true,
  vatNumber: true,
  vatRegime: true,
  legalType: true,
  shareCapital: true,
  rcsCity: true,
  liquidationStartedOn: true,
  servicesVatOnDebits: true,
  eInvoicingSettings: true,
  vatExemptionMention: true,
  address: ADDRESS,
  headquartersAddress: ADDRESS,
} satisfies Prisma.CompanySelect

type AddressRow = { street: string; street2: string | null; postalCode: string; city: string; country: string } | null

const addressOf = (a: AddressRow): OutboundAddress | null => (a ? { street: a.street, street2: a.street2, postalCode: a.postalCode, city: a.city, country: a.country || 'FR' } : null)

/** A stored delivery address (Invoice.deliveryAddress), null when unreadable. */
export function deliveryAddressOf(value: unknown): OutboundAddress | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const str = (k: string) => (typeof v[k] === 'string' && (v[k] as string).trim() ? (v[k] as string).trim() : null)
  const street = str('street')
  const postalCode = str('postalCode')
  const city = str('city')
  if (!street || !postalCode || !city) return null
  return { street, street2: str('street2'), postalCode, city, country: (str('country') ?? 'FR').toUpperCase() }
}

const cents = (v: { toString(): string } | null) => parseCents(v) ?? 0

export async function loadOutboundInvoice(companyId: string, invoiceId: string, db: Pick<Prisma.TransactionClient, 'invoice' | 'company' | 'taxRegimeHistory'> = prisma): Promise<{ document: OutboundInvoice; invoiceId: string; missingMentions: MissingMention[] }> {
  const [invoice, company] = await Promise.all([
    db.invoice.findFirst({ where: { id: invoiceId, companyId }, select: INVOICE_SELECT }),
    db.company.findUnique({ where: { id: companyId }, select: COMPANY_SELECT }),
  ])
  if (!invoice || !company) throw new NotFoundError('Facture introuvable')
  if (invoice.direction !== 'SALE') throw new ValidationError('Seules les factures de vente sont émises en facture électronique ; une facture d’achat se reçoit.')
  const day = calendarDayOf(invoice.issueDate) as string
  const franchise = (await vatRegimeOn(companyId, day, { db, fallback: company.vatRegime })).franchise
  const tiers = invoice.tiers
  // The company's identity (C. com. R123-237, R123-238) from the one source of the mentions
  // R123-237, 4°: an invoice issued once the company is in liquidation says so; one issued before does not
  const companyInput = legalMentionsInputOf(company, franchise)
  const identity = legalMentions({ ...companyInput, liquidationStartedOn: companyInput.liquidationStartedOn && companyInput.liquidationStartedOn <= day ? companyInput.liquidationStartedOn : null })
  const lines = invoice.lines.map((l) => ({
    position: l.position,
    label: l.label,
    quantityThousandths: Math.round(Number(l.quantity) * 1000),
    unitPriceCents: cents(l.unitPrice),
    totalExclTaxCents: cents(l.totalExclTax),
    vatRateBp: l.vatRateBp,
    nature: l.nature,
    vatExemption: l.vatExemption,
  }))
  const exemptions: Record<string, string> = {}
  for (const l of lines) if (isVatExemption(l.vatExemption)) exemptions[l.vatExemption] = mentionOf(l.vatExemption, company.vatExemptionMention, day)
  const buyerSiren = tiers?.siren ?? invoice.buyerSiren
  const buyerVat = tiers?.vatNumber ?? invoice.buyerVatNumber
  const professional = !!(buyerSiren || buyerVat)
  const debitsOption = company.servicesVatOnDebits && !franchise
  const deliveryAddress = deliveryAddressOf(invoice.deliveryAddress)
  // The mentions of the reform on the issue day (Cgian2_242_nonies_a.mentionsAjoutees, Decret_2022_1299_3.datesDApplication, Loi_2022_1157_26.calendrierDeLaReforme of @kledg/law); the category as on the page Facturation électronique, PME until chosen
  const settings = parseEInvoicingSettings(company.eInvoicingSettings)
  const reform = reformMentions({
    issueDate: day,
    category: settings.category ?? 'pme',
    singleTaxableMember: settings.singleTaxableMember,
    goods: lines.some((l) => l.nature === 'GOODS'),
    services: lines.some((l) => l.nature === 'SERVICES'),
    deliveryAddressDiffers: deliveryAddress !== null,
    debitsOption,
  })
  const record: InvoiceRecord = {
    number: invoice.number,
    typeCode: invoice.typeCode,
    issueDate: day,
    dueDate: calendarDayOf(invoice.dueDate),
    deliveryDate: calendarDayOf(invoice.deliveryDate),
    currency: invoice.currency,
    seller: {
      name: company.name,
      siren: company.siren,
      siret: null,
      vatNumber: franchise ? null : company.vatNumber,
      address: addressOf(company.headquartersAddress ?? company.address),
      legalInfo: identity.legalInfo,
    },
    buyer: {
      name: tiers?.name ?? 'Client',
      siren: buyerSiren,
      siret: tiers?.siret ?? null,
      vatNumber: buyerVat,
      address: addressOf(tiers?.address ?? null),
      legalInfo: null,
    },
    deliveryAddress,
    purchaseOrderReference: invoice.purchaseOrderReference,
    deliveryNoteReference: invoice.deliveryNoteReference,
    billingAddress: deliveryAddressOf(invoice.billingAddress),
    precedingInvoice: invoice.creditedInvoice?.number ? { number: invoice.creditedInvoice.number, issueDate: calendarDayOf(invoice.creditedInvoice.issueDate) as string } : null,
    lines,
    breakdown: invoice.vatBreakdown.map((b) => ({ vatRateBp: b.vatRateBp, baseCents: cents(b.baseAmount), vatCents: cents(b.vatAmount) })),
    debitsOption,
    prepaidCents: 0,
    mentions: {
      exemptions,
      franchise: franchise ? franchiseMention(day) : null,
      customerSelfAssesses: customerSelfAssesses({ lines, tiers: { vatNumber: buyerVat } }, day),
      recoveryIndemnity: professional ? recoveryIndemnityMention(day) : null,
      debitsOption: reform?.mentions.find((m) => m.id === 'debitsOption')?.label ?? null,
    },
  }
  return { document: buildOutboundInvoice(record), invoiceId: invoice.id, missingMentions: identity.missing }
}
