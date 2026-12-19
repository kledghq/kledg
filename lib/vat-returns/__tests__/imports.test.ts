import { describe, expect, it } from 'vitest'
import { importsWithoutBaseCheck, importVatCheck, importVatCollectionOf, importVatEligibilityOf, reconstitutedImportBaseCents } from '../imports'

describe('import VAT on the return or at customs (CGI art. 1695)', () => {
  it('self-assesses on the return from 2022 without any option', () => {
    expect(importVatCollectionOf({ start: '2026-03-01', end: '2026-03-31', authorisationOn: null })).toMatchObject({ onVatReturn: true, option: null })
    expect(importVatCheck({ start: '2026-03-01', end: '2026-03-31', authorisationOn: null, importVatCents: 3_000_000_000_00 })).toBeNull()
  })

  it('pays it at customs before 2022 without an authorisation, and warns when the books self-assess it', () => {
    expect(importVatCollectionOf({ start: '2021-06-01', end: '2021-06-30', authorisationOn: null })).toMatchObject({ onVatReturn: false })
    const check = importVatCheck({ start: '2021-06-01', end: '2021-06-30', authorisationOn: null, importVatCents: 3_000_000_000_00 })
    expect(check).toMatchObject({ id: 'import-vat', severity: 'warning' })
    expect(check?.detail).toContain('3 000 000 000,00')
    expect(check?.detail).toContain('CGI, art. 1695, I')
    expect(check?.detail).toContain('réglages des échéances')
  })

  it('reads the period an authorisation covers: from the month after the decision to 31 December of the third year after', () => {
    const law = importVatCollectionOf({ start: '2021-06-01', end: '2021-06-30', authorisationOn: '2019-03-10' })
    expect(law).toMatchObject({ onVatReturn: true, option: { from: '2019-04-01', to: '2022-12-31' } })
    expect(importVatCheck({ start: '2021-06-01', end: '2021-06-30', authorisationOn: '2019-03-10', importVatCents: 100 })).toBeNull()
    // A period before the authorisation took effect: at customs
    const before = importVatCheck({ start: '2019-03-01', end: '2019-03-31', authorisationOn: '2019-03-10', importVatCents: 100 })
    expect(before?.detail).toContain('couvre du 01/04/2019 au 31/12/2022')
  })

  it('says nothing without import VAT in the books', () => {
    expect(importVatCheck({ start: '2021-06-01', end: '2021-06-30', authorisationOn: null, importVatCents: 0 })).toBeNull()
  })
})

describe('conditions of the option or authorisation (importVatOptionEligibility, CGI art. 1695, II)', () => {
  const met = { establishedInEu: true, importsLastTwelveMonths: 4, recordsSystem: true, noSeriousInfringement: true, solvent: true }

  it('reads the conditions recorded at the day of the decision', () => {
    expect(importVatEligibilityOf('2019-03-10', met)).toMatchObject({ eligible: true })
    expect(importVatEligibilityOf('2019-03-10', { ...met, solvent: false })).toMatchObject({ eligible: false })
    expect(importVatEligibilityOf('2019-03-10', { ...met, importsLastTwelveMonths: 0 })?.eligible).toBe(false)
    // 2015: the clearance approval with single domiciliation
    expect(importVatEligibilityOf('2015-05-01', { establishedInEu: true, singleDomiciliationApproval: true })).toMatchObject({ eligible: true })
    expect(importVatEligibilityOf('2015-05-01', { establishedInEu: true, singleDomiciliationApproval: false })).toMatchObject({ eligible: false })
    expect(importVatEligibilityOf(null, met)).toBeNull()
    expect(importVatEligibilityOf('2019-03-10', null)).toBeNull()
  })

  it('warns when the authorisation covering the period rested on conditions not met', () => {
    expect(importVatCheck({ start: '2021-06-01', end: '2021-06-30', authorisationOn: '2019-03-10', importVatCents: 3_000_000_000_00, conditions: met })).toBeNull()
    const check = importVatCheck({ start: '2021-06-01', end: '2021-06-30', authorisationOn: '2019-03-10', importVatCents: 3_000_000_000_00, conditions: { ...met, noSeriousInfringement: false } })
    expect(check).toMatchObject({ id: 'import-vat', severity: 'warning' })
    expect(check?.detail).toContain('CGI, art. 1695, II')
    // From 2022 no option is needed: nothing to check
    expect(importVatCheck({ start: '2026-06-01', end: '2026-06-30', authorisationOn: '2019-03-10', importVatCents: 100, conditions: { ...met, solvent: false } })).toBeNull()
  })
})

describe('imports booked without their base', () => {
  it('reconstitutes the base from the VAT and lists the entries', () => {
    expect(reconstitutedImportBaseCents(60_000_000_000, 2000)).toBe(300_000_000_000)
    expect(reconstitutedImportBaseCents(1_050, 850)).toBe(12_353)
    expect(importsWithoutBaseCheck([], '20 %')).toBeNull()
    const check = importsWithoutBaseCheck([{ number: 'OD-4', date: '2026-03-12', vatCents: 200_000, baseCents: 1_000_000 }], '20\u00a0%')
    expect(check).toMatchObject({ id: 'import-vat-base', severity: 'warning' })
    expect(check?.items?.[0]).toContain('OD-4 du 12/03/2026')
  })
})
