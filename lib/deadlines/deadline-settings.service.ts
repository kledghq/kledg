/**
 * Settings of the deadline calendar (Company.deadlineSettings), read and
 * written for one company only: every query is keyed by the company the
 * route resolved. What is stored has been validated by DeadlineSettingsBody;
 * what is read goes through parseDeadlineSettings, so a stored value of
 * another shape falls back to the defaults field by field.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { parseDeadlineSettings, type DeadlineSettings } from './settings'
import { legalVatFilingDay } from './vat-filing-day'

export interface DeadlineSettingsView {
  settings: DeadlineSettings
  /** True when the company never saved its settings: the defaults apply. */
  isDefault: boolean
  /**
   * The CA3 day the grid of CIBS art. A161-29 gives the company today
   * (legal form, department, SIREN), null when it cannot be read: what
   * applies while `settings.vatFilingDay` is not set.
   */
  legalVatFilingDay: number | null
}

const FACTS = { deadlineSettings: true, legalType: true, siren: true, address: { select: { postalCode: true } } } as const

function viewOf(company: { deadlineSettings: unknown; legalType: string | null; siren: string; address: { postalCode: string } | null }, isDefault: boolean): DeadlineSettingsView {
  return {
    settings: parseDeadlineSettings(company.deadlineSettings),
    isDefault,
    legalVatFilingDay: legalVatFilingDay({ legalType: company.legalType, siren: company.siren, postalCode: company.address?.postalCode }, todayParis()),
  }
}

export async function getDeadlineSettings(companyId: string): Promise<DeadlineSettingsView> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: FACTS })
  if (!company) throw new NotFoundError('Société non trouvée')
  return viewOf(company, company.deadlineSettings === null)
}

export async function saveDeadlineSettings(companyId: string, settings: DeadlineSettings): Promise<DeadlineSettingsView> {
  const saved = await prisma.company.update({
    where: { id: companyId },
    data: { deadlineSettings: { ...settings } },
    select: FACTS,
  })
  return viewOf(saved, false)
}
