/**
 * A Factur-X invoice: a PDF/A-3b (ISO 19005-3) that shows the invoice and
 * carries its CII XML as an embedded file named factur-x.xml, with
 * AFRelationship /Data and the Factur-X XMP extension schema (Factur-X 1.0
 * specification, sections 6 and 7; profile EN 16931). Server only (reads
 * the font files).
 *
 * The PDF is written by pdfkit (MIT), which writes the PDF/A identification,
 * the sRGB output intent, embeds and subsets the fonts, and lists the file
 * in /AF of the catalog. PDF/A forbids the standard fonts that are not
 * embedded: Kledg embeds Liberation Sans (SIL Open Font License), shipped by
 * pdfjs-dist, a dependency already. The XML is the one writeCii gives, so
 * the PDF and a CII export of the same invoice carry the same data.
 */

import { createRequire } from 'node:module'
import path from 'node:path'
import PDFDocument from 'pdfkit'
import { formatCentsFr } from '@/lib/utils/money'
import { formatIsoDateFr } from '@/lib/utils/date'
import { quantityText, xmlEscape, type OutboundAddress, type OutboundInvoice, type OutboundParty } from './document'

export const FACTURX_XML_NAME = 'factur-x.xml'

const FX_NS = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#'

function fontDir(): string {
  try {
    return path.join(path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts')
  } catch {
    return path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts')
  }
}

/** The XMP of Factur-X: its properties and the PDF/A extension schema declaring them (required by PDF/A for a custom namespace). */
function facturXXmp(): string {
  const property = (name: string, description: string) =>
    `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${name}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${description}</pdfaProperty:description></rdf:li>`
  return `
        <rdf:Description xmlns:fx="${FX_NS}" rdf:about="">
            <fx:DocumentType>INVOICE</fx:DocumentType>
            <fx:DocumentFileName>${FACTURX_XML_NAME}</fx:DocumentFileName>
            <fx:Version>1.0</fx:Version>
            <fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
        </rdf:Description>
        <rdf:Description xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#" rdf:about="">
            <pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">
                <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
                <pdfaSchema:namespaceURI>${FX_NS}</pdfaSchema:namespaceURI>
                <pdfaSchema:prefix>fx</pdfaSchema:prefix>
                <pdfaSchema:property><rdf:Seq>${property('DocumentFileName', 'name of the embedded XML invoice file')}${property('DocumentType', 'INVOICE')}${property('Version', 'The actual version of the Factur-X XML schema')}${property('ConformanceLevel', 'The conformance level of the embedded Factur-X data')}</rdf:Seq></pdfaSchema:property>
            </rdf:li></rdf:Bag></pdfaExtension:schemas>
        </rdf:Description>
        `
}

const TITLES: Record<OutboundInvoice['typeCode'], string> = { '380': 'Facture', '381': 'Avoir', '386': 'Facture d’acompte' }
const CATEGORY_LABELS: Record<string, string> = { S: '', E: 'exonéré', AE: 'autoliquidation', K: 'intracom.', G: 'export', O: 'hors champ' }

const addressLines = (a: OutboundAddress | null) => (a ? [a.street, a.street2, `${a.postalCode} ${a.city}`, a.country === 'FR' ? null : a.country].filter((l): l is string => !!l) : [])

function partyLines(p: OutboundParty): string[] {
  return [
    ...addressLines(p.address),
    p.siren ? `SIREN ${p.siren}` : null,
    p.siret ? `SIRET ${p.siret}` : null,
    p.vatNumber ? `TVA intracommunautaire ${p.vatNumber}` : null,
  ].filter((l): l is string => !!l)
}

/** The seller: its legal information (which carries the SIREN once the RCS city is known), the seat, the SIREN otherwise, the VAT number. */
function sellerLines(p: OutboundParty): string[] {
  const sirenShown = !!p.siren && !!p.legalInfo && p.legalInfo.replace(/\s/g, '').includes(p.siren)
  return [
    p.legalInfo,
    ...addressLines(p.address),
    p.siren && !sirenShown ? `SIREN ${p.siren}` : null,
    p.vatNumber ? `TVA intracommunautaire ${p.vatNumber}` : null,
  ].filter((l): l is string => !!l)
}

const euros = (cents: number) => formatCentsFr(cents).replace(/ /g, ' ')
const rate = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`

/** The Factur-X PDF of `doc`, carrying `ciiXml` (writeCii of the same document). `now` dates the file (CreationDate). */
export async function renderFacturX(doc: OutboundInvoice, ciiXml: string, options: { now?: Date } = {}): Promise<Buffer> {
  const now = options.now ?? new Date()
  const title = `${TITLES[doc.typeCode]} ${doc.number}`
  const pdf = new PDFDocument({
    size: 'A4',
    margin: 48,
    pdfVersion: '1.7',
    subset: 'PDF/A-3b',
    lang: 'fr-FR',
    displayTitle: true,
    info: { Title: xmlEscape(title), Author: xmlEscape(doc.seller.name), Subject: xmlEscape(title), Creator: 'Kledg', Producer: 'Kledg', CreationDate: now, ModDate: now },
  })
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk))
    pdf.on('end', () => resolve(Buffer.concat(chunks)))
    pdf.on('error', reject)
  })

  const fonts = fontDir()
  pdf.registerFont('regular', path.join(fonts, 'LiberationSans-Regular.ttf'))
  pdf.registerFont('bold', path.join(fonts, 'LiberationSans-Bold.ttf'))
  pdf.appendXML(facturXXmp())
  pdf.file(new TextEncoder().encode(ciiXml), { name: FACTURX_XML_NAME, type: 'text/xml', relationship: 'Data', description: 'Factur-X invoice', creationDate: now, modifiedDate: now })

  const left = pdf.page.margins.left
  const width = pdf.page.width - left - pdf.page.margins.right
  const bottom = pdf.page.height - pdf.page.margins.bottom
  const ensure = (height: number) => {
    if (pdf.y + height > bottom) pdf.addPage()
  }

  // Seller and title
  const top = pdf.y
  pdf.font('bold').fontSize(13).fillColor('#111111').text(doc.seller.name, left, top, { width: width / 2 })
  pdf.font('regular').fontSize(9)
  // Identity of the company (C. com. R123-237, R123-238; lib/legal-mentions): form and capital, SIREN and RCS, then the seat
  for (const line of sellerLines(doc.seller)) pdf.text(line, { width: width / 2 })
  const sellerBottom = pdf.y
  pdf.font('bold').fontSize(16).text(TITLES[doc.typeCode], left + width / 2, top, { width: width / 2, align: 'right' })
  pdf.font('regular').fontSize(10)
  for (const line of [
    `N° ${doc.number}`,
    `Date : ${formatIsoDateFr(doc.issueDate)}`,
    doc.dueDate ? `Échéance : ${formatIsoDateFr(doc.dueDate)}` : null,
    doc.deliveryDate ? `Livraison ou exécution : ${formatIsoDateFr(doc.deliveryDate)}` : null,
    doc.precedingInvoice ? `Rectifie la facture ${doc.precedingInvoice.number} du ${formatIsoDateFr(doc.precedingInvoice.issueDate)}` : null,
    // C. com. L441-9, I and the audit trail of CGI 289, VII, 1°: the order and the delivery the invoice bills
    doc.purchaseOrderReference ? `Bon de commande n° ${doc.purchaseOrderReference}` : null,
    doc.deliveryNoteReference ? `Bon de livraison n° ${doc.deliveryNoteReference}` : null,
  ].filter((l): l is string => !!l)) {
    pdf.text(line, left + width / 2, pdf.y, { width: width / 2, align: 'right' })
  }
  pdf.y = Math.max(pdf.y, sellerBottom) + 16

  // Customer and delivery address (CGI ann. II art. 242 nonies A, I, 1° and 7° bis)
  const customerTop = pdf.y
  pdf.font('bold').fontSize(10).text('Client', left, customerTop, { width: width / 2 })
  pdf.font('regular').fontSize(9).text(doc.buyer.name, { width: width / 2 })
  for (const line of partyLines(doc.buyer)) pdf.text(line, { width: width / 2 })
  // C. com. L441-9, I: the billing address when it differs from the customer's
  if (doc.billingAddress) {
    pdf.font('bold').fontSize(9).text('Adresse de facturation', left, pdf.y + 4, { width: width / 2 })
    pdf.font('regular').fontSize(9)
    for (const line of addressLines(doc.billingAddress)) pdf.text(line, { width: width / 2 })
  }
  const customerBottom = pdf.y
  if (doc.deliveryAddress) {
    pdf.font('bold').fontSize(10).text('Adresse de livraison', left + width / 2, customerTop, { width: width / 2 })
    pdf.font('regular').fontSize(9)
    for (const line of addressLines(doc.deliveryAddress)) pdf.text(line, left + width / 2, pdf.y, { width: width / 2 })
  }
  pdf.y = Math.max(pdf.y, customerBottom) + 10
  const nature = doc.billingFramework.startsWith('B') ? 'livraisons de biens' : doc.billingFramework.startsWith('S') ? 'prestations de services' : 'livraisons de biens et prestations de services'
  pdf.font('regular').fontSize(9).text(`Opérations facturées : ${nature}.`, left, pdf.y, { width })
  pdf.y += 10

  // Lines
  const cols = [
    { label: 'Désignation', x: left, w: width * 0.44, align: 'left' as const },
    { label: 'Quantité', x: left + width * 0.44, w: width * 0.1, align: 'right' as const },
    { label: 'Prix unitaire HT', x: left + width * 0.54, w: width * 0.16, align: 'right' as const },
    { label: 'TVA', x: left + width * 0.7, w: width * 0.12, align: 'right' as const },
    { label: 'Total HT', x: left + width * 0.82, w: width * 0.18, align: 'right' as const },
  ]
  const rule = () => {
    pdf.strokeColor('#999999').lineWidth(0.5).moveTo(left, pdf.y).lineTo(left + width, pdf.y).stroke()
    pdf.y += 4
  }
  const row = (cells: string[], font: 'regular' | 'bold') => {
    pdf.font(font).fontSize(9)
    const height = Math.max(...cells.map((c, i) => pdf.heightOfString(c, { width: cols[i].w - 4 })))
    ensure(height + 4)
    const y = pdf.y
    cells.forEach((c, i) => pdf.text(c, cols[i].x, y, { width: cols[i].w - 4, align: cols[i].align }))
    pdf.y = y + height + 4
  }
  row(cols.map((c) => c.label), 'bold')
  rule()
  for (const line of doc.lines) {
    const vat = line.category === 'S' ? rate(line.rateBp) : CATEGORY_LABELS[line.category]
    row([line.name, quantityText(line.quantityThousandths).replace('.', ','), euros(line.unitPriceCents), vat, euros(line.netCents)], 'regular')
  }
  rule()

  // VAT per rate and totals (11°)
  ensure(40 + doc.vat.length * 14)
  const labelX = left + width * 0.45
  const amount = (label: string, cents: number, font: 'regular' | 'bold' = 'regular') => {
    const y = pdf.y
    pdf.font(font).fontSize(9).text(label, labelX, y, { width: width * 0.37 })
    pdf.text(euros(cents), left + width * 0.82, y, { width: width * 0.18 - 4, align: 'right' })
    pdf.y = y + 14
  }
  for (const v of doc.vat) amount(v.category === 'S' ? `TVA ${rate(v.rateBp)} sur ${euros(v.baseCents)}` : `Base ${CATEGORY_LABELS[v.category]} ${euros(v.baseCents)}, TVA`, v.vatCents)
  amount('Total HT', doc.totals.taxBasisCents, 'bold')
  amount('Total TVA', doc.totals.taxCents, 'bold')
  amount('Total TTC', doc.totals.grandTotalCents, 'bold')
  if (doc.totals.prepaidCents) amount('Acomptes déjà versés', doc.totals.prepaidCents)
  amount(doc.typeCode === '381' ? 'Montant à rembourser' : 'Net à payer', doc.totals.dueCents, 'bold')
  pdf.y += 8

  // Mentions: exemptions, autoliquidation, option for debits, payment terms
  const mentions = [...new Set([...doc.vat.flatMap((v) => (v.exemptionReason && v.category !== 'E' ? [v.exemptionReason] : [])), ...doc.notes.map((n) => n.text)])]
  pdf.font('regular').fontSize(8).fillColor('#333333')
  for (const text of mentions) {
    ensure(pdf.heightOfString(text, { width }) + 2)
    pdf.text(text, left, pdf.y, { width })
  }
  pdf.end()
  return done
}
