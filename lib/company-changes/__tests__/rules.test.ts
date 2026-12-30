/**
 * The changes of a SASU and the paying up of its cash capital as plain
 * values (lib/company-changes/rules.ts, through the functions of
 * @kledg/law it calls): the decision each
 * change inscribes, the checks before it is recorded, the legal notice
 * (C. com. R210-9), the documents to file and the one-month deadline
 * (R123-66, R123-105), the half or quarter paid up and the five years
 * (L225-3, L225-144), the twenty days of opposition (R225-152), balanced
 * entries on the accounts of the PCG. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { writtenDecision } from '@/lib/registers/decision-text'
import {
  applyBlocker,
  callEntryLines,
  callPaymentEntryLines,
  changeError,
  decisionOf,
  filingChecklist,
  filingDeadlineOf,
  incorporationPaidUpError,
  increaseEntryLines,
  noticeText,
  payUpOf,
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

describe('legal values of the changes, from @kledg/law', () => {
  it('files a change within one month of the decision, the month end when the day is missing, not postponed (C. com. R123-66, R123-105)', () => {
    expect(filingDeadlineOf({ decidedOn: '2026-09-15', kind: 'name' })).toBe('2026-10-15')
    expect(filingDeadlineOf({ decidedOn: '2026-01-31', kind: 'president' })).toBe('2026-02-28')
    expect(filingDeadlineOf({ decidedOn: '2028-01-31', kind: 'seat' })).toBe('2028-02-29')
    // Before the versions @kledg/law holds (R123-66 from 2023): no day guessed
    expect(filingDeadlineOf({ decidedOn: '2022-06-01', kind: 'name' })).toBeNull()
  })

  it('pays up half at the incorporation and a quarter with the premium at an increase, within five years (L225-3, L225-144 by L227-1)', () => {
    expect(payUpOf({ origin: 'incorporation', subscribedOn: '2024-03-01', startsOn: '2024-03-01', nominalCents: 100_001 })).toMatchObject({ minimumNumerator: 1, minimumDenominator: 2, minimumCents: 50_001, premiumInFull: false, years: 5, deadline: '2029-03-01', calledBy: 'president' })
    expect(payUpOf({ origin: 'increase', subscribedOn: '2026-09-15', startsOn: '2026-09-15', nominalCents: 100 })).toMatchObject({ minimumDenominator: 4, minimumCents: 25, premiumInFull: true, deadline: '2031-09-15' })
    expect(payUpOf({ origin: 'incorporation', subscribedOn: '2024-02-29', startsOn: '2024-02-29', nominalCents: 100 }).deadline).toBe('2029-02-28')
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
    const text = written.blocks.map((b) => ('text' in b ? b.text : '')).join(' ').replace(/\s/g, ' ')
    expect(text).toContain('le président, Claire Martin, décide')
    expect(text).toContain('Le siège social est transféré du 4 rue des Arts, 69002 Lyon au 10 quai Rambaud, 69002 Lyon')
    // L225-36 (ratification by the next ordinary meeting) does not reach an SAS (L227-1, al. 3): the ratification is the statuts' only
    expect(text).toContain('en vertu des pouvoirs que les statuts confèrent au président ; elle est soumise à la ratification des associés lorsque les statuts le prévoient')
    expect(text).not.toContain('sera soumise à la ratification de la prochaine décision')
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
    expect(changeError(body({ kind: 'capital-increase', newShares: 500 }), { ...check, unpaidCapitalCents: 1 })).toContain('L225-131')
    // L225-131 as @kledg/law holds it starts on 2019-10-23: an older increase is refused, not judged on a guess
    expect(changeError(body({ kind: 'capital-increase', decidedOn: '2019-01-15', newShares: 500 }), check)).toContain('Kledg ne connaît pas la règle de l’augmentation en numéraire')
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
    // Twenty days from the filing, the filing day not counted: the last day is the 21st, the reduction is carried out from the 22nd (R225-152)
    expect(applyBlocker({ ...reduction, filedOn: '2026-10-01' }, '2026-10-05')?.replace(/\s/g, ' ')).toBe('Le délai d’opposition des créanciers court jusqu’au 21/10/2026 : la réduction se réalise à partir du 22/10/2026.')
    expect(applyBlocker({ ...reduction, filedOn: '2026-10-01' }, '2026-10-21')).toContain('22/10/2026')
    expect(applyBlocker({ ...reduction, filedOn: '2026-10-01' }, '2026-10-22')).toBeNull()
    const losses = { ...reduction, details: body({ kind: 'capital-reduction', cancelledShares: 100, reason: 'losses' }) }
    expect(applyBlocker(losses, '2026-10-05')).toBeNull()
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

  it('publishes a seat moved to another greffe in the department of the new seat only (R210-3: no text asks for the former)', () => {
    const checklist = filingChecklist({ kind: 'seat', decidedOn: '2026-09-15', filedOn: null, details: body({ kind: 'seat', address: { street: 'x', postalCode: '1', city: 'y' }, otherGreffe: true }) }, '2026-09-20')
    expect(checklist.at(-1)).toBe('Annonce légale dans un support habilité du département du nouveau siège')
    expect(checklist.join(' ')).not.toContain('ancien siège')
  })

  // Ccom_a123_45.documentsDeLInscriptionModificative: R123-105 (act, statuts updated), annexe 1-1, annexes III and IV (pieces)
  it('lists the documents of each change from the law (R123-105, A123-45, annexe 1-1)', () => {
    const decidedOn = '2026-09-15'
    const today = '2026-09-20'
    const list = (details: Record<string, unknown>, filedOn: string | null = null) => filingChecklist({ kind: details.kind as never, decidedOn, filedOn, details: body(details) }, today)
    const president = list({ kind: 'president', firstName: 'Paul', name: 'Durand' })
    expect(president[0]).toBe('Acte, délibération ou décision qui décide la modification')
    expect(president).not.toContain('Statuts mis à jour, certifiés conformes par le représentant légal')
    expect(president.join(' ')).toContain('Copie de la carte nationale d’identité ou du passeport')
    expect(president.join(' ')).toContain('faisant apparaître sa filiation')
    // A foreign président who does not live in France: the receipt of the prefecture, no sworn statement
    const foreign = list({ kind: 'president', firstName: 'Ana', name: 'Silva', situation: 'foreign-non-resident' })
    expect(foreign.join(' ')).toContain('Récépissé du dépôt de la déclaration préalable')
    expect(foreign.join(' ')).not.toContain('filiation')
    expect(list({ kind: 'president', name: 'Holding SAS', legalPerson: true }).join(' ')).toContain('personne morale présidente')
    const seat = { kind: 'seat', address: { street: 'x', postalCode: '1', city: 'y' } }
    expect(list(seat)).toContain('Statuts mis à jour, certifiés conformes par le représentant légal')
    expect(list(seat).join(' ')).toContain('Justificatif de la jouissance des locaux')
    expect(list({ ...seat, premises: 'representative-home' }).join(' ')).toContain('Justificatif du domicile du représentant légal')
    expect(list({ ...seat, premises: 'domiciliation' }).join(' ')).toContain('Extrait d’immatriculation au RCS ou au répertoire des métiers du domiciliataire')
    expect(list({ ...seat, premises: 'domiciliation', domiciliationExtractNotDue: true }).join(' ')).not.toContain('répertoire des métiers du domiciliataire')
    // A seat moved to another greffe (annexe 1-1, annexe V, 1.1): the extract of the previous seat, unless it passes between the greffes (A123-46, al. 2)
    const moved = list({ ...seat, otherGreffe: true, extractTransmitted: false })
    expect(moved).toContain('Extrait d’immatriculation au RCS du précédent siège datant de moins de trois mois')
    expect(moved.join(' ')).toContain('Justificatif de la jouissance des locaux')
    expect(list({ ...seat, otherGreffe: true }).join(' ')).not.toContain('précédent siège')
    expect(list(seat).join(' ')).not.toContain('précédent siège')
    // The acts filed before the declaration: the receipt of that filing (annexe IV, 1.1)
    expect(list({ kind: 'name', newName: 'Nova', actsFiledBefore: true })).toContain('Copie du récépissé du dépôt des actes au greffe')
    expect(list({ kind: 'name', newName: 'Nova' })).toContain('Attestation de parution de l’avis dans un journal d’annonces légales, ou copie de celui-ci')
    // Capital increase: the certificate of the depositary (L225-146, R123-103 by R123-105); no subscription forms, no text files them
    const increase = list({ kind: 'capital-increase', newShares: 10 }).join(' ')
    expect(increase).toContain('Certificat du dépositaire des fonds')
    expect(increase).not.toContain('Bulletins de souscription')
    // Capital reduction by repayment: no certificate of non-opposition, no text asks for it
    expect(list({ kind: 'capital-reduction', cancelledShares: 10, reason: 'repayment' }).join(' ')).not.toContain('non-opposition')
    // No certified copy of the decision: R123-105 certifies the statuts only
    expect(list({ kind: 'purpose', newPurpose: 'Conseil' }).join(' ')).not.toContain('Copie de la décision, certifiée')
  })

  it('lists no documents for a filing before A123-45 (2009-01-21)', () => {
    expect(filingChecklist({ kind: 'name', decidedOn: '2008-12-01', filedOn: '2008-12-10', details: body({ kind: 'name', decidedOn: '2008-12-01', newName: 'Nova' }) }, '2026-09-20')).toEqual([])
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
