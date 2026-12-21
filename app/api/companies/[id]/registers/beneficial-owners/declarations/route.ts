import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { REGISTERS_WRITE } from '@/lib/registers/permissions'
import { recordBeneficialOwnerDeclaration } from '@/lib/registers/save-beneficial-owners.service'
import { DeclarationBodySchema } from '@/lib/registers/schemas'

/**
 * PUT /api/companies/[id]/registers/beneficial-owners/declarations { effectiveOn, declaredOn | null, note? }: records
 * the day the declaration of a change of the beneficial owners was filed (by the company, on the guichet unique), or
 * removes that record.
 */
export const PUT = companyRoute({ company: fromParam(), permission: REGISTERS_WRITE, body: DeclarationBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await recordBeneficialOwnerDeclaration(companyId, body, { userId: user.id })),
)
