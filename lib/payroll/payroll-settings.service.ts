/**
 * Payroll settings of a company (docs/paie.md): the establishment the DSN
 * declares and the INSEE code of its commune, its contact, the organisms paid
 * (URSSAF, AGIRC-ARRCO), the death-cover contract of cadres, the compte AT/MP
 * and the rate it notified, the revaluation rates of the benefits in kind (the default rate of the months it applies to), and the
 * annual headcounts of the five previous years that decide the thresholds
 * of CSS art. L130-1, II. One row per company, created on first save.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { writeAuditLog } from '@/lib/audit'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { healthCoverActOf, type HealthCoverAct } from './health-cover'
import { PayrollSettingsBodySchema, type PayrollSettingsBody } from './schemas'

export interface PayrollSettingsView {
  establishmentId: string | null
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  urssafId: string | null
  pensionId: string | null
  paymentIban: string | null
  accidentRiskCode: string | null
  establishmentInseeCode: string | null
  deathCoverContractRef: string | null
  deathCoverInsurerCode: string | null
  deathCoverDelegateCode: string | null
  previousHeadcounts: number[]
  /** Compte AT/MP (CSS art. D242-6-2): day opened, last rate notified and the day it applies from. */
  accidentAccountOpenedOn: string | null
  notifiedAccidentRateBp: number | null
  notifiedAccidentRateFrom: string | null
  /** Revaluation rates of the benefits in kind, one per year from 2026 (arrêté du 25 février 2025, art. 8). */
  benefitRevaluationRatesBp: number[]
  /** Collective health cover (CSS art. L911-7): monthly contribution per employee, its employer part and the act that set it up. */
  healthCoverMonthlyCents: number | null
  healthCoverEmployerCents: number | null
  healthCoverAct: HealthCoverAct | null
  /** IDCC of the collective agreement of the main activity (C. trav. art. L2261-2), 9999 without one; null: not given. */
  idcc: string | null
  establishments: Array<{ id: string; siret: string; name: string | null; isMain: boolean }>
}

const SELECT = { establishmentId: true, contactName: true, contactEmail: true, contactPhone: true, urssafId: true, pensionId: true, paymentIban: true, accidentRiskCode: true, establishmentInseeCode: true, deathCoverContractRef: true, deathCoverInsurerCode: true, deathCoverDelegateCode: true, previousHeadcounts: true, accidentAccountOpenedOn: true, notifiedAccidentRateBp: true, notifiedAccidentRateFrom: true, benefitRevaluationRatesBp: true, healthCoverMonthly: true, healthCoverEmployer: true, healthCoverAct: true, idcc: true } as const

export async function loadPayrollSettings(companyId: string): Promise<PayrollSettingsView> {
  const [row, establishments] = await Promise.all([
    prisma.payrollSettings.findUnique({ where: { companyId }, select: SELECT }),
    prisma.establishment.findMany({ where: { companyId, isActive: true }, select: { id: true, siret: true, name: true, isMain: true }, orderBy: [{ isMain: 'desc' }, { siret: 'asc' }], take: 100 }),
  ])
  return {
    establishmentId: row?.establishmentId ?? null,
    contactName: row?.contactName ?? null,
    contactEmail: row?.contactEmail ?? null,
    contactPhone: row?.contactPhone ?? null,
    urssafId: row?.urssafId ?? null,
    pensionId: row?.pensionId ?? null,
    paymentIban: row?.paymentIban ?? null,
    accidentRiskCode: row?.accidentRiskCode ?? null,
    establishmentInseeCode: row?.establishmentInseeCode ?? null,
    deathCoverContractRef: row?.deathCoverContractRef ?? null,
    deathCoverInsurerCode: row?.deathCoverInsurerCode ?? null,
    deathCoverDelegateCode: row?.deathCoverDelegateCode ?? null,
    previousHeadcounts: row?.previousHeadcounts ?? [],
    accidentAccountOpenedOn: calendarDayOf(row?.accidentAccountOpenedOn ?? null),
    notifiedAccidentRateBp: row?.notifiedAccidentRateBp ?? null,
    notifiedAccidentRateFrom: calendarDayOf(row?.notifiedAccidentRateFrom ?? null),
    benefitRevaluationRatesBp: row?.benefitRevaluationRatesBp ?? [],
    healthCoverMonthlyCents: row?.healthCoverMonthly ? (parseCents(row.healthCoverMonthly) ?? null) : null,
    healthCoverEmployerCents: row?.healthCoverEmployer ? (parseCents(row.healthCoverEmployer) ?? null) : null,
    healthCoverAct: healthCoverActOf(row?.healthCoverAct),
    idcc: row?.idcc ?? null,
    establishments,
  }
}

export async function savePayrollSettings(companyId: string, input: PayrollSettingsBody): Promise<PayrollSettingsView> {
  const body = PayrollSettingsBodySchema.parse(input)
  if (body.establishmentId) {
    const establishment = await prisma.establishment.findFirst({ where: { id: body.establishmentId, companyId }, select: { id: true } })
    if (!establishment) throw new NotFoundError('Établissement introuvable')
  }
  const data = {
    establishmentId: body.establishmentId,
    contactName: body.contactName ?? null,
    contactEmail: body.contactEmail ?? null,
    contactPhone: body.contactPhone ?? null,
    urssafId: body.urssafId ?? null,
    pensionId: body.pensionId ?? null,
    paymentIban: body.paymentIban ?? null,
    accidentRiskCode: body.accidentRiskCode ?? null,
    establishmentInseeCode: body.establishmentInseeCode ?? null,
    deathCoverContractRef: body.deathCoverContractRef ?? null,
    deathCoverInsurerCode: body.deathCoverInsurerCode ?? null,
    deathCoverDelegateCode: body.deathCoverDelegateCode ?? null,
    previousHeadcounts: body.previousHeadcounts,
    accidentAccountOpenedOn: body.accidentAccountOpenedOn ? isoDateToUtc(body.accidentAccountOpenedOn) : null,
    notifiedAccidentRateBp: body.notifiedAccidentRateBp ?? null,
    notifiedAccidentRateFrom: body.notifiedAccidentRateFrom ? isoDateToUtc(body.notifiedAccidentRateFrom) : null,
    benefitRevaluationRatesBp: body.benefitRevaluationRatesBp,
    // Left unchanged when the body does not carry them (a caller that predates the health cover).
    ...(body.healthCoverMonthlyCents !== undefined && { healthCoverMonthly: body.healthCoverMonthlyCents === null ? null : centsToDecimal(body.healthCoverMonthlyCents) }),
    ...(body.healthCoverEmployerCents !== undefined && { healthCoverEmployer: body.healthCoverEmployerCents === null ? null : centsToDecimal(body.healthCoverEmployerCents) }),
    ...(body.healthCoverAct !== undefined && { healthCoverAct: body.healthCoverAct }),
    ...(body.idcc !== undefined && { idcc: body.idcc }),
  }
  if (body.healthCoverMonthlyCents && (body.healthCoverEmployerCents ?? 0) > body.healthCoverMonthlyCents) throw new ValidationError('La part patronale de la complémentaire santé dépasse la cotisation.')
  if ((data.notifiedAccidentRateBp === null) !== (data.notifiedAccidentRateFrom === null)) throw new ValidationError('Indiquez le taux AT/MP notifié avec la date à laquelle il s’applique.')
  await prisma.payrollSettings.upsert({ where: { companyId }, create: { companyId, ...data }, update: data, select: { id: true } })
  await writeAuditLog('info', 'Payroll settings saved', { action: 'SAVE_PAYROLL_SETTINGS', companyId })
  return loadPayrollSettings(companyId)
}
