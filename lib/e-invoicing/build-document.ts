/**
 * A sales invoice record turned into the OutboundInvoice an e-invoice is
 * written from. Pure: the service (load-document.service.ts) reads the
 * record and the mentions, this decides the VAT category of each line, the
 * breakdown, the cadre de facturation and the notes.
 *
 * Amounts are the invoice's, never recomputed: the VAT per rate is the
 * stored breakdown (CGI ann. II art. 242 nonies A, I, 11°, the legal amount,
 * computed once per rate by lib/invoices/amounts.ts like EN 16931 BR-CO-17).
 *
 * VAT category of a line (UNCL 5305, EN 16931):
 * - a rate above zero: S;
 * - an exemption recorded on the line (lib/invoices/vat-exemptions.ts), or a
 *   company under the franchise en base: E, with the mention (12°);
 * - a service whose customer self-assesses the VAT (customerSelfAssesses):
 *   AE, "Autoliquidation" (13°);
 * - goods at 0 % to a customer identified in another member state: K
 *   (exempt intra-Community supply), outside the EU: G (export), with the
 *   reference of the exemption (12°, Cgian2_242_nonies_a.referenceDeLExoneration of @kledg/law,
 *   lib/invoices/zero-rated.ts);
 * - a service at 0 % to a customer abroad: O (outside the scope of French
 *   VAT), which the text asks no reference for; EN 16931 asks a reason
 *   (BR-O-10), Kledg's wording;
 * - any other 0 % line: E without a mention, which the validator refuses
 *   (BR-E-10): the user records the exemption.
 */

import { zeroRatedMention, zeroRatedOperationOf } from '@/lib/invoices/zero-rated'
import { defaultPenaltyMargin } from '@/lib/late-payments/rules'
import { billingFrameworkCode, EN16931_SPECIFICATION_ID, latePaymentPenaltyMention, NO_DISCOUNT_MENTION } from './law-missing'
import type { OutboundAddress, OutboundInvoice, OutboundLine, OutboundNote, OutboundParty, OutboundVat, VatCategory } from './document'

export interface InvoiceRecordLine {
  position: number
  label: string
  quantityThousandths: number
  unitPriceCents: number
  totalExclTaxCents: number
  vatRateBp: number
  nature: 'GOODS' | 'SERVICES'
  vatExemption: string | null
}

export interface InvoiceRecord {
  number: string | null
  typeCode: string
  issueDate: string
  dueDate: string | null
  deliveryDate: string | null
  currency: string
  seller: OutboundParty
  buyer: OutboundParty
  deliveryAddress: OutboundAddress | null
  precedingInvoice: { number: string; issueDate: string } | null
  /** The buyer's purchase-order number, when it issued one (C. com. L441-9, I). */
  purchaseOrderReference?: string | null
  /** The delivery note or record of the service performed (CGI 289, VII, 1°). */
  deliveryNoteReference?: string | null
  /** The buyer's billing address when it differs from its address (C. com. L441-9, I). */
  billingAddress?: OutboundAddress | null
  lines: InvoiceRecordLine[]
  breakdown: Array<{ vatRateBp: number; baseCents: number; vatCents: number }>
  /** The company opted to pay the VAT of its services on debits (Company.servicesVatOnDebits). */
  debitsOption: boolean
  /** Paid in advance and deducted on this invoice (BT-113); 0 in Kledg today. */
  prepaidCents: number
  mentions: {
    /** By exemption code of the lines (vat-exemptions.ts). */
    exemptions: Record<string, string>
    /** The franchise en base mention, when the company is under it. */
    franchise: string | null
    /** The customer owes the VAT of the services (customerSelfAssesses). */
    customerSelfAssesses: boolean
    /** The fixed recovery indemnity (Ccom_l441_9.mentionsDeReglement, Ccom_d441_5.indemniteForfaitaire of @kledg/law), null for a consumer. */
    recoveryIndemnity: string | null
    /** The mention of 11° bis in the words of the article (Cgian2_242_nonies_a.mentionsAjoutees, Decret_2022_1299_3.datesDApplication, Loi_2022_1157_26.calendrierDeLaReforme of @kledg/law), null without the option, without services or before the version held. */
    debitsOption: string | null
  }
}

function categoryOf(line: InvoiceRecordLine, record: InvoiceRecord): { category: VatCategory; reason: string | null } {
  if (line.vatRateBp > 0) return { category: 'S', reason: null }
  if (line.vatExemption) return { category: 'E', reason: record.mentions.exemptions[line.vatExemption] ?? null }
  if (record.mentions.franchise) return { category: 'E', reason: record.mentions.franchise }
  if (line.nature === 'SERVICES' && record.mentions.customerSelfAssesses) return { category: 'AE', reason: 'Autoliquidation' }
  const operation = zeroRatedOperationOf(line, { country: record.buyer.address?.country ?? null, vatNumber: record.buyer.vatNumber }, record.issueDate)
  if (operation === 'intra-eu-supply') return { category: 'K', reason: zeroRatedMention(operation, record.issueDate) }
  if (operation === 'export') return { category: 'G', reason: zeroRatedMention(operation, record.issueDate) }
  if (operation === 'service-outside-france') return { category: 'O', reason: OUTSIDE_SCOPE_REASON }
  return { category: 'E', reason: null }
}

/** The reason EN 16931 asks for a line outside the scope of French VAT (BR-O-10): no reference is due under the 12° (exemptionReference). */
const OUTSIDE_SCOPE_REASON = 'TVA non applicable, prestation située hors de France'

/** "Adresse de facturation : 3 rue X, 75001 Paris" (C. com. L441-9, I). */
export function billingAddressNote(a: OutboundAddress): string {
  const street = [a.street, a.street2].filter((s) => s && s.trim()).join(', ')
  return `Adresse de facturation : ${street}, ${a.postalCode} ${a.city}${a.country && a.country !== 'FR' ? `, ${a.country}` : ''}`
}

export function buildOutboundInvoice(record: InvoiceRecord): OutboundInvoice {
  const categorized = record.lines.map((line) => ({ line, ...categoryOf(line, record) }))
  const lines: OutboundLine[] = categorized.map(({ line, category }) => ({
    id: String(line.position),
    name: line.label,
    quantityThousandths: line.quantityThousandths,
    unitPriceCents: line.unitPriceCents,
    netCents: line.totalExclTaxCents,
    category,
    rateBp: line.vatRateBp,
    nature: line.nature,
  }))

  // One row per category and rate; the VAT of a taxed rate is the stored breakdown's
  const groups = new Map<string, OutboundVat>()
  for (const { line, category, reason } of categorized) {
    const key = `${category}:${line.vatRateBp}`
    const row = groups.get(key) ?? { category, rateBp: line.vatRateBp, baseCents: 0, vatCents: 0, exemptionReason: reason }
    row.baseCents += line.totalExclTaxCents
    groups.set(key, row)
  }
  for (const row of groups.values()) {
    if (row.category === 'S') row.vatCents = record.breakdown.find((b) => b.vatRateBp === row.rateBp)?.vatCents ?? 0
  }
  const vat = [...groups.values()].sort((a, b) => b.rateBp - a.rateBp || a.category.localeCompare(b.category))

  const notes: OutboundNote[] = []
  for (const row of vat) if (row.exemptionReason && row.category === 'E') notes.push({ subject: 'TXD', text: row.exemptionReason })
  if (record.mentions.debitsOption && record.lines.some((l) => l.nature === 'SERVICES')) notes.push({ subject: 'TXD', text: record.mentions.debitsOption })
  if (record.mentions.recoveryIndemnity) {
    notes.push({ subject: 'PMT', text: record.mentions.recoveryIndemnity })
    // The default rate of L441-10, II on the day of issue: the ECB rate plus the margin of Ccom_l441_10.tauxPenalitesRetard (@kledg/law)
    notes.push({ subject: 'PMD', text: latePaymentPenaltyMention(defaultPenaltyMargin(record.issueDate).points) })
    notes.push({ subject: 'AAB', text: NO_DISCOUNT_MENTION })
  }

  // C. com. L441-9, I: the billing address when it differs; EN 16931 has no business term for it
  if (record.billingAddress) notes.push({ subject: 'REG', text: billingAddressNote(record.billingAddress) })

  const taxBasisCents = vat.reduce((s, v) => s + v.baseCents, 0)
  const taxCents = vat.reduce((s, v) => s + v.vatCents, 0)
  const grandTotalCents = taxBasisCents + taxCents
  const typeCode = record.typeCode === '381' || record.typeCode === '386' ? record.typeCode : '380'
  return {
    specificationId: EN16931_SPECIFICATION_ID,
    // The operation category of 41 septies D on the issue day (Cgian4_41_septies_d.donneesDeLaFacture of @kledg/law), as BT-23
    billingFramework: billingFrameworkCode({ issueDate: record.issueDate, goods: record.lines.some((l) => l.nature === 'GOODS'), services: record.lines.some((l) => l.nature === 'SERVICES'), deposit: typeCode === '386' }),
    number: record.number ?? '',
    typeCode,
    issueDate: record.issueDate,
    dueDate: record.dueDate,
    deliveryDate: record.deliveryDate && record.deliveryDate !== record.issueDate ? record.deliveryDate : null,
    currency: record.currency,
    seller: record.seller,
    buyer: record.buyer,
    deliveryAddress: record.deliveryAddress,
    precedingInvoice: record.precedingInvoice,
    purchaseOrderReference: record.purchaseOrderReference ?? null,
    deliveryNoteReference: record.deliveryNoteReference ?? null,
    billingAddress: record.billingAddress ?? null,
    debitsOption: record.debitsOption && record.lines.some((l) => l.nature === 'SERVICES'),
    notes,
    paymentTerms: null,
    lines,
    vat,
    totals: {
      lineTotalCents: lines.reduce((s, l) => s + l.netCents, 0),
      taxBasisCents,
      taxCents,
      grandTotalCents,
      prepaidCents: record.prepaidCents,
      dueCents: grandTotalCents - record.prepaidCents,
    },
  }
}
