/**
 * What a VAT return asks and the books do not hold, typed by the user for
 * a period (vat_return_adjustments, docs/declarations-tva.md). Pure: the
 * stored row as the computation takes it (compute.ts, `adjustments`), and
 * the lines a form lets the user type (forms.ts, TYPED_BASE_LINES).
 *
 * - the energy excise credit found (line X4), imputed on the VAT on line
 *   X5 "dans la limite de la TVA due", and the excise due (line Z4,
 *   carried to Z5), of the consumers of energy;
 * - the taxes assimilées: total of annex 3310 A on CA3 line 29, total of
 *   lines 36 to 94 on CA12 line 55;
 * - CA3: the option for the consolidated payment of a group (CGI art.
 *   1693 ter): the credit of line 25 goes to line AA, the total of lines
 *   28 + 29 + Z5 to line AB, paid by the head of the group;
 * - the bases of the lines of operations the books cannot tell.
 * Notices 3310-NOT-CA3-SD n° 50449#29 and 3517-S-NOT-SD n° 51306#18; the
 * totals are computed by the scopes of the forms (`decompteTva` of Ca3_2026_cadre_b, the cadres of Ca12_2026_*)
 * (compute.ts).
 *
 * A null amount is not answered: its line stays to fill by hand. Amounts
 * in cents; the form takes them rounded to the euro.
 */

import type { VatReturnAdjustments } from './compute'
import { TYPED_BASE_LINES } from './forms'
import type { VatForm } from './periods'

/** The adjustments of a period as stored and as the page edits them, in cents. */
export interface StoredVatAdjustments {
  exciseCreditCents: number | null
  exciseDueCents: number | null
  assimilatedTaxesCents: number | null
  groupMember: boolean
  /** Line code to cents, only the lines typed. */
  baseLines: Record<string, number>
}

export const EMPTY_VAT_ADJUSTMENTS: StoredVatAdjustments = { exciseCreditCents: null, exciseDueCents: null, assimilatedTaxesCents: null, groupMember: false, baseLines: {} }

/** Codes of the lines a form lets the user type. */
export const typedBaseLineCodes = (form: VatForm): string[] => TYPED_BASE_LINES[form].map((line) => line.code)

/** The typed bases of a stored JSON value: the known codes of the form with a non-negative whole number of cents. */
export function parseBaseLines(form: VatForm, value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const out: Record<string, number> = {}
  for (const code of typedBaseLineCodes(form)) {
    const cents = (value as Record<string, unknown>)[code]
    if (typeof cents === 'number' && Number.isSafeInteger(cents) && cents >= 0) out[code] = cents
  }
  return out
}

/** Nothing typed: the row is not kept. */
export function isEmptyAdjustments(adjustments: StoredVatAdjustments): boolean {
  return (
    adjustments.exciseCreditCents === null &&
    adjustments.exciseDueCents === null &&
    adjustments.assimilatedTaxesCents === null &&
    !adjustments.groupMember &&
    Object.keys(adjustments.baseLines).length === 0
  )
}

/** What the computation takes: the payment group only on a CA3 (the CA12 has no line AA or AB). */
export function toComputeAdjustments(form: VatForm, stored: StoredVatAdjustments | null): VatReturnAdjustments | undefined {
  if (!stored) return undefined
  return {
    exciseCreditCents: stored.exciseCreditCents,
    exciseDueCents: stored.exciseDueCents,
    assimilatedTaxesCents: stored.assimilatedTaxesCents,
    groupMember: form === 'CA3' && stored.groupMember,
    baseLines: parseBaseLines(form, stored.baseLines),
  }
}
