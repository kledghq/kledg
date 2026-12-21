/**
 * Inputs of the loans register and of the 2062 (lib/loans): a loan
 * received, the year of the page and of the worksheet.
 */

import { z } from 'zod'
import { calendarDay, centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { LENDER_LINKS, LOAN_KINDS, REPAYMENTS } from './law-missing'

const year = z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide')

export const LoansQuerySchema = z.object({ year: year.optional() })
export type LoansQuery = z.infer<typeof LoansQuerySchema>

export const LoansExportQuerySchema = z.object({ year })
export type LoansExportQuery = z.infer<typeof LoansExportQuerySchema>

export const LoanBodySchema = z.object({
  kind: z.enum(LOAN_KINDS, { error: 'Indiquez qui prête : banque, compte courant, prêt de l’associé ou autre prêteur' }),
  lenderName: z.string({ error: 'Le nom du prêteur est requis' }).trim().min(1, 'Le nom du prêteur est requis').max(200, '200 caractères au maximum'),
  lenderAddress: optionalText(500),
  intermediaryName: optionalText(200),
  accountCode: z
    .string()
    .trim()
    .regex(/^(16|17|45)\d{0,8}$/, 'Compte invalide : un compte 16, 17 ou 45 (164100, 455100...)')
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
  concludedOn: calendarDay('Date du contrat invalide : utilisez le format AAAA-MM-JJ'),
  principalCents: centsField({ min: 1, negative: 'Le montant prêté doit être positif' }),
  rateBp: z.number({ error: 'Taux invalide' }).int('Taux en points de base entiers').min(0, 'Taux invalide').max(5_000, 'Taux invalide').nullable().optional(),
  durationMonths: z.number({ error: 'Durée invalide' }).int('Durée en mois entiers').min(1, 'Durée invalide').max(600, 'Durée de 50 ans au plus').nullable().optional().transform((v) => v ?? null),
  repayment: z.enum(REPAYMENTS, { error: 'Indiquez le mode de remboursement' }),
  firstRepaymentOn: optionalCalendarDay('Date de première échéance invalide').transform((v) => v ?? null),
  conditions: optionalText(1_000),
  /** CGI art. 212, I: who the lender is to the company; null: not answered. */
  lenderLink: z.enum(LENDER_LINKS, { error: 'Indiquez le lien du prêteur avec la société' }).nullable().optional(),
  /** The market rate the company justifies (art. 212, I, a), basis points. */
  marketRateBp: z.number({ error: 'Taux de marché invalide' }).int('Taux en points de base entiers').min(0, 'Taux de marché invalide').max(10_000, 'Taux de marché invalide').nullable().optional(),
  note: optionalText(1_000),
})
export type LoanBody = z.infer<typeof LoanBodySchema>
