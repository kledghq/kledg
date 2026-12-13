/**
 * Periods of the VAT returns (CGI art. 287: CA3 monthly, quarterly under
 * 4 000 € of annual VAT, CA12 annual at the réel simplifié until 2026,
 * abolished from 2027 by loi n° 2025-127 art. 38; no return under the
 * franchise en base, CGI art. 293 B) and the consistency checks. Pure.
 */

import { describe, expect, it } from 'vitest'
import { computeDeadlines, type DeadlineCompany } from '@/lib/deadlines/engine'
import { parseDeadlineSettings } from '@/lib/deadlines/settings'
import { listPeriods, periodOfKey, previousPeriodKey, deadlineIdOfPeriod, periodOfMonth, rangePeriodsOf } from '../periods'
import { isRangePeriodKey, periodKeyOfDeadline, parsePeriodKey, PERIOD_KEY_PATTERN } from '../period-keys'
import { isReliable, vatChecks, type CheckInput } from '../checks'

const company = (over: Partial<DeadlineCompany> = {}): DeadlineCompany => ({
  legalType: 'SAS',
  vatRegime: 'normal',
  isVatExempt: false,
  corporateTaxRegime: 'normal',
  foundationDate: '2020-01-01',
  regimeHistory: [],
  ...over,
})

describe('VAT return periods', () => {
  it('reads period keys like the deadline calendar', () => {
    expect(parsePeriodKey('2026-09')).toEqual({ year: 2026, month: 9 })
    expect(parsePeriodKey('2026-T3')).toEqual({ year: 2026, quarter: 3 })
    expect(parsePeriodKey('2026')).toEqual({ year: 2026 })
    expect(parsePeriodKey('2026-13')).toBeNull()
    expect(periodOfKey('2026-02')).toMatchObject({ form: 'CA3', start: '2026-02-01', end: '2026-02-28', label: 'février 2026' })
    expect(periodOfKey('2026-T4')).toMatchObject({ form: 'CA3', frequency: 'quarterly', start: '2026-10-01', end: '2026-12-31', label: '4e trimestre 2026' })
    expect(periodOfKey('2025')).toMatchObject({ form: 'CA12', start: '2025-01-01', end: '2025-12-31', label: 'année 2025' })
    expect([previousPeriodKey({ id: '2026-01' }), previousPeriodKey({ id: '2026-T1' }), previousPeriodKey({ id: '2026' })]).toEqual(['2025-12', '2025-T4', '2025'])
  })

  it('lists monthly CA3 at the réel normal, quarterly on the option', () => {
    expect(listPeriods(company(), { vatCa3Frequency: 'auto' }, '2026-07-01', '2026-09-30').map((p) => p.id)).toEqual(['2026-09', '2026-08', '2026-07'])
    expect(listPeriods(company(), { vatCa3Frequency: 'quarterly' }, '2026-01-01', '2026-09-30').map((p) => p.id)).toEqual(['2026-T3', '2026-T2', '2026-T1'])
  })

  it('lists the CA12 of each year at the réel simplifié, then quarterly CA3 from 2027', () => {
    const simplified = company({ vatRegime: 'simplified' })
    expect(listPeriods(simplified, { vatCa3Frequency: 'auto' }, '2025-01-01', '2027-04-30').map((p) => p.id)).toEqual(['2027-T2', '2027-T1', '2026', '2025'])
    expect(periodOfMonth(simplified, { vatCa3Frequency: 'monthly' }, '2027-03-01')).toMatchObject({ id: '2027-03' })
  })

  it('lists quarterly CA3 from 2027 at the réel normal, monthly on the option or above 1 000 000 € (CGI art. 287, 2 to 3 bis, LEGIARTI000051190827)', () => {
    expect(listPeriods(company(), { vatCa3Frequency: 'auto' }, '2026-11-01', '2027-06-30').map((p) => p.id)).toEqual(['2027-T2', '2027-T1', '2026-12', '2026-11'])
    expect(listPeriods(company(), { vatCa3Frequency: 'monthly' }, '2027-01-01', '2027-02-28').map((p) => p.id)).toEqual(['2027-02', '2027-01'])
    const big = company({ turnoverCentsByYear: { 2026: 100_000_001 } })
    expect(listPeriods(big, { vatCa3Frequency: 'quarterly' }, '2027-01-01', '2027-02-28').map((p) => p.id)).toEqual(['2027-02', '2027-01'])
  })

  it('does not prepare the annual return of a simplified exercice not closed on 31 December, kept until the exercice that includes 31 December 2026 ends (CGI art. 287, NOTA)', () => {
    const june = company({ vatRegime: 'simplified', exercices: [{ startDate: '2025-07-01', endDate: '2026-06-30' }] })
    expect(periodOfMonth(june, { vatCa3Frequency: 'auto' }, '2027-03-01')).toBe('not-covered')
    expect(listPeriods(june, { vatCa3Frequency: 'auto' }, '2026-01-01', '2027-09-30').map((p) => p.id)).toEqual(['2027-T3'])
  })

  it('has no return under the franchise en base, and none when the regime is unknown', () => {
    expect(periodOfMonth(company({ vatRegime: 'franchise' }), { vatCa3Frequency: 'auto' }, '2026-09-01')).toBe('none')
    expect(periodOfMonth(company({ isVatExempt: true }), { vatCa3Frequency: 'auto' }, '2026-09-01')).toBe('none')
    expect(periodOfMonth(company({ vatRegime: null }), { vatCa3Frequency: 'auto' }, '2026-09-01')).toBe('unknown')
  })

  it('follows the regime history: CA12 until May, CA3 from June', () => {
    const changed = company({
      vatRegime: 'normal',
      regimeHistory: [
        { regimeType: 'vat', regime: 'simplified', startDate: '2020-01-01', endDate: '2026-05-31' },
        { regimeType: 'vat', regime: 'normal', startDate: '2026-06-01', endDate: null },
      ],
    })
    expect(listPeriods(changed, { vatCa3Frequency: 'auto' }, '2026-04-01', '2026-07-31').map((p) => p.id)).toEqual(['2026-07', '2026-06', '2026'])
  })

  it('links calendar deadlines and returns both ways (an acompte reads the previous CA12)', () => {
    expect(deadlineIdOfPeriod({ id: '2026-09', form: 'CA3' })).toBe('tva-ca3:2026-09')
    expect(deadlineIdOfPeriod({ id: '2025', form: 'CA12' })).toBe('tva-ca12:2025')
    expect(periodKeyOfDeadline({ id: 'tva-ca3:2026-T3', ruleId: 'tva-ca3' })).toBe('2026-T3')
    expect(periodKeyOfDeadline({ id: 'tva-ca12:2025', ruleId: 'tva-ca12' })).toBe('2025')
    expect(periodKeyOfDeadline({ id: 'tva-acompte:2026-07', ruleId: 'tva-acompte' })).toBe('2025')
    expect(periodKeyOfDeadline({ id: 'is-solde:2025-12-31', ruleId: 'is-solde' })).toBeNull()
  })
})

describe('CA12 keyed by its days: shifted exercice, start and end periods of the régime simplifié (CIBS art. D162-2, LEGIARTI000049803740; GAPS 41)', () => {
  const fy = (startDate: string, endDate: string) => ({ id: `fy-${endDate}`, startDate, endDate })
  const years = [fy('2023-07-01', '2024-06-30'), fy('2024-07-01', '2025-06-30'), fy('2025-07-01', '2026-06-30'), fy('2026-07-01', '2027-06-30')]
  const history = (startDate: string, endDate: string | null, regime: string) => ({ regimeType: 'vat', regime, startDate, endDate })
  const calendar = (over: Partial<DeadlineCompany>, fiscalYears = years, from = '2025-01-01', to = '2027-12-31') =>
    computeDeadlines({ company: company({ vatRegime: 'simplified', ...over }), fiscalYears, settings: parseDeadlineSettings(null), from, to })

  it('accepts the keys of the calendar and no other', () => {
    for (const key of ['2026', '2026-09', '2026-T3', 'exercice-2026-06-30', 'periode-2025-07-01-2025-12-31']) expect(PERIOD_KEY_PATTERN.test(key)).toBe(true)
    for (const key of ['2026-13', 'exercice-2026', 'periode-2025-07-01', 'exercice-2026-06-30-x', '']) expect(PERIOD_KEY_PATTERN.test(key)).toBe(false)
    expect(isRangePeriodKey('exercice-2026-06-30')).toBe(true)
    expect(isRangePeriodKey('2026')).toBe(false)
    // The days of such a key are the company's: the key alone does not give them
    expect(parsePeriodKey('exercice-2026-06-30')).toBeNull()
    expect(periodOfKey('periode-2025-07-01-2025-12-31')).toBeNull()
    expect(periodKeyOfDeadline({ id: 'tva-ca12:exercice-2026-06-30', ruleId: 'tva-ca12' })).toBe('exercice-2026-06-30')
    expect(periodKeyOfDeadline({ id: 'tva-ca12:periode-2025-07-01-2025-12-31', ruleId: 'tva-ca12' })).toBe('periode-2025-07-01-2025-12-31')
    expect(deadlineIdOfPeriod({ id: 'exercice-2026-06-30', form: 'CA12' })).toBe('tva-ca12:exercice-2026-06-30')
    expect(previousPeriodKey({ id: 'exercice-2026-06-30' })).toBe('2025')
  })

  it('gives the return of each exercice its days', () => {
    expect(rangePeriodsOf(calendar({}))).toEqual([
      { id: 'exercice-2025-06-30', form: 'CA12', frequency: 'annual', start: '2024-07-01', end: '2025-06-30', label: 'du 01/07/2024 au 30/06/2025' },
      { id: 'exercice-2026-06-30', form: 'CA12', frequency: 'annual', start: '2025-07-01', end: '2026-06-30', label: 'du 01/07/2025 au 30/06/2026' },
      { id: 'exercice-2027-06-30', form: 'CA12', frequency: 'annual', start: '2026-07-01', end: '2027-06-30', label: 'du 01/07/2026 au 30/06/2027' },
    ])
  })

  it('starts the first return on 1 January when the regime begins in mid-exercice (1°)', () => {
    const entering = { regimeHistory: [history('2020-01-06', '2024-12-31', 'normal'), history('2025-01-01', null, 'simplified')] }
    expect(rangePeriodsOf(calendar(entering))[0]).toEqual({ id: 'exercice-2025-06-30', form: 'CA12', frequency: 'annual', start: '2025-01-01', end: '2025-06-30', label: 'du 01/01/2025 au 30/06/2025' })
  })

  it('ends the last return on 31 December when the regime stops on 1 January (2°)', () => {
    const leaving = { vatRegime: 'normal', regimeHistory: [history('2020-01-06', '2025-12-31', 'simplified'), history('2026-01-01', null, 'normal')] }
    expect(rangePeriodsOf(calendar(leaving, years, '2025-07-01', '2026-12-31')).map((p) => [p.id, p.start, p.end])).toEqual([
      ['exercice-2025-06-30', '2024-07-01', '2025-06-30'],
      ['periode-2025-07-01-2025-12-31', '2025-07-01', '2025-12-31'],
    ])
  })

  it('covers the calendar year in which no exercice closes (3°), then 1 January to the closing (1°)', () => {
    const long = [fy('2023-10-01', '2024-09-30'), fy('2024-10-01', '2026-03-31'), fy('2026-04-01', '2027-03-31')]
    expect(rangePeriodsOf(calendar({}, long, '2025-01-01', '2026-12-31')).map((p) => [p.id, p.start, p.end])).toEqual([
      ['periode-2025-01-01-2025-12-31', '2025-01-01', '2025-12-31'],
      ['exercice-2026-03-31', '2026-01-01', '2026-03-31'],
    ])
  })

  it('leaves the calendar year and the CA3 to their own keys', () => {
    const calendarYear = [fy('2025-01-01', '2025-12-31'), fy('2026-01-01', '2026-12-31')]
    expect(rangePeriodsOf(calendar({}, calendarYear))).toEqual([])
    expect(rangePeriodsOf(calendar({ vatRegime: 'normal' }))).toEqual([])
  })
})

const clean: CheckInput = {
  drafts: { count: 0, numbers: [] },
  unreconciled: { count: 0, totalCents: 0 },
  unidentified: [],
  unhandled: [],
  balances: [{ group: 'collected', label: 'TVA collectée (4457)', balanceCents: 20_000, declaredCents: 20_000 }],
  toPay: { openingCents: 50_000, paidCents: 50_000, previousDueCents: 50_000, previousDeadlinePassed: true },
  credit: { carriedCents: 0, previousCreditCents: 0 },
  pendingCollectedCents: 0,
}

describe('consistency checks', () => {
  it('passes books that are complete and settled', () => {
    const checks = vatChecks(clean)
    expect(isReliable(checks)).toBe(true)
    expect(checks.map((c) => [c.id, c.severity])).toEqual([
      ['drafts', 'ok'],
      ['bank', 'ok'],
      ['balances', 'ok'],
      ['to-pay', 'ok'],
    ])
  })

  it('blocks on drafts and unreconciled bank lines of the period (only validated entries are declared, PCG art. 1031-3)', () => {
    const checks = vatChecks({ ...clean, drafts: { count: 2, numbers: ['BR-1', 'BR-2'] }, unreconciled: { count: 1, totalCents: 12_000 } })
    expect(isReliable(checks)).toBe(false)
    expect(checks.find((c) => c.id === 'drafts')).toMatchObject({ severity: 'blocking', title: '2 écritures en brouillon sur la période', items: ['BR-1', 'BR-2'] })
    expect(checks.find((c) => c.id === 'bank')).toMatchObject({ severity: 'blocking', title: '1 opération bancaire non rapprochée sur la période' })
    expect(checks.find((c) => c.id === 'bank')?.detail).toMatch(/^Pour 120,00\s€\s:\s/)
  })

  it('warns when the VAT accounts carry an earlier, unsettled return', () => {
    const checks = vatChecks({ ...clean, balances: [{ group: 'collected', label: 'TVA collectée (4457)', balanceCents: 35_000, declaredCents: 20_000 }] })
    expect(isReliable(checks)).toBe(true)
    expect(checks.find((c) => c.id === 'balances')).toMatchObject({ severity: 'warning' })
    expect(checks.find((c) => c.id === 'balances')?.items?.[0]).toContain('écart 150,00 €')
  })

  it('warns when 4455 does not match the payment of the previous return, and when the credit differs from the one declared', () => {
    const checks = vatChecks({ ...clean, toPay: { openingCents: 50_000, paidCents: 40_000, previousDueCents: 50_000, previousDeadlinePassed: true }, credit: { carriedCents: 10_000, previousCreditCents: 12_000 } })
    expect(checks.find((c) => c.id === 'to-pay')).toMatchObject({ severity: 'warning' })
    expect(checks.find((c) => c.id === 'credit')).toMatchObject({ severity: 'warning' })
  })

  it('warns, without blocking, when the refund recorded is under the minimum of a request (CGI ann. II art. 242-0 C)', () => {
    const under = vatChecks({ ...clean, refund: { form: 'CA3', refundEuros: 600, minimumEuros: 760, underMinimum: true } })
    const warning = under.find((c) => c.id === 'refund-minimum')
    expect(warning).toMatchObject({ severity: 'warning' })
    expect(warning?.detail).toContain('600,00')
    expect(warning?.detail).toContain('minimum de 760\u00a0€')
    expect(warning?.detail).toContain('CGI, annexe II, art. 242-0 C')
    expect(isReliable(under)).toBe(true)
    const ca12 = vatChecks({ ...clean, refund: { form: 'CA12', refundEuros: 100, minimumEuros: 150, underMinimum: true } })
    expect(ca12.find((c) => c.id === 'refund-minimum')?.detail).toContain('ligne 29')
    expect(vatChecks({ ...clean, refund: { form: 'CA3', refundEuros: 800, minimumEuros: 760, underMinimum: false } }).some((c) => c.id === 'refund-minimum')).toBe(false)
    expect(vatChecks({ ...clean, refund: { form: 'CA3', refundEuros: 0, minimumEuros: 760, underMinimum: false } }).some((c) => c.id === 'refund-minimum')).toBe(false)
  })

  it('repeats the threshold warnings of the régime simplifié (CIBS art. L162-4 and L162-5)', () => {
    const checks = vatChecks({ ...clean, regimeWarnings: ['Seuil dépassé.', 'Autre.'] })
    expect(checks.find((c) => c.id === 'regime')).toMatchObject({ severity: 'warning', detail: 'Seuil dépassé. Autre.' })
    expect(vatChecks({ ...clean, regimeWarnings: [] }).some((c) => c.id === 'regime')).toBe(false)
  })

  it('warns about posted operations the bank then declined or reversed (#118)', () => {
    const checks = vatChecks({ ...clean, rejectedPosted: { count: 1, totalCents: 4_800 } })
    expect(isReliable(checks)).toBe(true)
    expect(checks.find((c) => c.id === 'rejected')).toMatchObject({ severity: 'warning', title: '1 opération comptabilisée puis refusée ou annulée par la banque' })
    expect(vatChecks({ ...clean, rejectedPosted: { count: 0, totalCents: 0 } }).some((c) => c.id === 'rejected')).toBe(false)
  })

  it('does not ask for the payment before the previous deadline', () => {
    const checks = vatChecks({ ...clean, toPay: { openingCents: 50_000, paidCents: 0, previousDueCents: 50_000, previousDeadlinePassed: false } })
    expect(checks.some((c) => c.id === 'to-pay')).toBe(false)
  })

  it('blocks on rates it could not read and on VAT accounts it does not declare', () => {
    const checks = vatChecks({
      ...clean,
      unidentified: [{ id: 'e1', number: 'VE0001', date: '2026-09-15', vatCents: 2_055, baseCents: 11_000, kind: 'collected' }],
      unhandled: [{ code: '445780', netCents: -1_000, entries: 1 }],
      pendingCollectedCents: 12_500,
    })
    expect(checks.filter((c) => c.severity === 'blocking').map((c) => c.id)).toEqual(['rates', 'accounts'])
    expect(checks.find((c) => c.id === 'pending')).toMatchObject({ severity: 'info' })
  })
})
