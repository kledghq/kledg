/**
 * The registrations the events recorded in Kledg call for, dated by
 * @kledg/law (rules.ts): each transfer of shares inscribed in the share
 * register (lib/registers), each change of the company whose act must be
 * registered (lib/company-changes), each fonds commercial or droit au bail
 * bought and recorded as a fixed asset (lib/fixed-assets). The deadline
 * calendar shows them, late ones included.
 */

import { prisma } from '@/lib/prisma'
import { calendarDayOf, formatIsoDateFr } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { businessRegistrationFactsOf, shareRegistrationFactsOf } from './schemas'
import { businessPurchaseOf, corporateActOf, isBusinessAccount, shareTransferRegistration, type RegistrationDeadline } from './rules'

/** Events read at most of each kind (a company has a handful in a lifetime). */
const MAX_EVENTS = 200

const day = (value: Date) => calendarDayOf(value) as string
const cents = (value: { toString(): string } | null) => (value === null ? null : parseCents(value.toString()))
const nameOf = (h: { name: string | null; person: { firstName: string; name: string } | null } | null) => (h ? (h.person ? `${h.person.firstName} ${h.person.name}` : (h.name ?? 'associé')) : 'associé')

export async function loadRegistrationDeadlines(companyId: string): Promise<RegistrationDeadline[]> {
  const holder = { select: { name: true, person: { select: { firstName: true, name: true } } } }
  const [company, transfers, changes, assets] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, totalShares: true } }),
    prisma.shareMovement.findMany({
      where: { companyId, kind: 'transfer' },
      orderBy: { number: 'asc' },
      take: MAX_EVENTS,
      select: { id: true, number: true, date: true, orderDate: true, shares: true, amount: true, registrationFacts: true, from: holder, to: holder },
    }),
    prisma.companyChange.findMany({ where: { companyId, kind: { in: ['capital-increase', 'capital-reduction', 'statutes'] } }, orderBy: { decidedOn: 'asc' }, take: MAX_EVENTS, select: { id: true, kind: true, decidedOn: true, details: true } }),
    prisma.fixedAsset.findMany({
      where: { companyId, acquisitionType: 'purchase', OR: [{ assetAccount: { code: { startsWith: '206' } } }, { assetAccount: { code: { startsWith: '207' } } }] },
      orderBy: { acquisitionDate: 'asc' },
      take: MAX_EVENTS,
      select: { id: true, label: true, acquisitionDate: true, acquisitionValue: true, registrationFacts: true, assetAccount: { select: { code: true } } },
    }),
  ])
  if (!company) return []
  const out: RegistrationDeadline[] = []
  for (const t of transfers) {
    const date = day(t.orderDate ?? t.date)
    const r = shareTransferRegistration({ date, priceCents: cents(t.amount), legalType: company.legalType, shares: t.shares, totalShares: company.totalShares ?? t.shares, registration: shareRegistrationFactsOf(t.registrationFacts) })
    if (r.status === 'no-rule') continue
    out.push({
      key: t.id,
      ruleId: 'enregistrement-cession-titres',
      legalDate: r.deadline,
      ...(r.form ? { form: r.form } : {}),
      label: `Enregistrement de la cession n° ${t.number} de ${t.shares} action(s) de ${nameOf(t.from)} à ${nameOf(t.to)} (${formatIsoDateFr(date)})`,
      note: `${r.message} Ordre de mouvement sur la page Registres légaux.`,
    })
  }
  for (const c of changes) {
    const view = corporateActOf({ kind: c.kind, decidedOn: day(c.decidedOn), details: c.details })
    if (!view?.required || !view.deadline) continue
    out.push({ key: c.id, ruleId: 'enregistrement-acte', legalDate: view.deadline, label: `Enregistrement de la décision du ${formatIsoDateFr(day(c.decidedOn))}`, note: `${view.message} Page Modifications de la société.` })
  }
  for (const a of assets) {
    if (!isBusinessAccount(a.assetAccount.code)) continue
    const date = day(a.acquisitionDate)
    const view = businessPurchaseOf({ date, valueCents: cents(a.acquisitionValue) ?? 0, assetAccountCode: a.assetAccount.code, registration: businessRegistrationFactsOf(a.registrationFacts) })
    if (view.status !== 'computed') continue
    out.push({
      key: a.id,
      ruleId: 'enregistrement-fonds',
      legalDate: view.deadline,
      ...(view.form ? { form: `${view.form} ou enregistrement de l’acte` } : {}),
      label: `Enregistrement de l’acquisition « ${a.label} » du ${formatIsoDateFr(date)}`,
      note: view.message,
    })
  }
  return out
}
