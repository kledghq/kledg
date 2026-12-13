/**
 * Gifts of very low value per beneficiary and per year. Pure module: the
 * line editor (a client component) and the server run it.
 *
 * CGI ann. IV art. 28-00 A (version in force since 12 June 2021,
 * LEGIARTI000043644622): goods of very low value are those "dont la valeur
 * unitaire n'excède pas 73 € toutes taxes comprises par objet et par an pour
 * un même bénéficiaire" (69 € from 13 June 2016, 65 € before). Their VAT
 * stays deductible (CGI ann. II art. 206, IV, 2, 3°); above, it is not.
 *
 * A gift line may name its beneficiary (expense_lines.giftBeneficiary). The
 * gifts of a calendar year to the same beneficiary are then added up: the
 * gift lines of the report being computed, plus those of the company's
 * validated reports (`baselines`, read by the server). The ceiling of
 * vat-recovery.ts applies to that total, so every gift of the year to that
 * beneficiary loses its deduction once the total exceeds it. Names are
 * compared without case, accents or extra spaces. A line without a
 * beneficiary is checked alone (vat-recovery.ts, reason
 * "gift-no-beneficiary").
 */

import { EXPENSE_CATEGORIES, type ExpenseCategory } from './categories'

/** The beneficiary as stored: trimmed, inner spaces collapsed; null when empty. */
export function giftBeneficiaryName(value: string | null | undefined): string | null {
  const name = (value ?? '').replace(/\s+/g, ' ').trim()
  return name === '' ? null : name
}

/** Key of a beneficiary in a calendar year: case, accents and spaces ignored. */
export function giftYearKey(date: string, beneficiary: string): string {
  const name = beneficiary
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
  return `${date.slice(0, 4)}:${name}`
}

/** Whether a category follows the gift rule (CGI ann. II art. 206, IV, 2, 3°). */
export function isGiftCategory(category: ExpenseCategory): boolean {
  return EXPENSE_CATEGORIES[category]?.vatRule === 'gift'
}

interface GiftLine {
  kind: 'EXPENSE' | 'MILEAGE'
  date: string
  category: ExpenseCategory
  amountInclTaxCents: number
  giftBeneficiary?: string | null
  giftYearTotalInclTaxCents?: number | null
}

/**
 * Sets giftYearTotalInclTaxCents on each gift line with a beneficiary: its
 * baseline (gifts of that beneficiary and year in other validated reports)
 * plus every gift line of `lines` to the same beneficiary in the same year.
 * Other lines get null. Returns new line objects.
 */
export function assignGiftTotals<T extends GiftLine>(lines: readonly T[], baselines: Readonly<Record<string, number>>): T[] {
  const keyOf = (line: T): string | null => {
    const name = giftBeneficiaryName(line.giftBeneficiary)
    return line.kind === 'EXPENSE' && name && isGiftCategory(line.category) ? giftYearKey(line.date, name) : null
  }
  const totals = new Map<string, number>()
  for (const line of lines) {
    const key = keyOf(line)
    if (key) totals.set(key, (totals.get(key) ?? baselines[key] ?? 0) + Math.max(0, line.amountInclTaxCents))
  }
  return lines.map((line) => {
    const key = keyOf(line)
    return { ...line, giftYearTotalInclTaxCents: key ? (totals.get(key) as number) : null }
  })
}
