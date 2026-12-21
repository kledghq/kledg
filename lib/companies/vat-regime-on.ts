/**
 * The VAT regime of a company on a day, the one rule every module uses to
 * tell the franchise en base: the TaxRegimeHistory row of the whole company
 * covering the day, else the company field. The franchise is a regime
 * (vatRegime 'franchise'), never the isVatExempt flag, which marks an
 * exemption (organisme de formation, medical activity): an exempt company
 * still charges VAT on the operations that are not exempt and deducts on
 * them (CGI art. 261; CIBS art. L213-78 and following from 1 January 2027, exemptions are per
 * operation), a franchise company charges none and deducts none (CGI
 * art. 293 B, LEGIARTI000052488142, until 2026-12-31; CIBS art. L233-21 and
 * L221-4, 1°, from 2027-01-01).
 *
 * Scoped by the company; runs on the client it is given (a transaction
 * passes its `tx`).
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

type Db = Pick<Prisma.TransactionClient, 'company' | 'taxRegimeHistory'>

export const FRANCHISE_REGIME = 'franchise'

/** Whether a regime value is the franchise en base. */
export function isFranchiseRegime(regime: string | null | undefined): boolean {
  return regime === FRANCHISE_REGIME
}

export interface VatRegimeOnDay {
  /** normal, simplified, franchise, real, mini_real; null when unknown. */
  regime: string | null
  franchise: boolean
}

/**
 * The regime on `day` (yyyy-mm-dd). `fallback` is the company field when the
 * caller already read it (saves a query); otherwise it is read here.
 */
export async function vatRegimeOn(companyId: string, day: string, options: { db?: Db; fallback?: string | null } = {}): Promise<VatRegimeOnDay> {
  const db = options.db ?? prisma
  const at = new Date(`${day}T00:00:00.000Z`)
  const row = await db.taxRegimeHistory.findFirst({
    where: { companyId, regimeType: 'vat', establishmentId: null, startDate: { lte: at }, OR: [{ endDate: null }, { endDate: { gte: at } }] },
    orderBy: { startDate: 'desc' },
    select: { regime: true },
  })
  let regime: string | null
  if (row) regime = row.regime
  else if (options.fallback !== undefined) regime = options.fallback
  else regime = (await db.company.findUnique({ where: { id: companyId }, select: { vatRegime: true } }))?.vatRegime ?? null
  return { regime, franchise: isFranchiseRegime(regime) }
}
