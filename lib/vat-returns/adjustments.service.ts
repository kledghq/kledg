/**
 * Saves what the user types for a VAT return period and the books do not
 * hold (adjustments.ts): the energy excise credit and the excise due, the
 * taxes assimilées, the payment group of a CA3 and the bases of the lines
 * the books cannot tell. One row per period (vat_return_adjustments),
 * replaced as a whole when saved again and removed when nothing is typed.
 * The worksheet (load-vat-return.service.ts) then computes the lines and
 * the totals with them; Kledg never files a return.
 *
 * Every query is scoped by the company.
 */

import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { centsField } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { centsToDecimal } from '@/lib/utils/money'
import { isEmptyAdjustments, typedBaseLineCodes, type StoredVatAdjustments } from './adjustments'
import { buildVatReturn } from './load-vat-return.service'
import { PERIOD_KEY_PATTERN } from './periods'

const amount = () => centsField({ min: 0, negative: 'Le montant ne peut pas être négatif' }).nullable().optional()

export const VatAdjustmentsBodySchema = z.object({
  period: z.string({ error: 'La période est requise' }).regex(PERIOD_KEY_PATTERN, 'Période invalide : aaaa-mm, aaaa-Tn ou aaaa.'),
  /** Energy excise credits found (line X4), in cents; null or absent: not answered. */
  exciseCreditCents: amount(),
  /** Energy excise due (line Z4), in cents. */
  exciseDueCents: amount(),
  /** Taxes assimilées: CA3 line 29, CA12 line 55, in cents. */
  assimilatedTaxesCents: amount(),
  /** CA3: member of a group that opted for the consolidated payment (CGI art. 1693 ter). */
  groupMember: z.boolean({ error: 'Valeur invalide' }).optional(),
  /** Bases of the lines the books cannot tell, by line code, in cents; a line left out is not answered. */
  baseLines: z.record(z.string().max(10), centsField({ min: 0, negative: 'Le montant ne peut pas être négatif' })).optional(),
})
export type VatAdjustmentsBody = z.infer<typeof VatAdjustmentsBodySchema>

export interface VatAdjustmentsSaved extends StoredVatAdjustments {
  period: string
  /** False when nothing is typed any more: the row was removed. */
  kept: boolean
}

export async function saveVatAdjustments(companyId: string, body: VatAdjustmentsBody, options: { userId?: string; now?: Date; source?: 'web' | 'mcp' } = {}): Promise<VatAdjustmentsSaved> {
  // The period must be one of the company's returns (regime and settings), as the worksheet lists them.
  const { view } = await buildVatReturn(companyId, body.period, options.now)
  const period = view.period
  if (view.status !== 'ready' || !period) throw new ValidationError('Aucune déclaration de TVA sur cette période.')
  if (body.groupMember && period.form !== 'CA3') {
    throw new ValidationError('Le paiement consolidé d’un groupe (CGI, art. 1693 ter) se déclare sur la CA3 : la CA12 n’a pas de lignes AA et AB.')
  }
  const allowed = typedBaseLineCodes(period.form)
  const unknown = Object.keys(body.baseLines ?? {}).filter((code) => !allowed.includes(code))
  if (unknown.length > 0) {
    throw new ValidationError(`Ligne inconnue ou calculée par Kledg : ${unknown.join(', ')}. Lignes à saisir sur la ${period.form} : ${allowed.join(', ')}.`)
  }
  const stored: StoredVatAdjustments = {
    exciseCreditCents: body.exciseCreditCents ?? null,
    exciseDueCents: body.exciseDueCents ?? null,
    assimilatedTaxesCents: body.assimilatedTaxesCents ?? null,
    groupMember: body.groupMember ?? false,
    baseLines: body.baseLines ?? {},
  }
  const kept = !isEmptyAdjustments(stored)
  if (kept) {
    const decimal = (cents: number | null) => (cents === null ? null : centsToDecimal(cents))
    const data = {
      form: period.form,
      exciseCredit: decimal(stored.exciseCreditCents),
      exciseDue: decimal(stored.exciseDueCents),
      assimilatedTaxes: decimal(stored.assimilatedTaxesCents),
      groupMember: stored.groupMember,
      baseLines: stored.baseLines as Prisma.InputJsonValue,
      updatedById: options.userId ?? null,
    }
    await prisma.vatReturnAdjustment.upsert({
      where: { companyId_periodKey: { companyId, periodKey: period.id } },
      create: { companyId, periodKey: period.id, ...data },
      update: data,
    })
  } else {
    await prisma.vatReturnAdjustment.deleteMany({ where: { companyId, periodKey: period.id } })
  }
  await writeAuditLog('info', `VAT return ${period.id} adjustments ${kept ? 'saved' : 'removed'}`, {
    action: 'SAVE_VAT_ADJUSTMENTS',
    companyId,
    metadata: { period: period.id, form: period.form, kept, lines: Object.keys(stored.baseLines), source: options.source ?? 'web' },
  })
  return { period: period.id, kept, ...stored }
}
