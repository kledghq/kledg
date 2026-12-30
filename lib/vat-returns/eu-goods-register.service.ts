/**
 * The register of goods moved with another member state without a sale
 * (eu-goods-register.ts): the movements the user records, by company, with
 * what @kledg/law says of each. GET, POST and DELETE of
 * /api/companies/[id]/vat-returns/eu-goods-register, and the MCP tools
 * get_eu_goods_register and manage_eu_goods_register.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { todayParis } from '@/lib/accounting/entry-date'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { calendarDay, optionalText } from '@/lib/api/zod-fields'
import { foreignVatCountriesOn } from '@/lib/invoices/foreign-vat'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { EU_REGISTER_SITUATIONS, euGoodsRegisterEntries, euGoodsRegisterFines, type EuGoodsRegisterEntry, type EuGoodsRegisterFines } from './eu-goods-register'

/** Movements read at most. */
const MAX_MOVEMENTS = 2000

export const EuGoodsMovementBodySchema = z
  .object({
    situation: z.enum(EU_REGISTER_SITUATIONS, { error: 'Situation inconnue' }),
    memberState: z
      .string({ error: 'État membre invalide' })
      .regex(/^[A-Z]{2}$/, { error: 'État membre invalide' }),
    movedOn: calendarDay('Date du mouvement invalide'),
    description: z.string({ error: 'Désignation requise' }).trim().min(1, 'Désignation requise').max(500, '500 caractères au maximum'),
    quantity: optionalText(100),
    /** Value excluding VAT, in cents; null: not known. */
    valueCents: z.number({ error: 'Valeur invalide' }).int().min(0).max(Number.MAX_SAFE_INTEGER).nullish(),
    counterparty: optionalText(200),
    closedOn: calendarDay('Date de fin invalide').nullish(),
  })
  // Another member state on the day the goods move (isVatMemberState for goods, Northern Ireland included); none before the first version of TUE art. 52 held
  .refine((body) => foreignVatCountriesOn(body.movedOn, 'GOODS').includes(body.memberState), { error: 'Choisissez un autre État de l’Union européenne que la France.', path: ['memberState'] })
export type EuGoodsMovementBody = z.infer<typeof EuGoodsMovementBodySchema>

export interface EuGoodsRegisterView {
  entries: EuGoodsRegisterEntry[]
  /** Fines on today's rules (CGI art. 1788 A); null when the law gives none. */
  fines: EuGoodsRegisterFines | null
}

export async function loadEuGoodsRegister(companyId: string): Promise<EuGoodsRegisterView> {
  const rows = await prisma.euGoodsMovement.findMany({ where: { companyId }, orderBy: [{ movedOn: 'desc' }, { createdAt: 'desc' }], take: MAX_MOVEMENTS })
  return {
    entries: euGoodsRegisterEntries(
      rows.map((r) => ({
        id: r.id,
        situation: r.situation as EuGoodsRegisterEntry['situation'],
        memberState: r.memberState,
        movedOn: calendarDayOf(r.movedOn) as string,
        description: r.description,
        quantity: r.quantity,
        valueCents: r.value === null ? null : parseCents(r.value.toString()),
        counterparty: r.counterparty,
        closedOn: calendarDayOf(r.closedOn),
      })),
    ),
    fines: euGoodsRegisterFines(todayParis()),
  }
}

/** Records a movement; the day it ends is not before the day it starts. */
export async function addEuGoodsMovement(companyId: string, body: EuGoodsMovementBody, options: { userId?: string } = {}): Promise<EuGoodsRegisterView> {
  if (body.closedOn && body.closedOn < body.movedOn) throw new ValidationError('La date de fin du mouvement est antérieure à son départ.')
  await prisma.euGoodsMovement.create({
    data: {
      companyId,
      situation: body.situation,
      memberState: body.memberState,
      movedOn: isoDateToUtc(body.movedOn),
      description: body.description,
      quantity: body.quantity ?? null,
      value: body.valueCents === undefined || body.valueCents === null ? null : centsToDecimal(body.valueCents),
      counterparty: body.counterparty ?? null,
      closedOn: body.closedOn ? isoDateToUtc(body.closedOn) : null,
      createdById: options.userId ?? null,
    },
  })
  return loadEuGoodsRegister(companyId)
}

/** Deletes a movement of the company. */
export async function deleteEuGoodsMovement(companyId: string, movementId: string): Promise<EuGoodsRegisterView> {
  const { count } = await prisma.euGoodsMovement.deleteMany({ where: { id: movementId, companyId } })
  if (count === 0) throw new NotFoundError('Mouvement introuvable')
  return loadEuGoodsRegister(companyId)
}

/** Whether the company recorded movements in the period (the eu-registers check). */
export async function countEuGoodsMovements(companyId: string, start: string, end: string): Promise<number> {
  return prisma.euGoodsMovement.count({ where: { companyId, movedOn: { gte: isoDateToUtc(start), lte: isoDateToUtc(end) } } })
}
