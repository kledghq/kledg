/**
 * Late payment penalties and the fixed recovery indemnity (C. com.
 * L441-10, II; D441-5): the default rate per semester (ECB refinancing rate
 * of 1 January or 1 July plus 10 points), an agreed rate valid only from
 * three times the legal interest rate (Ccom_l441_10.tauxPenalitesRetard of
 * @kledg/law), partial payments, and the reminder document. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { defaultPenaltyMargin, latePenalties, paymentTermsFine, latePenaltyRate, isProfessionalTiers } from '../rules'
import { ecbRefinancingRate, semesterOf } from '../law-missing'
import { reminderDocument } from '../documents'
import { eur } from '@/lib/approval/documents/model'

describe('latePenaltyRate (C. com. L441-10, II)', () => {
  it('is the ECB rate of 1 January or 1 July plus 10 points', () => {
    expect(semesterOf('2026-06-30')).toBe('2026-H1')
    expect(semesterOf('2026-07-01')).toBe('2026-H2')
    expect(ecbRefinancingRate('2026-03-01')).toBe(0.0215)
    expect(latePenaltyRate({ day: '2026-03-01', agreedRateBp: null })).toMatchObject({ rateBp: 1215, basis: 'default', agreedRateValid: null })
    // The ECB raised its rate to 2,40 % from 17 June 2026: the second semester reads the rate of 1 July
    expect(latePenaltyRate({ day: '2026-09-01', agreedRateBp: null })).toMatchObject({ rateBp: 1240, basis: 'default' })
    expect(latePenaltyRate({ day: '2024-02-01', agreedRateBp: null }).rateBp).toBe(1450)
  })

  it('takes the agreed rate from three times the legal interest rate; below, the default rate applies', () => {
    // Legal interest rate of 2026-H1 for a professional creditor: 2,62 % (arrêté of 15 December 2025), floor 7,86 %
    expect(latePenaltyRate({ day: '2026-03-01', agreedRateBp: 1000 })).toMatchObject({ rateBp: 1000, basis: 'agreed', floorBp: 786, legalInterestRateBp: 262, agreedRateValid: true })
    expect(latePenaltyRate({ day: '2026-03-01', agreedRateBp: 786 })).toMatchObject({ rateBp: 786, basis: 'agreed' })
    // 5 % is not a valid "disposition contraire": ECB 2,15 % + 10 points, not the floor
    expect(latePenaltyRate({ day: '2026-03-01', agreedRateBp: 500 })).toMatchObject({ rateBp: 1215, basis: 'default', floorBp: 786, agreedRateValid: false })
    expect(latePenaltyRate({ day: '2026-03-01', agreedRateBp: 500 }).sources.map((s) => s.label).join(' ')).toContain('L441-10')
  })

  it('says when the rate of a semester is not known', () => {
    expect(latePenaltyRate({ day: '2031-01-15', agreedRateBp: null }).rateBp).toBeNull()
    // An agreed rate stands without the ECB rate while the legal interest rate is known
    expect(ecbRefinancingRate('2027-01-15')).toBeNull()
  })

  it('states the margin of the default rate from latePaymentPenaltyRate, the provisional one on a semester it does not hold', () => {
    expect(defaultPenaltyMargin('2026-12-14')).toMatchObject({ points: 10, fromLaw: true })
    expect(defaultPenaltyMargin('2026-12-14').sources.map((s) => s.label).join(' ')).toContain('L441-10')
    expect(defaultPenaltyMargin('2031-01-15')).toMatchObject({ points: 10, fromLaw: false })
  })

  it('gives the administrative fine of L441-16', () => {
    expect(paymentTermsFine({ asOf: '2026-06-01', legalPerson: true }).maxFineCents).toBe(200_000_000)
    expect(paymentTermsFine({ asOf: '2026-06-01', legalPerson: false }).maxFineCents).toBe(7_500_000)
    expect(paymentTermsFine({ asOf: '2026-06-01', legalPerson: true, firstFinalSanctionOn: '2025-09-01' })).toMatchObject({ maxFineCents: 400_000_000, repeat: true })
  })
})

describe('latePenalties', () => {
  it('runs from the day after the due date, per semester, with the 40 € indemnity', () => {
    const r = latePenalties({ amountCents: 120_000, dueDate: '2026-05-31', payments: [], asOf: '2026-07-10', agreedRateBp: null })
    expect(r.daysLate).toBe(40)
    expect(r.paidOn).toBeNull()
    expect(r.outstandingCents).toBe(120_000)
    expect(r.periods).toEqual([
      { from: '2026-06-01', to: '2026-06-30', days: 30, outstandingCents: 120_000, rateBp: 1215, basis: 'default', penaltyCents: 1198 },
      { from: '2026-07-01', to: '2026-07-10', days: 10, outstandingCents: 120_000, rateBp: 1240, basis: 'default', penaltyCents: 408 },
    ])
    expect(r.penaltyCents).toBe(1606)
    expect(r.complete).toBe(true)
    expect(r.indemnityCents).toBe(4_000)
  })

  it('follows what is left unpaid after a partial payment, to the day of the full payment', () => {
    const r = latePenalties({
      amountCents: 120_000,
      dueDate: '2026-05-31',
      payments: [
        { date: '2026-06-15', cents: 60_000 },
        { date: '2026-06-30', cents: 60_000 },
      ],
      asOf: '2026-08-01',
      agreedRateBp: null,
    })
    expect(r.paidOn).toBe('2026-06-30')
    expect(r.daysLate).toBe(30)
    expect(r.outstandingCents).toBe(0)
    expect(r.periods.map((p) => [p.from, p.to, p.outstandingCents, p.penaltyCents])).toEqual([
      ['2026-06-01', '2026-06-15', 120_000, 599],
      ['2026-06-16', '2026-06-30', 60_000, 300],
    ])
    expect(r.indemnityCents).toBe(4_000)
  })

  it('owes nothing for an invoice paid on its due date', () => {
    const r = latePenalties({ amountCents: 50_000, dueDate: '2026-05-31', payments: [{ date: '2026-05-31', cents: 50_000 }], asOf: '2026-07-01', agreedRateBp: null })
    expect(r).toMatchObject({ daysLate: 0, penaltyCents: 0, indemnityCents: 0, periods: [] })
  })

  it('applies the agreed rate of the conditions of sale', () => {
    const r = latePenalties({ amountCents: 365_000, dueDate: '2026-01-31', payments: [], asOf: '2026-02-10', agreedRateBp: 1000 })
    // 3 650 € x 10 % x 10 / 365 = 10 €
    expect(r.penaltyCents).toBe(1_000)
  })

  it('applies the default rate for an agreed rate below the floor', () => {
    const r = latePenalties({ amountCents: 365_000, dueDate: '2026-01-31', payments: [], asOf: '2026-02-10', agreedRateBp: 500 })
    // 3 650 € x 12,15 % x 10 / 365 = 12,15 €, not 7,86 % (the floor Kledg applied before 0.22.0)
    expect(r.periods.map((p) => [p.rateBp, p.basis])).toEqual([[1215, 'default']])
    expect(r.penaltyCents).toBe(1_215)
  })

  it('treats a customer with a SIREN or a VAT number as a business', () => {
    expect(isProfessionalTiers({ siren: '123456789', vatNumber: null })).toBe(true)
    expect(isProfessionalTiers({ siren: null, vatNumber: null })).toBe(false)
  })
})

describe('reminderDocument', () => {
  it('drafts the reminder with the penalties and the indemnity', () => {
    const late = latePenalties({ amountCents: 120_000, dueDate: '2026-05-31', payments: [], asOf: '2026-07-10', agreedRateBp: null })
    const doc = reminderDocument(
      { invoiceId: 'inv', number: 'F2026-0012', tiers: { id: 't', name: 'Client Exemple SARL', email: null }, issueDate: '2026-05-01', dueDate: '2026-05-31', totalInclTaxCents: 120_000, professional: true, late },
      { name: 'Atelier Fictif', legalType: 'SASU', capitalCents: 100_000, address: '1 rue de l’Exemple, 75001 Paris', siren: '123456789', rcsCity: 'Paris', agreedRateBp: null },
      '2026-07-10',
    )
    expect(doc.title).toBe('Relance de facture impayée')
    const text = JSON.stringify(doc.blocks)
    expect(text).toContain('L441-10')
    expect(text).toContain('D441-5')
    expect(text).toContain('Total à régler')
    // 1 200 € left, 16,06 € of penalties, 40 € of indemnity
    expect(text).toContain(eur(125_606))
    expect(doc.fileName).toBe('Relance_Client_Exemple_SARL_F2026_0012')
  })

  it('quotes the default rate when the agreed one is below the floor', () => {
    const company = { name: 'Atelier Fictif', legalType: 'SASU', capitalCents: 100_000, address: null, siren: '123456789', rcsCity: 'Paris', agreedRateBp: 500 }
    const late = latePenalties({ amountCents: 120_000, dueDate: '2026-05-31', payments: [], asOf: '2026-07-10', agreedRateBp: 500 })
    const invoice = { invoiceId: 'inv', number: 'F2026-0013', tiers: { id: 't', name: 'Client Exemple SARL', email: null }, issueDate: '2026-05-01', dueDate: '2026-05-31', totalInclTaxCents: 120_000, professional: true, late }
    const text = JSON.stringify(reminderDocument(invoice, company, '2026-07-10').blocks)
    expect(text).toContain('Banque centrale européenne')
    expect(text).not.toContain('conditions générales de vente')
  })
})
