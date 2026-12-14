/**
 * Notices of the payroll (docs/paie.md), shown with the employees and when a
 * contract is created:
 * - the compte AT/MP on net-entreprises.fr not opened, or no rate notified
 *   for the current year (CSS art. L242-5, D242-6-2), once someone is paid;
 * - a président paid nothing under the mandat has no DSN and no
 *   contributions, so no social protection from the mandat; the dividends of
 *   a SAS bear no social contributions (only the prélèvements sociaux on
 *   income from capital), so they open no rights either;
 * - an employment contract for the président who is the sole associé is
 *   at risk: a sole associé controls the company and cannot be under its
 *   subordination, which the contract needs.
 * Warnings only: Kledg refuses nothing on them.
 */

import { prisma } from '@/lib/prisma'
import { calendarDayOf, parisIsoDay } from '@/lib/utils/date'
import { officerOffice } from './officer'

export interface PayrollNotice {
  id: 'unpaid_officer' | 'sole_associate_contract' | 'accident_account' | 'accident_rate'
  message: string
}

export const UNPAID_OFFICER =
  'Président non rémunéré : sans rémunération au titre du mandat, pas de bulletin, pas de DSN et pas de cotisations, donc aucune protection sociale acquise par le mandat (retraite, indemnités journalières, prévoyance). Les dividendes d’une SAS ne supportent pas de cotisations sociales, seulement les prélèvements sociaux des revenus du capital : ils n’ouvrent aucun droit.'

export const SOLE_ASSOCIATE_CONTRACT =
  'Contrat de travail du président associé unique : le contrat de travail suppose un lien de subordination envers la société, qu’un associé unique qui la dirige ne peut pas avoir. Il risque d’être écarté par l’URSSAF ou France Travail (pas d’assurance chômage) : rémunérez plutôt le mandat social.'

const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '')

/** The natural person who holds the whole capital, when the company has a sole associé (a SASU, or one holder of 100 %). */
async function soleAssociateOf(companyId: string): Promise<{ sole: boolean; person: { firstName: string; name: string } | null }> {
  const [company, holders] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true } }),
    prisma.shareholder.findMany({ where: { companyId }, select: { sharePercentage: true, person: { select: { firstName: true, name: true } } }, take: 50 }),
  ])
  const whole = holders.length === 1 && Number(holders[0].sharePercentage) >= 100 ? holders[0] : null
  return { sole: company?.legalType === 'SASU' || whole !== null, person: whole?.person ?? (company?.legalType === 'SASU' && holders.length === 1 ? holders[0].person : null) }
}

export const ACCIDENT_ACCOUNT =
  'Compte AT/MP : ouvrez-le sur net-entreprises.fr. Le taux de cotisation accidents du travail y est notifié chaque année, président rémunéré compris (CSS, art. L242-5 et D242-6-2), puis saisissez son ouverture dans les réglages de la paie.'

const accidentRateNotice = (year: string) =>
  `Taux AT/MP : aucun taux notifié saisi pour ${year}. Relevez sur le compte AT/MP de net-entreprises.fr le taux notifié qui s’applique et saisissez-le dans les réglages de la paie : il devient le taux des mois de paie.`

/**
 * The notices of the payroll of a company today: a SAS whose président has no paid mandate; once someone is paid, the
 * compte AT/MP not opened, or no notified rate saved for the current year.
 */
export async function payrollNotices(companyId: string, now: Date = new Date()): Promise<PayrollNotice[]> {
  const today = parisIsoDay(now)
  const [company, contracts, settings] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true } }),
    prisma.employmentContract.findMany({ where: { companyId }, select: { kind: true, startDate: true, endDate: true, monthlyGross: true }, take: 500 }),
    prisma.payrollSettings.findUnique({ where: { companyId }, select: { accidentAccountOpenedOn: true, notifiedAccidentRateFrom: true } }),
  ])
  const running = contracts.filter((c) => Number(c.monthlyGross) > 0 && (calendarDayOf(c.startDate) as string) <= today && (!c.endDate || (calendarDayOf(c.endDate) as string) >= today))
  const notices: PayrollNotice[] = []
  if (officerOffice(company?.legalType) === 'sas_officer' && !running.some((c) => c.kind === 'corporate_officer')) notices.push({ id: 'unpaid_officer', message: UNPAID_OFFICER })
  if (running.length) {
    if (!settings?.accidentAccountOpenedOn) notices.push({ id: 'accident_account', message: ACCIDENT_ACCOUNT })
    const from = calendarDayOf(settings?.notifiedAccidentRateFrom ?? null)
    if (!from || from.slice(0, 4) < today.slice(0, 4)) notices.push({ id: 'accident_rate', message: accidentRateNotice(today.slice(0, 4)) })
  }
  return notices
}

/** Warnings on an employment contract (not a mandat social) of an employee: the président who is sole associé. */
export async function contractWarnings(companyId: string, employee: { firstName: string; lastName: string }, kind: string): Promise<string[]> {
  if (kind === 'corporate_officer') return []
  const { sole, person } = await soleAssociateOf(companyId)
  if (!sole || !person) return []
  const same = plain(person.firstName) === plain(employee.firstName) && plain(person.name) === plain(employee.lastName)
  return same ? [SOLE_ASSOCIATE_CONTRACT] : []
}
