import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { REGISTERS_WRITE } from '@/lib/registers/permissions'
import { saveBeneficialOwnerControls } from '@/lib/registers/save-beneficial-owners.service'
import { ControlsBodySchema } from '@/lib/registers/schemas'

/**
 * PUT /api/companies/[id]/registers/beneficial-owners/controls { controls: [{ personId?, name, criterion, percentBp?,
 * description?, nationality?, startedOn, endedOn? }] }: replaces the dated controls the share register cannot tell.
 */
export const PUT = companyRoute({ company: fromParam(), permission: REGISTERS_WRITE, body: ControlsBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await saveBeneficialOwnerControls(companyId, body, { userId: user.id })),
)
