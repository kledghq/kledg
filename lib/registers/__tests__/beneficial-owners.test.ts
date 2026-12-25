/**
 * The beneficial owners derived from the share register and the controls
 * entered (beneficial-owners.ts; CMF L561-2-2, R561-1): direct holdings
 * strictly above the threshold, indirect holdings and votes entered,
 * control by other means, the legal representative when no one qualifies,
 * and the history of the changes to declare (R561-55). Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { fingerprintOf, ownerHistory, ownersAt, type BoControl, type BoInput } from '../beneficial-owners'
import type { LedgerMovement } from '../share-ledger'

const person = (key: string, name: string) => ({ key, personId: null, name })
const claire = person('claire', 'Claire Martin')
const bob = person('bob', 'Bob Smith')
const dan = person('dan', 'Dan Petit')

const mv = (n: number, date: string, kind: LedgerMovement['kind'], fromId: string | null, toId: string | null, shares: number): LedgerMovement => ({ id: `m${n}`, number: n, date, kind, fromId, toId, shares, releasesId: null })

const base = (movements: LedgerMovement[], controls: BoControl[] = []): BoInput => ({
  movements,
  holders: [
    { shareholderId: 'claire', name: claire.name, kind: 'natural', person: claire },
    { shareholderId: 'bob', name: bob.name, kind: 'natural', person: bob },
    { shareholderId: 'holding', name: 'Holding Martin SAS', kind: 'legal', person: null },
  ],
  controls,
  representatives: [{ person: dan, title: 'président', legalPerson: false, from: '2024-03-01', to: null }],
  lawAsOf: '2026-12-14',
})

describe('ownersAt', () => {
  it('reads the threshold of 25 %, strictly, from Monetaire_et_financier_r561_1.parDetention of @kledg/law (CMF R561-1)', () => {
    // 5 % directly and 20 % indirectly: 25 % exactly, not more (a sum of floats rounded before the law compares)
    const movements = [mv(1, '2024-03-01', 'subscription', null, 'claire', 950), mv(2, '2024-03-01', 'subscription', null, 'bob', 50)]
    const indirect: BoControl = { id: 'c1', person: bob, criterion: 'indirect-capital', percentBp: 2000, description: null, nationality: null, startedOn: '2024-03-01', endedOn: null }
    expect(ownersAt(base(movements, [indirect]), '2024-03-01').owners.map((o) => o.name)).toEqual(['Claire Martin'])
    const more: BoControl = { ...indirect, percentBp: 2001 }
    expect(ownersAt(base(movements, [more]), '2024-03-01').owners.map((o) => o.name).sort()).toEqual(['Bob Smith', 'Claire Martin'])
    const votes: BoControl = { id: 'v1', person: bob, criterion: 'votes', percentBp: 2500, description: null, nationality: null, startedOn: '2024-03-01', endedOn: null }
    expect(ownersAt(base(movements, [votes]), '2024-03-01').owners.map((o) => o.name)).toEqual(['Claire Martin'])
  })

  it('names the sole associé of a SASU, by capital and by votes', () => {
    const at = ownersAt(base([mv(1, '2024-03-01', 'subscription', null, 'claire', 1000)]), '2024-03-01')
    expect(at.fallback).toBe(false)
    expect(at.owners.map((o) => [o.name, o.criteria.map((c) => c.kind)])).toEqual([['Claire Martin', ['capital', 'votes']]])
    expect(at.owners[0].criteria[0].text).toBe('Détient 100 % du capital (100 % directement)')
  })

  it('marks the holder of the majority of the votes as controlling the company (Ccom_l233_16.controle of @kledg/law, C. com. L233-16 II 1°)', () => {
    const sole = ownersAt(base([mv(1, '2024-03-01', 'subscription', null, 'claire', 1000)]), '2024-03-01')
    expect(sole.owners[0].criteria.find((c) => c.kind === 'votes')?.controlsCompany).toBe('majority')
    const split = ownersAt(base([mv(1, '2024-03-01', 'subscription', null, 'claire', 500), mv(2, '2024-03-01', 'subscription', null, 'bob', 500)]), '2024-03-01')
    expect(split.owners.every((o) => o.criteria.every((c) => c.controlsCompany === undefined))).toBe(true)
  })

  it('leaves out exactly 25 % and keeps anything above', () => {
    const exactly = ownersAt(base([mv(1, '2024-03-01', 'subscription', null, 'claire', 750), mv(2, '2024-03-01', 'subscription', null, 'bob', 250)]), '2024-03-01')
    expect(exactly.owners.map((o) => o.name)).toEqual(['Claire Martin'])
    const above = ownersAt(base([mv(1, '2024-03-01', 'subscription', null, 'claire', 7499), mv(2, '2024-03-01', 'subscription', null, 'bob', 2501)]), '2024-03-01')
    expect(above.owners.map((o) => o.name)).toEqual(['Bob Smith', 'Claire Martin'])
  })

  it('asks for the persons behind a legal holder above the threshold, then counts the indirect holding entered', () => {
    const movements = [mv(1, '2024-03-01', 'subscription', null, 'holding', 600), mv(2, '2024-03-01', 'subscription', null, 'bob', 400)]
    const gap = ownersAt(base(movements), '2024-03-01')
    expect(gap.gaps[0]).toMatch(/Holding Martin SAS détient 60 % du capital/)
    // Claire holds 50 % of the holding: 30 % of the company, indirectly
    const indirect: BoControl = { id: 'c1', person: claire, criterion: 'indirect-capital', percentBp: 3000, description: null, nationality: 'française', startedOn: '2024-03-01', endedOn: null }
    const at = ownersAt(base(movements, [indirect]), '2024-03-01')
    expect(at.gaps).toEqual([])
    const c = at.owners.find((o) => o.name === 'Claire Martin')
    expect(c?.criteria[0]).toMatchObject({ kind: 'capital', bp: 3000, directBp: null, indirectBp: 3000 })
    expect(c?.nationality).toBe('française')
  })

  it('counts votes entered and control by other means', () => {
    const movements = [mv(1, '2024-03-01', 'subscription', null, 'claire', 900), mv(2, '2024-03-01', 'subscription', null, 'bob', 100)]
    const controls: BoControl[] = [
      { id: 'v', person: bob, criterion: 'votes', percentBp: 4000, description: null, nationality: null, startedOn: '2024-03-01', endedOn: null },
      { id: 'd', person: dan, criterion: 'de-facto-control', percentBp: null, description: 'pacte d’associés', nationality: null, startedOn: '2025-01-01', endedOn: null },
    ]
    const at = ownersAt(base(movements, controls), '2025-02-01')
    expect(at.owners.map((o) => [o.name, o.criteria.map((c) => c.kind)])).toEqual([
      ['Bob Smith', ['votes']],
      ['Claire Martin', ['capital', 'votes']],
      ['Dan Petit', ['control']],
    ])
  })

  it('falls back on the président when no one qualifies (R561-1, al. 2)', () => {
    const movements = [1, 2, 3, 4, 5].map((i) => mv(i, '2024-03-01', 'subscription', null, i % 2 ? 'claire' : 'bob', 200))
    // Claire 600 of 1 000 is above: change to five equal holders through a third legal holder
    const equal = [mv(1, '2024-03-01', 'subscription', null, 'claire', 250), mv(2, '2024-03-01', 'subscription', null, 'bob', 250), mv(3, '2024-03-01', 'subscription', null, 'holding', 250), mv(4, '2024-03-01', 'subscription', null, 'other', 250)]
    expect(ownersAt(base(movements), '2024-03-01').fallback).toBe(false)
    const at = ownersAt(base(equal), '2024-03-01')
    expect(at.fallback).toBe(true)
    expect(at.owners.map((o) => [o.name, o.criteria[0].text])).toEqual([['Dan Petit', 'Représentant légal (président)']])
  })
})

describe('ownerHistory', () => {
  it('opens a period at each change of the persons or of their control, keeping since when each one is an owner', () => {
    const movements = [
      mv(1, '2024-03-01', 'subscription', null, 'claire', 1000),
      // Same owners after a small transfer: Claire still above, Bob not yet
      mv(2, '2025-01-15', 'transfer', 'claire', 'bob', 100),
      // Bob above 25 %: a change to declare
      mv(3, '2026-04-10', 'transfer', 'claire', 'bob', 200),
    ]
    const history = ownerHistory(base(movements), '2026-12-31')
    expect(history.map((p) => [p.effectiveOn, p.endsOn, p.owners.map((o) => `${o.name} ${o.since}`)])).toEqual([
      ['2024-03-01', '2025-01-14', ['Claire Martin 2024-03-01']],
      ['2025-01-15', '2026-04-09', ['Claire Martin 2024-03-01']],
      ['2026-04-10', null, ['Bob Smith 2026-04-10', 'Claire Martin 2024-03-01']],
    ])
    // The extent of control changed (100 % to 90 %): a period of its own, as the declaration states it
    expect(fingerprintOf(history[0].owners)).not.toBe(fingerprintOf(history[1].owners))
  })

  it('ignores what is dated after today', () => {
    const history = ownerHistory(base([mv(1, '2024-03-01', 'subscription', null, 'claire', 1000), mv(2, '2027-01-02', 'transfer', 'claire', 'bob', 500)]), '2026-12-31')
    expect(history).toHaveLength(1)
  })
})
