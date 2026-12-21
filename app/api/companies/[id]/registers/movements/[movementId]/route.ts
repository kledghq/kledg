import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { REGISTERS_WRITE } from '@/lib/registers/permissions'
import { cancelLastShareMovement } from '@/lib/registers/record-share-movement.service'
import { TransferRegistrationBodySchema } from '@/lib/registers/schemas'
import { updateTransferRegistration } from '@/lib/registers/update-transfer-registration.service'

/** DELETE /api/companies/[id]/registers/movements/[movementId]: cancels the last inscription of the register (an input error). */
export const DELETE = companyRoute({ company: fromParam(), permission: REGISTERS_WRITE }, async ({ companyId, params }) =>
  NextResponse.json(await cancelLastShareMovement(companyId, params.movementId as string)),
)

/**
 * PATCH /api/companies/[id]/registers/movements/[movementId] { registration: { case, realEstateCompany } | null }:
 * corrects the registration facts of an inscribed transfer (CGI art. 726); returns the duty in warnings.
 */
export const PATCH = companyRoute({ company: fromParam(), permission: REGISTERS_WRITE, body: TransferRegistrationBodySchema }, async ({ companyId, params, body }) =>
  NextResponse.json(await updateTransferRegistration(companyId, params.movementId as string, body)),
)
