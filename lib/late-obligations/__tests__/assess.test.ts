/**
 * Late obligations (lib/late-obligations): which deadlines are late, the
 * regime each rule falls under, the risk computed through the adapter to
 * @kledg/law (law.ts), the procedure, the actions and the letter drafts.
 *
 * Figures held by @kledg/law 0.30.0 are asserted: 150 € for a document not
 * filed in time (CGI 1729 B, lateDocumentFine), 1 500 € at most for the
 * accounts not filed (C. com. R247-3, accountsFilingSanction), 750 € and
 * 1 500 € after a mise en demeure for a late EU statement (CGI 1788 A,
 * vatFormalityFine). The rules being written in Catala (CGI 1727, 1728,
 * 1731, LPF L66 to L68...) answer "not available yet", never a figure.
 */

import { describe, expect, it } from 'vitest'
import type { Deadline } from '@/lib/deadlines/types'
import { RULE_LIST } from '@/lib/deadlines/rules'
import { deriveStatus, type TrackedDeadline, type TrackerRecord } from '@/lib/declarations/status'
import { assessLateObligation, assessLateObligations, lateFactsOf, lateObligationsFrom, PROJECTION_DAYS, riskLinesAt } from '../assess'
import { lateFilingSurcharge, lateInterest, latePaymentSurcharge, officialAssessment } from '../law'
import { LATE_OBLIGATION_RULES, regimeOf } from '../regimes'
import { lettersFor } from '../letters'

const TODAY = '2026-12-19'
const COMPANY = { name: 'Atelier Lumen', siren: '123456789', address: '1 rue de la Paix, 75002 Paris' }

const deadline = (over: Partial<Deadline>): Deadline => ({
  id: 'tva-ca3:2026-10',
  date: '2026-11-19',
  legalDate: '2026-11-19',
  label: 'Déclaration de TVA d’octobre 2026',
  form: 'CA3',
  category: 'tva',
  ruleId: 'tva-ca3',
  estimated: false,
  projected: false,
  ...over,
})

const record = (over: Partial<TrackerRecord>): TrackerRecord => ({
  filedOn: null,
  paidOn: null,
  amountCents: null,
  notDue: false,
  attachmentId: null,
  attachmentName: null,
  attachmentReference: null,
  note: null,
  updatedAt: null,
  ...over,
})

const tracked = (d: Deadline, rec: TrackerRecord | null, today = TODAY): TrackedDeadline => ({ ...d, status: deriveStatus(d, null, rec, today) })

/** Above 2^31 cents: amounts are never squeezed into 32 bits. */
const BIG = 3_000_000_000

describe('regimes', () => {
  it('classes every rule of the calendar that can be late, and only those', () => {
    const ids = RULE_LIST.map((r) => r.id)
    for (const id of LATE_OBLIGATION_RULES) expect(ids, id).toContain(id)
    // An internal closing step and a refund claim are not obligations that can be late.
    expect(regimeOf('cloture-periode')).toBeNull()
    expect(regimeOf('tva-remboursement-ue')).toBeNull()
    expect(ids.filter((id) => !regimeOf(id)).sort()).toEqual(['cloture-periode', 'tva-remboursement-ue'])
  })

  it('maps returns, payments, documents and company law to their penalty article', () => {
    expect(regimeOf('tva-ca3')).toMatchObject({ regime: 'tax-return', tax: 'vat', returnKind: 'vat', addressee: 'sie' })
    expect(regimeOf('liasse')).toMatchObject({ regime: 'tax-return', tax: 'is' })
    expect(regimeOf('is-solde')).toMatchObject({ regime: 'tax-payment', tax: 'is' })
    expect(regimeOf('cfe')).toMatchObject({ regime: 'tax-payment', tax: 'cfe' })
    expect(regimeOf('decloyer')).toMatchObject({ regime: 'tax-document', document: 'ordinary' })
    expect(regimeOf('2067')).toMatchObject({ regime: 'statement-1763', statement: 'expenses-statement' })
    expect(regimeOf('tva-des')).toMatchObject({ regime: 'vat-statement' })
    expect(regimeOf('das2')).toMatchObject({ regime: 'third-party-return', unmapped: 'CGI, art. 1736, I' })
    expect(regimeOf('depot-comptes')).toMatchObject({ regime: 'accounts-filing', addressee: 'greffe' })
    expect(regimeOf('approbation')).toMatchObject({ regime: 'accounts-approval' })
    expect(regimeOf('dsn')).toMatchObject({ regime: 'social', addressee: 'urssaf' })
  })
})

describe('lateFactsOf', () => {
  it('keeps a return not filed after its day, not one still in time or not due', () => {
    const ca3 = deadline({})
    expect(lateFactsOf([tracked(ca3, null, '2026-11-19')], '2026-11-19')).toEqual([])
    expect(lateFactsOf([tracked(ca3, record({ notDue: true }))], TODAY)).toEqual([])
    const [late] = lateFactsOf([tracked(ca3, record({ amountCents: BIG }))], TODAY)
    expect(late).toMatchObject({ states: ['not-filed', 'not-paid'], dueDate: '2026-11-19', amountCents: BIG, kind: 'file-and-pay' })
  })

  it('keeps a return filed and paid after its day, and one filed in time but not paid', () => {
    const filedLate = lateFactsOf([tracked(deadline({}), record({ filedOn: '2026-12-01', paidOn: '2026-12-01', amountCents: 50_000 }))], TODAY)
    expect(filedLate[0].states).toEqual(['filed-late', 'paid-late'])
    const unpaid = lateFactsOf([tracked(deadline({}), record({ filedOn: '2026-11-18', amountCents: 50_000 }))], TODAY)
    expect(unpaid[0].states).toEqual(['not-paid'])
    // A nil return asks no payment.
    expect(lateFactsOf([tracked(deadline({}), record({ filedOn: '2026-11-18', amountCents: 0 }))], TODAY)).toEqual([])
  })

  it('uses the online extension as the due day and leaves out rules that are not obligations', () => {
    const liasse = deadline({ id: 'liasse:2025-12-31', ruleId: 'liasse', form: '2065', category: 'liasse', date: '2026-05-05', legalDate: '2026-05-05', extendedDate: '2026-05-20' })
    expect(lateFactsOf([tracked(liasse, record({ filedOn: '2026-05-19' }))], TODAY)).toEqual([])
    expect(lateFactsOf([tracked(liasse, record({ filedOn: '2026-05-21' }))], TODAY)[0]).toMatchObject({ states: ['filed-late'], dueDate: '2026-05-20' })
    const closing = deadline({ id: 'cloture-periode:2026-10', ruleId: 'cloture-periode', category: 'comptabilite' })
    expect(lateFactsOf([tracked(closing, null)], TODAY)).toEqual([])
  })
})

describe('lateObligationsFrom', () => {
  it('starts at the first fiscal year in Kledg, or at the foundation when later', () => {
    expect(lateObligationsFrom({ company: { foundationDate: '2019-03-01' }, fiscalYears: [{ startDate: '2025-01-01' }] }, TODAY)).toBe('2025-01-01')
    expect(lateObligationsFrom({ company: { foundationDate: '2026-01-05' }, fiscalYears: [{ startDate: '2026-01-01' }] }, TODAY)).toBe('2026-01-05')
    expect(lateObligationsFrom({ company: { foundationDate: null }, fiscalYears: [] }, TODAY)).toBe(TODAY)
  })
})

describe('the adapter to @kledg/law', () => {
  it('answers "not available yet" for the rules still written in Catala, with the rule and its text', () => {
    expect(lateInterest({ asOf: TODAY, dueDate: '2026-11-19', baseCents: BIG })).toEqual({ available: false, reason: 'law-missing', rule: 'lateInterest', text: 'CGI, art. 1727 ; LPF, art. L62' })
    expect(lateFilingSurcharge({ asOf: TODAY, dueDate: '2026-11-19', dutiesCents: BIG })).toMatchObject({ available: false, rule: 'lateFilingSurcharge', text: 'CGI, art. 1728' })
    expect(latePaymentSurcharge({ asOf: TODAY, tax: 'is', dueDate: '2026-11-19', unpaidCents: BIG })).toMatchObject({ available: false, rule: 'latePaymentSurcharge', text: 'CGI, art. 1731' })
    expect(officialAssessment({ asOf: TODAY, returnKind: 'vat', dueDate: '2026-11-19' })).toMatchObject({ available: false, rule: 'officialAssessment' })
  })
})

describe('risk', () => {
  it('a VAT return not filed: surcharge and interest wait for the law, the totals say they are incomplete', () => {
    const [facts] = lateFactsOf([tracked(deadline({}), record({ amountCents: BIG }))], TODAY)
    const lines = riskLinesAt(facts, regimeOf('tva-ca3')!, TODAY)
    expect(lines.map((l) => [l.kind, l.amountCents, l.law.rule, l.law.reason])).toEqual([
      ['filing-surcharge', null, 'lateFilingSurcharge', 'law-missing'],
      ['interest', null, 'lateInterest', 'law-missing'],
    ])
    const item = assessLateObligation(facts, TODAY, COMPANY)
    expect(item.risk).toMatchObject({ knownCents: 0, complete: false })
    expect(PROJECTION_DAYS).toEqual([30, 90, 180])
    expect(item.projection.map((p) => p.date)).toEqual(['2027-01-18', '2027-03-19', '2027-06-17'])
    expect(item.daysLate).toBe(30)
  })

  it('a return filed in time and paid late carries the payment surcharge (CGI 1731, 2), not the filing one', () => {
    const [facts] = lateFactsOf([tracked(deadline({}), record({ filedOn: '2026-11-18', amountCents: 50_000 }))], TODAY)
    expect(riskLinesAt(facts, regimeOf('tva-ca3')!, TODAY).map((l) => l.kind)).toEqual(['payment-surcharge', 'interest'])
  })

  it('a document not filed in time: the 150 € fine of CGI 1729 B from @kledg/law', () => {
    const decloyer = deadline({ id: 'decloyer:2026', ruleId: 'decloyer', form: 'DECLOYER', category: 'liasse', date: '2026-05-20', legalDate: '2026-05-20' })
    const item = assessLateObligation(lateFactsOf([tracked(decloyer, null)], TODAY)[0], TODAY, COMPANY)
    expect(item.risk.lines).toHaveLength(1)
    expect(item.risk.lines[0]).toMatchObject({ kind: 'fine', amountCents: 15_000, law: { available: true, rule: 'lateDocumentFine' } })
    expect(item.risk).toMatchObject({ knownCents: 15_000, complete: true })
    // Repaired as a first offence, the fine is not due (CGI 1729 B, 3): said by the law, not by Kledg.
    expect(item.actions.find((a) => a.code === 'regularise')?.detail).toContain('l’amende n’est pas due')
  })

  it('the accounts not filed: the ceiling of the fine and the injunction, from accountsFilingSanction', () => {
    const filing = deadline({ id: 'depot-comptes:2025-12-31', ruleId: 'depot-comptes', form: 'Comptes annuels', category: 'juridique', date: '2026-07-31', legalDate: '2026-07-31' })
    const item = assessLateObligation(lateFactsOf([tracked(filing, null)], TODAY)[0], TODAY, COMPANY)
    expect(item.risk.lines[0]).toMatchObject({ kind: 'sanction', amountCents: 150_000, ceiling: true })
    // A ceiling is not counted as due.
    expect(item.risk).toMatchObject({ knownCents: 0, complete: true })
    expect(item.nextStep).toMatchObject({ code: 'injunction', title: 'Injonction de déposer' })
    expect(item.counter.url).toBe('https://formalites.entreprises.gouv.fr')
  })

  it('an EU services statement: the fine, and the higher one once a mise en demeure is recorded', () => {
    const des = deadline({ id: 'tva-des:2026-09', ruleId: 'tva-des', form: 'DES', date: '2026-10-12', legalDate: '2026-10-12' })
    const without = assessLateObligation(lateFactsOf([tracked(des, null)], TODAY)[0], TODAY, COMPANY)
    expect(without.risk.lines.map((l) => l.amountCents)).toEqual([75_000])
    const notice = assessLateObligation(lateFactsOf([tracked(des, record({ formalNoticeReceivedOn: '2026-11-20' }))], TODAY)[0], TODAY, COMPANY)
    expect(notice.formalNoticeReceivedOn).toBe('2026-11-20')
    expect(notice.risk.lines.map((l) => [l.amountCents, l.ceiling ?? false])).toEqual([
      [75_000, false],
      [150_000, true],
    ])
  })

  it('a return filed on paper when it is due online adds the surcharge of CGI 1738 (electronicFilingSurcharge)', () => {
    const [facts] = lateFactsOf([tracked(deadline({}), record({ filedOn: '2026-12-01', paidOn: '2026-12-01', amountCents: BIG, filingMethod: 'other' }))], TODAY)
    const line = riskLinesAt(facts, regimeOf('tva-ca3')!, TODAY).find((l) => l.kind === 'electronic-surcharge')
    // 0,2 % of 30 000 000 € (above 2^31 cents), from @kledg/law.
    expect(line).toMatchObject({ amountCents: 6_000_000, law: { available: true, rule: 'electronicFilingSurcharge' } })
  })

  it('an obligation whose sanction is not planned in @kledg/law: a notice naming the text, no amount', () => {
    const das2 = deadline({ id: 'das2:2025', ruleId: 'das2', form: 'DAS2', category: 'liasse', date: '2026-05-05', legalDate: '2026-05-05' })
    const item = assessLateObligation(lateFactsOf([tracked(das2, null)], TODAY)[0], TODAY, COMPANY)
    expect(item.risk.lines).toEqual([expect.objectContaining({ amountCents: null, law: expect.objectContaining({ reason: 'unmapped', rule: null, text: 'CGI, art. 1736, I' }) })])
  })
})

describe('procedure and actions', () => {
  it('a return not filed: mise en demeure, then taxation d’office; once a notice is recorded, the next step moves on', () => {
    const before = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    expect(before.steps.map((s) => s.code)).toEqual(['formal-notice', 'official-assessment', 'recovery', 'reassessment', 'director-liability'])
    expect(before.nextStep?.code).toBe('formal-notice')
    expect(before.canRecordNotice).toBe(true)
    const after = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ amountCents: BIG, formalNoticeReceivedOn: '2026-12-10' }))], TODAY)[0], TODAY, COMPANY)
    expect(after.steps[0]).toMatchObject({ done: true, date: '2026-12-10' })
    expect(after.nextStep?.code).toBe('official-assessment')
  })

  it('says where to file and pay, and never files or pays', () => {
    const item = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    expect(item.actions.map((a) => a.code)).toEqual(['file', 'pay', 'record-notice', 'regularise', 'payment-plan', 'remission', 'contest'])
    expect(item.actions[0]).toMatchObject({ title: 'Déposer CA3 maintenant', counter: { url: 'https://www.impots.gouv.fr/professionnel' } })
    expect(item.actions[0].detail).toContain('Kledg ne dépose rien')
    expect(item.actions[1].title).toBe('Payer 30 000 000,00 €')
    expect(item.actions.find((a) => a.code === 'contest')?.law).toMatchObject({ available: false, rule: 'claimDeadline' })
  })

  it('a DSN not filed is paid to the URSSAF through net-entreprises, with its letters addressed to the URSSAF', () => {
    const dsn = deadline({ id: 'dsn:2026-11', ruleId: 'dsn', form: 'DSN', category: 'paie', date: '2026-12-05', legalDate: '2026-12-05' })
    const item = assessLateObligation(lateFactsOf([tracked(dsn, record({ amountCents: 120_000 }))], TODAY)[0], TODAY, COMPANY)
    expect(item.risk.lines.map((l) => l.law.rule)).toEqual(expect.arrayContaining(['dsnLatePenalty']))
    expect(item.letters.map((l) => l.kind)).toEqual(['payment-plan', 'remission'])
    expect(item.letters[1].body).toContain('URSSAF de [à compléter]')
    expect(item.letters[1].body).toContain('article R243-20 du code de la sécurité sociale')
  })
})

describe('letters', () => {
  it('drafts a payment plan and a remission request with the company, the deadline and what is left to complete', () => {
    const item = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    const [plan, remission] = item.letters
    expect(plan).toMatchObject({ kind: 'payment-plan', fileName: 'demande-delai-paiement-tva-ca3-2026-10.txt' })
    expect(plan.body).toContain('Atelier Lumen\nSIREN 123456789\n1 rue de la Paix, 75002 Paris')
    expect(plan.body).toContain('Le 19/12/2026')
    expect(plan.body).toContain('la somme de 30 000 000,00 € due au titre de : Déclaration de TVA d’octobre 2026')
    expect(plan.body).toContain('[à compléter] (nom du président)')
    expect(remission.body).toContain('article L247 du livre des procédures fiscales')
    expect(remission.body).toContain('- Majoration pour dépôt tardif : [à compléter]')
  })

  it('offers no letter where the action names none', () => {
    expect(lettersFor({ deadlineId: 'x:1', label: 'X', form: 'X', dueDate: TODAY, amountCents: null, regime: 'other', actions: [], risk: { lines: [] } }, regimeOf('vigilance')!, COMPANY, TODAY)).toEqual([])
  })
})

describe('assessLateObligations', () => {
  it('lists the open ones first, then the longest late, and the rules the figures wait for', () => {
    const late = tracked(deadline({}), record({ amountCents: BIG }))
    const closed = tracked(deadline({ id: 'tva-ca3:2026-03', date: '2026-04-21', legalDate: '2026-04-21' }), record({ filedOn: '2026-05-02', paidOn: '2026-05-02', amountCents: 10_000 }))
    const onTime = tracked(deadline({ id: 'tva-ca3:2026-02', date: '2026-03-19', legalDate: '2026-03-19' }), record({ filedOn: '2026-03-18', paidOn: '2026-03-18', amountCents: 10_000 }))
    const { items, summary } = assessLateObligations([closed, onTime, late], TODAY, COMPANY)
    expect(items.map((i) => [i.deadlineId, i.open, i.daysLate])).toEqual([
      ['tva-ca3:2026-10', true, 30],
      ['tva-ca3:2026-03', false, 11],
    ])
    expect(items[1].projection).toEqual([])
    expect(summary).toMatchObject({ count: 2, open: 1, complete: false })
    expect(summary.missingRules.map((r) => r.rule)).toEqual(expect.arrayContaining(['lateFilingSurcharge', 'lateInterest', 'officialAssessment', 'penaltyRemission']))
  })
})
