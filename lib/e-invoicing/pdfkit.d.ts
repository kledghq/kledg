/**
 * The part of pdfkit 0.20 (MIT, no typings shipped) that the Factur-X writer
 * uses (lib/e-invoicing/facturx-pdf.ts): a PDF/A-3b document, embedded
 * fonts, text, lines, an embedded file with its AFRelationship, and XMP
 * metadata appended to what pdfkit writes.
 */
declare module 'pdfkit' {
  import type { Readable } from 'node:stream'

  interface PDFDocumentOptions {
    size?: string | [number, number]
    margin?: number
    pdfVersion?: '1.4' | '1.5' | '1.6' | '1.7' | '1.7ext3'
    subset?: 'PDF/A-1' | 'PDF/A-1a' | 'PDF/A-1b' | 'PDF/A-2' | 'PDF/A-2a' | 'PDF/A-2b' | 'PDF/A-3' | 'PDF/A-3a' | 'PDF/A-3b'
    tagged?: boolean
    lang?: string
    displayTitle?: boolean
    compress?: boolean
    autoFirstPage?: boolean
    info?: { Title?: string; Author?: string; Subject?: string; Keywords?: string; Creator?: string; Producer?: string; CreationDate?: Date; ModDate?: Date }
  }

  interface TextOptions {
    width?: number
    align?: 'left' | 'right' | 'center' | 'justify'
    lineBreak?: boolean
    continued?: boolean
  }

  interface FileOptions {
    name?: string
    type?: string
    description?: string
    hidden?: boolean
    creationDate?: Date
    modifiedDate?: Date
    relationship?: 'Alternative' | 'Data' | 'Source' | 'Supplement' | 'Unspecified'
  }

  class PDFDocument extends Readable {
    constructor(options?: PDFDocumentOptions)
    y: number
    x: number
    page: { width: number; height: number; margins: { top: number; bottom: number; left: number; right: number } }
    registerFont(name: string, src: string | Uint8Array): this
    font(name: string): this
    fontSize(size: number): this
    fillColor(color: string): this
    strokeColor(color: string): this
    lineWidth(width: number): this
    text(text: string, options?: TextOptions): this
    text(text: string, x?: number, y?: number, options?: TextOptions): this
    heightOfString(text: string, options?: TextOptions): number
    moveTo(x: number, y: number): this
    lineTo(x: number, y: number): this
    stroke(): this
    addPage(): this
    file(src: Uint8Array | ArrayBuffer | string, options?: FileOptions): unknown
    appendXML(xml: string, newline?: boolean): void
    end(): void
  }

  export default PDFDocument
}
