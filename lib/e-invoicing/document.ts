/**
 * A sales invoice as Kledg issues it as an e-invoice: the business terms
 * (BT-x, BG-x) of EN 16931-1 that the writers (cii.ts, ubl.ts) and the
 * validator (validate.ts) read, in cents and basis points. Built from the
 * invoice record by build-document.ts. Pure, types only.
 *
 * The mirror of lib/invoices/e-invoice/types.ts (reception): a document
 * Kledg writes reads back to the same amounts (tested).
 */

/** UNCL 5305 VAT categories Kledg writes. */
export type VatCategory = 'S' | 'E' | 'AE' | 'K' | 'G' | 'O'

export interface OutboundAddress {
  street: string
  street2: string | null
  postalCode: string
  city: string
  /** ISO 3166-1 alpha-2. */
  country: string
}

export interface OutboundParty {
  /** BT-27 / BT-44. */
  name: string
  /** BT-30 / BT-47, scheme 0002. */
  siren: string | null
  /** BT-29 / BT-46, scheme 0009. */
  siret: string | null
  /** BT-31 / BT-48. */
  vatNumber: string | null
  /** BG-5 / BG-8. */
  address: OutboundAddress | null
  /** BT-33: legal form, share capital and registration (C. com. R123-237). */
  legalInfo: string | null
}

export interface OutboundLine {
  /** BT-126. */
  id: string
  /** BT-153. */
  name: string
  /** BT-129, in thousandths (unit C62, "one"). */
  quantityThousandths: number
  /** BT-146, for one unit. */
  unitPriceCents: number
  /** BT-131. */
  netCents: number
  /** BT-151. */
  category: VatCategory
  /** BT-152. */
  rateBp: number
  nature: 'GOODS' | 'SERVICES'
}

export interface OutboundVat {
  /** BT-118. */
  category: VatCategory
  /** BT-119. */
  rateBp: number
  /** BT-116. */
  baseCents: number
  /** BT-117. */
  vatCents: number
  /** BT-120: the exemption mention (CGI ann. II art. 242 nonies A, I, 12°), the "Autoliquidation" mention (13°). */
  exemptionReason: string | null
}

export interface OutboundNote {
  /** UNCL 4451 subject: PMT fixed recovery indemnity, PMD late payment penalties, AAB discount, TXD tax mention, REG regulatory. */
  subject: string | null
  text: string
}

export interface OutboundInvoice {
  /** BT-24. */
  specificationId: string
  /** BT-23, the "cadre de facturation" (8° bis). */
  billingFramework: string
  /** BT-1. */
  number: string
  /** BT-3. */
  typeCode: '380' | '381' | '386'
  /** BT-2, BT-9 and BT-72 (yyyy-mm-dd). */
  issueDate: string
  dueDate: string | null
  deliveryDate: string | null
  /** BT-5. */
  currency: string
  seller: OutboundParty
  buyer: OutboundParty
  /** BG-15, when the goods are delivered elsewhere than the buyer's address (7° bis). */
  deliveryAddress: OutboundAddress | null
  /** BT-25 and BT-26: the invoice a credit note corrects. */
  precedingInvoice: { number: string; issueDate: string } | null
  /** BT-13: the buyer's purchase-order number (C. com. L441-9, I). */
  purchaseOrderReference?: string | null
  /** BT-16: the delivery note or record of the service the invoice bills (audit trail, CGI 289, VII, 1°). */
  deliveryNoteReference?: string | null
  /** The buyer's billing address when it differs from its address (C. com. L441-9, I): no business term of its own, written in a REG note. */
  billingAddress?: OutboundAddress | null
  /** The seller opted to pay the VAT on its services on debits (11° bis): BT-8 "issue date" and a note. */
  debitsOption: boolean
  /** BG-1. */
  notes: OutboundNote[]
  /** BT-20. */
  paymentTerms: string | null
  lines: OutboundLine[]
  vat: OutboundVat[]
  totals: {
    /** BT-106. */
    lineTotalCents: number
    /** BT-109. */
    taxBasisCents: number
    /** BT-110. */
    taxCents: number
    /** BT-112. */
    grandTotalCents: number
    /** BT-113. */
    prepaidCents: number
    /** BT-115. */
    dueCents: number
  }
}

/** Formats Kledg writes (the base formats of the reform). */
export const OUTBOUND_FORMATS = ['factur-x', 'cii', 'ubl'] as const
export type OutboundFormat = (typeof OUTBOUND_FORMATS)[number]

/** Amount of cents as EN 16931 writes it: two decimals, a point. */
export function amountText(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** Basis points as a percentage with two decimals ("20.00", "5.50"). */
export function rateText(bp: number): string {
  return `${Math.trunc(bp / 100)}.${String(bp % 100).padStart(2, '0')}`
}

/** Thousandths as a quantity, without trailing zeros ("2", "1.5", "0.125"). */
export function quantityText(thousandths: number): string {
  const whole = Math.trunc(thousandths / 1000)
  const rest = thousandths % 1000
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(3, '0').replace(/0+$/, '')}`
}

/** XML text with its five special characters escaped, control characters removed. */
export function xmlEscape(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}
