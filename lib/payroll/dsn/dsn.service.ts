/**
 * DSN mensuelle (docs/paie.md): export of a month computed in Kledg, import
 * of the DSN of a past month. Both files are kept in dsn_files.
 *
 * The import brings the employees (matched by NIR, else by name and birth
 * date), their contracts (matched by number, else by start date) and the
 * payslips of the month as declared, in a closed period of source dsn. The
 * year-to-date amounts carry into the months Kledg computes next
 * (yearToDateAfterDeclaredMonth). Months are imported in order: a month
 * already in Kledg, or followed by one, is refused.
 */

import * as Travail_l6241_1_1 from '@kledg/law/Travail_l6241_1_1'
import * as Travail_l6241_2 from '@kledg/law/Travail_l6241_2'
import { cents, date, money, textInForce } from '@kledg/law/valeurs'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import type { GeneratedFile } from '@/lib/api/download'
import { calendarDayOf, formatIsoDateFr, isoDateToUtc, lastDayOfMonth, parisIsoDay } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { EMPTY_YEAR_TO_DATE, yearToDateAfterDeclaredMonth, type PayItem, type PayslipLine, type YearToDate } from '../compute-payslip'
import { loadEmployerIdentity } from '../employer-identity'
import { contractKindOf } from '../officer'
import { parseDetail, payslipsOfMonth, previousMonth, type PayslipDetail } from '../pay-period.service'
import { ExportDsnQuerySchema, ImportDsnBodySchema, type ImportDsnBody } from '../schemas'
import { readDsn, type ReadContract, type ReadIndividual, type ReadPayment } from './read-dsn'
import { writeDsn, type DsnContract, type DsnDeclarationId, type DsnEmployee, type DsnEmployer } from './write-dsn'
import { DECLARATION_TYPE } from './codes'
import { monthlyReplaceableUntil } from './deadline'
import { employerThresholds } from '../headcount'

export interface DsnExport {
  file: GeneratedFile
  warnings: string[]
}

export interface DsnImportResult {
  month: string
  employeesCreated: number
  contractsCreated: number
  payslips: number
  warnings: string[]
}

export const DSN_CONTENT_TYPE = 'text/plain; charset=ISO-8859-1'
const MAX_INDIVIDUALS = 500

/** The file in ISO-8859-1, the encoding of the norm; characters outside it become spaces. */
export function latin1Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    bytes[i] = code <= 0xff ? code : 0x20
  }
  return bytes
}

/**
 * Solde of the taxe d'apprentissage of the previous year, declared with the DSN of April (C. trav. art. L6241-2, II):
 * the tax of L6241-1-1 on the pay of that year's payslips, computed or imported, with the headcount of its last month.
 * Null outside April, without pay that year, or where the law does not split the tax.
 */
export async function apprenticeshipBalanceOf(companyId: string, month: string): Promise<{ year: number; baseCents: number; amountCents: number } | null> {
  if (!month.endsWith('-04')) return null
  const year = Number(month.slice(0, 4)) - 1
  const months = { gte: isoDateToUtc(`${year}-01-01`), lte: isoDateToUtc(`${year}-12-01`) }
  const [pay, last] = await Promise.all([
    prisma.payslip.aggregate({ where: { companyId, payrollPeriod: { month: months } }, _sum: { gross: true } }),
    prisma.payrollPeriod.findFirst({ where: { companyId, month: months }, orderBy: { month: 'desc' }, select: { headcount: true } }),
  ])
  const payCents = parseCents(pay._sum.gross) ?? 0
  if (!last || payCents <= 0) return null
  // The taxe d'apprentissage of the year outside Alsace-Moselle (C. trav. art. L6241-1-1), apprentices' pay left out
  // under the threshold of the article on the headcount of the year, and its solde (L6241-2, II)
  const asOf = `${year}-12-31`
  const elevenOrMore = employerThresholds(asOf, last.headcount)?.thresholds.find((t) => t.measure === 'apprenticeship_tax_apprentices')?.applies
  if (!textInForce(Travail_l6241_1_1, asOf) || elevenOrMore === undefined) throw new ConflictError(`Kledg ne connaît pas la taxe d’apprentissage de ${year} : son solde ne peut pas être déclaré.`)
  const tax = Travail_l6241_1_1.taxe({ dateAppreciationIn: date(asOf), revenuActiviteIn: money(payCents, 'payCents'), remunerationsApprentisIn: money(0), moinsDeOnzeSalariesIn: !elevenOrMore, mutuelleIn: false, alsaceMoselleIn: false })
  if (!textInForce(Travail_l6241_2, asOf)) return null
  const parts = Travail_l6241_2.parts({ dateAppreciationIn: date(asOf), assietteIn: tax.assiette, taxeIn: tax.montant })
  return { year, baseCents: cents(tax.assietteDeclaree), amountCents: cents(parts.soldeDeclare) }
}

/** The employer of the DSN: identity, settings, and the accident rate of the month. */
export async function employerOf(companyId: string, accidentRateBp: number | null): Promise<DsnEmployer> {
  const [identity, settings] = await Promise.all([
    loadEmployerIdentity(companyId),
    prisma.payrollSettings.findUnique({
      where: { companyId },
      select: { paymentIban: true, accidentRiskCode: true, establishmentInseeCode: true, deathCoverContractRef: true, deathCoverInsurerCode: true, deathCoverDelegateCode: true },
    }),
  ])
  return {
    siren: identity.siren,
    name: identity.name,
    activityCode: identity.activityCode,
    headOffice: identity.headOffice,
    establishment: identity.establishment,
    contact: { name: identity.contactName, email: identity.contactEmail, phone: identity.contactPhone },
    urssafId: identity.urssafId,
    pensionId: identity.pensionId,
    paymentIban: settings?.paymentIban ?? null,
    accidentRiskCode: settings?.accidentRiskCode ?? null,
    accidentRateBp,
    inseeCode: settings?.establishmentInseeCode ?? null,
    deathCover: settings ? { contractRef: settings.deathCoverContractRef, insurerCode: settings.deathCoverInsurerCode, delegateCode: settings.deathCoverDelegateCode } : null,
  }
}

export const CONTRACT_SELECT = {
  id: true,
  kind: true,
  executive: true,
  officerDeathCover: true,
  startDate: true,
  endDate: true,
  workingTimeShare: true,
  contractNumber: true,
  conventionalStatus: true,
  pcsEse: true,
  idcc: true,
  endReason: true,
  fixedTermReason: true,
  withholdingRateId: true,
  noticeType: true,
  noticeStartDate: true,
  noticeEndDate: true,
  endNotifiedOn: true,
  lastPaidDay: true,
  employee: { select: { firstName: true, lastName: true, usageName: true, jobTitle: true, employeeNumber: true, nir: true, birthDate: true, birthPlace: true, birthDepartment: true, birthCountry: true, addressLine: true, postalCode: true, city: true } },
} as const
type ContractRow = Prisma.EmploymentContractGetPayload<{ select: typeof CONTRACT_SELECT }>

export const employeeOf = (c: ContractRow): DsnEmployee => ({ ...c.employee, birthDate: calendarDayOf(c.employee.birthDate) })
const contractOf = (c: ContractRow): DsnContract => ({
  id: c.id,
  kind: contractKindOf(c.kind),
  executive: c.executive,
  startDate: calendarDayOf(c.startDate) as string,
  endDate: calendarDayOf(c.endDate),
  workingTimeShare: Number(c.workingTimeShare),
  contractNumber: c.contractNumber,
  conventionalStatus: c.conventionalStatus,
  pcsEse: c.pcsEse,
  idcc: c.idcc,
  endReason: c.endReason,
  fixedTermReason: c.fixedTermReason,
  withholdingRateId: c.withholdingRateId,
})

/** The DSN mensuelle of a month computed in Kledg, before its order number and date; `contractId` keeps one contract (the end of a contract). */
export async function monthlyInputOf(companyId: string, month: string, contractId?: string) {
  const view = await payslipsOfMonth(companyId, month)
  if (view.source === 'dsn') throw new ConflictError(`La paie de ${month} vient d’une DSN importée : elle a déjà été déclarée.`)
  const firstDay = isoDateToUtc(`${month}-01`)
  const payslips = contractId ? view.payslips.filter((p) => p.contractId === contractId) : view.payslips
  const [period, contracts, apprenticeshipBalance] = await Promise.all([
    prisma.payrollPeriod.findUniqueOrThrow({ where: { companyId_month: { companyId, month: firstDay } }, select: { accidentRateBp: true, paymentDate: true, headcount: true } }),
    prisma.employmentContract.findMany({ where: { companyId, id: { in: payslips.map((p) => p.contractId) } }, select: CONTRACT_SELECT }),
    contractId ? Promise.resolve(null) : apprenticeshipBalanceOf(companyId, month),
  ])
  const byId = new Map(contracts.map((c) => [c.id, c]))
  const employer = await employerOf(companyId, period.accidentRateBp)
  const input = {
    month,
    paymentDate: calendarDayOf(period.paymentDate),
    apprenticeshipBalance,
    payslips: payslips.map((payslip) => {
      const c = byId.get(payslip.contractId)
      if (!c) throw new ConflictError('Contrat d’un bulletin introuvable : recalculez la paie du mois.')
      return { employee: employeeOf(c), contract: contractOf(c), payslip }
    }),
  }
  return { input, employer, period, contracts }
}

/** Order number of the next declaration (S20.G00.05.004): one more than every export of the company, unique whatever the month (CT, rubric 004). */
export async function nextOrderNumber(companyId: string) {
  return (await prisma.dsnFile.count({ where: { companyId, direction: 'export' } })) + 1
}

/** The identifier of a stored export (S20.G00.05.007 and .004), from its columns or, for an older file, its content. */
export function declarationOf(file: { orderNumber: number | null; createdOn: Date | null; content: string }): DsnDeclarationId {
  if (file.orderNumber !== null && file.createdOn) return { orderNumber: file.orderNumber, createdOn: calendarDayOf(file.createdOn) as string }
  const rubric = (id: string) => /^S20\.G00\.05\.\d{3},'(.*)'$/m.exec(file.content.split(/\r?\n/).find((l) => l.startsWith(`${id},`)) ?? '')?.[1] ?? ''
  const day = rubric('S20.G00.05.007')
  return { orderNumber: Number(rubric('S20.G00.05.004')), createdOn: `${day.slice(4, 8)}-${day.slice(2, 4)}-${day.slice(0, 2)}` }
}

/** Real exports only: a test file is not a declaration (S10.G00.00.005 01). */
export const REAL = { direction: 'export', test: false, NOT: { content: { contains: "S10.G00.00.005,'01'" } } } as const

export async function exportDsn(companyId: string, query: { month: string; test?: boolean | string }, options: { now?: Date } = {}): Promise<DsnExport> {
  const { month, test } = ExportDsnQuerySchema.parse({ month: query.month, test: String(query.test ?? 'false') })
  const firstDay = isoDateToUtc(`${month}-01`)
  const { input, employer, period } = await monthlyInputOf(companyId, month)
  const today = parisIsoDay(options.now ?? new Date())

  // A month already declared: the new file replaces the last one sent (annule et remplace intégral), until the day before its due date.
  const sent = await prisma.dsnFile.findFirst({ where: { companyId, month: firstDay, kind: 'monthly', ...REAL }, orderBy: { createdAt: 'desc' }, select: { id: true, orderNumber: true, createdOn: true, content: true } })
  if (sent && !test) {
    const until = monthlyReplaceableUntil(month, period.headcount, calendarDayOf(period.paymentDate))
    if (until && today > until) throw new ConflictError(`La DSN de ${month} a déjà été déposée et ne se remplace plus après le ${formatIsoDateFr(until)} (veille de son échéance) : la correction se fait dans la paie d’un mois suivant.`)
  }
  const replaces = sent ? declarationOf(sent) : null
  const orderNumber = await nextOrderNumber(companyId)
  const output = writeDsn({ ...input, test, orderNumber, createdOn: today, replaces, employer })
  const warnings = replaces
    ? [`Annule et remplace intégral de la DSN n° ${replaces.orderNumber} du ${formatIsoDateFr(replaces.createdOn)} : vérifiez qu’elle a bien reçu son certificat de conformité, sinon déposez une DSN normale.`, ...output.warnings]
    : output.warnings

  await prisma.dsnFile.create({
    data: { companyId, month: firstDay, direction: 'export', kind: 'monthly', declarationType: replaces ? DECLARATION_TYPE.replace : DECLARATION_TYPE.normal, orderNumber, createdOn: isoDateToUtc(today), test, replacesId: sent?.id ?? null, fileName: replaces ? output.fileName.replace(/\.dsn$/, `_remplace_${replaces.orderNumber}.dsn`) : output.fileName, content: output.content },
    select: { id: true },
  })
  // A test file is not the declaration of the month: only a real one lets the month close.
  if (!test) await prisma.payrollPeriod.update({ where: { companyId_month: { companyId, month: firstDay } }, data: { dsnExportedAt: new Date() }, select: { id: true } })
  await writeAuditLog('info', `DSN ${month} exported`, { action: 'EXPORT_DSN', companyId, metadata: { month, test, payslips: input.payslips.length, replaces: replaces?.orderNumber ?? null } })
  return { file: { content: latin1Bytes(output.content), fileName: replaces ? output.fileName.replace(/\.dsn$/, `_remplace_${replaces.orderNumber}.dsn`) : output.fileName, contentType: DSN_CONTENT_TYPE }, warnings }
}

/** The payment of a contract: the one naming its number, else the only or the last one. */
function paymentOf(individual: ReadIndividual, contract: ReadContract): ReadPayment | null {
  const named = individual.payments.find((p) => p.contractNumber !== null && p.contractNumber === contract.number)
  if (named) return named
  if (individual.contracts.length === 1) return individual.payments.reduce<ReadPayment | null>((sum, p) => (sum ? merge(sum, p) : p), null)
  return individual.contracts[individual.contracts.length - 1] === contract ? (individual.payments.find((p) => p.contractNumber === null) ?? null) : null
}

/** Two payments of one contract in the month (a regularisation, say) add up. */
function merge(a: ReadPayment, b: ReadPayment): ReadPayment {
  const out = { ...a, contributions: [...a.contributions, ...b.contributions] }
  for (const key of Object.keys(a) as Array<keyof ReadPayment>) {
    if (typeof a[key] === 'number' && typeof b[key] === 'number' && key !== 'withholdingRateBp' && key !== 'transmittedRateBp') (out[key] as number) = (a[key] as number) + (b[key] as number)
  }
  return out
}

const CONTRIBUTION_LABELS: Record<string, string> = {
  '018': 'Réduction générale des cotisations patronales',
  '040': 'Assurance chômage',
  '045': 'Accidents du travail',
  '048': 'AGS',
  '049': 'FNAL',
  '068': 'Contribution solidarité autonomie',
  '071': 'Forfait social',
  '072': 'CSG',
  '074': 'Allocations familiales',
  '075': 'Maladie',
  '076': 'Vieillesse',
  '079': 'CRDS',
  '081': 'Versement mobilité',
  '100': 'Contribution au dialogue social',
  '102': 'Allocations familiales, complément',
  '106': 'Réduction générale imputée sur la retraite complémentaire',
  '114': 'Réduction salariale sur les heures supplémentaires',
  '021': 'Déduction patronale sur les heures supplémentaires',
  '128': 'Contribution à la formation professionnelle',
  '129': 'Contribution CPF des CDD',
  '130': 'Taxe d’apprentissage',
  '131': 'Retraite complémentaire AGIRC-ARRCO',
  '132': 'APEC',
  '907': 'Maladie, complément',
}

/** The stored payslip of a declared month: amounts as declared, contributions without their split between employee and employer. */
function declaredPayslip(payment: ReadPayment, contract: ReadContract, month: string, ytd: YearToDate) {
  const items: PayItem[] = []
  const item = (key: PayItem['key'], label: string, amountCents: number) => amountCents && items.push({ key, label, quantity: null, unit: null, rateCents: null, amountCents, version: '', sources: [] })
  item('salaire-base', 'Salaire de base', payment.basePayCents)
  item('heures-supplementaires', 'Heures supplémentaires et complémentaires', payment.overtimePayCents)
  item('prime', 'Primes', payment.bonusCents)
  item('indemnite-fin-cdd', 'Indemnité de fin de contrat', payment.endIndemnityCents)
  item('avantage-nature', 'Avantages en nature', payment.benefitsInKindCents)
  const other = payment.grossCents - items.reduce((s, i) => s + i.amountCents, 0)
  item('autres-elements', 'Autres éléments de rémunération', other)

  const lines: PayslipLine[] = payment.contributions
    .filter((c) => c.collector !== 'autre' || c.amountCents !== 0)
    .map((c) => ({
      key: `dsn-${c.code}`,
      label: CONTRIBUTION_LABELS[c.code] ?? `Cotisation de code ${c.code}`,
      baseCents: c.baseCents,
      employeeRateBp: null,
      employerRateBp: c.rateBp,
      employeeCents: 0,
      employerCents: c.amountCents,
      collector: c.collector === 'retraite' ? 'retraite' : c.collector === 'urssaf' ? 'urssaf' : 'prevoyance',
      chargeAccount: c.collector === 'retraite' ? '6453' : '6451',
      nonDeductible: false,
      version: '',
      sources: [],
    }))

  // The net pay is after the prélèvement and the benefits in kind; the contributions of the employee are what remains.
  const employeeContributionsCents = Math.max(payment.grossCents - payment.netPayCents - payment.withholdingCents - payment.benefitsInKindCents, 0)
  const totalContributionsCents = lines.reduce((s, l) => s + l.employerCents, 0)
  const employerContributionsCents = totalContributionsCents - employeeContributionsCents
  const year = Number(month.slice(0, 4))
  const daysInMonth = lastDayOfMonth(year, Number(month.slice(5, 7)))
  const yearToDate = yearToDateAfterDeclaredMonth(ytd, {
    month,
    contract: { kind: contract.kind, startDate: contract.startDate, endDate: contract.endDate, workingTimeShare: contract.workingTimeShare },
    grossCents: payment.grossCents,
    basePayCents: payment.basePayCents,
    restoredPayCents: payment.restoredPayCents,
    cappedBaseCents: payment.cappedBaseCents,
    reductionCents: payment.reductionCents,
    overtimeHours: payment.overtimeHours,
    overtimeExemptCents: payment.overtimeExemptCents,
    taxableCents: payment.taxableCents,
    withholdingCents: payment.withholdingCents,
    netPayCents: payment.netPayCents,
  })
  const detail: PayslipDetail = {
    source: 'dsn',
    items,
    exemptItems: [],
    lines,
    notes: ['Bulletin repris de la DSN déposée : cotisations par code DSN, parts salariale et patronale non distinguées.'],
    yearToDate,
    daysEmployed: null,
    daysInMonth,
    contractHours: null,
    workedHours: null,
    overtimeHours: payment.overtimeHours,
    hourlySmicCents: null,
    ceilingCents: yearToDate.ceilingsCents - ytd.ceilingsCents,
    withholdingRateBp: payment.withholdingRateBp,
    withholdingKind: 'pas',
    netBeforeTaxCents: payment.grossCents - employeeContributionsCents,
    socialNetCents: payment.socialNetCents,
    leaveDaysTaken: 0,
    overtimeExemptCents: payment.overtimeExemptCents,
    agreement: null,
  }
  return {
    gross: payment.grossCents,
    employeeContributions: employeeContributionsCents,
    employerContributions: employerContributionsCents,
    taxable: payment.taxableCents,
    withholding: payment.withholdingCents,
    benefitsInKind: payment.benefitsInKindCents,
    netPay: payment.netPayCents,
    employerCost: payment.grossCents + employerContributionsCents,
    detail,
  }
}

/** The monthly gross of a contract created from a DSN: the salary restored to a whole month. */
function monthlyGrossOf(payment: ReadPayment | null, contract: ReadContract, month: string): number {
  if (!payment) return 0
  const monthStart = `${month}-01`
  const daysInMonth = lastDayOfMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)))
  const monthEnd = `${month}-${String(daysInMonth).padStart(2, '0')}`
  const from = contract.startDate > monthStart ? contract.startDate : monthStart
  const to = contract.endDate && contract.endDate < monthEnd ? contract.endDate : monthEnd
  const days = from > to ? daysInMonth : Number(to.slice(8, 10)) - Number(from.slice(8, 10)) + 1
  return Math.round(((payment.restoredPayCents || payment.basePayCents) * daysInMonth) / days)
}

export async function importDsn(companyId: string, input: ImportDsnBody): Promise<DsnImportResult> {
  const { fileName, content } = ImportDsnBodySchema.parse(input)
  const dsn = readDsn(content)
  const { month } = dsn
  const warnings = [...dsn.warnings]
  if (dsn.individuals.length > MAX_INDIVIDUALS) throw new ValidationError(`Plus de ${MAX_INDIVIDUALS} salariés dans la DSN : Kledg n’en importe pas autant.`)
  if (dsn.test) warnings.push('Fichier marqué « test » (S10.G00.00.005 = 01) : importé comme la déclaration du mois.')

  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { siren: true } })
  if (company?.siren && company.siren !== dsn.siren) throw new ValidationError(`Cette DSN est celle de l’entreprise de SIREN ${dsn.siren}, pas de cette société (${company.siren}).`)
  const firstDay = isoDateToUtc(`${month}-01`)
  const [existing, later] = await Promise.all([
    prisma.payrollPeriod.findUnique({ where: { companyId_month: { companyId, month: firstDay } }, select: { id: true } }),
    prisma.payrollPeriod.findFirst({ where: { companyId, month: { gt: firstDay } }, select: { month: true }, orderBy: { month: 'asc' } }),
  ])
  if (existing) throw new ConflictError(`La paie de ${month} est déjà dans Kledg : supprimez-la avant d’importer sa DSN.`)
  if (later) throw new ConflictError(`La paie de ${(calendarDayOf(later.month) as string).slice(0, 7)} suit ${month} : importez les DSN dans l’ordre des mois.`)
  const before = previousMonth(month)
  if (before.slice(0, 4) === month.slice(0, 4) && !(await prisma.payrollPeriod.findUnique({ where: { companyId_month: { companyId, month: isoDateToUtc(`${before}-01`) } }, select: { id: true } }))) {
    warnings.push(`Pas de paie de ${before} dans Kledg : les cumuls de l’année partent de cette DSN.`)
  }

  const yearStart = isoDateToUtc(`${month.slice(0, 4)}-01-01`)
  let employeesCreated = 0
  let contractsCreated = 0
  let payslips = 0

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:payroll-period:${companyId}:${month}`}))`
      const period = await tx.payrollPeriod.create({ data: { companyId, month: firstDay, source: 'dsn', status: 'closed', closedAt: new Date(), headcount: Math.max(dsn.individuals.length, 1) }, select: { id: true } })

      for (const individual of dsn.individuals) {
        const e = individual.employee
        const who = `${e.firstName} ${e.lastName}`
        let employee = e.nir ? await tx.employee.findFirst({ where: { companyId, nir: e.nir }, select: { id: true } }) : null
        if (!employee && e.birthDate) {
          employee = await tx.employee.findFirst({ where: { companyId, lastName: { equals: e.lastName, mode: 'insensitive' }, firstName: { equals: e.firstName, mode: 'insensitive' }, birthDate: isoDateToUtc(e.birthDate) }, select: { id: true } })
        }
        if (!employee) {
          employee = await tx.employee.create({ data: { companyId, ...e, birthDate: e.birthDate ? isoDateToUtc(e.birthDate) : null }, select: { id: true } })
          employeesCreated++
        }
        if (!individual.contracts.length) {
          warnings.push(`${who} : aucun contrat (S21.G00.40) dans la DSN, versement non importé.`)
          continue
        }

        // The year to date of the employee before this month.
        const last = await tx.payslip.findFirst({ where: { companyId, employeeId: employee.id, payrollPeriod: { month: { gte: yearStart, lt: firstDay } } }, select: { detail: true }, orderBy: { payrollPeriod: { month: 'desc' } } })
        let ytd = last ? parseDetail(last.detail).yearToDate : EMPTY_YEAR_TO_DATE

        for (const c of individual.contracts) {
          const payment = paymentOf(individual, c)
          let contract = c.number ? await tx.employmentContract.findFirst({ where: { companyId, employeeId: employee.id, contractNumber: c.number }, select: { id: true } }) : null
          contract ??= await tx.employmentContract.findFirst({ where: { companyId, employeeId: employee.id, startDate: isoDateToUtc(c.startDate) }, select: { id: true } })
          const fields = {
            kind: c.kind,
            executive: c.executive,
            endDate: c.endDate ? isoDateToUtc(c.endDate) : null,
            workingTimeShare: c.workingTimeShare,
            contractNumber: c.number && c.number.length <= 20 ? c.number : null,
            conventionalStatus: c.conventionalStatus,
            pcsEse: c.pcsEse,
            idcc: c.idcc,
            endReason: c.endReason,
            fixedTermReason: c.fixedTermReason,
          }
          if (contract) {
            await tx.employmentContract.update({ where: { id: contract.id }, data: { ...fields, ...(payment?.transmittedRateBp != null ? { withholdingRateBp: payment.transmittedRateBp, withholdingRateId: payment.transmittedRateId } : {}) } })
          } else {
            contract = await tx.employmentContract.create({
              data: { companyId, employeeId: employee.id, startDate: isoDateToUtc(c.startDate), monthlyGross: centsToDecimal(monthlyGrossOf(payment, c, month)), withholdingRateBp: payment?.transmittedRateBp ?? null, withholdingRateId: payment?.transmittedRateBp != null ? payment.transmittedRateId : null, ...fields },
              select: { id: true },
            })
            contractsCreated++
          }
          if (!payment) continue
          const declared = declaredPayslip(payment, c, month, ytd)
          ytd = declared.detail.yearToDate
          await tx.payslip.create({
            data: {
              companyId,
              payrollPeriodId: period.id,
              employeeId: employee.id,
              contractId: contract.id,
              gross: centsToDecimal(declared.gross),
              employeeContributions: centsToDecimal(declared.employeeContributions),
              employerContributions: centsToDecimal(declared.employerContributions),
              taxable: centsToDecimal(declared.taxable),
              withholding: centsToDecimal(declared.withholding),
              benefitsInKind: centsToDecimal(declared.benefitsInKind),
              netPay: centsToDecimal(declared.netPay),
              employerCost: centsToDecimal(declared.employerCost),
              detail: declared.detail as object,
            },
          })
          payslips++
        }
        if (individual.payments.length && !individual.contracts.some((c) => paymentOf(individual, c))) warnings.push(`${who} : versement sans contrat correspondant, non importé.`)
      }
      await tx.dsnFile.create({ data: { companyId, month: firstDay, direction: 'import', fileName, content }, select: { id: true } })
    },
    { timeout: 60_000 },
  )

  await writeAuditLog('info', `DSN ${month} imported`, { action: 'IMPORT_DSN', companyId, metadata: { month, employeesCreated, contractsCreated, payslips } })
  return { month, employeesCreated, contractsCreated, payslips, warnings }
}

