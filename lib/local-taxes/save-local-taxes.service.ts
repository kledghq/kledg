/**
 * What the user enters on the local taxes page (local_taxes): the CFE avis
 * d'imposition of a year (total, acompte asked, base, date, note), the cotisation
 * minimum of CFE of the commune (floor of the plafonnement, CGI art. 1647 B
 * sexies, IV), the manual adjustments of the CVAE value added and the boxes
 * of the CVAE forms the books do not give (D0, G, H, M0 / J0). One row per
 * company and year, created on first save; only the parts sent change; a
 * row left empty is deleted. Kledg never files nor pays.
 */

import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { centsToDecimal } from '@/lib/utils/money'
import { CvaeAdjustmentSchema } from './load-local-taxes.service'

export const SaveLocalTaxesBodySchema = z.object({
  year: z.number({ error: 'L’année est requise' }).int('Année invalide').min(2010, 'Année invalide').max(2100, 'Année invalide'),
  /** The CFE avis; null removes it. */
  cfe: z
    .object({
      totalCents: centsField({ min: 0, negative: 'Le montant de la CFE ne peut pas être négatif' }),
      acompteCents: centsField({ min: 0, negative: 'L’acompte ne peut pas être négatif' }).nullable().optional(),
      /** The net base printed on the avis (CGI art. 1467, 1647 D); null: not entered. */
      baseCents: centsField({ min: 0, negative: 'La base de la CFE ne peut pas être négative' }).nullable().optional(),
      noticeOn: optionalCalendarDay('Date de l’avis invalide'),
      note: optionalText(500),
    })
    .nullable()
    .optional(),
  cvaeAdjustments: z.array(CvaeAdjustmentSchema).max(30, 'Au plus 30 ajustements').optional(),
  /** Cotisation minimum of CFE of the commune for the year (CGI art. 1647 D), read on the avis; null removes it. */
  cfeMinimumCents: centsField({ min: 0, negative: 'La cotisation minimum ne peut pas être négative' }).nullable().optional(),
  /** Boxes of the 1329-AC and of the 1329-DEF of the year; only the keys sent change. */
  cvaeBoxes: z
    .object({
      /** Box M0 / J0: exempt from the taxe additionnelle (CGI art. 1600). */
      additionalTaxExempt: z.boolean().optional(),
      /** Box D0: the value added is not capped. */
      noValueAddedCap: z.boolean().optional(),
      /** Boxes G and H of the 1329-DEF; null: none. */
      exemptionsCents: centsField({ min: 0, negative: 'Le montant des exonérations ne peut pas être négatif' }).nullable().optional(),
      reductionCents: centsField({ min: 0, negative: 'La réduction supplémentaire ne peut pas être négative' }).nullable().optional(),
      /** Boxes G and H of each relevé 1329-AC; null: none. */
      acompteExemptionsCents: centsField({ min: 0, negative: 'Le montant des exonérations ne peut pas être négatif' }).nullable().optional(),
      acompteReductionCents: centsField({ min: 0, negative: 'La réduction supplémentaire ne peut pas être négative' }).nullable().optional(),
    })
    .optional(),
})
export type SaveLocalTaxesBody = z.infer<typeof SaveLocalTaxesBodySchema>

const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

export async function saveLocalTaxes(companyId: string, body: SaveLocalTaxesBody, options: { userId?: string; now?: Date } = {}): Promise<{ year: number; saved: string[] }> {
  if (body.cfe) {
    if (body.cfe.acompteCents !== null && body.cfe.acompteCents !== undefined && body.cfe.acompteCents > body.cfe.totalCents) {
      throw new ValidationError('L’acompte ne peut pas dépasser le montant total de la CFE.')
    }
    if (body.cfe.noticeOn && body.cfe.noticeOn > (calendarDayOf(todayUtc(options.now)) as string)) {
      throw new ValidationError('La date de l’avis ne peut pas être dans le futur.')
    }
  }
  if (body.cvaeAdjustments && new Set(body.cvaeAdjustments.map((a) => a.id)).size !== body.cvaeAdjustments.length) {
    throw new ValidationError('Deux ajustements ont le même identifiant.')
  }

  const data: Pick<
    Prisma.LocalTaxYearUncheckedCreateInput,
    | 'cfeTotal'
    | 'cfeAcompte'
    | 'cfeBase'
    | 'cfeNoticeOn'
    | 'cfeNote'
    | 'cvaeAdjustments'
    | 'cfeMinimum'
    | 'cvaeAdditionalTaxExempt'
    | 'cvaeNoValueAddedCap'
    | 'cvaeExemptions'
    | 'cvaeReduction'
    | 'cvaeAcompteExemptions'
    | 'cvaeAcompteReduction'
  > = {}
  const decimal = (cents: number | null) => (cents === null || cents === 0 ? null : centsToDecimal(cents))
  if (body.cfe !== undefined) {
    data.cfeTotal = body.cfe ? centsToDecimal(body.cfe.totalCents) : null
    data.cfeAcompte = body.cfe?.acompteCents === null || body.cfe?.acompteCents === undefined ? null : centsToDecimal(body.cfe.acompteCents)
    data.cfeBase = body.cfe?.baseCents === null || body.cfe?.baseCents === undefined ? null : centsToDecimal(body.cfe.baseCents)
    data.cfeNoticeOn = body.cfe?.noticeOn ? utc(body.cfe.noticeOn) : null
    data.cfeNote = body.cfe?.note ?? null
  }
  if (body.cvaeAdjustments !== undefined) data.cvaeAdjustments = body.cvaeAdjustments
  // A cotisation minimum of zero is a floor of zero: kept as entered.
  if (body.cfeMinimumCents !== undefined) data.cfeMinimum = body.cfeMinimumCents === null ? null : centsToDecimal(body.cfeMinimumCents)
  const boxes = body.cvaeBoxes
  if (boxes?.additionalTaxExempt !== undefined) data.cvaeAdditionalTaxExempt = boxes.additionalTaxExempt
  if (boxes?.noValueAddedCap !== undefined) data.cvaeNoValueAddedCap = boxes.noValueAddedCap
  if (boxes?.exemptionsCents !== undefined) data.cvaeExemptions = decimal(boxes.exemptionsCents)
  if (boxes?.reductionCents !== undefined) data.cvaeReduction = decimal(boxes.reductionCents)
  if (boxes?.acompteExemptionsCents !== undefined) data.cvaeAcompteExemptions = decimal(boxes.acompteExemptionsCents)
  if (boxes?.acompteReductionCents !== undefined) data.cvaeAcompteReduction = decimal(boxes.acompteReductionCents)

  await prisma.$transaction(async (tx) => {
    const saved = await tx.localTaxYear.upsert({
      where: { companyId_year: { companyId, year: body.year } },
      create: { ...data, companyId, year: body.year, createdById: options.userId ?? null },
      update: data,
      select: {
        id: true,
        cfeTotal: true,
        cvaeAdjustments: true,
        cfeMinimum: true,
        cvaeAdditionalTaxExempt: true,
        cvaeNoValueAddedCap: true,
        cvaeExemptions: true,
        cvaeReduction: true,
        cvaeAcompteExemptions: true,
        cvaeAcompteReduction: true,
        iferInstallations: true,
      },
    })
    const adjustments = Array.isArray(saved.cvaeAdjustments) ? saved.cvaeAdjustments : []
    const empty =
      saved.cfeTotal === null &&
      adjustments.length === 0 &&
      saved.cfeMinimum === null &&
      !saved.cvaeAdditionalTaxExempt &&
      !saved.cvaeNoValueAddedCap &&
      saved.cvaeExemptions === null &&
      saved.cvaeReduction === null &&
      saved.cvaeAcompteExemptions === null &&
      saved.cvaeAcompteReduction === null &&
      // The installations of the IFER (ifer.service.ts) live on the same row
      (!Array.isArray(saved.iferInstallations) || saved.iferInstallations.length === 0)
    if (empty) await tx.localTaxYear.delete({ where: { id: saved.id } })
  })
  await writeAuditLog('info', `Local taxes of ${body.year} saved`, {
    action: 'SAVE_LOCAL_TAXES',
    companyId,
    metadata: { year: body.year, fields: Object.keys(data), cfeTotalCents: body.cfe?.totalCents ?? null },
  })
  return { year: body.year, saved: Object.keys(data) }
}
