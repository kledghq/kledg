/**
 * The highest rate of versement mobilité the mobility authority may vote for its population (CGCT art. L2333-67,
 * @kledg/law mobilityPaymentMaxRate), shown next to the rate of the month. The higher caps of an authority that
 * decided a dedicated infrastructure, that may increase its rate or that holds a tourist commune are not asked:
 * the hint gives the general cap. The payslip checks the rate with mobilityPayment (lib/payroll/compute-payslip.ts).
 * Pure, client-safe.
 */

import { mobilityPaymentMaxRate } from '@kledg/law'
import { formatBp } from '@/lib/utils/law-format'

/** The hint of the population field on `asOf`; undefined when no population is given. */
export function mobilityRateCapHint(asOf: string, population: number | null): string | undefined {
  if (population === null || !Number.isInteger(population) || population < 0) return undefined
  const cap = mobilityPaymentMaxRate({ asOf, population })
  if (!cap.applicable) return 'Taux maximal non connu de Kledg à cette date (CGCT, art. L2333-67).'
  return cap.maxRateBp === 0
    ? 'Pas de versement mobilité pour cette population, sauf commune touristique (CGCT, art. L2333-67).'
    : `Taux maximal pour cette population\u00a0: ${formatBp(cap.maxRateBp)}, hors majorations (CGCT, art. L2333-67).`
}
