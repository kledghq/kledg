import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportRegisters } from '@/lib/registers/export-registers.service'
import { REGISTERS_EXPORT } from '@/lib/registers/permissions'
import { RegistersExportQuerySchema } from '@/lib/registers/schemas'

/**
 * GET /api/companies/[id]/registers/export?document=movements|accounts|beneficial-owners|decisions |
 * document=transfer-order&movementId=: the register or document as a PDF.
 */
export const GET = companyRoute({ company: fromParam(), permission: REGISTERS_EXPORT, query: RegistersExportQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportRegisters(companyId, query))
})
