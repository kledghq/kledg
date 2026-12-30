/**
 * The description of the accounting procedures of a company (C. com. art.
 * R123-172) and the retention schedule of its fiscal years, from what Kledg
 * holds: members and roles, journals and their validated entries, fiscal
 * years with their period closings and seals, the automatic closing
 * setting, the origin of the entries of the current year, bank
 * connections, invoice series and receipts kept (build-procedures.ts).
 *
 * Every query is scoped by the company the route resolved; nothing secret
 * is read (bank connections: provider and number of accounts only; members:
 * name and role). Read with reports:export, like the other generated
 * documents.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { parseDeadlineSettings } from '@/lib/deadlines/settings'
import { calendarDayOf } from '@/lib/utils/date'
import type { GeneratedDocument } from '@/lib/approval/documents/model'
import { buildProcedures, type ProceduresData } from './build-procedures'
import { proceduresDocument } from './law-missing'
import { retentionSchedule, type RetentionSchedule } from './retention'
import { getDeployedVersion } from '@/lib/updates/version'
import { invoiceStoragePlace } from '@/lib/tax-audit/storage-place'

const MAX_ROWS = 200
const day = (value: Date) => calendarDayOf(value) as string

export interface AccountingProceduresView {
  /** The document is due (C. com. R123-172): always for an accounting kept in Kledg. */
  required: boolean
  data: ProceduresData
  document: GeneratedDocument
  retention: RetentionSchedule
}

export async function getAccountingProcedures(companyId: string, now?: Date): Promise<AccountingProceduresView> {
  const today = todayParis(now)
  const company = await prisma.company.findFirst({ where: { id: companyId }, select: { name: true, siren: true, legalType: true, deadlineSettings: true } })
  if (!company) throw new NotFoundError('Société non trouvée')
  const [members, journals, fiscalYears, seals, connections, counters, receiptFiles, receiptDrivers, eInvoices] = await Promise.all([
    prisma.member.findMany({ where: { organization: { companyId } }, select: { role: true, user: { select: { name: true } } }, orderBy: { createdAt: 'asc' }, take: MAX_ROWS }),
    prisma.journal.findMany({ where: { companyId }, select: { id: true, code: true, label: true }, orderBy: { code: 'asc' }, take: MAX_ROWS }),
    prisma.fiscalYear.findMany({ where: { companyId }, select: { id: true, year: true, startDate: true, endDate: true, isClosed: true, periodLockedThrough: true }, orderBy: { startDate: 'asc' }, take: MAX_ROWS }),
    prisma.ledgerSeal.groupBy({ by: ['fiscalYearId'], where: { companyId }, _count: { _all: true } }),
    prisma.bankConnection.findMany({ where: { companyId }, select: { provider: true, _count: { select: { bankAccounts: true } } }, take: MAX_ROWS }),
    prisma.invoiceNumberCounter.findMany({ where: { companyId }, select: { series: true }, distinct: ['series'], take: MAX_ROWS }),
    prisma.receiptFile.count({ where: { companyId } }),
    prisma.receiptFile.groupBy({ by: ['storageDriver'], where: { companyId }, _count: { _all: true } }),
    prisma.invoice.count({ where: { companyId, source: 'E_INVOICE', documentFileId: { not: null } } }),
  ])
  const open = fiscalYears.filter((fy) => !fy.isClosed)
  const current = open[open.length - 1] ?? fiscalYears[fiscalYears.length - 1] ?? null
  const validated = { companyId, status: 'validated' }
  const ofCurrent = current ? { ...validated, fiscalYearId: current.id } : null
  const [byJournal, bank, invoices, expenseReports, all] = await Promise.all([
    prisma.accountingEntry.groupBy({ by: ['journalId'], where: validated, _count: { _all: true } }),
    ofCurrent ? prisma.accountingEntry.count({ where: { ...ofCurrent, sourceBankTransactionId: { not: null } } }) : 0,
    ofCurrent ? prisma.accountingEntry.count({ where: { ...ofCurrent, OR: [{ invoice: { isNot: null } }, { invoiceVatDue: { isNot: null } }, { invoiceWriteOff: { isNot: null } }] } }) : 0,
    ofCurrent ? prisma.accountingEntry.count({ where: { ...ofCurrent, expenseReport: { isNot: null } } }) : 0,
    ofCurrent ? prisma.accountingEntry.count({ where: ofCurrent }) : 0,
  ])
  const [sealed, unsealed] = await Promise.all([
    prisma.invoice.count({ where: { companyId, entryId: { not: null }, contentSha256: { not: null } } }),
    prisma.invoice.count({ where: { companyId, entryId: { not: null }, contentSha256: null } }),
  ])
  const deployed = getDeployedVersion()
  const perJournal = new Map(byJournal.map((r) => [r.journalId, r._count._all]))
  const sealsOf = new Map(seals.map((s) => [s.fiscalYearId, s._count._all]))
  const settings = parseDeadlineSettings(company.deadlineSettings)
  const years = fiscalYears.map((fy) => ({ id: fy.id, year: fy.year, startDate: day(fy.startDate), endDate: day(fy.endDate) }))
  const retention = retentionSchedule(years, today)

  const data: ProceduresData = {
    generatedOn: today,
    company: { name: company.name, siren: company.siren ?? '', legalType: company.legalType },
    members: members.map((m) => ({ name: m.user.name, roles: m.role.split(',').map((r) => r.trim()).filter(Boolean) })),
    journals: journals.map((j) => ({ code: j.code, label: j.label, validatedEntries: perJournal.get(j.id) ?? 0 })),
    fiscalYears: fiscalYears.map((fy) => ({
      id: fy.id,
      year: fy.year,
      startDate: day(fy.startDate),
      endDate: day(fy.endDate),
      isClosed: fy.isClosed,
      lockedThrough: fy.periodLockedThrough ? day(fy.periodLockedThrough) : null,
      seals: sealsOf.get(fy.id) ?? 0,
    })),
    autoLock: { mode: settings.periodAutoLock, delayDays: settings.periodAutoLockDelayDays },
    origins: { bank, invoices, expenseReports, other: Math.max(0, all - bank - invoices - expenseReports) },
    bankConnections: connections.map((c) => ({ provider: c.provider, accounts: c._count.bankAccounts })),
    invoiceSeries: counters.map((c) => c.series),
    receipts: { files: receiptFiles, electronicInvoices: eInvoices, drivers: receiptDrivers.map((d) => d.storageDriver) },
    retention,
    software: { version: deployed.version, commit: deployed.commit },
    storagePlace: invoiceStoragePlace(today).message,
    invoiceSeals: { sealed, unsealed },
  }
  return { required: proceduresDocument({ asOf: today, computerised: true }).required, data, document: buildProcedures(data), retention }
}
