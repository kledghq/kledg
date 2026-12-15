/**
 * The millésime of a form when @kledg/law does not hold the one of the year
 * (lib/forms/millesime.ts): the nearest one held, the earlier first, and the
 * French wording every surface shows. @kledg/law 0.25.0 holds the 2067-SD,
 * 2573-SD and 2069-RCI-SD of 2026 only.
 */

import { describe, expect, it } from 'vitest'
import { form2067Lines, form2573Lines } from '@kledg/law'
import { formHeading, isOtherMillesime, millesimeLabel, millesimeWarning, nearestHeldMillesime, readNearestMillesime } from '../millesime'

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

describe('readNearestMillesime', () => {
  it('fills the 2067-SD of 2026 for a closing on 31 December 2026, whose form of 2027 is not published', () => {
    const law = readNearestMillesime(2027, (millesime) =>
      form2067Lines({ millesime, closingDate: '2026-12-31', employees: 1, persons: [{ payCents: 6_000_000, benefitsInKindCents: 0 }], giftsCents: 0, receptionCents: 0, taxableResultCents: 0, priorDeficitsSetOffCents: 0 }),
    )
    expect(law).toMatchObject({ available: true, millesime: 2026, requestedMillesime: 2027 })
    expect(law?.lines).toHaveLength(1)
  })

  it('answers null when no millésime is held', () => {
    expect(readNearestMillesime(2027, (millesime) => ({ available: false as const, millesime }))).toBeNull()
    expect(readNearestMillesime(2027, (millesime) => form2573Lines({ millesime, claims: [] }))).toMatchObject({ millesime: 2026 })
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
