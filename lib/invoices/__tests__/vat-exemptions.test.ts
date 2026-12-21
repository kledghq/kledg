/**
 * Mention of exempt sales on invoices (CGI ann. II art. 242 nonies A, I, 12°;
 * BOI-TVA-DECLA-30-20-20-10 §490 and §500): exempt training of CGI art. 261,
 * 4, 4° a, the company's text or the default, never on a taxed line.
 */

import { describe, expect, it } from 'vitest'
import { invoiceExemptionMentions, isVatExemption, mentionOf, trainingExemptionMention } from '../vat-exemptions'

const D = '2026-03-10'

describe('exemption mention', () => {
  it('is the legal basis of the training exemption by default', () => {
    expect(trainingExemptionMention('2026-12-31')).toBe('Exonération de TVA, article 261, 4, 4° a du CGI')
    expect(trainingExemptionMention('2027-01-01')).toBe('Exonération de TVA, article L. 213-93 du CIBS')
    expect(mentionOf('training', null, D)).toBe('Exonération de TVA, article 261, 4, 4° a du CGI')
    expect(mentionOf('training', '  ', D)).toBe('Exonération de TVA, article 261, 4, 4° a du CGI')
    expect(mentionOf('training', 'TVA non applicable, article 261-4-4° a du CGI', D)).toBe('TVA non applicable, article 261-4-4° a du CGI')
  })

  it('appears only when a line is exempt', () => {
    expect(invoiceExemptionMentions([{ position: 1, vatExemption: null }, { position: 2, vatExemption: null }], null, D)).toEqual([])
    expect(invoiceExemptionMentions([{ position: 1, vatExemption: 'training' }], null, D)).toEqual([
      { code: 'training', text: 'Exonération de TVA, article 261, 4, 4° a du CGI', positions: [1] },
    ])
  })

  it('names the exempt lines of a mixed invoice, never the taxed ones', () => {
    const mentions = invoiceExemptionMentions(
      [
        { position: 1, vatExemption: 'training' },
        { position: 2, vatExemption: null },
        { position: 3, vatExemption: 'training' },
      ],
      null,
      D,
    )
    expect(mentions).toEqual([{ code: 'training', text: 'Exonération de TVA, article 261, 4, 4° a du CGI (lignes 1, 3)', positions: [1, 3] }])
  })

  it('ignores an unknown code', () => {
    expect(isVatExemption('export')).toBe(false)
    expect(invoiceExemptionMentions([{ position: 1, vatExemption: 'export' }], null, D)).toEqual([])
  })
})
