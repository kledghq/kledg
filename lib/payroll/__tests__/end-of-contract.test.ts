import { describe, expect, it } from 'vitest'
import { compensatoryLeave, completeMonthsBetween, dismissalNote, leaveReferenceStart, legalDismissalIndemnity, previousPayOf } from '../end-of-contract'


const PAY = { last12MonthsCents: 12 * 300_000, months: 12, last3MonthsCents: 3 * 330_000 }

describe('end of contract (@kledg/law)', () => {
  it('counts complete months the day after the end', () => {
    expect(completeMonthsBetween('2024-09-01', '2025-03-31')).toBe(7)
    expect(completeMonthsBetween('2024-09-15', '2025-03-31')).toBe(6)
    expect(leaveReferenceStart('2026-11-30')).toBe('2026-06-01')
    expect(leaveReferenceStart('2026-03-31')).toBe('2025-06-01')
  })

  it('computes the legal dismissal indemnity from the reference salary and the seniority (R1234-2, R1234-4)', () => {
    const legal = legalDismissalIndemnity({ endReason: '020', permanentContract: true, startDate: '2022-03-01', endDate: '2026-11-30', ...PAY })
    // 4 years and 9 months, a quarter of the best of 3 000 € and 3 300 € a year: 3 300 × 4,75 / 4.
    expect(legal).toMatchObject({ kind: 'dismissal', entitled: true, seniorityMonths: 57, referenceSalaryCents: 330_000, indemnityCents: 391_875 })
    expect(legal?.sources.map((s) => s.label)).toContain('Code du travail, art. R1234-2')
    expect(dismissalNote(legal!, 0)).toMatch(/Indemnité légale de licenciement de 3\s918,75\s€/)
    expect(dismissalNote(legal!, 300_000)).toMatch(/inférieure de 918,75\s€ au minimum légal/)
  })

  it('gives nothing for a faute grave, a resignation or a missing pay history', () => {
    expect(legalDismissalIndemnity({ endReason: '087', permanentContract: true, startDate: '2022-03-01', endDate: '2026-11-30', ...PAY })).toMatchObject({ entitled: false, indemnityCents: 0 })
    expect(legalDismissalIndemnity({ endReason: '059', permanentContract: true, startDate: '2022-03-01', endDate: '2026-11-30', ...PAY })).toBeNull()
    const noPay = legalDismissalIndemnity({ endReason: '020', permanentContract: true, startDate: '2022-03-01', endDate: '2026-11-30', last12MonthsCents: 0, months: 0, last3MonthsCents: 0 })
    expect(noPay).toMatchObject({ entitled: false, missingPay: true })
    expect(dismissalNote(noPay!, 0)).toMatch(/aucun bulletin de ce contrat/)
  })

  it('checks the floor of a rupture conventionnelle, whatever the seniority (L1237-13)', () => {
    const agreed = legalDismissalIndemnity({ endReason: '043', permanentContract: true, startDate: '2022-03-01', endDate: '2026-11-30', ...PAY, agreedIndemnityCents: 100_000 })
    expect(agreed).toMatchObject({ kind: 'agreed_termination', entitled: true, indemnityCents: 391_875, agreedShortfallCents: 291_875 })
    expect(legalDismissalIndemnity({ endReason: '043', permanentContract: true, startDate: '2022-03-01', endDate: '2026-11-30', ...PAY, agreedIndemnityCents: 391_875 })).toMatchObject({ agreedShortfallCents: 0 })
    // Five months of seniority: no dismissal indemnity (L1234-9), but the floor of the rupture conventionnelle holds.
    const short = legalDismissalIndemnity({ endReason: '043', permanentContract: true, startDate: '2026-07-01', endDate: '2026-11-30', ...PAY })
    expect(short).toMatchObject({ entitled: true, seniorityMonths: 5, indemnityCents: Math.round((330_000 * 5) / 12 / 4), agreedShortfallCents: null })
    expect(legalDismissalIndemnity({ endReason: '020', permanentContract: true, startDate: '2026-07-01', endDate: '2026-11-30', ...PAY })).toMatchObject({ entitled: false })
    expect(dismissalNote(short!, 0)).toMatch(/quelle que soit l’ancienneté pour une rupture conventionnelle/)
  })

  it('doubles the legal indemnity of a dismissal for unfitness of occupational origin (L1226-14, L1226-16)', () => {
    // Average of the last three months, 3 300 €; 4 years and 9 months: twice 3 300 × 4,75 / 4
    const unfit = legalDismissalIndemnity({ endReason: '092', permanentContract: true, startDate: '2022-03-01', endDate: '2026-11-30', ...PAY })
    expect(unfit).toMatchObject({ kind: 'unfitness', entitled: true, referenceSalaryCents: 330_000, indemnityCents: 783_750 })
    expect(unfit?.sources.map((s) => s.label).join(' ')).toMatch(/L1226-14/)
    expect(dismissalNote(unfit!, 0)).toMatch(/^Indemnité spéciale de licenciement de 7\s837,50\s€.*préavis \(L1234-5\) n’est pas calculée/)
    // Six months of seniority: owed all the same, on pay above 2^31 cents
    const big = legalDismissalIndemnity({ endReason: '092', permanentContract: true, startDate: '2026-06-01', endDate: '2026-11-30', last12MonthsCents: 9_000_000_000, months: 5, last3MonthsCents: 9_000_000_000 })
    expect(big).toMatchObject({ entitled: true, referenceSalaryCents: 3_000_000_000, indemnityCents: 750_000_000 })
  })

  it('pays the indemnité compensatrice at the tenth when it beats the maintained pay (L3141-24, L3141-28)', () => {
    const leave = compensatoryLeave({ startDate: '2025-01-01', endDate: '2026-11-30', daysPaid: 10, referencePayCents: 6 * 300_000, monthlyPayCents: 300_000 })
    // June to November: 15 days earned; a tenth of 18 000 € for 10 days of 15, against 3 000 × 10 / 26.
    expect(leave).toMatchObject({ daysEarned: 15, tenthCents: 120_000, maintainedPayCents: 115_385, indemnityCents: 120_000, maintainedPayApplies: false })
  })

  it('reads the pay of the previous months of a contract from its payslips', () => {
    const months = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-06', '2026-08', '2026-09', '2026-10'].map((month, i) => ({ month, cents: 100_000 * (i + 1) }))
    expect(previousPayOf(months, '2026-11', '2026-11-30')).toEqual({
      last12MonthsCents: (2 + 3 + 4 + 5 + 6 + 7 + 8) * 100_000,
      months: 7,
      last3MonthsCents: (6 + 7 + 8) * 100_000,
      leavePeriodCents: (5 + 6 + 7 + 8) * 100_000,
      // October to December 2025, for CGI art. 80 duodecies.
      previousYearCents: (1 + 2 + 3) * 100_000,
    })
  })
})
