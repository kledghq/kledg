/**
 * Payment terms of a company, read by the aged balance to compute due dates
 * (lib/reports/third-parties/payment-terms.ts). Terms above the general
 * caps of Code de commerce art. L441-10 (60 days, or 45 days end of month)
 * are accepted, since the law allows longer ones in some cases (L441-11,
 * L441-12): the settings dialog warns (paymentTermsWarnings). Saving
 * refuses only what is not a term (negative, fractional, over a year), with
 * the same bound as the database constraint (migration 20270121090000).
 *
 * The company also records the sector of its sales whose shorter term
 * applies (Code de commerce art. L441-11, II; migration 20270122000002_invoices_e_invoicing),
 * none by default: its sales invoices and the terms of its customers are
 * then checked against the cap of that sector.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import {
  capPaymentTerms,
  MAX_TERMS_DAYS,
  PAYMENT_SECTOR_CHOICES,
  paymentSectorOf,
  paymentTermsErrors,
  type CompanyPaymentTerms,
  type PaymentTerms,
  type ShorterCapSector,
} from '@/lib/reports/third-parties/payment-terms'

/** Body of PUT /api/companies/[id]/payment-terms. */
export const PaymentTermsBodySchema = z.object({
  days: z
    .number({ error: 'Indiquez le délai en jours' })
    .int('Le délai est un nombre entier de jours')
    .min(0, 'Le délai ne peut pas être négatif')
    .max(MAX_TERMS_DAYS, `Le délai ne peut dépasser ${MAX_TERMS_DAYS} jours`),
  endOfMonth: z.boolean({ error: 'Précisez si le délai court jusqu’à la fin du mois' }).default(false),
  /** Sector of L441-11, II of the company's sales; null: none. Left as saved when absent. */
  sector: z.enum(PAYMENT_SECTOR_CHOICES, { error: 'Secteur inconnu' }).nullable().optional(),
  /**
   * Late payment penalty rate of the conditions of sale (C. com. L441-10, II), basis points a year; null: the legal
   * rate (ECB + 10 points). Left as saved when absent. Below three times the legal interest rate it is not valid and the
   * default rate applies (Ccom_l441_10.tauxPenalitesRetard of @kledg/law).
   */
  latePenaltyRateBp: z.number().int('Le taux est exprimé en points de base entiers').min(0, 'Le taux ne peut pas être négatif').max(10_000, 'Le taux ne peut dépasser 100 %').nullable().optional(),
})

/** The terms with the penalty rate of the conditions of sale (null: the legal rate). */
export type CompanyPaymentSettings = CompanyPaymentTerms & { latePenaltyRateBp: number | null }

export async function getPaymentTerms(companyId: string): Promise<CompanyPaymentSettings> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { paymentTermsDays: true, paymentTermsEndOfMonth: true, paymentSector: true, latePenaltyRateBp: true },
  })
  if (!company) throw new NotFoundError('Société introuvable')
  return { ...capPaymentTerms({ days: company.paymentTermsDays, endOfMonth: company.paymentTermsEndOfMonth }), sector: paymentSectorOf(company.paymentSector), latePenaltyRateBp: company.latePenaltyRateBp }
}

/** Saves the terms, and the sector and the penalty rate when given (null clears them). */
export async function updatePaymentTerms(companyId: string, terms: PaymentTerms & { sector?: ShorterCapSector | null; latePenaltyRateBp?: number | null }): Promise<CompanyPaymentSettings> {
  const errors = paymentTermsErrors(terms)
  if (errors.length > 0) throw new ValidationError(errors.join(' '))
  const company = await prisma.company.update({
    where: { id: companyId },
    data: {
      paymentTermsDays: terms.days,
      paymentTermsEndOfMonth: terms.endOfMonth,
      ...(terms.sector !== undefined ? { paymentSector: terms.sector } : {}),
      ...(terms.latePenaltyRateBp !== undefined ? { latePenaltyRateBp: terms.latePenaltyRateBp } : {}),
    },
    select: { paymentTermsDays: true, paymentTermsEndOfMonth: true, paymentSector: true, latePenaltyRateBp: true },
  })
  await writeAuditLog('info', 'Payment terms updated', {
    action: 'UPDATE_PAYMENT_TERMS',
    companyId,
    metadata: {
      days: terms.days,
      endOfMonth: terms.endOfMonth,
      ...(terms.sector !== undefined ? { sector: terms.sector } : {}),
      ...(terms.latePenaltyRateBp !== undefined ? { latePenaltyRateBp: terms.latePenaltyRateBp } : {}),
    },
  })
  return { days: company.paymentTermsDays, endOfMonth: company.paymentTermsEndOfMonth, sector: paymentSectorOf(company.paymentSector), latePenaltyRateBp: company.latePenaltyRateBp }
}
