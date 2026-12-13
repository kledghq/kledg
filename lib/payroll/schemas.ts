/**
 * Input of the payroll draft (docs/paie.md): an employee with the contract
 * the payslips are computed from, and the values of a month that
 * @kledg/law takes as inputs. Pure (zod only), usable on both sides.
 */

import { z } from 'zod'
import { calendarDay, centsField } from '@/lib/api/zod-fields'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
export const monthField = z.string({ error: 'Le mois est requis' }).regex(MONTH, 'Mois invalide (AAAA-MM)')

const name = (label: string) => z.string({ error: `${label} est requis` }).trim().min(1, `${label} est requis`).max(100, '100 caractères au maximum')
const basisPoints = (max: number, message: string) => z.number({ error: message }).int(message).min(0, message).max(max, message)

export const CreateEmployeeBodySchema = z
  .object({
    firstName: name('Le prénom'),
    lastName: name('Le nom'),
    jobTitle: z.string().trim().max(120, '120 caractères au maximum').nullable().optional().transform((v) => (v ? v : null)),
    contract: z.object({
      kind: z.enum(['permanent', 'fixed_term'], { error: 'Type de contrat inconnu : CDI ou CDD' }).default('permanent'),
      executive: z.boolean().default(false),
      startDate: calendarDay('Date d’embauche invalide'),
      endDate: calendarDay('Date de fin invalide').nullable().default(null),
      monthlyGrossCents: centsField({ min: 0, negative: 'Le salaire brut ne peut pas être négatif' }),
      workingTimeShare: z.number({ error: 'Temps de travail invalide' }).gt(0, 'Temps de travail invalide').max(1, 'Le temps de travail est au plus un temps plein').default(1),
      withholdingRateBp: basisPoints(4_300, 'Taux de prélèvement à la source invalide').nullable().default(null),
    }),
  })
  .refine((b) => b.contract.endDate === null || b.contract.endDate >= b.contract.startDate, { message: 'La date de fin précède la date d’embauche', path: ['contract', 'endDate'] })
  .refine((b) => b.contract.kind === 'fixed_term' || b.contract.endDate === null, { message: 'Un CDI n’a pas de date de fin', path: ['contract', 'endDate'] })
export type CreateEmployeeBody = z.input<typeof CreateEmployeeBodySchema>

export const PayPeriodSettingsSchema = z.object({
  hourlySmicCents: centsField({ min: 1, max: 100_000, invalid: 'SMIC horaire invalide' }),
  headcount: z.number({ error: 'Effectif invalide' }).int('Effectif invalide').min(0, 'Effectif invalide').max(1_000_000, 'Effectif invalide'),
  elevenOrMore: z.boolean().default(false),
  accidentRateBp: basisPoints(10_000, 'Taux AT/MP invalide'),
  mobilityRateBp: basisPoints(10_000, 'Taux de versement mobilité invalide').default(0),
  mobilityPopulation: z.number({ error: 'Population invalide' }).int('Population invalide').min(0, 'Population invalide').max(100_000_000, 'Population invalide').nullable().default(null),
})
export type PayPeriodSettings = z.infer<typeof PayPeriodSettingsSchema>

export const PayPeriodQuerySchema = z.object({ month: monthField })

export const ComputePayPeriodBodySchema = z.object({ month: monthField, settings: PayPeriodSettingsSchema })
export type ComputePayPeriodBody = z.input<typeof ComputePayPeriodBodySchema>

export const PayrollEntryBodySchema = z.object({ month: monthField })
export type PayrollEntryBody = z.input<typeof PayrollEntryBodySchema>
