import { describe, expect, it } from 'vitest'
import { buildOutboundInvoice, type InvoiceRecord } from '../build-document'
import { writeCii } from '../cii'
import { writeUbl } from '../ubl'
import { amountText, quantityText, rateText, xmlEscape } from '../document'
import { blockingIssues, validateOutbound } from '../validate'
import { parseEInvoice } from '@/lib/invoices/e-invoice/parse-e-invoice'
import { reformMentions } from '../law-missing'

/** Fictitious companies whose SIREN pass the Luhn key (lib/invoices/e-invoice/__tests__/fixtures.ts). */
const SELLER = { name: 'Atelier Martin SAS', siren: '930000120', siret: null, vatNumber: 'FR42930000120', legalInfo: 'SAS au capital de 1 000 €', address: { street: '1 rue de la Paix', street2: null, postalCode: '75002', city: 'Paris', country: 'FR' } }
const BUYER = { name: 'Papeterie Durand SARL', siren: '930000104', siret: '93000010400016', vatNumber: 'FR91930000104', legalInfo: null, address: { street: '8 quai des Chartrons', street2: 'Bâtiment B', postalCode: '33000', city: 'Bordeaux', country: 'FR' } }

function record(overrides: Partial<InvoiceRecord> = {}): InvoiceRecord {
  return {
    number: 'F2027-0001',
    typeCode: '380',
    issueDate: '2027-09-15',
    dueDate: '2027-10-15',
    deliveryDate: '2027-09-10',
    currency: 'EUR',
    seller: SELLER,
    buyer: BUYER,
    deliveryAddress: null,
    precedingInvoice: null,
    lines: [
      { position: 1, label: 'Conseil & audit <phase 1>', quantityThousandths: 2000, unitPriceCents: 10_000, totalExclTaxCents: 20_000, vatRateBp: 2000, nature: 'SERVICES', vatExemption: null },
      { position: 2, label: 'Livre', quantityThousandths: 1000, unitPriceCents: 5_000, totalExclTaxCents: 5_000, vatRateBp: 550, nature: 'GOODS', vatExemption: null },
    ],
    breakdown: [
      { vatRateBp: 2000, baseCents: 20_000, vatCents: 4_000 },
      { vatRateBp: 550, baseCents: 5_000, vatCents: 275 },
    ],
    debitsOption: false,
    prepaidCents: 0,
    mentions: { exemptions: {}, franchise: null, customerSelfAssesses: false, recoveryIndemnity: 'Indemnité forfaitaire pour frais de recouvrement : 40 €.', debitsOption: null },
    ...overrides,
  }
}

describe('number formats of EN 16931', () => {
  it('writes cents, rates and quantities', () => {
    expect(amountText(12_345)).toBe('123.45')
    expect(amountText(-5)).toBe('-0.05')
    expect(rateText(550)).toBe('5.50')
    expect(quantityText(1500)).toBe('1.5')
    expect(quantityText(2000)).toBe('2')
    expect(xmlEscape('A & <B>')).toBe('A &amp; &lt;B&gt;')
  })
})

describe('buildOutboundInvoice', () => {
  it('keeps the stored VAT per rate, marks goods and services as M1 and adds the payment notes', () => {
    const doc = buildOutboundInvoice(record())
    expect(doc.billingFramework).toBe('M1')
    expect(doc.vat).toEqual([
      { category: 'S', rateBp: 2000, baseCents: 20_000, vatCents: 4_000, exemptionReason: null },
      { category: 'S', rateBp: 550, baseCents: 5_000, vatCents: 275, exemptionReason: null },
    ])
    expect(doc.totals).toEqual({ lineTotalCents: 25_000, taxBasisCents: 25_000, taxCents: 4_275, grandTotalCents: 29_275, prepaidCents: 0, dueCents: 29_275 })
    expect(doc.notes.map((n) => n.subject)).toEqual(['PMT', 'PMD', 'AAB'])
    // The default rate of C. com. L441-10, II: the margin over the ECB rate from Ccom_l441_10.tauxPenalitesRetard of @kledg/law
    expect(doc.notes.find((n) => n.subject === 'PMD')?.text).toContain('majoré de 10 points')
    expect(validateOutbound(doc)).toEqual([])
  })

  it('writes the mention of the option for debits (11° bis) on services only', () => {
    // The wording of 11° bis from Cgian2_242_nonies_a.mentionsAjoutees, Decret_2022_1299_3.datesDApplication, Loi_2022_1157_26.calendrierDeLaReforme of @kledg/law, as load-document.service.ts reads it
    const mention = reformMentions({ issueDate: '2027-09-15', category: 'pme', goods: true, services: true, debitsOption: true })?.mentions.find((m) => m.id === 'debitsOption')?.label ?? null
    expect(mention).toBe("Option pour le paiement de la taxe d'après les débits")
    const doc = buildOutboundInvoice(record({ debitsOption: true, mentions: { ...record().mentions, debitsOption: mention } }))
    expect(doc.debitsOption).toBe(true)
    expect(doc.notes.find((n) => n.subject === 'TXD')?.text).toBe(mention)
    expect(validateOutbound(doc)).toEqual([])
    // Without the mention (no version of the article held on the issue day) the validator asks for it
    expect(validateOutbound(buildOutboundInvoice(record({ debitsOption: true }))).map((i) => i.rule)).toContain('FR-DEBITS')
    expect(writeCii(doc)).toContain('<ram:DueDateTypeCode>5</ram:DueDateTypeCode>')
    const goods = buildOutboundInvoice(record({ debitsOption: true, mentions: { ...record().mentions, debitsOption: mention }, lines: [record().lines[1]], breakdown: [record().breakdown[1]] }))
    expect(goods.debitsOption).toBe(false)
    expect(goods.billingFramework).toBe('B1')
  })

  it('classes 0 % lines: franchise E, autoliquidation AE, intra-Community K, export G, service abroad O', () => {
    const zero = (nature: 'GOODS' | 'SERVICES') => [{ position: 1, label: 'X', quantityThousandths: 1000, unitPriceCents: 1_000, totalExclTaxCents: 1_000, vatRateBp: 0, nature, vatExemption: null }]
    const at0 = [{ vatRateBp: 0, baseCents: 1_000, vatCents: 0 }]
    const categoryOf = (r: Partial<InvoiceRecord>) => buildOutboundInvoice(record({ breakdown: at0, ...r })).vat[0]
    expect(categoryOf({ lines: zero('SERVICES'), mentions: { ...record().mentions, franchise: 'TVA non applicable, art. 293 B du CGI' } })).toMatchObject({ category: 'E', exemptionReason: 'TVA non applicable, art. 293 B du CGI' })
    const german = { ...BUYER, siren: null, siret: null, vatNumber: 'DE123456789', address: { ...BUYER.address, country: 'DE' } }
    expect(categoryOf({ lines: zero('SERVICES'), buyer: german, mentions: { ...record().mentions, customerSelfAssesses: true } })).toMatchObject({ category: 'AE', exemptionReason: 'Autoliquidation' })
    // The reference of the exemption (12°, exemptionReference): the CGI until 2026, the CIBS from 2027
    expect(categoryOf({ issueDate: '2026-06-01', lines: zero('GOODS'), buyer: german })).toMatchObject({ category: 'K', exemptionReason: 'Exonération de TVA, CGI, art. 262 ter, I (livraison intracommunautaire)' })
    expect(categoryOf({ issueDate: '2027-01-04', lines: zero('GOODS'), buyer: german })).toMatchObject({ category: 'K', exemptionReason: 'Exonération de TVA, CIBS, art. L. 213-12, 1° (livraison intracommunautaire)' })
    const swiss = { ...german, vatNumber: 'CHE123456789', address: { ...BUYER.address, country: 'CH' } }
    expect(categoryOf({ issueDate: '2026-06-01', lines: zero('GOODS'), buyer: swiss })).toMatchObject({ category: 'G', exemptionReason: 'Exonération de TVA, CGI, art. 262, I (exportation)' })
    expect(categoryOf({ issueDate: '2027-01-04', lines: zero('GOODS'), buyer: swiss })).toMatchObject({ category: 'G', exemptionReason: 'Exonération de TVA, CIBS, art. L. 213-12, 2° (exportation)' })
    // A service located outside France: no reference is due, EN 16931 asks a reason
    expect(categoryOf({ lines: zero('SERVICES'), buyer: swiss })).toMatchObject({ category: 'O', exemptionReason: 'TVA non applicable, prestation située hors de France' })
    // A French 0 % line without a recorded exemption: refused (BR-E-10)
    const unexplained = buildOutboundInvoice(record({ lines: zero('SERVICES'), breakdown: at0 }))
    expect(blockingIssues(validateOutbound(unexplained)).map((i) => i.rule)).toContain('BR-E-10')
  })
})

describe('validateOutbound', () => {
  it('refuses a document without the SIREN of a French business customer, without addresses or number', () => {
    const doc = buildOutboundInvoice(record({ number: null, buyer: { ...BUYER, siren: null, siret: null }, seller: { ...SELLER, address: null } }))
    const rules = validateOutbound(doc).map((i) => i.rule)
    expect(rules).toEqual(expect.arrayContaining(['BR-02', 'BR-08', 'FR-SIREN-CLIENT']))
  })

  it('checks the totals and the VAT of each rate (BR-CO-13 to BR-CO-17, BR-S-08)', () => {
    const doc = buildOutboundInvoice(record())
    doc.vat[0].vatCents += 1
    const rules = validateOutbound(doc).map((i) => i.rule)
    expect(rules).toEqual(['BR-CO-14', 'BR-CO-17'])
    doc.totals.grandTotalCents += 1
    expect(validateOutbound(doc).map((i) => i.rule)).toEqual(expect.arrayContaining(['BR-CO-15', 'BR-CO-16']))
    const other = buildOutboundInvoice(record())
    other.lines[0].netCents += 100
    expect(validateOutbound(other).map((i) => i.rule)).toEqual(expect.arrayContaining(['BR-CO-10', 'BR-S-08']))
  })

  it('asks the payment mentions of a professional customer (C. com. L441-9) and warns on a credit note without its invoice', () => {
    const doc = buildOutboundInvoice(record({ typeCode: '381', mentions: { ...record().mentions, recoveryIndemnity: null } }))
    const issues = validateOutbound(doc)
    expect(issues.map((i) => i.rule)).toEqual(expect.arrayContaining(['FR-MENTION-PMT', 'FR-MENTION-PMD', 'FR-MENTION-AAB', 'FR-AVOIR']))
    expect(issues.find((i) => i.rule === 'FR-AVOIR')?.severity).toBe('warning')
  })
})

describe('writers read back through the reception parser', () => {
  for (const [name, write] of [
    ['CII', writeCii],
    ['UBL', writeUbl],
  ] as const) {
    it(`${name}: same number, parties, lines and VAT`, () => {
      const doc = buildOutboundInvoice(record({ deliveryAddress: { street: '3 rue du Dépôt', street2: null, postalCode: '69001', city: 'Lyon', country: 'FR' } }))
      const parsed = parseEInvoice(new TextEncoder().encode(write(doc)))
      expect(parsed.kind).toBe('ok')
      if (parsed.kind !== 'ok') return
      const inv = parsed.invoice
      expect(inv.number).toBe('F2027-0001')
      expect(inv.typeCode).toBe('380')
      expect(inv.issueDate).toBe('2027-09-15')
      expect(inv.dueDate).toBe('2027-10-15')
      expect(inv.deliveryDate).toBe('2027-09-10')
      expect(inv.specification).toBe('urn:cen.eu:en16931:2017')
      expect(inv.seller).toMatchObject({ name: 'Atelier Martin SAS', siren: '930000120', vatNumber: 'FR42930000120' })
      expect(inv.buyer).toMatchObject({ name: 'Papeterie Durand SARL', siren: '930000104', siret: '93000010400016', vatNumber: 'FR91930000104' })
      expect(inv.lines).toEqual([
        { label: 'Conseil & audit <phase 1>', quantityThousandths: 2000, unitPriceCents: 10_000, vatRateBp: 2000, totalExclTaxCents: 20_000 },
        { label: 'Livre', quantityThousandths: 1000, unitPriceCents: 5_000, vatRateBp: 550, totalExclTaxCents: 5_000 },
      ])
      expect(inv.totals.totalInclTaxCents).toBe(29_275)
      expect(inv.warnings).toEqual([])
    })
  }

  it('UBL: a credit note is a CreditNote with its preceding invoice', () => {
    const xml = writeUbl(buildOutboundInvoice(record({ typeCode: '381', precedingInvoice: { number: 'F2027-0000', issueDate: '2027-09-01' } })))
    expect(xml).toContain('<CreditNote ')
    expect(xml).toContain('<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>F2027-0000</cbc:ID>')
    const parsed = parseEInvoice(new TextEncoder().encode(xml))
    expect(parsed.kind === 'ok' && parsed.invoice.typeCode).toBe('381')
  })
})

describe('Factur-X', () => {
  it('is a PDF/A-3b whose embedded factur-x.xml reads back as the same invoice', async () => {
    const { renderFacturX } = await import('../facturx-pdf')
    const doc = buildOutboundInvoice(record())
    const pdf = await renderFacturX(doc, writeCii(doc), { now: new Date('2027-09-15T10:00:00Z') })
    const text = pdf.toString('latin1')
    expect(text.startsWith('%PDF-1.7')).toBe(true)
    expect(text).toContain('<pdfaid:part>3</pdfaid:part>')
    expect(text).toContain('<pdfaid:conformance>B</pdfaid:conformance>')
    expect(text).toContain('<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>')
    expect(text).toMatch(/\/AFRelationship \/Data/)
    expect(text).toMatch(/\/AF \[/)
    expect(text).toContain('/FontFile2')
    const parsed = parseEInvoice(new Uint8Array(pdf))
    expect(parsed.kind).toBe('ok')
    if (parsed.kind === 'ok') {
      expect(parsed.invoice.format).toBe('factur-x')
      expect(parsed.invoice.number).toBe('F2027-0001')
      expect(parsed.invoice.totals.totalInclTaxCents).toBe(29_275)
    }
  })
})

describe('order, delivery and billing address of the invoice (C. com. L441-9, I; CGI ann. II 242 nonies A)', () => {
  const linked = () =>
    buildOutboundInvoice(
      record({ purchaseOrderReference: 'BC-42', deliveryNoteReference: 'BL-7', billingAddress: { street: '3 rue du Siège', street2: null, postalCode: '69002', city: 'Lyon', country: 'FR' } }),
    )

  it('carries the purchase order (BT-13), the delivery note (BT-16) and the billing address as a REG note', () => {
    const doc = linked()
    expect(doc).toMatchObject({ purchaseOrderReference: 'BC-42', deliveryNoteReference: 'BL-7' })
    expect(doc.notes).toContainEqual({ subject: 'REG', text: expect.stringMatching(/^Adresse de facturation\s: 3 rue du Siège, 69002 Lyon$/) })
    const cii = writeCii(doc)
    expect(cii).toMatch(/<\/ram:BuyerTradeParty><ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>BC-42<\/ram:IssuerAssignedID><\/ram:BuyerOrderReferencedDocument>/)
    expect(cii).toMatch(/<ram:DespatchAdviceReferencedDocument><ram:IssuerAssignedID>BL-7<\/ram:IssuerAssignedID><\/ram:DespatchAdviceReferencedDocument>/)
    const ubl = writeUbl(doc)
    expect(ubl.indexOf('<cac:OrderReference>')).toBeLessThan(ubl.indexOf('<cac:DespatchDocumentReference>'))
    expect(ubl).toContain('<cac:DespatchDocumentReference><cbc:ID>BL-7</cbc:ID></cac:DespatchDocumentReference>')
    expect(validateOutbound(doc).filter((i) => i.severity === 'error')).toEqual(validateOutbound(buildOutboundInvoice(record())).filter((i) => i.severity === 'error'))
  })

  it('writes none of them on an invoice without', () => {
    const cii = writeCii(buildOutboundInvoice(record()))
    expect(cii).not.toContain('BuyerOrderReferencedDocument')
    expect(cii).not.toContain('DespatchAdviceReferencedDocument')
    expect(cii).not.toContain('Adresse de facturation')
  })
})

