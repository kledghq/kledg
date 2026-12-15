import { describe, expect, it } from 'vitest'
import { importVatCheck, importVatCollectionOf } from '../imports'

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
