/**
 * Online filing and online payment of the deadlines of a company at the
 * corporate tax (CGI art. 1649 quater B quater, 89 A, 242 ter, 1681
 * septies, 1681 sexies, 1695 quater; CIBS art. D161-10 and D171-2 from
 * 2027), and the surcharge of a return filed or a tax paid otherwise
 * (CGI art. 1738, 1: 0,2 % of the duties, 60 € at least;
 * Cgi_1738.majorationTeleprocedure of @kledg/law).
 */

import { describe, expect, it } from 'vitest'
import * as Cgi_1738 from '@kledg/law/Cgi_1738'
import { cents, date, integer, money } from '@kledg/law/valeurs'
import { electronicMeansOf } from '../electronic-means'

const record = (filingMethod: 'online' | 'edi' | 'other' | null, paymentMethod: 'online' | 'debit' | 'other' | null, amountCents: number | null = null) => ({ filingMethod, paymentMethod, amountCents })

describe('electronicMeansOf', () => {
  it('asks online filing of a return, online payment of a tax, both for a CA3 paid with the return', () => {
    expect(electronicMeansOf({ ruleId: 'liasse', date: '2026-05-19' }, null)).toMatchObject({ onlineFiling: true, onlinePayment: false, surcharge: null, message: 'Cette déclaration se dépose en ligne.' })
    expect(electronicMeansOf({ ruleId: 'is-acompte', date: '2026-06-15' }, null)).toMatchObject({ onlineFiling: false, onlinePayment: true })
    expect(electronicMeansOf({ ruleId: 'tva-ca3', date: '2026-10-19' }, null)).toMatchObject({ onlineFiling: true, onlinePayment: true })
    const greffe = electronicMeansOf({ ruleId: 'depot-comptes', date: '2026-07-31' }, null)
    expect(greffe).toMatchObject({ onlineFiling: false, onlinePayment: false, message: null, sources: [] })
  })

  it('applies the surcharge of CGI 1738 to a tax paid otherwise: 0,2 % of the amount, 60 € at least', () => {
    const big = electronicMeansOf({ ruleId: 'is-solde', date: '2026-05-15' }, record(null, 'other', 5_000_000))
    const law = Cgi_1738.majorationTeleprocedure({ dateAppreciationIn: date('2026-05-15'), droitsIn: money(5_000_000), documentsIn: integer(1) })
    expect(cents(law.montant)).toBe(10_000)
    expect(big.surcharge).toEqual({ surchargeCents: 10_000, reason: 'payment' })
    expect(big.message).toContain('100,00 €')
    // The rate and the minimum in the copy come from Cgi_1738.majorationTeleprocedure (gap 206), not from a local text
    expect(big.message).toBe('Cet impôt se paie par télérèglement ou prélèvement. Payé autrement, elle entraîne une majoration de 0,2 % des droits, 60 € au moins\u00a0: 100,00 €.')
    expect(big.sources.map((s) => s.label)).toContain('CGI, art. 1681 septies')
    expect(electronicMeansOf({ ruleId: 'is-solde', date: '2026-05-15' }, record(null, 'other', 100_000)).surcharge?.surchargeCents).toBe(6_000)
    expect(electronicMeansOf({ ruleId: 'is-solde', date: '2026-05-15' }, record(null, 'debit', 100_000)).surcharge).toBeNull()
  })

  it('reads each duty from its article: DAS2 (CGI 89 A), IFU (CGI 242 ter), CFE by direct debit (CGI 1681 sexies), the VAT under the CIBS from 2027; no text puts the 2062 online', () => {
    expect(electronicMeansOf({ ruleId: 'das2', date: '2026-05-19' }, null)).toMatchObject({ onlineFiling: true, sources: [{ label: 'CGI, art. 89 A' }] })
    expect(electronicMeansOf({ ruleId: 'dividendes-ifu', date: '2026-02-16' }, null)).toMatchObject({ onlineFiling: true, sources: [{ label: 'CGI, art. 242 ter' }] })
    expect(electronicMeansOf({ ruleId: 'cfe', date: '2026-12-15' }, null).sources.map((s) => s.label)).toContain('CGI, art. 1681 sexies')
    expect(electronicMeansOf({ ruleId: 'tva-ca3', date: '2027-02-19' }, null).sources.map((s) => s.label)).toEqual(['CIBS, art. D161-10', 'CIBS, art. D171-2'])
    expect(electronicMeansOf({ ruleId: '2062', date: '2026-05-19' }, null)).toMatchObject({ onlineFiling: false, onlinePayment: false, message: null })
  })

  it('applies it to a return filed on paper, not to one filed by an EDI partner', () => {
    const paper = electronicMeansOf({ ruleId: 'liasse', date: '2026-05-19' }, record('other', null))
    expect(paper.surcharge).toMatchObject({ reason: 'filing', surchargeCents: 6_000 })
    expect(paper.message).toContain('majoration de 0,2 % des droits, 60 € au moins\u00a0: 60,00 € (montant non indiqué).')
    expect(electronicMeansOf({ ruleId: 'liasse', date: '2026-05-19' }, record('edi', null)).surcharge).toBeNull()
    // A method the deadline does not ask is ignored
    expect(electronicMeansOf({ ruleId: 'liasse', date: '2026-05-19' }, record(null, 'other')).surcharge).toBeNull()
  })
})
