/**
 * The legal identity mentions of a company (lib/legal-mentions/mentions.ts)
 * read from its record: the Mentions légales page, its MCP tool and the
 * documents Kledg generates for third parties (annual accounts). The
 * e-invoice of a sales invoice reads the company itself and calls
 * legalMentions with the VAT regime of the invoice date
 * (lib/e-invoicing/load-document.service.ts).
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf } from '@/lib/utils/date'
import { vatRegimeOn } from '@/lib/companies/vat-regime-on'
import { legalMentions, legalMentionsInputOf, type LegalMentions } from './mentions'

const ADDRESS = { select: { street: true, street2: true, postalCode: true, city: true, country: true } } as const

/** The columns legalMentionsInputOf reads. */
export const LEGAL_MENTIONS_COMPANY_SELECT = {
  name: true,
  legalType: true,
  shareCapital: true,
  siren: true,
  rcsCity: true,
  liquidationStartedOn: true,
  vatNumber: true,
  phone: true,
  vatRegime: true,
  address: ADDRESS,
  headquartersAddress: ADDRESS,
} satisfies Prisma.CompanySelect

export interface LegalMentionsView extends LegalMentions {
  /** Kledg issues the sales invoices through Qonto: Qonto prints the identity from its own settings. */
  qontoInvoicing: boolean
  /** The day the company entered liquidation (C. com. R123-237, 4°), as recorded on the company; null when it is not in liquidation. */
  liquidationStartedOn: string | null
}

/** The mentions on `now`'s day in France (the VAT regime of that day decides whether invoices carry a VAT number). */
export async function loadLegalMentions(companyId: string, options: { now?: Date; db?: Pick<Prisma.TransactionClient, 'company' | 'taxRegimeHistory' | 'invoice'> } = {}): Promise<LegalMentionsView> {
  const db = options.db ?? prisma
  const company = await db.company.findUnique({ where: { id: companyId }, select: LEGAL_MENTIONS_COMPANY_SELECT })
  if (!company) throw new NotFoundError('Société introuvable')
  const day = todayParis(options.now)
  const [regime, qontoInvoice] = await Promise.all([
    vatRegimeOn(companyId, day, { db, fallback: company.vatRegime }),
    db.invoice.findFirst({ where: { companyId, direction: 'SALE', origin: 'QONTO' }, select: { id: true } }),
  ])
  return {
    ...legalMentions({ ...legalMentionsInputOf(company, regime.franchise), asOf: day }),
    qontoInvoicing: qontoInvoice !== null,
    liquidationStartedOn: company.liquidationStartedOn ? (calendarDayOf(company.liquidationStartedOn) as string) : null,
  }
}
