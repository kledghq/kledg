/**
 * The employer as a payslip and a DSN name it (docs/paie.md): the company
 * (name, SIREN, APE code, head office) and the establishment declared (the
 * one chosen in the payroll settings, else the main one), with the DSN
 * contact and organisms of the settings.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'

export interface PostalAddress {
  street: string
  postalCode: string
  city: string
  country: string
}

export interface EmployerIdentity {
  name: string
  siren: string
  activityCode: string | null
  headOffice: PostalAddress | null
  establishment: { siret: string; activityCode: string | null; address: PostalAddress | null } | null
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  urssafId: string | null
  pensionId: string | null
}

const ADDRESS = { select: { street: true, street2: true, postalCode: true, city: true, country: true } } as const
type AddressRow = { street: string; street2: string | null; postalCode: string; city: string; country: string } | null
const address = (a: AddressRow): PostalAddress | null => (a ? { street: [a.street, a.street2].filter(Boolean).join(', '), postalCode: a.postalCode, city: a.city, country: a.country } : null)

export async function loadEmployerIdentity(companyId: string): Promise<EmployerIdentity> {
  const [company, settings] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true, activityCode: true, headquartersAddress: ADDRESS, address: ADDRESS } }),
    prisma.payrollSettings.findUnique({ where: { companyId }, select: { establishmentId: true, contactName: true, contactEmail: true, contactPhone: true, urssafId: true, pensionId: true } }),
  ])
  if (!company) throw new NotFoundError('Société introuvable')
  const establishment = await prisma.establishment.findFirst({
    where: settings?.establishmentId ? { id: settings.establishmentId, companyId } : { companyId, isActive: true },
    select: { siret: true, activityCode: true, address: ADDRESS },
    orderBy: [{ isMain: 'desc' }, { siret: 'asc' }],
  })
  return {
    name: company.name,
    siren: company.siren,
    activityCode: company.activityCode,
    headOffice: address(company.headquartersAddress ?? company.address),
    establishment: establishment ? { siret: establishment.siret, activityCode: establishment.activityCode ?? company.activityCode, address: address(establishment.address) ?? address(company.headquartersAddress ?? company.address) } : null,
    contactName: settings?.contactName ?? null,
    contactEmail: settings?.contactEmail ?? null,
    contactPhone: settings?.contactPhone ?? null,
    urssafId: settings?.urssafId ?? null,
    pensionId: settings?.pensionId ?? null,
  }
}
