/**
 * The millésime of a form when Kledg does not hold the module of the one of
 * the year (lib/forms/millesime.ts): the nearest one held, the earlier first,
 * and the French wording every surface shows. @kledg/law 0.50.0 compiles the
 * 2067-SD and 2573-SD of 2026 only.
 */

import { describe, expect, it } from 'vitest'
import * as Releve2067_2026 from '@kledg/law/Releve2067_2026_releve'
import * as Remb2573_2026 from '@kledg/law/Remb2573_2026_demande'
import { date, integer, money } from '@kledg/law/valeurs'
import { formHeading, isOtherMillesime, millesimeLabel, millesimeWarning, nearestHeldMillesime } from '../millesime'

describe('nearestHeldMillesime', () => {
  it('keeps the millésime asked for when it is held', () => {
    expect(nearestHeldMillesime(2026, (m) => m === 2026 || m === 2025)).toEqual({ millesime: 2026, requestedMillesime: 2026 })
  })

  it('takes the nearest one held, the earlier on a tie, and null when none is held within ten years', () => {
    expect(nearestHeldMillesime(2027, (m) => m === 2026)).toEqual({ millesime: 2026, requestedMillesime: 2027 })
    expect(nearestHeldMillesime(2024, (m) => m >= 2026)).toEqual({ millesime: 2026, requestedMillesime: 2024 })
    expect(nearestHeldMillesime(2027, (m) => m === 2026 || m === 2028)).toEqual({ millesime: 2026, requestedMillesime: 2027 })
    expect(nearestHeldMillesime(2027, (m) => m === 2040)).toBeNull()
  })
})

describe('nearestHeldMillesime with the form modules', () => {
  const RELEVE_2067: Record<number, typeof Releve2067_2026> = { 2026: Releve2067_2026 }
  const DEMANDE_2573: Record<number, typeof Remb2573_2026> = { 2026: Remb2573_2026 }

  it('fills the 2067-SD of 2026 for a closing on 31 December 2026, whose form of 2027 is not published', () => {
    const held = nearestHeldMillesime(2027, (m) => m in RELEVE_2067)
    expect(held).toEqual({ millesime: 2026, requestedMillesime: 2027 })
    const zero = money(0)
    const r = RELEVE_2067[held!.millesime]!.releveDeFraisGeneraux({
      dateClotureIn: date('2026-12-31'),
      entrepriseConcerneeIn: true,
      effectifIn: integer(1),
      personnesIn: [{ ordre: integer(0), remunerations: money(6_000_000), indemnites: zero, avantagesEnNature: zero, remboursements: zero, fraisDeVoyage: zero, vehicules: zero, immeubles: zero }],
      cadeauxIn: zero,
      fraisDeReceptionIn: zero,
      resultatFiscalIn: zero,
      plusValuesDeCessionIn: zero,
      moinsValuesDeCessionIn: zero,
      deficitsAnterieursImputesIn: zero,
      depensesExercicePrecedentIn: zero,
      beneficeExercicePrecedentIn: zero,
      dureeExerciceIn: integer(12),
      dureeExercicePrecedentIn: integer(12),
    })
    expect(r.lignes).toHaveLength(1)
  })

  it('answers null when no millésime is held', () => {
    expect(nearestHeldMillesime(2027, () => false)).toBeNull()
    const held = nearestHeldMillesime(2027, (m) => m in DEMANDE_2573)
    expect(held).toMatchObject({ millesime: 2026 })
    expect(DEMANDE_2573[held!.millesime]!.demande({ creancesIn: [], imputationsIn: [] }).lignes).toEqual([])
  })
})

describe('wording', () => {
  const later = { millesime: 2026, requestedMillesime: 2027 }
  const earlier = { millesime: 2025, requestedMillesime: 2024 }
  const same = { millesime: 2026, requestedMillesime: 2026 }

  it('names the millésime used and why it is not the one of the year', () => {
    expect(formHeading('2067-SD', later)).toBe('Formulaire 2067-SD (millésime 2026, celui de 2027 n’est pas encore publié)')
    expect(formHeading('2067-SD', earlier)).toBe('Formulaire 2067-SD (millésime 2025, Kledg ne tient pas celui de 2024)')
    expect(formHeading('2572-SD', same, 'relevé')).toBe('relevé 2572-SD (millésime 2026)')
    expect(millesimeLabel(later)).toBe('2026, celui de 2027 n’est pas encore publié')
    expect([isOtherMillesime(later), isOtherMillesime(same)]).toEqual([true, false])
  })

  it('warns only when the form is of another millésime, with a no-break space before the colon', () => {
    expect(millesimeWarning('2573-SD', later)).toBe('Formulaire 2573-SD du millésime 2026, celui de 2027 n’est pas encore publié : vérifiez les cases sur le formulaire de l’année.')
    expect(millesimeWarning('2573-SD', same)).toBeNull()
  })
})
