/** Formatting shared by the payroll page and its cards. */

export const LOAD_ERROR = 'La paie ne s’est pas chargée. Réessayez dans un instant.'

/** "0,75" to 75 basis points; null when the text is not a rate with two decimals at most. */
export function parseRateBp(text: string): number | null {
  const typed = text.trim().replace(',', '.')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(typed)) return null
  const bp = Math.round(Number(typed) * 100)
  return bp <= 10_000 ? bp : null
}

/** Hours or days, French decimals. */
export const hours = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })

export const formatRate = (bp: number | null) => (bp === null ? '' : `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 3 })} %`)
export const rateInput = (bp: number) => (bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2, useGrouping: false })

/** "7,5" to 7.5; null when it is not a non-negative number. */
export function parseDecimal(text: string): number | null {
  const typed = text.trim().replace(',', '.')
  if (typed === '') return 0
  if (!/^\d+(\.\d+)?$/.test(typed)) return null
  return Number(typed)
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
/** 2026-03 to "mars 2026". */
export const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
