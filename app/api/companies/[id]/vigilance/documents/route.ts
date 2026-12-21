import { NextResponse } from 'next/server'
import { ValidationError } from '@/lib/accounting/errors'
import { companyRoute, fromParam } from '@/lib/api/route'
import { assertFileSize } from '@/lib/api/files'
import { enforceRateLimit } from '@/lib/rate-limit'
import { addVigilanceDocument } from '@/lib/vigilance/manage-vigilance.service'
import { VIGILANCE_WRITE } from '@/lib/vigilance/permissions'
import { VigilanceDocumentFieldsSchema } from '@/lib/vigilance/schemas'

/**
 * POST /api/companies/[id]/vigilance/documents (multipart: file, tiersId, kind, issuedOn, note?): adds a document a
 * supplier handed over (URSSAF attestation, Kbis), its file kept as a justificatif (JPEG, PNG or PDF).
 */
export const POST = companyRoute({ company: fromParam(), permission: VIGILANCE_WRITE, multipart: true }, async ({ request, companyId, user }) => {
  await enforceRateLimit('receipt-upload', user.id)
  const form = await request.formData()
  const file = form.get('file')
  if (!file || typeof file === 'string') throw new ValidationError('Joignez le document (PDF, JPEG ou PNG).')
  assertFileSize(file)
  const text = (key: string) => {
    const value = form.get(key)
    return typeof value === 'string' && value !== '' ? value : undefined
  }
  const fields = VigilanceDocumentFieldsSchema.safeParse({ tiersId: text('tiersId'), kind: text('kind'), issuedOn: text('issuedOn'), note: text('note') })
  if (!fields.success) throw new ValidationError(fields.error.issues.map((i) => i.message).join(' ; '))
  const saved = await addVigilanceDocument(companyId, fields.data, { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name }, { userId: user.id })
  return NextResponse.json(saved, { status: 201 })
})
