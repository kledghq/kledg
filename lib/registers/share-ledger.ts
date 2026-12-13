/**
 * The register of registered shares as plain values (lib/registers,
 * docs/registres.md): the kinds of movement, the accounts each one moves,
 * the holdings at a day, the checks a new movement passes and the
 * percentages of the capital table. Pure and client-safe.
 *
 * The register is chronological (C. com. R228-8): a movement is dated on or
 * after the last one. Ownership passes by the inscription in the account of
 * the acquirer (CMF L211-17), so the holdings of a day are the movements of
 * that day and before. A pledge (nantissement du compte-titres, CMF
 * L211-20) leaves the shares with their holder but blocks them until its
 * release: a transfer only moves unpledged shares.
 */

export const MOVEMENT_KINDS = ['opening', 'subscription', 'transfer', 'gift', 'inheritance', 'pledge', 'pledge-release', 'cancellation'] as const
export type MovementKind = (typeof MOVEMENT_KINDS)[number]

export const MOVEMENT_LABELS: Record<MovementKind, string> = {
  opening: 'Report à l’ouverture du registre',
  subscription: 'Souscription',
  transfer: 'Cession',
  gift: 'Donation',
  inheritance: 'Transmission par succession',
  pledge: 'Nantissement',
  'pledge-release': 'Mainlevée de nantissement',
  cancellation: 'Annulation (réduction du capital)',
}

/** Which accounts a kind debits (from) and credits (to). */
export function accountsOf(kind: MovementKind): { from: boolean; to: boolean } {
  if (kind === 'opening' || kind === 'subscription') return { from: false, to: true }
  if (kind === 'transfer' || kind === 'gift' || kind === 'inheritance') return { from: true, to: true }
  return { from: true, to: false }
}

/** Kinds that change the owner of shares, with an ordre de mouvement signed by the holder. */
export const ORDER_KINDS: ReadonlySet<MovementKind> = new Set(['transfer', 'gift', 'inheritance'])

/** Kinds that change the number of shares of the company (its capital). */
export const CAPITAL_KINDS: ReadonlySet<MovementKind> = new Set(['subscription', 'cancellation'])

export interface LedgerMovement {
  id: string
  number: number
  /** yyyy-mm-dd */
  date: string
  kind: MovementKind
  fromId: string | null
  toId: string | null
  shares: number
  releasesId: string | null
}

export interface Holding {
  shares: number
  /** Shares under a pledge not released yet. */
  pledged: number
}

/** The holdings of each account after the movements dated `asOf` or before (all of them without a day). */
export function holdingsAt(movements: readonly LedgerMovement[], asOf?: string): Map<string, Holding> {
  const out = new Map<string, Holding>()
  const of = (id: string) => {
    let h = out.get(id)
    if (!h) {
      h = { shares: 0, pledged: 0 }
      out.set(id, h)
    }
    return h
  }
  for (const m of [...movements].sort((a, b) => a.number - b.number)) {
    if (asOf && m.date > asOf) continue
    if (m.kind === 'pledge') of(m.fromId as string).pledged += m.shares
    else if (m.kind === 'pledge-release') of(m.fromId as string).pledged -= m.shares
    else {
      if (m.fromId) of(m.fromId).shares -= m.shares
      if (m.toId) of(m.toId).shares += m.shares
    }
  }
  return out
}

export function totalShares(holdings: ReadonlyMap<string, Holding>): number {
  let total = 0
  for (const h of holdings.values()) total += h.shares
  return total
}

/** Shares still pledged under a pledge movement (its shares less what releases lifted). */
export function openPledge(movements: readonly LedgerMovement[], pledgeId: string): number {
  const pledge = movements.find((m) => m.id === pledgeId && m.kind === 'pledge')
  if (!pledge) return 0
  return pledge.shares - movements.filter((m) => m.kind === 'pledge-release' && m.releasesId === pledgeId).reduce((s, m) => s + m.shares, 0)
}

export interface NewMovement {
  date: string
  kind: MovementKind
  fromId: string | null
  toId: string | null
  shares: number
  releasesId: string | null
}

/**
 * The French reason a movement cannot be inscribed after `existing`, or
 * null: dated on or after the last movement, accounts of its kind, a
 * holder that has the free shares it gives, a release of an open pledge of
 * the same holder.
 */
export function movementError(existing: readonly LedgerMovement[], next: NewMovement): string | null {
  if (!Number.isSafeInteger(next.shares) || next.shares <= 0) return 'Le nombre d’actions doit être un entier positif.'
  const shape = accountsOf(next.kind)
  if (shape.from !== (next.fromId !== null)) return shape.from ? 'Indiquez le titulaire du compte débité.' : 'Ce mouvement ne débite aucun compte.'
  if (shape.to !== (next.toId !== null)) return shape.to ? 'Indiquez le titulaire du compte crédité.' : 'Ce mouvement ne crédite aucun compte.'
  if (next.fromId && next.fromId === next.toId) return 'Le cédant et le bénéficiaire doivent être différents.'
  const last = existing.reduce<string | null>((max, m) => (max === null || m.date > max ? m.date : max), null)
  if (last && next.date < last) return `Le registre est chronologique : la dernière inscription est du ${last.split('-').reverse().join('/')}, inscrivez ce mouvement à cette date ou après.`
  if (next.kind === 'opening' && existing.some((m) => m.kind !== 'opening')) return 'Le report à l’ouverture précède tout autre mouvement du registre.'
  if (next.kind !== 'opening' && existing.length === 0 && next.kind !== 'subscription') return 'Le registre est vide : commencez par les souscriptions à la constitution ou le report des comptes à l’ouverture.'
  if (next.fromId) {
    const h = holdingsAt(existing).get(next.fromId) ?? { shares: 0, pledged: 0 }
    if (next.kind === 'pledge-release') {
      const pledge = existing.find((m) => m.id === next.releasesId && m.kind === 'pledge')
      if (!pledge) return 'Indiquez le nantissement dont c’est la mainlevée.'
      if (pledge.fromId !== next.fromId) return 'La mainlevée porte sur un nantissement d’un autre titulaire.'
      const open = openPledge(existing, pledge.id)
      if (next.shares > open) return `Ce nantissement ne porte plus que sur ${open} action(s).`
    } else {
      const free = h.shares - h.pledged
      if (next.shares > free) {
        return h.pledged > 0
          ? `Le titulaire n’a que ${free} action(s) libre(s) de nantissement : une mainlevée doit précéder la cession des actions nanties.`
          : `Le titulaire n’a que ${h.shares} action(s) inscrite(s) à son compte.`
      }
    }
  }
  return null
}

/**
 * Percentages of the capital in hundredths, summing to exactly 10 000 when
 * there are shares (largest remainder): three holders of one share each get
 * 33,34 %, 33,33 % and 33,33 %, never a total above 100 %.
 */
export function percentagesOf(shares: ReadonlyMap<string, number>): Map<string, number> {
  const total = [...shares.values()].reduce((s, n) => s + Math.max(0, n), 0)
  const out = new Map<string, number>()
  if (total === 0) {
    for (const id of shares.keys()) out.set(id, 0)
    return out
  }
  const parts = [...shares.entries()].map(([id, n]) => {
    const exact = (Math.max(0, n) * 10_000) / total
    return { id, floor: Math.floor(exact), rest: exact - Math.floor(exact) }
  })
  let left = 10_000 - parts.reduce((s, p) => s + p.floor, 0)
  for (const p of [...parts].sort((a, b) => b.rest - a.rest || a.id.localeCompare(b.id))) {
    if (left <= 0) break
    if (p.rest > 0) {
      p.floor += 1
      left -= 1
    }
  }
  for (const p of parts) out.set(p.id, p.floor)
  return out
}

/** Basis points of `part` in `total` for display (0 when the total is 0), to the nearest. */
export function shareBp(part: number, total: number): number {
  return total > 0 ? Math.round((part * 10_000) / total) : 0
}

/** Whether `part` of `total` is strictly more than `thresholdBp`, in integers (25,001 % is more than 25 %, never rounded away). */
export function exceeds(part: number, total: number, thresholdBp: number): boolean {
  return total > 0 && part * 10_000 > thresholdBp * total
}
