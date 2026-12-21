/**
 * Tax regimes of a company over time (VAT and corporate tax): which regime
 * applies on a given day, and the history the settings page edits.
 *
 * Dates are calendar days stored at midnight UTC. Adding a regime closes the
 * open regime of the same type the day before the new one starts. Every
 * write is scoped by the company: a regime or an establishment of another
 * company is a 404.
 */

import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { addUtcDays, isoDateToUtc } from '@/lib/utils/date'
import { calendarDay, optionalCalendarDay } from '@/lib/api/zod-fields'
import { calendarDayOf } from '@/lib/utils/date'
import { microRegimeRefusal } from './profit-taxation'
import { MAIN_ACTIVITIES, MicroTurnoverSchema, isMainActivity, microTurnoverRefusal, type MainActivity, type MicroTurnoverInput } from './regime-turnover'

export type RegimeType = 'vat' | 'corporateTax'
export type VATRegime = 'normal' | 'simplified' | 'franchise' | 'real' | 'mini_real'
export type CorporateTaxRegime = 'normal' | 'simplified' | 'micro'

interface TaxRegimeHistory {
  id: string
  companyId: string
  regimeType: RegimeType
  regime: string
  startDate: Date
  endDate: Date | null
  notes: string | null
  isVatExempt: boolean
  vatExemptReason: string | null
  establishmentId: string | null
  /** corporateTax: main activity that sets the turnover ceilings (regime-turnover.ts); null when not answered. */
  mainActivity: MainActivity | null
  /** corporateTax, micro: the turnover by category typed when the regime was chosen. */
  microTurnover: MicroTurnoverInput | null
}

/**
 * Obtient le régime actif pour un type donné à une date donnée
 */
export async function getActiveRegime(
  companyId: string,
  regimeType: RegimeType,
  date: Date
): Promise<string | null> {
  const history = await prisma.taxRegimeHistory.findFirst({
    where: {
      companyId,
      regimeType,
      startDate: {
        lte: date,
      },
      OR: [
        { endDate: null },
        { endDate: { gte: date } },
      ],
    },
    orderBy: {
      startDate: 'desc',
    },
  })

  return history?.regime || null
}

/**
 * Obtient le régime de TVA actif à une date donnée
 */
export async function getVATRegime(
  companyId: string,
  date: Date
): Promise<VATRegime | null> {
  const regime = await getActiveRegime(companyId, 'vat', date)
  return regime as VATRegime | null
}

/**
 * Obtient le régime d'IS actif à une date donnée
 */
export async function getCorporateTaxRegime(
  companyId: string,
  date: Date
): Promise<CorporateTaxRegime | null> {
  const regime = await getActiveRegime(companyId, 'corporateTax', date)
  return regime as CorporateTaxRegime | null
}


const REGIME_NOT_FOUND_MESSAGE = 'Régime fiscal non trouvé'
const ESTABLISHMENT_NOT_FOUND_MESSAGE = "Établissement non trouvé ou n'appartient pas à cette société"
const EXEMPTION_TYPE_MESSAGE = "L'exonération de TVA ne peut être appliquée qu'aux régimes de TVA"
const EXEMPTION_REASON_MESSAGE = "La raison de l'exonération de TVA est requise lorsque isVatExempt est true"

const REGIME_TYPES = ['vat', 'corporateTax'] as const

/** Query of GET /api/companies/[id]/tax-regimes. */
export const TaxRegimeQuerySchema = z.object({
  regimeType: z.enum(REGIME_TYPES, { error: 'regimeType doit être "vat" ou "corporateTax"' }).optional(),
})

const regimeFields = {
  notes: z.string().max(2000).nullable().optional(),
  isVatExempt: z.boolean().optional(),
  vatExemptReason: z.string().max(500).nullable().optional(),
  establishmentId: z.string().nullable().optional(),
  /** corporateTax: "sales_lodging" (sales of goods, food and drink, lodging) or "other" (CGI art. 302 septies A bis, III, b). */
  mainActivity: z.enum(MAIN_ACTIVITIES, { error: 'mainActivity doit être "sales_lodging" ou "other"' }).nullable().optional(),
  /** corporateTax, micro: turnover by category of the two calendar years before, in cents; checked against CGI art. 50-0, 1. */
  microTurnover: MicroTurnoverSchema.nullable().optional(),
}

/** Body of POST /api/companies/[id]/tax-regimes. */
export const AddTaxRegimeSchema = z.object({
  regimeType: z.enum(REGIME_TYPES, { error: 'regimeType doit être "vat" ou "corporateTax"' }),
  regime: z.string({ error: 'regime est requis' }).trim().min(1, 'regime est requis').max(50),
  startDate: calendarDay('startDate doit être une date valide'),
  ...regimeFields,
})

/** Body of PATCH /api/companies/[id]/tax-regimes (the regime id is in the body). */
export const UpdateTaxRegimeSchema = z.object({
  id: z.string({ error: 'id est requis' }).min(1, 'id est requis'),
  regime: z.string().trim().min(1).max(50).optional(),
  startDate: calendarDay('startDate doit être une date valide').optional(),
  endDate: optionalCalendarDay('endDate doit être une date valide'),
  ...regimeFields,
})

/** Query of DELETE /api/companies/[id]/tax-regimes?id=. */
export const DeleteTaxRegimeQuerySchema = z.object({
  id: z.string({ error: 'id est requis' }).min(1, 'id est requis'),
})

export type AddTaxRegimeInput = z.infer<typeof AddTaxRegimeSchema>
export type UpdateTaxRegimeInput = Omit<z.infer<typeof UpdateTaxRegimeSchema>, 'id'>

function storedMicroTurnover(json: unknown): MicroTurnoverInput | null {
  const parsed = MicroTurnoverSchema.safeParse(json)
  return parsed.success ? parsed.data : null
}

function asHistory(row: Prisma.TaxRegimeHistoryGetPayload<object>): TaxRegimeHistory {
  return { ...row, regimeType: row.regimeType as RegimeType, mainActivity: isMainActivity(row.mainActivity) ? row.mainActivity : null, microTurnover: storedMicroTurnover(row.microTurnover) }
}

/**
 * The micro regime only within its turnover ceilings (CGI art. 50-0, 1,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373853):
 * refused when the turnover typed exceeds them the previous year and the
 * year before. Without the turnover nothing is checked: the books do not
 * split it by category.
 */
function assertMicroTurnoverAllowed(startDate: string, turnover: MicroTurnoverInput | null | undefined): void {
  if (!turnover) return
  const refusal = microTurnoverRefusal(startDate, turnover)
  if (refusal) throw new ValidationError(refusal)
}

/** An exemption is a VAT matter and needs its reason. */
function assertExemption(regimeType: string, isVatExempt: boolean | undefined, reason: string | null | undefined): void {
  if (!isVatExempt) return
  if (regimeType !== 'vat') throw new ValidationError(EXEMPTION_TYPE_MESSAGE)
  if (!reason) throw new ValidationError(EXEMPTION_REASON_MESSAGE)
}

/**
 * The micro regime only for the companies that may use it (CGI art. 50-0,
 * 2, c and d; profit-taxation.ts, microRegimeRefusal): an EI, an EURL or
 * SELARL whose sole associé is a natural person. `legalType` overrides the
 * stored legal form (a company update changing both).
 */
export async function assertMicroRegimeAllowed(
  db: Pick<Prisma.TransactionClient, 'company' | 'shareholder'>,
  companyId: string,
  legalType?: string | null,
): Promise<void> {
  const [company, shareholders] = await Promise.all([
    legalType === undefined ? db.company.findFirst({ where: { id: companyId }, select: { legalType: true } }) : Promise.resolve({ legalType }),
    db.shareholder.findMany({ where: { companyId }, select: { type: true }, take: 3 }),
  ])
  const refusal = microRegimeRefusal({ legalType: company?.legalType ?? null, shareholders: shareholders.map((s) => ({ type: s.type === 'PHYSICAL' ? 'PHYSICAL' : 'LEGAL' })) })
  if (refusal) throw new ValidationError(refusal)
}

async function assertEstablishmentOfCompany(
  tx: Prisma.TransactionClient,
  companyId: string,
  establishmentId: string | null | undefined,
): Promise<void> {
  if (!establishmentId) return
  const establishment = await tx.establishment.findFirst({ where: { id: establishmentId, companyId }, select: { id: true } })
  if (!establishment) throw new NotFoundError(ESTABLISHMENT_NOT_FOUND_MESSAGE)
}

/**
 * Adds a regime to the company's history and closes the open regime of the
 * same type on the day before the new one starts.
 */
export async function addTaxRegime(companyId: string, input: AddTaxRegimeInput): Promise<TaxRegimeHistory> {
  assertExemption(input.regimeType, input.isVatExempt, input.vatExemptReason)
  const startDate = isoDateToUtc(input.startDate)
  return prisma.$transaction(async (tx) => {
    await assertEstablishmentOfCompany(tx, companyId, input.establishmentId)
    if (input.regimeType === 'corporateTax' && input.regime === 'micro') {
      await assertMicroRegimeAllowed(tx, companyId)
      assertMicroTurnoverAllowed(input.startDate, input.microTurnover)
    }
    await tx.taxRegimeHistory.updateMany({
      where: { companyId, regimeType: input.regimeType, endDate: null },
      data: { endDate: addUtcDays(startDate, -1) },
    })
    const created = await tx.taxRegimeHistory.create({
      data: {
        companyId,
        regimeType: input.regimeType,
        regime: input.regime,
        startDate,
        notes: input.notes || null,
        isVatExempt: input.isVatExempt || false,
        vatExemptReason: input.vatExemptReason || null,
        establishmentId: input.establishmentId || null,
        mainActivity: input.regimeType === 'corporateTax' ? (input.mainActivity ?? null) : null,
        ...(input.regimeType === 'corporateTax' && input.regime === 'micro' && input.microTurnover ? { microTurnover: input.microTurnover } : {}),
      },
    })
    return asHistory(created)
  })
}

/**
 * Obtient tout l'historique des régimes pour une société
 */
export async function getTaxRegimeHistory(
  companyId: string,
  regimeType?: RegimeType
): Promise<TaxRegimeHistory[]> {
  const results = await prisma.taxRegimeHistory.findMany({
    where: {
      companyId,
      ...(regimeType && { regimeType }),
    },
    include: {
      establishment: {
        select: {
          id: true,
          siret: true,
          name: true,
        },
      },
    },
    orderBy: {
      startDate: 'desc',
    },
  })
  return results.map((r) => ({
    id: r.id,
    companyId: r.companyId,
    regimeType: r.regimeType as RegimeType,
    regime: r.regime,
    startDate: r.startDate,
    endDate: r.endDate,
    notes: r.notes,
    isVatExempt: r.isVatExempt,
    vatExemptReason: r.vatExemptReason,
    establishmentId: r.establishmentId,
    mainActivity: isMainActivity(r.mainActivity) ? r.mainActivity : null,
    microTurnover: storedMicroTurnover(r.microTurnover),
  }))
}

/** Updates a regime of the company (fields left undefined keep their value). */
export async function updateTaxRegime(companyId: string, id: string, input: UpdateTaxRegimeInput): Promise<TaxRegimeHistory> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.taxRegimeHistory.findFirst({ where: { id, companyId }, select: { id: true, regimeType: true, regime: true, startDate: true, microTurnover: true } })
    if (!existing) throw new NotFoundError(REGIME_NOT_FOUND_MESSAGE)
    assertExemption(existing.regimeType, input.isVatExempt, input.vatExemptReason)
    await assertEstablishmentOfCompany(tx, companyId, input.establishmentId)
    if (existing.regimeType === 'corporateTax' && input.regime === 'micro') await assertMicroRegimeAllowed(tx, companyId)
    // The turnover typed now, or the one stored, against the ceilings of the year the regime starts
    const micro = existing.regimeType === 'corporateTax' && (input.regime ?? existing.regime) === 'micro'
    if (micro && (input.microTurnover !== undefined || input.startDate !== undefined)) {
      assertMicroTurnoverAllowed(input.startDate ?? (calendarDayOf(existing.startDate) as string), input.microTurnover === undefined ? storedMicroTurnover(existing.microTurnover) : input.microTurnover)
    }

    const data: Prisma.TaxRegimeHistoryUncheckedUpdateInput = {}
    if (input.regime !== undefined) data.regime = input.regime
    if (input.startDate !== undefined) data.startDate = isoDateToUtc(input.startDate)
    if (input.endDate !== undefined) data.endDate = input.endDate ? isoDateToUtc(input.endDate) : null
    if (input.notes !== undefined) data.notes = input.notes
    if (input.isVatExempt !== undefined) data.isVatExempt = input.isVatExempt
    if (input.vatExemptReason !== undefined) data.vatExemptReason = input.vatExemptReason
    if (input.establishmentId !== undefined) data.establishmentId = input.establishmentId
    if (existing.regimeType === 'corporateTax') {
      if (input.mainActivity !== undefined) data.mainActivity = input.mainActivity
      if (input.microTurnover !== undefined) data.microTurnover = micro && input.microTurnover ? input.microTurnover : Prisma.DbNull
      else if (!micro) data.microTurnover = Prisma.DbNull
    }

    return asHistory(await tx.taxRegimeHistory.update({ where: { id: existing.id }, data }))
  })
}

/** Deletes a regime of the company's history. */
export async function deleteTaxRegime(companyId: string, id: string): Promise<void> {
  const { count } = await prisma.taxRegimeHistory.deleteMany({ where: { id, companyId } })
  if (count === 0) throw new NotFoundError(REGIME_NOT_FOUND_MESSAGE)
}
