/**
 * What the employer enters for the taxe sur les salaires of a year
 * (payroll_tax_years.data): the books hold the total of the salaries, not
 * each employee's annual base, and the brackets apply per employee
 * (CGI art. 231, 2 bis). Pure (zod only); a stored value that does not
 * parse falls back to an empty year.
 */

import { z } from 'zod'

/** Kinds of pay exempt as a whole from the taxe sur les salaires (CGI art. 231 bis D, N, R, S, U, V), one module of @kledg/law for each (lib/payroll-tax/rules.ts, EXEMPTION). */
export const PAYROLL_TAX_EXEMPT_KINDS = ['partial_activity_or_unemployment', 'cae_or_contrat_avenir', 'cfa_teacher', 'reserved_capital_increase', 'technical_industrial_centre', 'consular_school_staff'] as const
export type PayrollTaxExemptKind = (typeof PAYROLL_TAX_EXEMPT_KINDS)[number]

/** The kinds of exempt pay, as the page and the MCP tools name them. */
export const PAYROLL_TAX_EXEMPT_LABELS: Record<PayrollTaxExemptKind, string> = {
  partial_activity_or_unemployment: 'Indemnités d’activité partielle ou de chômage (CGI, art. 231 bis D)',
  cae_or_contrat_avenir: 'Contrat d’accompagnement dans l’emploi ou contrat d’avenir (CGI, art. 231 bis N)',
  cfa_teacher: 'Enseignant d’un centre de formation d’apprentis (CGI, art. 231 bis R)',
  reserved_capital_increase: 'Avantage d’une augmentation de capital réservée (CGI, art. 231 bis S)',
  technical_industrial_centre: 'Centre technique industriel (CGI, art. 231 bis U)',
  consular_school_staff: 'Personnel mis à disposition d’un établissement d’enseignement supérieur consulaire (CGI, art. 231 bis V)',
}

const cents = z.number({ error: 'Montant invalide' }).int('Montant en centimes').min(0, 'Pas de montant négatif').max(100_000_000_000, 'Montant trop élevé')
/** Turnover of a VAT group: larger than a pay. */
const groupCents = z.number({ error: 'Montant invalide' }).int('Montant en centimes').min(0, 'Pas de montant négatif').max(100_000_000_000_000, 'Montant trop élevé')

export const PayrollTaxDataSchema = z.object({
  /**
   * Annual base of each employee: the remunerations retained for the CSG on activity income (art. 231, 1), without
   * the 1,75 % abatement. With `employeeId`, an employee of the payroll of Kledg: `baseCents` is then the pay of the
   * months outside Kledg, added to the bases of its payslips (lib/payroll-tax/payslip-bases.service.ts).
   */
  employees: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        label: z.string().trim().min(1, 'Le libellé est requis').max(120),
        baseCents: cents,
        employeeId: z.string().min(1).max(40).nullable().default(null),
        /**
         * Parts of the annual base the employer qualifies as exempt (CGI art. 231 bis D, N, R, S, U, V: the whole sum),
         * by kind; the module of the article takes the exempt part off the base of the 2502.
         */
        exemptions: z
          .array(
            z.object({
              kind: z.enum(PAYROLL_TAX_EXEMPT_KINDS, { error: 'Exonération inconnue' }),
              payCents: cents,
              /**
               * Month the exempt sum was paid (yyyy-mm, in the year): taken off the base of the relevé 2501 of its
               * period too (CGI ann. II art. 142). Null: off the 2502 only.
               */
              month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois invalide (AAAA-MM)').nullable().default(null),
            }),
          )
          .max(10, '10 exonérations au plus par salarié')
          .default([]),
        /** Distinct sector the employee is permanently and exclusively assigned to (`sectors[].id`); null: common staff, or a single sector. */
        sectorId: z.string().min(1).max(40).nullable().default(null),
      }),
    )
    .max(500, '500 salariés au plus')
    .default([]),
  /**
   * Distinct sectors of activity for VAT (BOI-TPS-TS-20-30 § 180 to § 200: a sector with its own deduction
   * coefficient, an activity outside the scope of VAT, the financial sector of § 210): the receipts of the year
   * before of each sector, all and without a right to deduct, give its own rapport, applied to the pay of the staff
   * assigned to it (employees[].sectorId); the common staff takes the general rapport. Three at most, the columns of
   * the 2502. Empty: one sector.
   */
  sectors: z
    .array(
      z
        .object({
          id: z.string().min(1).max(40),
          label: z.string().trim().min(1, 'Le nom du secteur est requis').max(80),
          totalReceiptsCents: groupCents.refine((v) => v > 0, 'Indiquez les recettes du secteur'),
          nonDeductibleReceiptsCents: groupCents,
        })
        .refine((v) => v.nonDeductibleReceiptsCents <= v.totalReceiptsCents, 'Les recettes sans droit à déduction ne dépassent pas les recettes du secteur'),
    )
    .max(3, 'La déclaration 2502 compte trois secteurs au plus')
    .default([]),
  /** Association, foundation, union or mutual entitled to the abattement of art. 1679 A. */
  association: z.boolean().default(false),
  /**
   * Share of the receipts without a right to deduct entered, in percent with two decimals at most (10,4):
   * first year, receipts outside the scope of VAT the books do not read; null: from the books of the year
   * before. The liability compares it exactly with 10 % (CGI art. 231, 1), the rapport takes its whole part.
   */
  ratioPercent: z
    .number()
    .min(0)
    .max(100)
    .refine((v) => Number.isInteger(Math.round(v * 100)) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-9, 'Le rapport a deux décimales au plus.')
    .nullable()
    .default(null),
  /** Tax of the year before when Kledg does not hold it: decides the frequency of the relevés. */
  previousYearTaxCents: cents.nullable().default(null),
  /** Where the employer is established: overseas, one rate of 2,95 % or 2,55 % without the higher rates (CGI art. 231, 2 bis and 5). */
  territory: z.enum(['mainland', 'guadeloupe_martinique_reunion', 'guyane_mayotte'], { error: 'Territoire inconnu' }).default('mainland'),
  /**
   * Member of a VAT group (assujetti unique, CGI art. 231 A): the group's turnover of the year before that
   * opens a right to deduct, and its whole taxable turnover. Null: not a member.
   */
  vatGroup: z.object({ deductibleTurnoverCents: groupCents, taxableTurnoverCents: groupCents }).nullable().default(null),
  /**
   * Transfer or end of the business, or death of the employer, during the year (CGI ann. III art. 369, 4, b
   * and c): the annual return is due within sixty days or six months. Null: none.
   */
  event: z
    .object({
      kind: z.enum(['transfer_or_end', 'death'], { error: 'Événement inconnu : cession ou cessation, ou décès' }),
      date: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Date invalide (AAAA-MM-JJ)').refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00.000Z`)) && new Date(`${v}T00:00:00.000Z`).toISOString().slice(0, 10) === v, 'Date invalide (AAAA-MM-JJ)'),
    })
    .nullable()
    .default(null),
  /**
   * How the surplus of line 21 of the 2502 is used, as the employer chooses: refund (line 22), imputation on a
   * later due date (22 bis), carried to the first 2501 of next year (23), which then counts on line 18 of the
   * next 2502. Null: not said.
   */
  surplus: z.object({ refundCents: cents.default(0), imputationCents: cents.default(0), carryForwardCents: cents.default(0) }).nullable().default(null),
  note: z.string().max(2000).nullable().default(null),
})
export type PayrollTaxInput = z.input<typeof PayrollTaxDataSchema>

/**
 * What the save wrote from the computation, for the deadline calendar
 * (lib/deadlines), which reads no books: liability, frequency of the
 * relevés and amount of the year. Refreshed at every save and on the page.
 */
const PayrollTaxComputedSchema = z.object({
  liable: z.boolean(),
  frequency: z.enum(['monthly', 'quarterly', 'annual']),
  dueCents: z.number().int().min(0),
  /** The tax was computed (barème of the year known, bases entered): dueCents is the amount due, 0 included. Rows saved before it read false. */
  known: z.boolean().default(false),
  /** Tax of the year after the rapport, before franchise, décote and abattement (CGI ann. III art. 369, 5 reads it); rows saved before it read null. */
  annualTaxCents: z.number().int().min(0).nullable().default(null),
  /** An association of art. 1679 A (its abattement); rows saved before it read false. */
  association: z.boolean().default(false),
  /** Transfer, end of business or death of the year (the annual return is due early); rows saved before it read null. */
  event: z.object({ kind: z.enum(['transfer_or_end', 'death']), date: z.string() }).nullable().default(null),
})
export type PayrollTaxComputed = z.infer<typeof PayrollTaxComputedSchema>

const StoredPayrollTaxSchema = PayrollTaxDataSchema.extend({ computed: PayrollTaxComputedSchema.nullable().default(null) })
export type PayrollTaxData = z.infer<typeof PayrollTaxDataSchema>

export function parsePayrollTaxData(json: unknown): PayrollTaxData & { computed: PayrollTaxComputed | null } {
  const parsed = StoredPayrollTaxSchema.safeParse(json ?? {})
  return parsed.success ? parsed.data : StoredPayrollTaxSchema.parse({})
}
