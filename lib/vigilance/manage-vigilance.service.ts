/**
 * What the user records for the obligation of vigilance
 * (docs/vigilance.md):
 * - of a supplier: not concerned (with why), or not required to be
 *   registered (no Kbis to ask); one row per tiers, upserted;
 * - a document the supplier handed over (URSSAF attestation, proof of
 *   registration) with the day it was issued, its file kept as a
 *   justificatif (receipt_files, lib/storage): JPEG, PNG or PDF, the type
 *   read from the bytes; the same file twice is stored once;
 * - removing a document, then its file when nothing else refers to it.
 * The tiers is always one of the company's; another's is "introuvable".
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { checkReceiptFile, receiptFileName } from '@/lib/receipts/file-type'
import { deleteUnreferencedReceiptFiles, discardObject, putReceiptObject, readReceiptFile, receiptFileData, sha256Hex } from '@/lib/receipts/receipt-file-store'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { SupplierVigilanceBodySchema, VigilanceDocumentFieldsSchema, type SupplierVigilanceBody, type VigilanceDocumentFields } from './schemas'
import type { VigilanceDocumentKind } from './law-missing'

const NO_TIERS = 'Fournisseur introuvable'
const NO_DOCUMENT = 'Document introuvable'

async function ownTiers(companyId: string, tiersId: string) {
  const tiers = await prisma.tiers.findFirst({ where: { id: tiersId, companyId }, select: { id: true } })
  if (!tiers) throw new NotFoundError(NO_TIERS)
  return tiers
}

export async function saveSupplierVigilance(companyId: string, tiersId: string, input: SupplierVigilanceBody) {
  const body = SupplierVigilanceBodySchema.parse(input)
  const tiers = await ownTiers(companyId, tiersId)
  const data = {
    ...(body.notConcerned !== undefined ? { notConcerned: body.notConcerned } : {}),
    ...(body.registrationNotRequired !== undefined ? { registrationNotRequired: body.registrationNotRequired } : {}),
    ...(body.note !== undefined ? { note: body.note } : {}),
  }
  const row = await prisma.supplierVigilance.upsert({
    where: { companyId_tiersId: { companyId, tiersId: tiers.id } },
    create: { companyId, tiersId: tiers.id, ...data },
    update: data,
    select: { tiersId: true, notConcerned: true, registrationNotRequired: true, note: true },
  })
  await writeAuditLog('info', 'Supplier vigilance saved', { action: 'SAVE_SUPPLIER_VIGILANCE', companyId, metadata: { tiersId: tiers.id, notConcerned: row.notConcerned, registrationNotRequired: row.registrationNotRequired } })
  return row
}

export interface SavedVigilanceDocument {
  id: string
  tiersId: string
  kind: VigilanceDocumentKind
  issuedOn: string
  fileName: string | null
}

/** Adds a document with its file (bytes as uploaded; the type is read from them). */
export async function addVigilanceDocument(companyId: string, input: VigilanceDocumentFields, file: { bytes: Uint8Array; name: string | null }, options: { userId?: string } = {}): Promise<SavedVigilanceDocument> {
  const fields = VigilanceDocumentFieldsSchema.parse(input)
  const tiers = await ownTiers(companyId, fields.tiersId)
  const check = checkReceiptFile(file.bytes)
  if (!check.ok) throw new ValidationError(check.message)
  const sha256 = sha256Hex(file.bytes)
  const fileName = receiptFileName(file.name, check.contentType)
  const existing = await prisma.receiptFile.findUnique({ where: { companyId_sha256: { companyId, sha256 } }, select: { id: true } })
  const pending = existing ? null : await putReceiptObject(companyId, file.bytes, check.contentType, sha256)
  let usedObject = false
  try {
    const row = await prisma.$transaction(async (tx) => {
      let stored = await tx.receiptFile.findUnique({ where: { companyId_sha256: { companyId, sha256 } }, select: { id: true } })
      if (!stored) {
        stored = await tx.receiptFile.create({ data: { companyId, sha256, contentType: check.contentType, size: file.bytes.length, ...receiptFileData(file.bytes, pending) }, select: { id: true } })
        usedObject = pending !== null
      }
      return tx.vigilanceDocument.create({
        data: { companyId, tiersId: tiers.id, kind: fields.kind, issuedOn: isoDateToUtc(fields.issuedOn), fileId: stored.id, fileName, note: fields.note ?? null, createdById: options.userId ?? null },
        select: { id: true, tiersId: true, kind: true, issuedOn: true, fileName: true },
      })
    })
    // A concurrent upload of the same file created the row first: the object written here is not used
    if (!usedObject) await discardObject(pending)
    await writeAuditLog('info', 'Vigilance document added', { action: 'ADD_VIGILANCE_DOCUMENT', companyId, metadata: { documentId: row.id, tiersId: tiers.id, kind: row.kind } })
    return { id: row.id, tiersId: row.tiersId, kind: row.kind as VigilanceDocumentKind, issuedOn: calendarDayOf(row.issuedOn) as string, fileName: row.fileName }
  } catch (error) {
    if (!usedObject) await discardObject(pending)
    throw error
  }
}

export async function deleteVigilanceDocument(companyId: string, documentId: string): Promise<void> {
  const doc = await prisma.vigilanceDocument.findFirst({ where: { id: documentId, companyId }, select: { id: true, fileId: true, tiersId: true } })
  if (!doc) throw new NotFoundError(NO_DOCUMENT)
  await prisma.vigilanceDocument.delete({ where: { id: doc.id } })
  if (doc.fileId) await deleteUnreferencedReceiptFiles(companyId, doc.fileId)
  await writeAuditLog('info', 'Vigilance document deleted', { action: 'DELETE_VIGILANCE_DOCUMENT', companyId, metadata: { documentId: doc.id, tiersId: doc.tiersId } })
}

/** The file of a document of the company: bytes, type and name. */
export async function readVigilanceDocumentFile(companyId: string, documentId: string): Promise<{ body: Uint8Array; contentType: string; fileName: string }> {
  const doc = await prisma.vigilanceDocument.findFirst({ where: { id: documentId, companyId }, select: { fileId: true, fileName: true, kind: true } })
  if (!doc?.fileId) throw new NotFoundError(NO_DOCUMENT)
  const stored = await readReceiptFile(companyId, doc.fileId)
  return { body: stored.bytes, contentType: stored.contentType, fileName: doc.fileName ?? `${doc.kind}.pdf` }
}
