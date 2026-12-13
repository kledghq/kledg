/**
 * Hints of the approval form read from @kledg/law on the day of the
 * decision (C. com. L223-27, L223-29, L223-30, L225-96, L225-98, L232-10;
 * CGI art. 243 bis).
 */
import { describe, expect, it } from 'vitest'
import { decisionDay, priorDividendsRule, saQuorums, sarlAmendmentRule, sarlWrittenConsultationHint } from '../approval-law-copy'
import { legalReserveRule } from '@/components/features/accounting/legal-reserve-copy'

describe('approval hints from @kledg/law', () => {
  it('reads the rules on the day of the decision, today until it is typed', () => {
    expect(decisionDay('2026-06-15')).toBe('2026-06-15')
    expect(decisionDay('')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('allows the approval of the accounts by written consultation of a SARL from 14 September 2024 only', () => {
    expect(sarlWrittenConsultationHint('2026-06-15')).toMatch(/peut porter sur l'approbation des comptes \(Code de commerce, art\. L223-27\)/)
    expect(sarlWrittenConsultationHint('2024-06-15')).toMatch(/ne peut pas se faire par consultation écrite/)
  })

  it('gives the legal quorums of the SA meetings and whether a listed company may raise them', () => {
    expect(saQuorums('2026-06-15')).toMatchObject({ ordinaryPercent: 20, extraordinaryFirstPercent: 25, extraordinarySecondPercent: 20, listedMayRaise: true })
    expect(saQuorums('2020-06-15')).toMatchObject({ listedMayRaise: false })
  })

  it('finds the quorums of the 2005 rule and the former three quarters of a SARL', () => {
    expect(sarlAmendmentRule('2026-06-15')).toMatchObject({ firstCallPercent: 25, secondCallPercent: 20, formerMajorityPercent: 75, formerWithoutQuorum: true })
  })

  it('recalls three exercices and the 40 % allowance', () => {
    expect(priorDividendsRule('2026-06-15')).toMatchObject({ exercices: 3, allowance: '40 %' })
  })

  it('states the legal reserve: a twentieth of the profit until a tenth of the capital, SARL and sociétés par actions', () => {
    expect(legalReserveRule('2026-06-15')).toEqual({
      levy: '5 %',
      cap: '10 %',
      forms: 'SARL, EURL, SELARL, SA, SAS, SASU, SELAS, SCA',
      source: 'Code de commerce, art. L232-10',
    })
  })
})
