/**
 * The changes of a SASU and the paying up of its cash capital as plain
 * values (lib/company-changes/rules.ts, law-missing.ts): the decision each
 * change inscribes, the checks before it is recorded, the legal notice
 * (C. com. R210-9), the documents to file and the one-month deadline
 * (R123-66, R123-105), the half or quarter paid up and the five years
 * (L225-3, L225-144), the twenty days of opposition (R225-152), balanced
 * entries on the accounts of the PCG. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { writtenDecision } from '@/lib/registers/decision-text'
import { addCalendarMonths, capitalReductionOpposition, cashIncreaseAllowed, cashSharesPayUp, changeFilingDeadline, seatTransferByPresident, seatTransferRegistration } from '../law-missing'
import {
  applyBlocker,
  callEntryLines,
  callPaymentEntryLines,
  changeError,
  decisionOf,
  filingChecklist,
  incorporationPaidUpError,
  increaseEntryLines,
  noticeText,
  reductionEntryLines,
  stepOf,
  subscriptionStates,
  type ChangeContext,
  type EntryLine,
} from '../rules'
import { ChangeBodySchema, type ChangeBody } from '../schemas'

const ctx: ChangeContext = { nominalCents: 100, previous: { name: 'Atelier Nova', address: '4 rue des Arts, 69002 Lyon', capitalCents: 100_000, shares: 1_000, president: 'Claire Martin' }, presidentName: 'Claire Martin' }
const check = { ...ctx, today: '2026-10-05', unpaidCapitalCents: 0, soleAssociate: true }
const body = (input: Record<string, unknown>): ChangeBody => ChangeBodySchema.parse({ decidedOn: '2026-09-15', ...input })
const balanced = (lines: EntryLine[]) => lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)
const company = { name: 'Atelier Nova', legalType: 'SASU', capitalCents: 100_000, address: '10 quai Rambaud, 69002 Lyon', siren: '980000401', rcsCity: 'Lyon' }

describe('law-missing values of the changes', () => {
  it('adds calendar months, the last day of a shorter month', () => {
    expect(addCalendarMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addCalendarMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addCalendarMonths('2026-09-15', 1)).toBe('2026-10-15')
    expect(addCalendarMonths('2024-02-29', 60)).toBe('2029-02-28')
  })

  it('files a change within one month of the decision (C. com. R123-66, R123-105)', () => {
    const law = changeFilingDeadline({ decidedOn: '2026-09-15' })
    expect(law.dueDate).toBe('2026-10-15')
    expect(law.sources.map((s) => s.label)).toEqual(['C. com., art. R123-66', 'C. com., art. R123-105'])
    expect(law.sources[0].url).toContain('LEGIARTI000043292382')
  })

  it('pays up half at the incorporation and a quarter with the premium at an increase, within five years (L225-3, L225-144)', () => {
    expect(cashSharesPayUp({ origin: 'incorporation', startsOn: '2024-03-01' })).toMatchObject({ minimumNumerator: 1, minimumDenominator: 2, premiumInFull: false, years: 5, deadline: '2029-03-01', calledBy: 'president' })
    expect(cashSharesPayUp({ origin: 'increase', startsOn: '2026-09-15' })).toMatchObject({ minimumDenominator: 4, premiumInFull: true, deadline: '2031-09-15' })
    expect(cashIncreaseAllowed({ unpaidCapitalCents: 1 }).allowed).toBe(false)
    expect(cashIncreaseAllowed({ unpaidCapitalCents: 0 }).allowed).toBe(true)
  })

  it('opens twenty days of opposition after the filing of a reduction not motivated by losses (L225-205, R225-152)', () => {
    expect(capitalReductionOpposition({ reason: 'losses', filedOn: '2026-10-01' })).toMatchObject({ applies: false, earliestRealisation: null })
    expect(capitalReductionOpposition({ reason: 'repayment', filedOn: null })).toMatchObject({ applies: true, earliestRealisation: null })
    expect(capitalReductionOpposition({ reason: 'repayment', filedOn: '2026-10-01' }).earliestRealisation).toBe('2026-10-21')
  })

  it('lets the président transfer the seat in France when the statuts allow it, subject to ratification (L225-36 by L227-1)', () => {
    expect(seatTransferByPresident({ statutesAllow: true, withinFrance: true })).toMatchObject({ allowed: true, ratificationRequired: true })
    expect(seatTransferByPresident({ statutesAllow: false, withinFrance: true }).allowed).toBe(false)
    expect(seatTransferRegistration({ transferredOn: '2026-10-01', otherGreffe: true })).toMatchObject({ newRegistration: true, dueDate: '2026-11-01' })
  })
})

describe('decision of each change', () => {
  it('appoints the new président in replacement of the one in office', () => {
    const d = decisionOf(body({ kind: 'president', firstName: 'Paul', name: 'Durand', effectiveOn: '2026-10-01' }), ctx)
    expect(d).toMatchObject({ kind: 'president-appointment', name: 'Paul Durand', startsOn: '2026-10-01', replaces: 'Claire Martin' })
    const text = writtenDecision(d, { soleAssociate: true, associates: ['Claire Martin'], capitalCents: 100_000, shares: 1_000 }).blocks.map((b) => ('text' in b ? b.text : '')).join(' ')
    expect(text).toContain('Les fonctions de président de Claire Martin prennent fin le 30/09/2026')
    expect(text).toContain('Paul Durand est nommé(e) président de la société à compter du 01/10/2026, en remplacement de Claire Martin')
    expect(text).toContain('l’associé unique, Claire Martin, décide')
  })

  it('has the président decide a transfer of the seat when the statuts allow it, with the former address', () => {
    const d = decisionOf(body({ kind: 'seat', address: { street: '10 quai Rambaud', postalCode: '69002', city: 'Lyon' }, decider: 'president' }), ctx)
    expect(d).toMatchObject({ kind: 'seat-transfer', newAddress: '10 quai Rambaud, 69002 Lyon', previousAddress: '4 rue des Arts, 69002 Lyon', decider: 'president', presidentName: 'Claire Martin' })
    const written = writtenDecision(d, { soleAssociate: true, associates: ['Claire Martin'], capitalCents: 100_000, shares: 1_000 })
    const text = written.blocks.map((b) => ('text' in b ? b.text : '')).join(' ')
    expect(text).toContain('le président, Claire Martin, décide')
    expect(text).toContain('Le siège social est transféré du 4 rue des Arts, 69002 Lyon au 10 quai Rambaud, 69002 Lyon')
    expect(text).toContain('ratification')
    expect(written.blocks.at(-1)).toMatchObject({ kind: 'signatures', signers: [{ name: 'Claire Martin', role: 'Président' }] })
  })

  it('writes the cash increase partly paid up, and the other kinds', () => {
    const d = decisionOf(body({ kind: 'capital-increase', newShares: 500, premiumCents: 20, paidPerShareCents: 25 }), ctx)
    expect(d).toMatchObject({ kind: 'capital-increase', nominalCents: 100, means: 'cash', paidPerShareCents: 25 })
    const text = writtenDecision(d, { soleAssociate: true, associates: ['Claire Martin'], capitalCents: 100_000, shares: 1_000 }).blocks.map((b) => ('text' in b ? b.text : '')).join(' ')
    expect(text).toContain('libérées, lors de la souscription, de 0,25')
    expect(text).toContain('et de la totalité de la prime d’émission')
    expect(text).toContain('sur appel du président, dans le délai de cinq ans')
    expect(decisionOf(body({ kind: 'name', newName: 'Nova Studio' }), ctx)).toMatchObject({ kind: 'name-change', previousName: 'Atelier Nova', newName: 'Nova Studio', effectiveOn: '2026-09-15' })
    expect(decisionOf(body({ kind: 'purpose', newPurpose: 'Le conseil en design.' }), ctx)).toMatchObject({ kind: 'purpose-change', newPurpose: 'Le conseil en design.' })
    expect(decisionOf(body({ kind: 'statutes', articles: 'Article 12', description: 'Durée des fonctions.' }), ctx)).toMatchObject({ kind: 'statutes-amendment', articles: 'Article 12' })
    expect(decisionOf(body({ kind: 'capital-reduction', cancelledShares: 200, reason: 'losses' }), ctx)).toMatchObject({ kind: 'capital-reduction', nominalCents: 100, reason: 'losses' })
  })

  it('writes a call of the président', () => {
    const written = writtenDecision({ kind: 'capital-call', decidedOn: '2026-10-01', presidentName: 'Claire Martin', amountCents: 25_000, payBy: '2026-11-01', text: null }, { soleAssociate: true, associates: ['Claire Martin'], capitalCents: 100_000, shares: 1_000 })
    const text = written.blocks.map((b) => ('text' in b ? b.text : '')).join(' ')
    expect(written.title).toBe('Appel du capital non libéré')
    expect(text).toContain('le président, Claire Martin, décide')
    expect(text).toMatch(/appel de 250,00.€ sur le capital souscrit et non libéré/)
    expect(text).toContain('au plus tard le 01/11/2026')
  })
})

describe('checks before a change is recorded', () => {
  it('refuses a cash increase while capital is unpaid (L225-131) and below a quarter paid up (L225-144)', () => {
    expect(changeError(body({ kind: 'capital-increase', newShares: 500 }), { ...check, unpaidCapitalCents: 50_000 })).toContain('L225-131')
    expect(changeError(body({ kind: 'capital-increase', newShares: 500, paidPerShareCents: 24 }), check)).toContain('1/4')
    expect(changeError(body({ kind: 'capital-increase', newShares: 500, paidPerShareCents: 25 }), check)).toBeNull()
    expect(changeError(body({ kind: 'capital-increase', newShares: 500, paidPerShareCents: 101 }), check)).toContain('dépasse')
  })

  it('needs the nominal value, an allocation when several associés, an effective day after the decision', () => {
    expect(changeError(body({ kind: 'capital-reduction', cancelledShares: 10 }), { ...check, nominalCents: null })).toContain('valeur nominale')
    expect(changeError(body({ kind: 'capital-increase', newShares: 500 }), { ...check, soleAssociate: false })).toContain('chaque associé')
    expect(changeError(body({ kind: 'capital-increase', newShares: 500, subscribers: [{ shareholderId: 'a', shares: 300 }] }), check)).toContain('répartition')
    expect(changeError(body({ kind: 'capital-reduction', cancelledShares: 1_000 }), check)).toContain('toutes les actions')
    expect(changeError(body({ kind: 'name', newName: 'Nova', effectiveOn: '2026-09-01' }), check)).toContain('précéder')
    expect(changeError(body({ kind: 'name', newName: 'Atelier Nova' }), check)).toContain('celle de la société')
    expect(changeError(body({ kind: 'seat', address: { street: 'x', postalCode: '1', city: 'y' }, decider: 'president' }), { ...check, presidentName: null })).toContain('président')
  })

  it('applies the data on the effective day, a reduction by repayment after the twenty days', () => {
    const name = { details: body({ kind: 'name', newName: 'Nova' }), effectiveOn: '2026-10-10', filedOn: null, appliedOn: null }
    expect(applyBlocker(name, '2026-10-05')).toContain('10/10/2026')
    expect(applyBlocker(name, '2026-10-10')).toBeNull()
    const reduction = { details: body({ kind: 'capital-reduction', cancelledShares: 100, reason: 'repayment' }), effectiveOn: '2026-09-15', filedOn: null, appliedOn: null }
    expect(applyBlocker(reduction, '2026-10-05')).toContain('notez d’abord la date du dépôt')
    expect(applyBlocker({ ...reduction, filedOn: '2026-10-01' }, '2026-10-05')).toContain('21/10/2026')
    expect(applyBlocker({ ...reduction, filedOn: '2026-10-01' }, '2026-10-21')).toBeNull()
    expect(stepOf({ appliedOn: '2026-10-01', noticePublishedOn: null, filedOn: null })).toBe('applied')
    expect(stepOf({ appliedOn: '2026-10-01', noticePublishedOn: '2026-10-02', filedOn: '2026-10-03' })).toBe('filed')
  })
})

describe('legal notice and documents to file', () => {
  it('states the company and the old mention beside the new one (R210-9)', () => {
    const change = { kind: 'seat' as const, details: body({ kind: 'seat', address: { street: '10 quai Rambaud', postalCode: '69002', city: 'Lyon' } }), previous: ctx.previous, decidedOn: '2026-09-15', effectiveOn: '2026-10-01' }
    const lines = noticeText(change, company, true).map((l) => l.replace(/\s/g, ' '))
    expect(lines.slice(0, 4)).toEqual(['Atelier Nova', 'Société par actions simplifiée unipersonnelle au capital de 1 000,00 €', 'Siège social : 10 quai Rambaud, 69002 Lyon', '980 000 401 RCS Lyon'])
    expect(lines).toContain('Aux termes d’une décision de l’associé unique du 15/09/2026, il a été décidé, à compter du 01/10/2026 :')
    expect(lines).toContain('Siège social : ancienne mention : 4 rue des Arts, 69002 Lyon ; nouvelle mention : 10 quai Rambaud, 69002 Lyon.')
    expect(lines.at(-1)).toBe('Pour avis, le représentant légal de la société.')
  })

  it('lists the documents of each change (R123-105, A123-45)', () => {
    expect(filingChecklist({ kind: 'president', details: body({ kind: 'president', firstName: 'Paul', name: 'Durand' }) })).toContain('Déclaration sur l’honneur de non-condamnation et attestation de filiation du nouveau président')
    expect(filingChecklist({ kind: 'capital-increase', details: body({ kind: 'capital-increase', newShares: 10 }) })).toContain('Certificat du dépositaire des fonds (banque ou notaire)')
    expect(filingChecklist({ kind: 'capital-reduction', details: body({ kind: 'capital-reduction', cancelledShares: 10, reason: 'repayment' }) })).toContain('Certificat de non-opposition des créanciers délivré par le greffe, ou décision de justice')
    expect(filingChecklist({ kind: 'seat', details: body({ kind: 'seat', address: { street: 'x', postalCode: '1', city: 'y' }, otherGreffe: true }) }).at(-1)).toContain('ancien siège')
  })
})

describe('capital not fully paid up', () => {
  it('checks half paid at the incorporation (L225-3)', () => {
    expect(incorporationPaidUpError(100_000, 49_999, '2024-03-01')).toContain('1/2')
    expect(incorporationPaidUpError(100_000, 50_000, '2024-03-01')).toBeNull()
    expect(incorporationPaidUpError(100_000, 100_000, '2024-03-01')).toContain('entièrement libéré')
  })

  it('tracks what is not called (109) and called not paid (4562)', () => {
    const [state] = subscriptionStates(
      [{ id: 's', origin: 'incorporation', changeId: null, startsOn: '2024-03-01', nominalCents: 100_000, paidAtSubscriptionCents: 50_000, note: null }],
      [
        { id: 'c1', subscriptionId: 's', decidedOn: '2025-01-10', amountCents: 20_000, payBy: '2025-02-10', paidOn: '2025-02-01', decisionNumber: 2 },
        { id: 'c2', subscriptionId: 's', decidedOn: '2026-09-01', amountCents: 10_000, payBy: '2026-10-31', paidOn: null, decisionNumber: 3 },
      ],
    )
    expect(state).toMatchObject({ calledCents: 30_000, paidCents: 20_000, uncalledCents: 20_000, calledUnpaidCents: 10_000, unpaidCents: 30_000, deadline: '2029-03-01' })
  })

  it('balances the entries on the accounts of the PCG', () => {
    const increase = increaseEntryLines('2026-09-15', { nominalCents: 50_000, paidNominalCents: 12_500, premiumCents: 10_000 })
    expect(increase.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['512', 22_500, 0],
      ['109', 37_500, 0],
      ['1013', 0, 12_500],
      ['1011', 0, 37_500],
      ['1041', 0, 10_000],
    ])
    expect(increase.find((l) => l.code === '109')?.label).toMatch(/non appelé/i)
    for (const lines of [increase, callEntryLines('2026-10-01', 10_000), callPaymentEntryLines('2026-10-20', 10_000), reductionEntryLines('2026-10-01', { amountCents: 20_000, reason: 'losses' })]) expect(balanced(lines)).toBe(0)
    expect(callEntryLines('2026-10-01', 10_000).map((l) => l.code)).toEqual(['4562', '109', '1011', '1012'])
    expect(callPaymentEntryLines('2026-10-20', 10_000).map((l) => l.code)).toEqual(['512', '4562', '1012', '1013'])
    expect(reductionEntryLines('2026-10-01', { amountCents: 20_000, reason: 'repayment' }).map((l) => l.code)).toEqual(['1013', '4567'])
    expect(increaseEntryLines('2026-09-15', { nominalCents: 50_000, paidNominalCents: 50_000, premiumCents: 0 }).map((l) => l.code)).toEqual(['512', '1013'])
  })
})
