/** The cap of the versement mobilité rate shown next to the population (CGCT art. L2333-67). */

import { describe, expect, it } from 'vitest'
import { mobilityRateCapHint } from '../mobility'

describe('mobilityRateCapHint', () => {
  it('gives the general cap of the population on the day', () => {
    expect(mobilityRateCapHint('2026-06-01', 50_000)).toBe('Taux maximal pour cette population\u00a0: 0,55\u202f%, hors majorations (CGCT, art. L2333-67).')
    expect(mobilityRateCapHint('2026-06-01', 500_000)).toMatch(/: 1\u202f%/)
    expect(mobilityRateCapHint('2026-06-01', 5_000)).toMatch(/^Pas de versement mobilité/)
    expect(mobilityRateCapHint('2026-06-01', null)).toBeUndefined()
  })
})
