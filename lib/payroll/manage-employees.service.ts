/**
 * Employees of the payroll module and their employment contracts
 * (docs/paie.md). An employee is created with the contract its payslips are
 * computed from, in one transaction; later changes (a raise, the end of a
 * contract, the identity the DSN declares) apply to the months computed
 * after them. Bounded list, scoped by company. The audit log keeps ids only:
 * names, NIR and pay are personal data.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, isoDateToUtc, parisIsoDay } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import type { ContractKind } from './compute-payslip'
import type { ContractBenefits } from './benefits-in-kind'
import { contractWarnings, payrollNotices, type PayrollNotice } from './officer-notices.service'
import { contractKindOf, OFFICER_FORMS, officerOffice } from './officer'
import { taxDomicileAbroad } from './tax-domicile'
import { checkHealthCoverWaiver, healthCoverActOf, healthCoverWaiverOf, type HealthCoverAct, type HealthCoverWaiverCheck, type HealthCoverWaiverFacts } from './health-cover'
import { classificationOf, type AgreementCategory, type WorkingTimeArrangement } from './collective-agreement'
import { CreateEmployeeBodySchema, UpdateEmployeeBodySchema, type ContractBenefitsInput, type CreateEmployeeBody, type UpdateEmployeeBody } from './schemas'

/** Employees listed at most (no paging yet). */
const MAX_EMPLOYEES = 500

export interface EmployeeContractView {
  id: string
  kind: ContractKind
  executive: boolean
  /** Mandat social: the company pays the death cover of cadres for the officer. */
  officerDeathCover: boolean
  startDate: string
  endDate: string | null
  monthlyGrossCents: number
  workingTimeShare: number
  withholdingRateBp: number | null
  /** Identifier of the rate in the DGFiP's compte rendu (S21.G00.50.008). */
  withholdingRateId: string | null
  contractNumber: string | null
  conventionalStatus: string | null
  pcsEse: string | null
  idcc: string | null
  /** Classification in the agreement's grid and working-time arrangement (lib/payroll/collective-agreement.ts). */
  agreementCategory: AgreementCategory | null
  agreementCoefficient: number | null
  agreementLevel: number | null
  agreementEchelon: number | null
  agreementWelcomePeriod: boolean
  workingTimeArrangement: WorkingTimeArrangement | null
  fixedTermReason: string | null
  endReason: string | null
  /** The end of the contract as its signalement declares it (S21.G00.62 and 63). */
  noticeType: string | null
  noticeStartDate: string | null
  noticeEndDate: string | null
  endNotifiedOn: string | null
  lastPaidDay: string | null
  /** Housing, vehicle and NTIC tools provided, valued each month under the arrêté du 25 février 2025. */
  benefits: ContractBenefits | null
}

export interface EmployeeView {
  id: string
  firstName: string
  lastName: string
  usageName: string | null
  jobTitle: string | null
  employeeNumber: string | null
  nir: string | null
  birthDate: string | null
  birthPlace: string | null
  birthDepartment: string | null
  birthCountry: string | null
  addressLine: string | null
  postalCode: string | null
  city: string | null
  /** Country of the tax domicile when not France; null: domiciled in France. */
  taxCountry: string | null
  /** Waiver of the collective health cover, and whether it holds today against the company's cover (null: no cover recorded or no rule). */
  healthCoverWaiver: HealthCoverWaiverFacts | null
  healthCoverWaiverCheck: HealthCoverWaiverCheck | null
  /** Asked to be paid in cash (C. trav. art. L3241-1, alinéa 3) and for the advance of the fortnight (L3242-1, alinéa 3). */
  cashPaymentRequested: boolean
  fortnightAdvanceRequested: boolean
  contracts: EmployeeContractView[]
}

export const EMPLOYEE_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  usageName: true,
  jobTitle: true,
  employeeNumber: true,
  nir: true,
  birthDate: true,
  birthPlace: true,
  birthDepartment: true,
  birthCountry: true,
  addressLine: true,
  postalCode: true,
  city: true,
  taxCountry: true,
  healthCoverWaiver: true,
  healthCoverWaiverProof: true,
  healthCoverWaiverInAct: true,
  healthCoverWaiverUntil: true,
  cashPaymentRequested: true,
  fortnightAdvanceRequested: true,
  contracts: {
    select: { id: true, kind: true, executive: true, officerDeathCover: true, startDate: true, endDate: true, monthlyGross: true, workingTimeShare: true, withholdingRateBp: true, withholdingRateId: true, contractNumber: true, conventionalStatus: true, pcsEse: true, idcc: true, agreementCategory: true, agreementCoefficient: true, agreementLevel: true, agreementEchelon: true, agreementWelcomePeriod: true, workingTimeArrangement: true, endReason: true, fixedTermReason: true, noticeType: true, noticeStartDate: true, noticeEndDate: true, endNotifiedOn: true, lastPaidDay: true, benefits: true },
    orderBy: { startDate: 'desc' as const },
    take: 20,
  },
} as const

type Row = Prisma.EmployeeGetPayload<{ select: typeof EMPLOYEE_SELECT }>

/** The company's health cover, as the waiver check needs it; null when none is recorded. */
type CoverContext = { act: HealthCoverAct | null; today: string; employeePartCents: number } | null

export function toEmployeeView(row: Row, cover: CoverContext = null): EmployeeView {
  const waiver = healthCoverWaiverOf({ ...row, healthCoverWaiverUntil: calendarDayOf(row.healthCoverWaiverUntil) })
  const contract = row.contracts[0]
  const healthCoverWaiverCheck =
    waiver && cover && contract
      ? checkHealthCoverWaiver(cover.today, waiver, { act: cover.act, contractStart: calendarDayOf(contract.startDate) as string, contractEnd: calendarDayOf(contract.endDate), employeeContributionCents: cover.employeePartCents, grossPayCents: parseCents(contract.monthlyGross) ?? 0 })
      : null
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    usageName: row.usageName,
    jobTitle: row.jobTitle,
    employeeNumber: row.employeeNumber,
    nir: row.nir,
    birthDate: calendarDayOf(row.birthDate),
    birthPlace: row.birthPlace,
    birthDepartment: row.birthDepartment,
    birthCountry: row.birthCountry,
    addressLine: row.addressLine,
    postalCode: row.postalCode,
    city: row.city,
    taxCountry: taxDomicileAbroad(row.taxCountry) ? row.taxCountry : null,
    healthCoverWaiver: waiver,
    healthCoverWaiverCheck,
    cashPaymentRequested: row.cashPaymentRequested,
    fortnightAdvanceRequested: row.fortnightAdvanceRequested,
    contracts: row.contracts.map((c) => ({
      id: c.id,
      kind: contractKindOf(c.kind),
      executive: c.executive,
      officerDeathCover: c.kind === 'corporate_officer' && c.officerDeathCover,
      startDate: calendarDayOf(c.startDate) as string,
      endDate: calendarDayOf(c.endDate),
      monthlyGrossCents: parseCents(c.monthlyGross) ?? 0,
      workingTimeShare: Number(c.workingTimeShare),
      withholdingRateBp: c.withholdingRateBp,
      withholdingRateId: c.withholdingRateId,
      contractNumber: c.contractNumber,
      conventionalStatus: c.conventionalStatus,
      pcsEse: c.pcsEse,
      idcc: c.idcc,
      ...classificationView(c),
      endReason: c.endReason,
      fixedTermReason: c.fixedTermReason,
      noticeType: c.noticeType,
      noticeStartDate: calendarDayOf(c.noticeStartDate),
      noticeEndDate: calendarDayOf(c.noticeEndDate),
      endNotifiedOn: calendarDayOf(c.endNotifiedOn),
      lastPaidDay: calendarDayOf(c.lastPaidDay),
      benefits: benefitsOf(c.benefits),
    })),
  }
}

/** The classification of a contract as the view carries it. */
function classificationView(c: Parameters<typeof classificationOf>[0]) {
  const k = classificationOf(c)
  return { agreementCategory: k.category, agreementCoefficient: k.coefficient, agreementLevel: k.level, agreementEchelon: k.echelon, agreementWelcomePeriod: k.welcomePeriod, workingTimeArrangement: k.arrangement }
}

/** The benefits stored on a contract, null when it gives none. */
export function benefitsOf(value: Prisma.JsonValue | null): ContractBenefits | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const b = value as ContractBenefits
  return b.housing || b.vehicle || b.ntic ? b : null
}

/** Benefits to store: Prisma.DbNull when none, undefined when unchanged. */
function benefitsData(value: ContractBenefitsInput | null | undefined): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (value === undefined) return undefined
  const kept = value ? Object.fromEntries(Object.entries(value).filter(([, v]) => v)) : {}
  return Object.keys(kept).length ? (kept as Prisma.InputJsonValue) : Prisma.DbNull
}

/** A NIR already used by another employee of the company: a French 409 instead of a database error. */
function nirConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictError('Un autre salarié de la société a déjà ce NIR.')
  throw error
}

const day = (value: string | null | undefined) => (value === undefined ? undefined : value === null ? null : isoDateToUtc(value))

/** The company's health cover for the waiver checks, on `today`. */
async function coverContext(companyId: string, today: string): Promise<CoverContext> {
  const s = await prisma.payrollSettings.findUnique({ where: { companyId }, select: { healthCoverMonthly: true, healthCoverEmployer: true, healthCoverAct: true } })
  const monthly = s?.healthCoverMonthly ? (parseCents(s.healthCoverMonthly) ?? 0) : 0
  if (!monthly) return null
  return { act: healthCoverActOf(s?.healthCoverAct), today, employeePartCents: monthly - (s?.healthCoverEmployer ? (parseCents(s.healthCoverEmployer) ?? 0) : 0) }
}

export async function listEmployees(companyId: string, options: { today?: string } = {}): Promise<{ employees: EmployeeView[]; notices: PayrollNotice[] }> {
  const today = options.today ?? parisIsoDay(new Date())
  const [rows, notices, cover] = await Promise.all([
    prisma.employee.findMany({ where: { companyId }, select: EMPLOYEE_SELECT, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }], take: MAX_EMPLOYEES }),
    payrollNotices(companyId),
    coverContext(companyId, today),
  ])
  return { employees: rows.map((r) => toEmployeeView(r, cover)), notices }
}

export async function createEmployee(companyId: string, input: CreateEmployeeBody): Promise<EmployeeView & { warnings: string[] }> {
  const { contract: c, birthDate, healthCoverWaiverUntil, ...identity } = CreateEmployeeBodySchema.parse(input)
  if (c.kind === 'corporate_officer') {
    const company = await prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true } })
    if (!officerOffice(company?.legalType)) throw new ValidationError(OFFICER_FORMS)
  }
  const companyIdcc = c.idcc ? null : ((await prisma.payrollSettings.findUnique({ where: { companyId }, select: { idcc: true } }))?.idcc ?? null)
  const row = await prisma.employee
    .create({
      data: {
        companyId,
        ...identity,
        birthDate: day(birthDate),
        healthCoverWaiverUntil: day(healthCoverWaiverUntil),
        contracts: {
          create: {
            companyId,
            kind: c.kind,
            // A corporate officer is affiliated to AGIRC-ARRCO as a cadre (CSS art. L311-3): executive whatever was sent.
            executive: c.kind === 'corporate_officer' || c.executive,
            officerDeathCover: c.kind === 'corporate_officer' && c.officerDeathCover,
            startDate: isoDateToUtc(c.startDate),
            endDate: c.endDate ? isoDateToUtc(c.endDate) : null,
            monthlyGross: centsToDecimal(c.monthlyGrossCents),
            workingTimeShare: c.workingTimeShare,
            withholdingRateBp: c.withholdingRateBp,
            withholdingRateId: c.withholdingRateId,
            contractNumber: c.contractNumber,
            conventionalStatus: c.conventionalStatus,
            pcsEse: c.pcsEse,
            // The agreement of the company's main activity when the contract names none (C. trav. art. L2261-2).
            idcc: c.idcc ?? companyIdcc,
            agreementCategory: c.agreementCategory ?? null,
            agreementCoefficient: c.agreementCoefficient ?? null,
            agreementLevel: c.agreementLevel ?? null,
            agreementEchelon: c.agreementEchelon ?? null,
            agreementWelcomePeriod: c.agreementWelcomePeriod ?? false,
            workingTimeArrangement: c.workingTimeArrangement ?? null,
            fixedTermReason: c.kind === 'fixed_term' ? c.fixedTermReason : null,
            benefits: benefitsData(c.benefits ?? null),
          },
        },
      },
      select: EMPLOYEE_SELECT,
    })
    .catch(nirConflict)
  await writeAuditLog('info', 'Employee created', { action: 'CREATE_EMPLOYEE', companyId, metadata: { employeeId: row.id, contractId: row.contracts[0]?.id } })
  return { ...toEmployeeView(row), warnings: await contractWarnings(companyId, { firstName: row.firstName, lastName: row.lastName }, c.kind) }
}

export async function updateEmployee(companyId: string, input: UpdateEmployeeBody): Promise<EmployeeView> {
  const { employeeId, contract, birthDate, healthCoverWaiverUntil, ...identity } = UpdateEmployeeBodySchema.parse(input)
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, companyId }, select: { id: true } })
  if (!employee) throw new NotFoundError('Salarié introuvable')

  await prisma.$transaction(async (tx) => {
    await tx.employee.update({ where: { id: employeeId }, data: { ...identity, birthDate: day(birthDate), healthCoverWaiverUntil: day(healthCoverWaiverUntil) } }).catch(nirConflict)
    if (!contract) return
    const { contractId, endDate, monthlyGrossCents, officerDeathCover, benefits, noticeStartDate, noticeEndDate, endNotifiedOn, lastPaidDay, ...fields } = contract
    const current = await tx.employmentContract.findFirst({ where: { id: contractId, companyId, employeeId }, select: { kind: true, startDate: true } })
    if (!current) throw new NotFoundError('Contrat introuvable')
    if (endDate && endDate < (calendarDayOf(current.startDate) as string)) throw new ValidationError('La date de fin précède la date d’embauche')
    if (endDate === null && current.kind === 'fixed_term') throw new ValidationError('Un CDD a une date de fin.')
    await tx.employmentContract.update({
      where: { id: contractId },
      // The death cover is a choice of a mandat social only: ignored on another contract.
      data: {
        ...fields,
        officerDeathCover: current.kind === 'corporate_officer' ? officerDeathCover : undefined,
        endDate: day(endDate),
        noticeStartDate: day(noticeStartDate),
        noticeEndDate: day(noticeEndDate),
        endNotifiedOn: day(endNotifiedOn),
        lastPaidDay: day(lastPaidDay),
        benefits: benefitsData(benefits),
        monthlyGross: monthlyGrossCents === undefined ? undefined : centsToDecimal(monthlyGrossCents) },
    })
  })
  await writeAuditLog('info', 'Employee updated', { action: 'UPDATE_EMPLOYEE', companyId, metadata: { employeeId, contractId: contract?.contractId ?? null } })
  const row = await prisma.employee.findUniqueOrThrow({ where: { id: employeeId }, select: EMPLOYEE_SELECT })
  return toEmployeeView(row, await coverContext(companyId, parisIsoDay(new Date())))
}
