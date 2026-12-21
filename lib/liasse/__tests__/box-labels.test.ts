import { describe, expect, it } from 'vitest'
import { formBoxLabel, formBoxWithLabel, withFormBoxLabels } from '../box-labels'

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

describe('withFormBoxLabels (GAPS 268)', () => {
  const q = (label: string) => `«\u00a0${label}\u00a0»`

  it('labels each box of a table 2050 to 2053 a source names, and leaves the 2033 lines alone', () => {
    expect(withFormBoxLabels('707, 7097 (2052 FC ; 2033-B 210)', '2026-12-31')).toBe(`707, 7097 (2052 FC ${q('Ventes de marchandises')} ; 2033-B 210)`)
    expect(withFormBoxLabels('65 sauf 655 (2052 GE, G1 ; 2033-B 262)', '2026-12-31')).toBe(`65 sauf 655 (2052 GE ${q('Autres charges')}, G1 ${q('Valeurs comptables des immobilisations incorporelles et corporelles cédées')} ; 2033-B 262)`)
    expect(withFormBoxLabels('31 à 38 nets des dépréciations 39 (2050 BL à BT)', '2026-12-31')).toBe(`31 à 38 nets des dépréciations 39 (2050 BL ${q('Matières premières, approvisionnements')} à BT ${q('Marchandises')})`)
    expect(withFormBoxLabels('755 - 655 (2052 GH - GI)', '2026-12-31')).toBe(`755 - 655 (2052 GH ${q('Bénéfice attribué ou perte transférée')} - GI ${q('Perte supportée ou bénéfice transféré')})`)
  })

  it('reads the labels of the liasse of the closing: FZ « Charges sociales » on the millésime 2025 (closing in 2024)', () => {
    expect(withFormBoxLabels('64 (2052 FY + FZ)', '2024-12-31')).toBe(`64 (2052 FY ${q('Salaires et traitements')} + FZ ${q('Charges sociales')})`)
    expect(withFormBoxLabels('64 (2052 FY + FZ)', '2026-12-31')).toBe(`64 (2052 FY ${q('Salaires et traitements')} + FZ ${q('Cotisations sociales')})`)
  })

  it('keeps a text without a box, and a box the law has no label for', () => {
    expect(withFormBoxLabels('Marge commerciale / ventes de marchandises', '2026-12-31')).toBe('Marge commerciale / ventes de marchandises')
    expect(withFormBoxLabels('2050 CP', '2026-12-31')).toBe('2050 CP')
  })
})
