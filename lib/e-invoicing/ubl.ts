/**
 * An OutboundInvoice written as OASIS UBL 2.1 (Invoice, or CreditNote for a
 * type 381), at the EN 16931 level. Paths and element order follow the
 * EN 16931-3-2 binding and the UBL 2.1 schema. Pure.
 */

import { amountText, quantityText, rateText, xmlEscape, type OutboundAddress, type OutboundInvoice, type OutboundParty } from './document'

const el = (name: string, content: string | null | undefined, attrs = ''): string => (content === null || content === undefined || content === '' ? '' : `<${name}${attrs}>${content}</${name}>`)
const txt = (name: string, value: string | null | undefined, attrs = '') => el(name, value === null || value === undefined ? null : xmlEscape(value), attrs)

function address(tag: string, a: OutboundAddress): string {
  return el(
    tag,
    txt('cbc:StreetName', a.street) + txt('cbc:AdditionalStreetName', a.street2) + txt('cbc:CityName', a.city) + txt('cbc:PostalZone', a.postalCode) + el('cac:Country', txt('cbc:IdentificationCode', a.country)),
  )
}

function party(tag: string, p: OutboundParty): string {
  return el(
    tag,
    el(
      'cac:Party',
      (p.siren ? txt('cbc:EndpointID', p.siren, ' schemeID="0225"') : '') +
        (p.siret ? el('cac:PartyIdentification', txt('cbc:ID', p.siret, ' schemeID="0009"')) : '') +
        el('cac:PartyName', txt('cbc:Name', p.name)) +
        (p.address ? address('cac:PostalAddress', p.address) : '') +
        (p.vatNumber ? el('cac:PartyTaxScheme', txt('cbc:CompanyID', p.vatNumber) + el('cac:TaxScheme', '<cbc:ID>VAT</cbc:ID>')) : '') +
        el('cac:PartyLegalEntity', txt('cbc:RegistrationName', p.name) + (p.siren ? txt('cbc:CompanyID', p.siren, ' schemeID="0002"') : '') + txt('cbc:CompanyLegalForm', p.legalInfo)),
    ),
  )
}

const taxCategory = (tag: string, category: string, rateBp: number, reason: string | null) =>
  el(tag, el('cbc:ID', category) + el('cbc:Percent', rateText(rateBp)) + txt('cbc:TaxExemptionReason', reason) + el('cac:TaxScheme', '<cbc:ID>VAT</cbc:ID>'))

export function writeUbl(doc: OutboundInvoice): string {
  const credit = doc.typeCode === '381'
  const root = credit ? 'CreditNote' : 'Invoice'
  const currency = xmlEscape(doc.currency)
  const money = (name: string, cents: number) => el(name, amountText(cents), ` currencyID="${currency}"`)
  const header =
    txt('cbc:CustomizationID', doc.specificationId) +
    txt('cbc:ProfileID', doc.billingFramework) +
    txt('cbc:ID', doc.number) +
    el('cbc:IssueDate', doc.issueDate) +
    (!credit && doc.dueDate ? el('cbc:DueDate', doc.dueDate) : '') +
    el(credit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode', doc.typeCode) +
    doc.notes.map((n) => txt('cbc:Note', n.subject ? `#${n.subject}#${n.text}` : n.text)).join('') +
    el('cbc:DocumentCurrencyCode', currency) +
    // BT-8: 3 (issue date) for a seller that opted for debits (UNTDID 2005)
    (doc.debitsOption ? el('cac:InvoicePeriod', el('cbc:DescriptionCode', '3')) : '') +
    // BT-13, then BT-25, then BT-16 (UBL order: OrderReference, BillingReference, DespatchDocumentReference)
    (doc.purchaseOrderReference ? el('cac:OrderReference', txt('cbc:ID', doc.purchaseOrderReference)) : '') +
    (doc.precedingInvoice ? el('cac:BillingReference', el('cac:InvoiceDocumentReference', txt('cbc:ID', doc.precedingInvoice.number) + el('cbc:IssueDate', doc.precedingInvoice.issueDate))) : '') +
    (doc.deliveryNoteReference ? el('cac:DespatchDocumentReference', txt('cbc:ID', doc.deliveryNoteReference)) : '')
  const delivery =
    doc.deliveryDate || doc.deliveryAddress
      ? el('cac:Delivery', (doc.deliveryDate ? el('cbc:ActualDeliveryDate', doc.deliveryDate) : '') + (doc.deliveryAddress ? el('cac:DeliveryLocation', address('cac:Address', doc.deliveryAddress)) : ''))
      : ''
  const terms = doc.paymentTerms || (credit && doc.dueDate) ? el('cac:PaymentTerms', txt('cbc:Note', [doc.paymentTerms, credit && doc.dueDate ? `Échéance : ${doc.dueDate}` : null].filter(Boolean).join(' '))) : ''
  const taxTotal = el(
    'cac:TaxTotal',
    money('cbc:TaxAmount', doc.totals.taxCents) +
      doc.vat.map((v) => el('cac:TaxSubtotal', money('cbc:TaxableAmount', v.baseCents) + money('cbc:TaxAmount', v.vatCents) + taxCategory('cac:TaxCategory', v.category, v.rateBp, v.exemptionReason))).join(''),
  )
  const t = doc.totals
  const totals = el(
    'cac:LegalMonetaryTotal',
    money('cbc:LineExtensionAmount', t.lineTotalCents) +
      money('cbc:TaxExclusiveAmount', t.taxBasisCents) +
      money('cbc:TaxInclusiveAmount', t.grandTotalCents) +
      (t.prepaidCents ? money('cbc:PrepaidAmount', t.prepaidCents) : '') +
      money('cbc:PayableAmount', t.dueCents),
  )
  const lines = doc.lines
    .map((l) =>
      el(
        credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine',
        txt('cbc:ID', l.id) +
          el(credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity', quantityText(l.quantityThousandths), ' unitCode="C62"') +
          money('cbc:LineExtensionAmount', l.netCents) +
          el('cac:Item', txt('cbc:Name', l.name) + taxCategory('cac:ClassifiedTaxCategory', l.category, l.rateBp, null)) +
          el('cac:Price', money('cbc:PriceAmount', l.unitPriceCents)),
      ),
    )
    .join('')
  const ns = `xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"`
  return `<?xml version="1.0" encoding="UTF-8"?>\n<${root} ${ns}>${header}${party('cac:AccountingSupplierParty', doc.seller)}${party('cac:AccountingCustomerParty', doc.buyer)}${delivery}${terms}${taxTotal}${totals}${lines}</${root}>\n`
}
