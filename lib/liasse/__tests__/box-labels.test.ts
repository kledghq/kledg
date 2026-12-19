import { describe, expect, it } from 'vitest'
import { formBoxLabel, formBoxWithLabel } from '../box-labels'

describe('formBoxWithLabel', () => {
  it('names box FL of the 2052-SD with the label the form prints', () => {
    expect(formBoxWithLabel('2052', 'FL', '2025-12-31')).toBe("2052 FL, Chiffres d'affaires nets")
  })

  it('follows the millésime: FZ is « Charges sociales » in 2025, « Cotisations sociales » in 2026', () => {
    expect(formBoxLabel('2052', 'FZ', 2025)).toBe('Charges sociales')
    expect(formBoxLabel('2052', 'FZ', 2026)).toBe('Cotisations sociales')
  })

  it('takes the nearest millésime held for a later closing', () => {
    expect(formBoxWithLabel('2051', 'DL', '2031-06-30')).toBe('2051 DL, TOTAL (I)')
  })

  it('gives the code alone for a box the law has no label for (a renvoi)', () => {
    expect(formBoxWithLabel('2050', 'CP', '2025-12-31')).toBe('2050 CP')
  })
})
