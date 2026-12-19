/**
 * The IFER of a company (lib/local-taxes/ifer.ts): reads the installations
 * held on 1 January of a year and the CFE avis of that year from local_taxes,
 * records the installations (PUT /api/companies/[id]/local-taxes/ifer, MCP
 * save_ifer_installations), and dates the 1447-M of each year for the
 * deadline calendar. Every query is scoped by the company the caller
 * resolved.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { writeAuditLog } from '@/lib/audit'
import { parseCents } from '@/lib/utils/money'
import { iferDeadlines, iferInstallationsOf, iferYear, type IferBody, type IferDeadline, type IferInstallationRecord, type IferYear } from './ifer'

export interface IferView extends IferYear {
  today: string
  /** The installations recorded for the year before, to start from them. */
  previousYear: { year: number; installations: IferInstallationRecord[] } | null
}

const MAX_YEARS = 30

const cents = (d: Prisma.Decimal | null): number | null => (d === null ? null : parseCents(d.toString()))

/** GET /api/companies/[id]/local-taxes/ifer?year=: the IFER of a calendar year (the current one by default). */
export async function loadIfer(companyId: string, options: { year?: number; now?: Date } = {}): Promise<IferView> {
  const today = todayParis(options.now)
  const year = options.year ?? Number(today.slice(0, 4))
  const rows = await prisma.localTaxYear.findMany({
    where: { companyId, year: { in: [year, year - 1] } },
    select: { year: true, cfeTotal: true, iferInstallations: true },
  })
  const current = rows.find((r) => r.year === year)
  const previous = rows.find((r) => r.year === year - 1)
  const previousInstallations = iferInstallationsOf(previous?.iferInstallations)
  const view = iferYear({ year, installations: iferInstallationsOf(current?.iferInstallations), cfeAvisCents: current ? cents(current.cfeTotal) : null })
  return { ...view, today, previousYear: previousInstallations.length > 0 ? { year: year - 1, installations: previousInstallations } : null }
}

/**
 * PUT /api/companies/[id]/local-taxes/ifer: the installations held on
 * 1 January of the year replace those stored. Writes an audit row
 * (SAVE_IFER_INSTALLATIONS).
 */
export async function saveIferInstallations(companyId: string, body: IferBody, options: { userId?: string; now?: Date } = {}): Promise<IferView> {
  if (new Set(body.installations.map((i) => i.id)).size !== body.installations.length) throw new ValidationError('Deux installations ont le même identifiant.')
  const installations = body.installations as unknown as Prisma.InputJsonValue
  await prisma.localTaxYear.upsert({
    where: { companyId_year: { companyId, year: body.year } },
    create: { companyId, year: body.year, iferInstallations: installations, createdById: options.userId ?? null },
    update: { iferInstallations: installations },
    select: { id: true },
  })
  await writeAuditLog('info', `IFER installations of ${body.year} saved`, { action: 'SAVE_IFER_INSTALLATIONS', companyId, metadata: { year: body.year, installations: body.installations.length } })
  return loadIfer(companyId, { year: body.year, now: options.now })
}

/** The 1447-M of the IFER of the years recorded (lib/deadlines, rule ifer-1447m). */
export async function loadIferDeadlines(companyId: string): Promise<IferDeadline[]> {
  const rows = await prisma.localTaxYear.findMany({ where: { companyId }, orderBy: { year: 'desc' }, take: MAX_YEARS, select: { year: true, iferInstallations: true } })
  return iferDeadlines(rows.map((r) => ({ year: r.year, installations: iferInstallationsOf(r.iferInstallations) })).filter((r) => r.installations.length > 0))
}
