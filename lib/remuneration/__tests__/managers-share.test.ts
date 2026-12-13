import { describe, expect, it } from 'vitest'
import { managerTreatedAsEmployee } from '@kledg/law'
import { managersShareOf } from '../managers-share'

const holders = [
  { id: 'a', names: ['Jean Dupont'], shareBp: 4_000, natural: true },
  { id: 'b', names: ['Marie-Hélène Martin', 'Marie-Hélène Durand'], shareBp: 2_000, natural: true },
  { id: 'c', names: ['Paul Petit'], shareBp: 3_000, natural: true },
  { id: 'd', names: [], shareBp: 1_000, natural: false },
]

describe('managersShareOf (CSS art. L311-3, 11°)', () => {
  it('adds the parts of every gérant named on an approval, matched by name', () => {
    const r = managersShareOf(holders, [
      { name: 'DUPONT Jean', title: 'Gérant' },
      { name: 'Marie Helene Durand', title: 'Co-gérante' },
      { name: 'Paul Petit', title: 'Commissaire aux comptes' },
    ])
    expect(r).toEqual({ managerIds: ['a', 'b'], managersBp: 6_000, directorId: 'a', directorBp: 4_000, named: true })
    // Two minority gérants holding 60 % together: the collège de gérance is majoritaire
    const treatedAsEmployee = (bp: number) => managerTreatedAsEmployee({ asOf: '2026-12-31', office: 'sarl_manager', capitalCents: 10_000, managersSharesCents: bp })
    expect(treatedAsEmployee(r.managersBp)).toMatchObject({ treatedAsEmployee: false })
    expect(treatedAsEmployee(r.directorBp ?? 0)).toMatchObject({ treatedAsEmployee: true })
  })

  it('falls back to the largest natural-person holder when no gérant is named', () => {
    expect(managersShareOf(holders, [{ name: 'Jean Dupont', title: 'Président' }])).toEqual({ managerIds: ['a'], managersBp: 4_000, directorId: 'a', directorBp: 4_000, named: false })
    expect(managersShareOf([], [])).toEqual({ managerIds: [], managersBp: 10_000, directorId: null, directorBp: null, named: false })
  })
})
