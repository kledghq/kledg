/**
 * An OutboundInvoice written as UN/CEFACT Cross Industry Invoice (CII D16B),
 * the XML of Factur-X, at the EN 16931 profile. Paths and element order
 * follow the EN 16931-3-3 binding and the CII D16B schema (a schema
 * validator refuses elements out of order). Pure.
 */

import { amountText, quantityText, rateText, xmlEscape, type OutboundAddress, type OutboundInvoice, type OutboundParty } from './document'

const NAMESPACES =
  'xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"'

const el = (name: string, content: string | null | undefined, attrs = ''): string => (content === null || content === undefined || content === '' ? '' : `<${name}${attrs}>${content}</${name}>`)
const txt = (name: string, value: string | null | undefined, attrs = '') => el(name, value === null || value === undefined ? null : xmlEscape(value), attrs)
const date102 = (wrapper: string, day: string, type: 'udt' | 'qdt' = 'udt') => `<${wrapper}><${type}:DateTimeString format="102">${day.replace(/-/g, '')}</${type}:DateTimeString></${wrapper}>`

function address(a: OutboundAddress): string {
  return el(
    'ram:PostalTradeAddress',
    txt('ram:PostcodeCode', a.postalCode) + txt('ram:LineOne', a.street) + txt('ram:LineTwo', a.street2) + txt('ram:CityName', a.city) + txt('ram:CountryID', a.country),
  )
}

/** BG-4 / BG-7: name, legal information, SIREN (BT-30, 0002), address, electronic address (BT-34, 0225 SIREN), VAT number. */
function party(tag: string, p: OutboundParty): string {
  return el(
    tag,
    (p.siret ? txt('ram:GlobalID', p.siret, ' schemeID="0009"') : '') +
      txt('ram:Name', p.name) +
      txt('ram:Description', p.legalInfo) +
      (p.siren ? el('ram:SpecifiedLegalOrganization', txt('ram:ID', p.siren, ' schemeID="0002"')) : '') +
      (p.address ? address(p.address) : '') +
      (p.siren ? el('ram:URIUniversalCommunication', txt('ram:URIID', p.siren, ' schemeID="0225"')) : '') +
      (p.vatNumber ? el('ram:SpecifiedTaxRegistration', txt('ram:ID', p.vatNumber, ' schemeID="VA"')) : ''),
  )
}

export function writeCii(doc: OutboundInvoice): string {
  const currency = xmlEscape(doc.currency)
  const context = el(
    'rsm:ExchangedDocumentContext',
    el('ram:BusinessProcessSpecifiedDocumentContextParameter', txt('ram:ID', doc.billingFramework)) +
      el('ram:GuidelineSpecifiedDocumentContextParameter', txt('ram:ID', doc.specificationId)),
  )
  const document = el(
    'rsm:ExchangedDocument',
    txt('ram:ID', doc.number) +
      txt('ram:TypeCode', doc.typeCode) +
      date102('ram:IssueDateTime', doc.issueDate) +
      doc.notes.map((n) => el('ram:IncludedNote', txt('ram:Content', n.text) + txt('ram:SubjectCode', n.subject))).join(''),
  )
  const lines = doc.lines
    .map((l) =>
      el(
        'ram:IncludedSupplyChainTradeLineItem',
        el('ram:AssociatedDocumentLineDocument', txt('ram:LineID', l.id)) +
          el('ram:SpecifiedTradeProduct', txt('ram:Name', l.name)) +
          el('ram:SpecifiedLineTradeAgreement', el('ram:NetPriceProductTradePrice', el('ram:ChargeAmount', amountText(l.unitPriceCents)))) +
          el('ram:SpecifiedLineTradeDelivery', el('ram:BilledQuantity', quantityText(l.quantityThousandths), ' unitCode="C62"')) +
          el(
            'ram:SpecifiedLineTradeSettlement',
            el('ram:ApplicableTradeTax', el('ram:TypeCode', 'VAT') + el('ram:CategoryCode', l.category) + el('ram:RateApplicablePercent', rateText(l.rateBp))) +
              el('ram:SpecifiedTradeSettlementLineMonetarySummation', el('ram:LineTotalAmount', amountText(l.netCents))),
          ),
      ),
    )
    .join('')
  // BT-13 after the parties (CII order: ..., BuyerTradeParty, SellerOrderReferencedDocument, BuyerOrderReferencedDocument)
  const order = doc.purchaseOrderReference ? el('ram:BuyerOrderReferencedDocument', txt('ram:IssuerAssignedID', doc.purchaseOrderReference)) : ''
  const agreement = el('ram:ApplicableHeaderTradeAgreement', party('ram:SellerTradeParty', doc.seller) + party('ram:BuyerTradeParty', doc.buyer) + order)
  const delivery =
    '<ram:ApplicableHeaderTradeDelivery>' +
    (doc.deliveryAddress ? el('ram:ShipToTradeParty', address(doc.deliveryAddress)) : '') +
    (doc.deliveryDate ? el('ram:ActualDeliverySupplyChainEvent', date102('ram:OccurrenceDateTime', doc.deliveryDate)) : '') +
    (doc.deliveryNoteReference ? el('ram:DespatchAdviceReferencedDocument', txt('ram:IssuerAssignedID', doc.deliveryNoteReference)) : '') +
    '</ram:ApplicableHeaderTradeDelivery>'
  // BT-8: 5 (issue date) for a seller that opted for debits; the binding of CII codes UNTDID 2475
  const taxes = doc.vat
    .map((v) =>
      el(
        'ram:ApplicableTradeTax',
        el('ram:CalculatedAmount', amountText(v.vatCents)) +
          el('ram:TypeCode', 'VAT') +
          txt('ram:ExemptionReason', v.exemptionReason) +
          el('ram:BasisAmount', amountText(v.baseCents)) +
          el('ram:CategoryCode', v.category) +
          (doc.debitsOption && v.category === 'S' ? el('ram:DueDateTypeCode', '5') : '') +
          el('ram:RateApplicablePercent', rateText(v.rateBp)),
      ),
    )
    .join('')
  const terms = doc.paymentTerms || doc.dueDate ? el('ram:SpecifiedTradePaymentTerms', txt('ram:Description', doc.paymentTerms) + (doc.dueDate ? date102('ram:DueDateDateTime', doc.dueDate) : '')) : ''
  const t = doc.totals
  const summation = el(
    'ram:SpecifiedTradeSettlementHeaderMonetarySummation',
    el('ram:LineTotalAmount', amountText(t.lineTotalCents)) +
      el('ram:TaxBasisTotalAmount', amountText(t.taxBasisCents)) +
      el('ram:TaxTotalAmount', amountText(t.taxCents), ` currencyID="${currency}"`) +
      el('ram:GrandTotalAmount', amountText(t.grandTotalCents)) +
      (t.prepaidCents ? el('ram:TotalPrepaidAmount', amountText(t.prepaidCents)) : '') +
      el('ram:DuePayableAmount', amountText(t.dueCents)),
  )
  const preceding = doc.precedingInvoice
    ? el('ram:InvoiceReferencedDocument', txt('ram:IssuerAssignedID', doc.precedingInvoice.number) + date102('ram:FormattedIssueDateTime', doc.precedingInvoice.issueDate, 'qdt'))
    : ''
  const settlement = el('ram:ApplicableHeaderTradeSettlement', el('ram:InvoiceCurrencyCode', currency) + taxes + terms + summation + preceding)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice ${NAMESPACES}>${context}${document}<rsm:SupplyChainTradeTransaction>${lines}${agreement}${delivery}${settlement}</rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>\n`
}
