/**
 * Rules of analytic allocations on plain values (#197, docs/analytique.md),
 * shared by the services, the entry page and the MCP tools. No imports: the
 * client uses it too.
 *
 * - Only income and expense lines are split: accounts of class 6 (charges)
 *   and 7 (produits). Analytic accounting splits the result; balance sheet
 *   accounts (classes 1 to 5) are not costs or revenues of a project.
 * - The amount of a line is its debit minus its credit, in cents. On one
 *   axis, the shares of a line add up to that amount exactly: a line is
 *   fully given to its tags, or not tagged at all on the axis (its amount
 *   then shows as "sans étiquette" in the report).
 * - A split in percent works in hundredths of a percent; each share is
 *   rounded toward zero and the last one takes the remainder, so the shares
 *   always add up to the line (the same rule as every allocation of an
 *   amount in Kledg, docs/conventions.md#money).
 */

/** Classes of the accounts whose lines can be tagged. */
export const ANALYTIC_ACCOUNT_CLASSES = ['6', '7'] as const

/** Bounds that keep the data of one company reasonable. */
export const MAX_ANALYTIC_AXES = 20
export const MAX_TAGS_PER_AXIS = 500
export const MAX_SHARES_PER_AXIS = 20
export const ANALYTIC_NAME_MAX = 80

/** Whether the lines of this account can be tagged (class 6 or 7). */
export function isAnalyticAccount(code: string): boolean {
  return (ANALYTIC_ACCOUNT_CLASSES as readonly string[]).includes(code.charAt(0))
}

/** Side of an account in the analytic result. */
export function analyticSideOf(code: string): 'charges' | 'produits' | null {
  if (code.startsWith('6')) return 'charges'
  if (code.startsWith('7')) return 'produits'
  return null
}

/** Amount of a line for the allocations: debit minus credit, in cents. */
export function lineAmountCents(debitCents: number, creditCents: number): number {
  return debitCents - creditCents
}

/** Hundredths of a percent of a percentage with two decimals at most, or null. */
export function basisPointsOf(percent: number): number | null {
  if (!Number.isFinite(percent)) return null
  const basisPoints = Math.round(percent * 100)
  // Refuses a third decimal (12.345 %) instead of rounding it silently
  if (Math.abs(basisPoints - percent * 100) > 1e-6) return null
  return basisPoints
}

/**
 * Cents of each share of `totalCents` given in hundredths of a percent
 * (adding up to 10 000): rounded toward zero, the remainder on the last
 * share. Throws when the percentages do not add up to 100.
 */
export function splitByBasisPoints(totalCents: number, basisPoints: number[]): number[] {
  if (basisPoints.length === 0) return []
  const sum = basisPoints.reduce((a, b) => a + b, 0)
  if (sum !== 10_000) throw new RangeError(`percentages add up to ${sum / 100}`)
  const shares = basisPoints.map((bp) => Math.trunc((totalCents * bp) / 10_000))
  const allocated = shares.slice(0, -1).reduce((a, b) => a + b, 0)
  shares[shares.length - 1] = totalCents - allocated
  return shares
}

/** Percentage of a share of a line, for display (two decimals). */
export function shareToPercent(shareCents: number, lineCents: number): number {
  if (lineCents === 0) return 0
  return Math.round((shareCents / lineCents) * 10_000) / 100
}

export interface ShareInput {
  tagId: string
  /** Share in cents, in the direction of the line (positive: a part of the line). */
  amountCents?: number
  /** Share in percent of the line, two decimals at most. */
  percent?: number
}

/**
 * Cents of each share of a line on one axis, stored like the line (debit
 * minus credit), or a French message saying what is wrong. Shares are all
 * in amounts or all in percent; amounts are given as positive parts of the
 * line, whatever its side.
 */
export function sharesInCents(lineCents: number, shares: ShareInput[]): { cents: number[] } | { error: string; mismatch?: true } {
  if (shares.length === 0) return { cents: [] }
  if (lineCents === 0) return { error: 'la ligne est à zéro : il n’y a rien à répartir' }
  const tagIds = new Set(shares.map((s) => s.tagId))
  if (tagIds.size !== shares.length) return { error: 'une étiquette apparaît deux fois' }
  const inPercent = shares.every((s) => s.percent !== undefined && s.amountCents === undefined)
  const inAmounts = shares.every((s) => s.amountCents !== undefined && s.percent === undefined)
  if (!inPercent && !inAmounts) return { error: 'indiquez toutes les parts en montant, ou toutes en pourcentage' }
  const sign = lineCents < 0 ? -1 : 1
  if (inPercent) {
    const basisPoints: number[] = []
    for (const share of shares) {
      const bp = basisPointsOf(share.percent!)
      if (bp === null || bp <= 0) return { error: 'chaque pourcentage est positif, avec deux décimales au plus' }
      basisPoints.push(bp)
    }
    const total = basisPoints.reduce((a, b) => a + b, 0)
    if (total !== 10_000) return { error: `les pourcentages font ${total / 100} %, et non 100 %` }
    const cents = splitByBasisPoints(lineCents, basisPoints)
    if (cents.some((c) => c === 0)) return { error: 'une part arrondie au centime est nulle : réduisez le nombre d’étiquettes' }
    return { cents }
  }
  const parts = shares.map((s) => s.amountCents!)
  if (parts.some((c) => !Number.isSafeInteger(c) || c <= 0)) return { error: 'chaque part est un montant positif, en centimes' }
  const total = parts.reduce((a, b) => a + b, 0)
  if (total !== Math.abs(lineCents)) return { error: 'les parts ne font pas le montant de la ligne', mismatch: true }
  return { cents: parts.map((c) => c * sign) }
}

/** Messages and audit action shared by the services and the rule executor, kept here so the executor imports no service. */
export const AXIS_NOT_FOUND = 'Axe analytique introuvable'
export const TAG_NOT_FOUND = 'Étiquette introuvable'
export const KEY_NOT_FOUND = 'Clé de répartition introuvable'
export const ANALYTIC_CHANGE_ACTION = 'ANALYTIC_ALLOCATIONS_UPDATE'

/** The split of an allocation key as shares in percent (stored in hundredths of a percent). */
export function keyToShares(key: { shares: Array<{ tagId: string; basisPoints: number }> }): ShareInput[] {
  return key.shares.map((s) => ({ tagId: s.tagId, percent: s.basisPoints / 100 }))
}
