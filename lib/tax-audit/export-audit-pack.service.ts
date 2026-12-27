/**
 * The pack a company hands the tax administration when it asks for its
 * books (right of communication, LPF art. L81 and L85; a tax audit, LPF
 * L13 and L47 A-I), for one fiscal year, in one ZIP (zip.ts):
 *
 * - the FEC of the year (LPF A47 A-1), from the validated entries;
 * - the trial balance and the grand livre, as CSV (semicolon, comma
 *   decimals, UTF-8 with BOM, as the French spreadsheets read them);
 * - the list of the invoices issued and received over the year, with
 *   their seal (lib/invoices/integrity.ts);
 * - the e-invoice files received (as received, LPF L102 B) and the
 *   Factur-X of the sales invoices issued, within caps;
 * - the description of the accounting procedures and of the processing
 *   (C. com. R123-172, LPF L13, IV);
 * - a LISEZMOI.txt naming every file with its SHA-256 and what is not in
 *   the pack (files over the caps, sales invoices that do not pass the
 *   e-invoice checks).
 *
 * Kledg sends nothing: the user hands the pack over. Read with
 * reports:export; every query is scoped by the company; the route limits
 * the rate (lib/rate-limit, export).
 */

import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import type { GeneratedFile } from '@/lib/api/download'
import { exportAccountingProcedures } from '@/lib/accounting-procedures/export-accounting-procedures.service'
import { exportEInvoice } from '@/lib/e-invoicing/export-e-invoice.service'
import { exportFec } from '@/lib/fec/export'
import { readReceiptFile } from '@/lib/receipts/receipt-file-store'
import { buildCsv } from '@/lib/reports/csv-safe'
import { getGrandLivre } from '@/lib/reports/ledger/grand-livre'
import { getTrialBalanceFor } from '@/lib/reports/trial-balance/get-trial-balance.service'
import { calendarDayOf } from '@/lib/utils/date'
import { centsToFecAmount, toCents } from '@/lib/utils/money'
import { invoiceSeal, INVOICE_SEAL_SELECT } from '@/lib/invoices/integrity'
import * as Cgi_1734 from '@kledg/law/Cgi_1734'
import { cents, date, integer, textInForce } from '@kledg/law/valeurs'
import { TAX_AUDIT_SOURCES } from './law-missing'
import { zipStore, type ZipEntry } from './zip'

/** Invoices listed at most (a simple company issues and receives far fewer in a year). */
const MAX_INVOICES = 5_000
/** Factur-X built and received files read at most: each is a PDF or a file from storage. */
const MAX_DOCUMENTS = 300
/** Bytes of documents at most in the pack, to keep it within a download. */
const MAX_DOCUMENT_BYTES = 200 * 1024 * 1024

const BOM = '\uFEFF'
const EXTENSIONS: Record<string, string> = { 'application/pdf': 'pdf', 'application/xml': 'xml', 'text/xml': 'xml' }
const encoder = new TextEncoder()
const day = (d: Date) => calendarDayOf(d) as string
const amount = (euros: number) => centsToFecAmount(toCents(euros) ?? 0)
const fileSafe = (value: string) => value.replace(/[^0-9A-Za-z._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'sans-numero'

export interface AuditPackSummary {
  files: Array<{ name: string; bytes: number; sha256: string }>
  /** What could not be put in the pack, in French. */
  missing: string[]
}

export async function exportAuditPack(companyId: string, fiscalYearId: string, options: { now?: Date } = {}): Promise<GeneratedFile & { summary: AuditPackSummary }> {
  const now = options.now ?? new Date()
  const today = todayParis(now)
  const [company, fy] = await Promise.all([
    prisma.company.findFirst({ where: { id: companyId }, select: { name: true, siren: true } }),
    prisma.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId }, select: { id: true, year: true, startDate: true, endDate: true, isClosed: true } }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  if (!fy) throw new NotFoundError('Exercice comptable introuvable')
  const period = `${day(fy.startDate)}_${day(fy.endDate)}`
  const entries: ZipEntry[] = []
  const missing: string[] = []
  const add = (name: string, content: Uint8Array | string) => entries.push({ name, data: typeof content === 'string' ? encoder.encode(content) : content, date: now })

  // 1. FEC
  const fec = await exportFec(companyId, fy.id)
  add(fec.fileName, fec.content)
  if (fec.drafts > 0) missing.push(`${fec.drafts} écriture(s) en brouillon de l’exercice ne sont pas dans le FEC : validez-les avant de remettre le fichier.`)

  // 2. Trial balance and grand livre
  const balance = await getTrialBalanceFor({ companyId, fiscalYearId: fy.id })
  add(
    `balance-${period}.csv`,
    BOM +
      buildCsv([
        ['Compte', 'Libellé', 'Débit ouverture', 'Crédit ouverture', 'Débit mouvements', 'Crédit mouvements', 'Débit clôture', 'Crédit clôture'],
        ...balance.balances.map((b) => [b.code, b.label, amount(b.openingDebit), amount(b.openingCredit), amount(b.movementDebit), amount(b.movementCredit), amount(b.closingDebit), amount(b.closingCredit)]),
      ]),
  )
  const ledger = await getGrandLivre({ companyId, fiscalYearId: fy.id })
  add(
    `grand-livre-${period}.csv`,
    BOM +
      buildCsv([
        ['Compte', 'Libellé du compte', 'Date', 'Journal', 'N° écriture', 'Pièce', 'Libellé', 'Débit', 'Crédit', 'Solde'],
        ...ledger.accounts.flatMap((a) => [
          [a.account.code, a.account.label, '', '', '', '', 'Solde d’ouverture', amount(a.opening.debit), amount(a.opening.credit), amount(a.opening.balance)],
          ...a.entryLines.map((l) => [a.account.code, a.account.label, l.date, l.journal.code, l.entryNumber, l.reference, l.description, amount(l.debit), amount(l.credit), amount(l.runningBalance)]),
        ]),
      ]),
  )

  // 3. Invoices of the year, with their seal
  const range = { gte: fy.startDate, lte: fy.endDate }
  const invoices = await prisma.invoice.findMany({
    where: { companyId, issueDate: range, entryId: { not: null } },
    select: { ...INVOICE_SEAL_SELECT, contentSha256: true, sealedAt: true, source: true, documentFileId: true, tiers: { select: { name: true } } },
    orderBy: [{ direction: 'asc' }, { issueDate: 'asc' }, { number: 'asc' }],
    take: MAX_INVOICES + 1,
  })
  if (invoices.length > MAX_INVOICES) missing.push(`Plus de ${MAX_INVOICES} factures sur l’exercice : la liste s’arrête aux ${MAX_INVOICES} premières.`)
  const listed = invoices.slice(0, MAX_INVOICES)
  add(
    `factures-${period}.csv`,
    BOM +
      buildCsv([
        ['Sens', 'Numéro', 'Date', 'Tiers', 'Bon de commande', 'Bon de livraison', 'Total HT', 'TVA', 'Total TTC', 'Empreinte SHA-256', 'Scellée le', 'Intègre'],
        ...listed.map((i) => [
          i.direction === 'SALE' ? 'Émise' : 'Reçue',
          i.number ?? '',
          day(i.issueDate),
          i.tiers.name,
          i.purchaseOrderReference ?? '',
          i.deliveryNoteReference ?? '',
          centsToFecAmount(toCents(i.totalExclTax) ?? 0),
          centsToFecAmount(toCents(i.totalVat) ?? 0),
          centsToFecAmount(toCents(i.totalInclTax) ?? 0),
          i.contentSha256 ?? '',
          i.sealedAt ? day(i.sealedAt) : '',
          i.contentSha256 ? (invoiceSeal(i) === i.contentSha256 ? 'oui' : 'NON') : 'non scellée',
        ]),
      ]),
  )

  // 4. Documents: e-invoices received as received, Factur-X of the sales invoices
  let documents = 0
  let bytes = 0
  const received = listed.filter((i) => i.documentFileId)
  for (const invoice of received) {
    if (documents >= MAX_DOCUMENTS || bytes >= MAX_DOCUMENT_BYTES) break
    // One file at a time: the bytes are checked against their SHA-256 as they are read
    const file = await readReceiptFile(companyId, invoice.documentFileId as string).catch(() => null)
    if (!file) {
      missing.push(`Facture reçue ${invoice.number ?? invoice.id} : fichier illisible ou altéré.`)
      continue
    }
    add(`factures-recues/${day(invoice.issueDate)}-${fileSafe(invoice.tiers.name)}-${fileSafe(invoice.number ?? invoice.id)}.${EXTENSIONS[file.contentType] ?? 'bin'}`, new Uint8Array(file.bytes))
    documents++
    bytes += file.bytes.byteLength
  }
  for (const invoice of listed.filter((i) => i.direction === 'SALE')) {
    if (documents >= MAX_DOCUMENTS || bytes >= MAX_DOCUMENT_BYTES) break
    try {
      const pdf = await exportEInvoice(companyId, invoice.id, 'factur-x', { now })
      const data = typeof pdf.content === 'string' ? encoder.encode(pdf.content) : pdf.content
      add(`factures-emises/${fileSafe(pdf.fileName)}`, data)
      documents++
      bytes += data.byteLength
    } catch {
      missing.push(`Facture émise ${invoice.number ?? invoice.id} : Factur-X non produit (contrôles de la facture électronique), à joindre depuis sa page.`)
    }
  }
  const documentable = received.length + listed.filter((i) => i.direction === 'SALE').length
  if (documents < documentable && (documents >= MAX_DOCUMENTS || bytes >= MAX_DOCUMENT_BYTES)) {
    missing.push(`Le paquet s’arrête à ${documents} pièces : les autres factures se téléchargent depuis leur page.`)
  }

  // 5. Procedures and processing documentation
  const procedures = await exportAccountingProcedures(companyId, 'pdf', now)
  add(procedures.fileName, procedures.content)

  // 6. README with the SHA-256 of every file
  const summary: AuditPackSummary = {
    files: entries.map((e) => ({ name: e.name, bytes: e.data.byteLength, sha256: createHash('sha256').update(e.data).digest('hex') })),
    missing,
  }
  if (!textInForce(Cgi_1734, today)) throw new Error(`Kledg ne connaît pas l’article 1734 du CGI en vigueur le ${today} : @kledg/law n’en tient pas de version à cette date.`)
  const perRequestCents = cents(Cgi_1734.amendeRefusDeCommunication({ dateAppreciationIn: date(today), demandesNonSatisfaitesIn: integer(1), documentsNonTenusOuDetruitsIn: false }).amendeParDemande)
  const readme = [
    `Documents comptables de ${company.name}${company.siren ? ` (SIREN ${company.siren})` : ''}`,
    `Exercice ${fy.year}, du ${day(fy.startDate)} au ${day(fy.endDate)}${fy.isClosed ? ', clôturé' : ', non clôturé'}.`,
    `Établi par Kledg le ${today}, pour une demande de l’administration fiscale (droit de communication, ${TAX_AUDIT_SOURCES.LPF_L81.label} et ${TAX_AUDIT_SOURCES.LPF_L85.label} ; vérification de comptabilité, ${TAX_AUDIT_SOURCES.LPF_L47_A.label}).`,
    '',
    'Fichiers et empreinte SHA-256 de chacun :',
    ...summary.files.map((f) => `${f.sha256}  ${f.name} (${f.bytes} octets)`),
    '',
    missing.length ? 'Non inclus :' : 'Toutes les pièces de l’exercice sont incluses.',
    ...missing.map((m) => `- ${m}`),
    '',
    `Le refus de communiquer les documents demandés, ou leur destruction avant la fin du délai de conservation, est passible d’une amende de ${(perRequestCents / 100).toLocaleString('fr-FR')} € par demande (CGI, art. 1734, premier alinéa).`,
    'Kledg ne transmet rien à l’administration : remettez ce dossier vous-même, par le moyen qu’elle indique.',
  ].join('\r\n')
  add('LISEZMOI.txt', readme)

  const siren = company.siren ?? 'societe'
  return {
    content: zipStore(entries, now),
    fileName: `${fileSafe(siren)}-documents-exercice-${fy.year}.zip`,
    contentType: 'application/zip',
    summary,
  }
}
