/**
 * Stakes taken during the fiscal year that the report to the associés
 * mentions (C. com. art. L233-6 al. 1, LEGIARTI000006229196, one wording
 * since 21 September 2000): "Lorsqu'une société a pris, au cours d'un
 * exercice, une participation dans une société ayant son siège social sur
 * le territoire de la République française représentant plus du vingtième,
 * du dixième, du cinquième, du tiers ou de la moitié du capital de cette
 * société ou s'est assuré le contrôle d'une telle société, il en est fait
 * mention dans le rapport présenté aux associés sur les opérations de
 * l'exercice".
 *
 * Kledg does not hold the share of the capital of the participations it
 * books (accounts 261 and 266 carry amounts): the user gives, per company,
 * the share held at the opening and at the closing of the year. A stake
 * "was taken" when the share held at the closing exceeds a fraction it did
 * not exceed at the opening; "plus du" is strict, and the third is exact
 * (three times the share against the whole).
 *
 * Pure, and imported by the approval form through the pack: the fractions
 * are local, and the tests compare every outcome with the Catala rule of
 * @kledg/law (`stakeTaken`).
 */

export const STAKE_THRESHOLDS = [
  { id: 'twentieth', label: 'le vingtième', of: 'du vingtième', numerator: 1, denominator: 20 },
  { id: 'tenth', label: 'le dixième', of: 'du dixième', numerator: 1, denominator: 10 },
  { id: 'fifth', label: 'le cinquième', of: 'du cinquième', numerator: 1, denominator: 5 },
  { id: 'third', label: 'le tiers', of: 'du tiers', numerator: 1, denominator: 3 },
  { id: 'half', label: 'la moitié', of: 'de la moitié', numerator: 1, denominator: 2 },
] as const

export type StakeThresholdId = (typeof STAKE_THRESHOLDS)[number]['id']

export interface StakeInput {
  /** Name of the company held. */
  company: string | null
  /** Its registered office is in France. */
  seatInFrance: boolean
  /** Share of its capital held at the opening of the year, in percent. */
  openingPercent: number
  /** Share of its capital held at the closing of the year, in percent. */
  closingPercent: number
  /** Control of the company was taken during the year (C. com. L233-3). */
  controlTaken: boolean
}

export interface StakeOutcome {
  /** Fractions the share exceeds at the closing and did not exceed at the opening, lowest first. */
  crossed: StakeThresholdId[]
  /** Highest fraction the share held at the closing exceeds; null below a twentieth. */
  exceeded: StakeThresholdId | null
  /** The report mentions the stake: French seat, and a fraction crossed or control taken. */
  mentionRequired: boolean
}

/** A share in percent (two decimals at most) as basis points. */
export const basisPointsOf = (percent: number): number => Math.round(percent * 100)

const exceeds = (basisPoints: number, t: (typeof STAKE_THRESHOLDS)[number]) => basisPoints * t.denominator > 10_000 * t.numerator

/** The fractions of L233-6 a stake crossed during the year, and whether the report mentions it. */
export function stakeOutcome(stake: Pick<StakeInput, 'seatInFrance' | 'openingPercent' | 'closingPercent' | 'controlTaken'>): StakeOutcome {
  const opening = basisPointsOf(stake.openingPercent)
  const closing = basisPointsOf(stake.closingPercent)
  const crossed = STAKE_THRESHOLDS.filter((t) => exceeds(closing, t) && !exceeds(opening, t)).map((t) => t.id)
  const exceeded = [...STAKE_THRESHOLDS].reverse().find((t) => exceeds(closing, t))?.id ?? null
  return { crossed, exceeded, mentionRequired: stake.seatInFrance && (crossed.length > 0 || stake.controlTaken) }
}

/** "12,5 %": a share in percent, French decimal comma, no-break space before the sign. */
export const percentFr = (percent: number): string => `${String(Math.round(percent * 100) / 100).replace('.', ',')} %`

const joinFr = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`)

/**
 * The mention of a stake in the report, in French; null when the text asks
 * for none (seat outside France, or no fraction crossed and no control taken).
 */
export function stakeMention(stake: StakeInput): string | null {
  const outcome = stakeOutcome(stake)
  if (!outcome.mentionRequired) return null
  const name = stake.company ?? ''
  const shares = `sa part du capital est passée de ${percentFr(stake.openingPercent)} à l'ouverture de l'exercice à ${percentFr(stake.closingPercent)} à la clôture`
  if (outcome.crossed.length === 0) {
    return `Au cours de l'exercice, la société s'est assuré le contrôle de la société ${name}, dont le siège social est en France ; ${shares}.`
  }
  const fractions = joinFr(outcome.crossed.map((id) => STAKE_THRESHOLDS.find((t) => t.id === id)!.of))
  const control = stake.controlTaken ? ' La société s’en est assuré le contrôle au cours de l’exercice.' : ''
  return `Au cours de l'exercice, la société a pris une participation dans la société ${name}, dont le siège social est en France, représentant plus ${fractions} du capital de cette société : ${shares}.${control}`
}
