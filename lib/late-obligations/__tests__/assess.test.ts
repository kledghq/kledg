/**
 * Late obligations (lib/late-obligations): which deadlines are late, the
 * regime each rule falls under, the risk computed through the adapter to
 * @kledg/law (law.ts), the procedure, the actions and the letter drafts.
 *
 * Figures are those @kledg/law 0.32.0 gives, asserted around the days a
 * stage changes: the intérêt de retard of CGI 1727 (0,20 % a month, counted
 * from the month after the due date), the 10 % then 40 % of CGI 1728 the day
 * after the 30th day from a mise en demeure, the 5 % of CGI 1731, the
 * URSSAF surcharge of CSS R243-16 (5 % plus 0,2 % a month or fraction), the
 * DSN penalty of CSS R243-12 (capped while the delay is five days or less),
 * 150 € for a document not filed (CGI 1729 B), 1 500 € at most for the
 * accounts not filed (C. com. R247-3), the 5 % of CGI 1731 B on a CFE unpaid
 * 45 days after its roll (the avis entered, else the roll of 31 October),
 * the réclamation of a local direct tax until 31 December of the next year
 * (LPF R*196-2). A case the library holds no rule for (the CVAE under LPF
 * L66) is a notice, no figure.
 */

import { formatCentsFr } from '@/lib/utils/money'
import { describe, expect, it } from 'vitest'
import type { Deadline } from '@/lib/deadlines/types'
import { RULE_LIST } from '@/lib/deadlines/rules'
import { deriveStatus, type TrackedDeadline, type TrackerRecord } from '@/lib/declarations/status'
import { assessLateObligation, assessLateObligations, lateFactsOf, lateObligationsFrom, PROJECTION_DAYS, riskLinesAt } from '../assess'
import { claimDeadline, dsnLatePenalty, lateInterest, latePaymentSurcharge, officialAssessment, reassessmentLimit, socialLateSurcharge, undeclaredSumsFine } from '../law'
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

const cfeDeadline = (year: number) => deadline({ id: `cfe:${year}`, ruleId: 'cfe', form: 'CFE', label: `CFE ${year}`, category: 'cfe', date: `${year}-12-15`, legalDate: `${year}-12-15` })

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
    expect(regimeOf('das2')).toMatchObject({ regime: 'third-party-return' })
    expect(regimeOf('das2')?.unmapped).toBeUndefined()
    expect(regimeOf('dividendes-ifu')).toMatchObject({ regime: 'third-party-return', distributions: true })
    expect(regimeOf('retenue-2494')).toMatchObject({ regime: 'tax-return', tax: 'withholding', withholding: 'non-resident-182' })
    expect(regimeOf('dividendes-2777')).toMatchObject({ regime: 'tax-return', tax: 'withholding', withholding: 'levy-117-quater-125-a' })
    expect(regimeOf('taxes-vehicules')).toMatchObject({ regime: 'tax-return', tax: 'vehicle-taxes', returnKind: 'vehicle-taxes' })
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
  it('maps a Dated result to its value and sources', () => {
    const interest = lateInterest({ asOf: TODAY, dueDate: '2026-11-19', baseCents: BIG })
    expect(interest).toMatchObject({ available: true, rule: 'lateInterest', value: { monthlyRateBp: 20, months: 1, countFrom: '2026-12-01', interestCents: 6_000_000 } })
    expect(interest.available && interest.sources[0].label).toBe('CGI, art. 1727')
    expect(interest.available && 'version' in interest.value).toBe(false)
    expect(latePaymentSurcharge({ asOf: TODAY, tax: 'vat', dueDate: '2026-11-19', unpaidCents: 50_000 })).toMatchObject({ available: true, value: { ratePercent: 5, surchargeCents: 2_500 } })
    expect(officialAssessment({ asOf: TODAY, returnKind: 'vat', dueDate: '2026-11-19' })).toMatchObject({ available: true, value: { formalNoticeRequired: false, taxationOfficeOpen: true } })
    expect(reassessmentLimit({ asOf: TODAY, tax: 'is', periodEnd: '2025-12-31' })).toMatchObject({ available: true, value: { lastDay: '2028-12-31', article: 'L169' } })
    expect(claimDeadline({ asOf: TODAY, kind: 'assessment', eventDate: TODAY })).toMatchObject({ available: true, value: { lastDay: '2028-12-31' } })
  })

  it('answers no-rule, with the article to name, where the library holds none', () => {
    expect(latePaymentSurcharge({ asOf: TODAY, tax: 'cfe', dueDate: '2026-12-15', unpaidCents: 50_000 })).toEqual({ available: false, reason: 'no-rule', rule: 'latePaymentSurcharge', text: 'CGI, art. 1731 B (CFE)', asOf: TODAY })
    expect(officialAssessment({ asOf: TODAY, returnKind: 'cvae', dueDate: '2026-05-20' })).toMatchObject({ available: false, reason: 'no-rule', rule: 'officialAssessment' })
    // The count would start before 2018 (the 0,40 % era is not held).
    expect(lateInterest({ asOf: TODAY, dueDate: '2017-11-19', baseCents: 100 })).toMatchObject({ available: false, reason: 'no-rule', text: 'CGI, art. 1727' })
    // The taxe sur les salaires: LPF L169 A, end of the third year (@kledg/law 0.43.0).
    expect(reassessmentLimit({ asOf: TODAY, tax: 'payroll-tax', periodEnd: '2026-10-31' })).toMatchObject({ available: true, value: { lastDay: '2029-12-31', article: 'L169 A' } })
  })
})

describe('risk', () => {
  it('a VAT return not filed: 10 % surcharge and the interest of one month, the next month on 1 January', () => {
    const [facts] = lateFactsOf([tracked(deadline({}), record({ amountCents: BIG }))], TODAY)
    const lines = riskLinesAt(facts, regimeOf('tva-ca3')!, TODAY, { withNext: true })
    expect(lines.map((l) => [l.kind, l.amountCents, l.law.rule, l.law.available])).toEqual([
      ['filing-surcharge', 300_000_000, 'lateFilingSurcharge', true],
      ['interest', 6_000_000, 'lateInterest', true],
    ])
    expect(lines[0].stage).toBe('10\u00a0%, dépôt tardif')
    // No notice recorded: the 40 % stage has no day yet.
    expect(lines[0].nextIncrease).toBeNull()
    expect(lines[1]).toMatchObject({ stage: '0,2\u00a0% par mois, 1 mois', nextIncrease: { date: '2027-01-01', amountCents: 12_000_000 } })
    const item = assessLateObligation(facts, TODAY, COMPANY)
    expect(item.risk).toMatchObject({ knownCents: 306_000_000, complete: true })
    expect(PROJECTION_DAYS).toEqual([30, 90, 180])
    expect(item.projection.map((p) => p.date)).toEqual(['2027-01-18', '2027-03-19', '2027-06-17'])
    expect(item.daysLate).toBe(30)
  })

  it('the interest starts with the month after the due date', () => {
    const [facts] = lateFactsOf([tracked(deadline({}), record({ amountCents: BIG }))], TODAY)
    const interestOn = (day: string) => riskLinesAt(facts, regimeOf('tva-ca3')!, day).find((l) => l.kind === 'interest')
    expect(interestOn('2026-11-30')).toMatchObject({ amountCents: 0, detail: 'L’intérêt court à partir du 01/12/2026.' })
    expect(interestOn('2026-12-01')?.amountCents).toBe(6_000_000)
  })

  it('after a mise en demeure, the surcharge stays at 10 % up to the 30th day, 40 % from the next', () => {
    const [facts] = lateFactsOf([tracked(deadline({}), record({ amountCents: BIG, formalNoticeReceivedOn: '2026-11-19' }))], TODAY)
    const filing = (day: string, withNext = false) => riskLinesAt(facts, regimeOf('tva-ca3')!, day, { withNext })[0]
    expect(filing(TODAY, true)).toMatchObject({ amountCents: 300_000_000, nextIncrease: { date: '2026-12-20', amountCents: 1_200_000_000 } })
    expect(filing(TODAY).detail).toContain('au plus tard le 19/12/2026')
    expect(filing('2026-12-20')).toMatchObject({ amountCents: 1_200_000_000, stage: '40\u00a0%, dépôt après le délai de la mise en demeure' })
  })

  it('without the amount due, the lines ask for it', () => {
    const [facts] = lateFactsOf([tracked(deadline({}), null)], TODAY)
    expect(riskLinesAt(facts, regimeOf('tva-ca3')!, TODAY).map((l) => [l.amountCents, l.needsAmount])).toEqual([
      [null, true],
      [null, true],
    ])
  })

  it('a CFE unpaid 45 days after its roll carries the 5 % of CGI 1731 B; without the avis, the roll of 31 October is an estimate', () => {
    const item = assessLateObligation(lateFactsOf([tracked(cfeDeadline(2026), record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    expect(item.risk.lines[0]).toMatchObject({ kind: 'payment-surcharge', amountCents: 150_000_000, stage: '5\u00a0%', law: { available: true, rule: 'latePaymentSurcharge', reason: null } })
    expect(item.risk.lines[0].law.text).toContain('CGI, art. 1731 B')
    expect(item.risk.lines[0].detail).toBe('Sans majoration jusqu’au 15/12/2026, d’après la mise en recouvrement du rôle le 31/10/2026\u00a0: date estimée, saisissez la date de l’avis sur la page Impôts locaux.')
    // The réclamation of a local direct tax: 31 December of the year after the avis (LPF R*196-2).
    expect(item.actions.find((a) => a.code === 'contest')).toMatchObject({ deadline: '2027-12-31', law: { available: true, text: 'LPF, art. R*196-2' } })
  })

  it('the roll date of the avis entered moves the last day of the CFE: no surcharge before it', () => {
    const [facts] = lateFactsOf([tracked(cfeDeadline(2026), record({ amountCents: 50_000 }))], TODAY, { cfe: { 2026: { rollCollectionDate: '2026-11-20' } } })
    expect(facts.cfe).toEqual({ rollCollectionDate: '2026-11-20', estimated: false })
    const [line] = riskLinesAt(facts, regimeOf('cfe')!, TODAY)
    expect(line).toMatchObject({ kind: 'payment-surcharge', amountCents: 0, detail: 'Sans majoration jusqu’au 04/01/2027, d’après la mise en recouvrement du rôle le 20/11/2026.' })
    expect(riskLinesAt(facts, regimeOf('cfe')!, '2027-01-05')[0].amountCents).toBe(2_500)
  })

  it('reckons the fine of a late DAS2 or IFU on the sums read in Kledg when the tracker holds none (CGI 1736, I; GAPS 264)', () => {
    const das2 = deadline({ id: 'das2:2025', ruleId: 'das2', form: 'DAS2', label: 'Déclaration des honoraires versés en 2025', category: 'liasse', date: '2026-05-19', legalDate: '2026-05-19' })
    const ifu = deadline({ id: 'dividendes-ifu:2025', ruleId: 'dividendes-ifu', form: 'IFU (2561)', label: 'IFU (2561) des dividendes payés en 2025', category: 'dividendes', date: '2026-02-15', legalDate: '2026-02-15' })
    const thirdParty = { 'das2:2025': { declaredCents: 300_000, from: 'fees' as const }, 'dividendes-ifu:2025': { declaredCents: 1_000_000, from: 'dividends' as const } }
    const [fees, dividends] = lateFactsOf([tracked(das2, record({})), tracked(ifu, record({}))], TODAY, { thirdParty })
    expect([fees.amountCents, fees.amountFrom, dividends.amountCents, dividends.amountFrom]).toEqual([300_000, 'fees', 1_000_000, 'dividends'])
    const rate = undeclaredSumsFine({ asOf: '2026-05-19', undeclaredCents: 300_000, firstBreach: false, madeGoodWithinYear: false })
    const [feesFine] = riskLinesAt(fees, regimeOf('das2')!, TODAY)
    expect(feesFine).toMatchObject({ kind: 'fine', needsAmount: false, amountCents: rate.available ? rate.value.fineCents : null })
    expect(feesFine.amountCents).toBeGreaterThan(0)
    expect(feesFine.detail).toContain('Sommes lues dans Kledg\u00a0: honoraires à déclarer, page Honoraires versés (DAS2).')
    expect(riskLinesAt(dividends, regimeOf('dividendes-ifu')!, TODAY)[0].detail).toContain('dividendes versés dans l’année')
    // An amount entered in the tracker wins over the sums read.
    const [entered] = lateFactsOf([tracked(das2, record({ amountCents: 50_000 }))], TODAY, { thirdParty })
    expect([entered.amountCents, entered.amountFrom]).toEqual([50_000, undefined])
  })

  it('a late CFE carries the surcharge of CGI 1731 B alone, without the intérêt de retard of CGI 1727 (GAPS 229)', () => {
    for (const ruleId of ['cfe', 'cfe-acompte']) {
      const d = ruleId === 'cfe' ? cfeDeadline(2026) : deadline({ id: 'cfe-acompte:2026', ruleId, form: 'CFE', label: 'Acompte de CFE 2026', category: 'cfe', date: '2026-06-15', legalDate: '2026-06-15' })
      const [facts] = lateFactsOf([tracked(d, record({ amountCents: 400_000 }))], TODAY)
      expect(riskLinesAt(facts, regimeOf(ruleId)!, '2027-06-30').map((l) => l.kind)).toEqual(['payment-surcharge'])
    }
  })

  it('a CFE acompte unpaid carries the 5 % from the 15th of the month after it became due', () => {
    const acompte = deadline({ id: 'cfe-acompte:2026', ruleId: 'cfe-acompte', form: 'CFE', label: 'Acompte de CFE 2026', category: 'cfe', date: '2026-06-15', legalDate: '2026-06-15' })
    const [facts] = lateFactsOf([tracked(acompte, record({ amountCents: 400_000 }))], TODAY)
    expect(facts.cfe).toEqual({ instalmentDueSince: '2026-05-31' })
    expect(riskLinesAt(facts, regimeOf('cfe-acompte')!, TODAY)[0]).toMatchObject({ amountCents: 20_000, detail: 'Sans majoration jusqu’au 15/06/2026, le 15 du mois qui suit celui où l’acompte est devenu exigible (31/05/2026).' })
  })

  it('a return filed in time and paid late carries the payment surcharge (CGI 1731, 2), not the filing one', () => {
    const [facts] = lateFactsOf([tracked(deadline({}), record({ filedOn: '2026-11-18', amountCents: 50_000 }))], TODAY)
    expect(riskLinesAt(facts, regimeOf('tva-ca3')!, TODAY).map((l) => [l.kind, l.amountCents])).toEqual([
      ['payment-surcharge', 2_500],
      ['interest', 100],
    ])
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

  it('the accounts of a SASU approved late: the day of accountsApprovalDeadline, no extension by the court', () => {
    const approval = deadline({ id: 'approbation:2025-12-31', ruleId: 'approbation', form: 'Approbation des comptes', category: 'juridique', date: '2026-06-30', legalDate: '2026-06-30' })
    const [facts] = lateFactsOf([tracked(approval, null)], TODAY, { approvalForm: 'SASU' })
    const item = assessLateObligation(facts, TODAY, COMPANY)
    expect(item.risk.lines[0]).toMatchObject({ kind: 'sanction', amountCents: null, noAmount: true, law: { available: true } })
    expect(item.risk.lines[0].detail).toContain('au plus tard le 30/06/2026')
    expect(item.risk.lines[0].detail).toContain('ne peut pas être prolongé')
    expect(item.risk.complete).toBe(true)
    expect(item.steps).toEqual([expect.objectContaining({ code: 'extension', title: 'Pas de prolongation par le tribunal', date: '2026-06-30' })])
    expect(item.steps[0].detail).toContain('délai de 6 mois')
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

  it('a DAS2 not filed: 50 % of the sums not declared (CGI 1736, I, 1), at most while a first breach can still be made good this year', () => {
    const das2 = deadline({ id: 'das2:2025', ruleId: 'das2', form: 'DAS2', category: 'liasse', date: '2026-05-05', legalDate: '2026-05-05' })
    const [line] = assessLateObligation(lateFactsOf([tracked(das2, record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY).risk.lines
    expect(line).toMatchObject({ kind: 'fine', amountCents: 1_500_000_000, ceiling: true, stage: '50 %', law: { available: true, rule: 'undeclaredSumsFine', text: 'CGI, art. 1736, I, 1' } })
    expect(line.detail).toContain('déposée au plus tard le 31/12/2026')
    // Without the sums, the line asks for them
    const [unknown] = assessLateObligation(lateFactsOf([tracked(das2, null)], TODAY)[0], TODAY, COMPANY).risk.lines
    expect(unknown).toMatchObject({ amountCents: null, needsAmount: true, law: { available: true, rule: 'undeclaredSumsFine' } })
    expect(unknown.detail).toContain('total des sommes à déclarer')
  })

  it('a DAS2 filed after the end of the year it was due: the whole fine, no waiver', () => {
    const das2 = deadline({ id: 'das2:2024', ruleId: 'das2', form: 'DAS2', category: 'liasse', date: '2025-05-05', legalDate: '2025-05-05' })
    const item = assessLateObligation(lateFactsOf([tracked(das2, record({ filedOn: '2026-02-01', amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    expect(item.risk.lines[0]).toMatchObject({ amountCents: 1_500_000_000, law: { rule: 'undeclaredSumsFine' } })
    expect(item.risk.lines[0].ceiling).toBeUndefined()
    expect(item.risk.complete).toBe(true)
  })

  it('an IFU not filed: the same fine, and its cap of 750 € for income wrongly declared not eligible to the 40 % allowance (CGI 1736, I, 2)', () => {
    const ifu = deadline({ id: 'dividendes-ifu:2025', ruleId: 'dividendes-ifu', form: '2561', category: 'dividendes', date: '2026-02-15', legalDate: '2026-02-15' })
    const [line] = assessLateObligation(lateFactsOf([tracked(ifu, record({ amountCents: 10_000_000 }))], TODAY)[0], TODAY, COMPANY).risk.lines
    expect(line).toMatchObject({ amountCents: 5_000_000, law: { rule: 'undeclaredSumsFine' } })
    expect(line.detail).toContain(`plafonnée à ${formatCentsFr(75_000)} par déclaration`)
  })
})

describe('social: the DSN and its contributions', () => {
  const dsn = deadline({ id: 'dsn:2026-11', ruleId: 'dsn', form: 'DSN', label: 'DSN de novembre 2026', category: 'paie', date: '2026-12-15', legalDate: '2026-12-15' })
  const payroll = { 'dsn:2026-11': { employees: 200, contributionsCents: 120_000 } }

  it('the URSSAF surcharge from the payroll contributions: 5 % plus 0,2 % from the day after the due date, a month more the same day of the next month', () => {
    const [facts] = lateFactsOf([tracked(dsn, null)], TODAY, { social: payroll })
    expect(facts.social).toEqual({ employees: 200, contributionsCents: 120_000, contributionsFrom: 'payroll' })
    const surcharge = (day: string) => riskLinesAt(facts, regimeOf('dsn')!, day).find((l) => l.kind === 'social-surcharge')
    expect(surcharge('2026-12-15')?.amountCents).toBe(0)
    expect(surcharge('2026-12-16')?.amountCents).toBe(6_240)
    expect(surcharge('2027-01-15')?.amountCents).toBe(6_240)
    expect(surcharge('2027-01-16')?.amountCents).toBe(6_480)
    expect(surcharge(TODAY)?.detail).toContain('bulletins du mois calculés dans Kledg')
  })

  it('the DSN penalty per employee, capped while five days late or less', () => {
    const [facts] = lateFactsOf([tracked(dsn, null)], TODAY, { social: payroll })
    const penalty = (day: string, withNext = false) => riskLinesAt(facts, regimeOf('dsn')!, day, { withNext }).find((l) => l.kind === 'dsn-penalty')
    expect(penalty('2026-12-20')).toMatchObject({ amountCents: 600_750, minimum: false, stage: '1 mois de retard, plafonnée pour un retard court' })
    expect(penalty('2026-12-21')?.amountCents).toBe(1_201_500)
    expect(penalty('2026-12-19', true)?.nextIncrease).toEqual({ date: '2026-12-21', amountCents: 1_201_500 })
    expect(dsnLatePenalty({ asOf: '2026-12-21', dueDate: '2026-12-15', employees: 200 })).toMatchObject({ available: true, value: { monthsLate: 1, withinFiveDays: false } })
  })

  it('without payroll in Kledg: the surcharge asks for the amount, the penalty is a minimum for one employee', () => {
    const item = assessLateObligation(lateFactsOf([tracked(dsn, null)], TODAY)[0], TODAY, COMPANY)
    expect(item.risk.lines.map((l) => [l.kind, l.amountCents, l.needsAmount ?? false, l.minimum ?? false])).toEqual([
      ['social-surcharge', null, true, false],
      ['dsn-penalty', 6_008, false, true],
    ])
    expect(item.risk.complete).toBe(false)
    expect(item.risk.lines[1].detail).toContain('Kledg ne connaît pas l’effectif')
    expect(socialLateSurcharge({ asOf: TODAY, dueDate: '2026-12-15', contributionsCents: 0 })).toMatchObject({ available: true })
  })

  it('remission: admissible once paid; the complementary surcharge only if paid by the day the law gives', () => {
    const open = assessLateObligation(lateFactsOf([tracked(dsn, null)], TODAY, { social: payroll })[0], TODAY, COMPANY)
    const remission = open.actions.find((a) => a.code === 'remission')!
    expect(remission.detail).toContain('n’est recevable qu’une fois les cotisations payées')
    expect(remission.detail).toContain('payées au plus tard le 14/01/2027')
    expect(open.remission).toMatchObject({ social: true, graciousRemissionPossible: false })
    const paid = assessLateObligation(lateFactsOf([tracked(dsn, record({ filedOn: '2026-12-18' }))], TODAY, { social: payroll })[0], TODAY, COMPANY)
    expect(paid.remission).toMatchObject({ graciousRemissionPossible: true, complementaryRemissionPossible: true, fullRemission: true })
    expect(paid.letters.find((l) => l.kind === 'remission')?.body).toContain('je sollicite également la remise de la majoration complémentaire')
  })
})

describe('procedure and actions', () => {
  it('a return not filed: mise en demeure, then taxation d’office; once a notice is recorded, the next step moves on', () => {
    const before = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    expect(before.steps.map((s) => s.code)).toEqual(['formal-notice', 'official-assessment', 'recovery', 'reassessment'])
    expect(before.nextStep?.code).toBe('formal-notice')
    expect(before.canRecordNotice).toBe(true)
    // VAT: no mise en demeure is needed before the taxation d'office (LPF L66, 3°).
    expect(before.steps[1]).toMatchObject({ title: 'Taxation d’office possible', law: { available: true, rule: 'officialAssessment' } })
    // The droit de reprise of the VAT of October 2026 (LPF L176).
    expect(before.steps[3]).toMatchObject({ date: '2029-12-31', law: { text: 'LPF, art. L176' } })
    const after = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ amountCents: BIG, formalNoticeReceivedOn: '2026-12-10' }))], TODAY)[0], TODAY, COMPANY)
    expect(after.steps[0]).toMatchObject({ done: true, date: '2026-12-10' })
    expect(after.nextStep?.code).toBe('official-assessment')
  })

  it('says where to file and pay, and never files or pays', () => {
    const item = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    expect(item.actions.map((a) => a.code)).toEqual(['file', 'pay', 'record-notice', 'regularise', 'payment-plan', 'remission', 'contest'])
    expect(item.actions.find((a) => a.code === 'regularise')?.detail).toBe('Déposée aujourd’hui, la déclaration porte une majoration de 10\u00a0%. Sans dépôt dans le délai d’une mise en demeure, elle passe à 40\u00a0%.')
    expect(item.actions[0]).toMatchObject({ title: 'Déposer CA3 maintenant', counter: { url: 'https://www.impots.gouv.fr/professionnel' } })
    expect(item.actions[0].detail).toContain('Kledg ne dépose rien')
    expect(item.actions[1].title).toBe('Payer 30 000 000,00 €')
    expect(item.actions.find((a) => a.code === 'contest')).toMatchObject({ deadline: '2028-12-31', law: { available: true, rule: 'claimDeadline' } })
    const remission = item.actions.find((a) => a.code === 'remission')!
    expect(remission.detail).toContain('transaction')
    expect(remission.detail).toContain('remise gracieuse')
    expect(item.remission).toMatchObject({ social: false, transactionPossible: true, graciousRemissionPossible: true })
  })

  it('an IS return not filed: the taxation d’office needs a notice (LPF L68), and the day to file after it', () => {
    const liasse = deadline({ id: 'liasse:2025-12-31', ruleId: 'liasse', form: '2065', label: 'Liasse 2025', category: 'liasse', date: '2026-05-20', legalDate: '2026-05-20', period: { start: '2025-01-01', end: '2025-12-31' } })
    const item = assessLateObligation(lateFactsOf([tracked(liasse, record({ formalNoticeReceivedOn: '2026-12-10' }))], TODAY)[0], TODAY, COMPANY)
    expect(item.steps.find((s) => s.code === 'official-assessment')).toMatchObject({ title: 'Taxation d’office', date: '2027-01-09' })
    expect(item.steps.find((s) => s.code === 'reassessment')).toMatchObject({ date: '2028-12-31', law: { text: 'LPF, art. L169' } })
  })

  it('a CVAE return: LPF L66 does not name it, so no taxation d’office; the contradictory procedure within the limit of LPF L174', () => {
    const cvae = deadline({ id: 'cvae-solde:2025', ruleId: 'cvae-solde', form: '1329-DEF', label: 'CVAE 2025', category: 'cvae', date: '2026-05-20', legalDate: '2026-05-20' })
    const item = assessLateObligation(lateFactsOf([tracked(cvae, record({ amountCents: 10_000 }))], TODAY)[0], TODAY, COMPANY)
    const step = item.steps.find((s) => s.code === 'official-assessment')
    expect(step).toMatchObject({ title: 'Pas de taxation d’office', date: '2028-12-31', law: { available: true, rule: 'reassessmentLimit', text: 'LPF, art. L174 (version June-December 2026)' } })
    expect(step?.detail).toContain('LPF, art. L55')
    expect(step?.detail).toContain('LPF, art. L73')
    expect(step?.detail).toContain('10\u00a0%')
  })

  it('a 2777 of the withholding: no taxation d’office; the contradictory procedure within the limit of LPF L169 A', () => {
    const w = deadline({ id: 'dividendes-2777:2026-05', ruleId: 'dividendes-2777', form: '2777-SD', label: '2777 de mai 2026', category: 'dividendes', date: '2026-06-15', legalDate: '2026-06-15' })
    const item = assessLateObligation(lateFactsOf([tracked(w, record({ amountCents: 10_000 }))], TODAY)[0], TODAY, COMPANY)
    const step = item.steps.find((s) => s.code === 'official-assessment')
    expect(step).toMatchObject({ title: 'Pas de taxation d’office', date: '2029-12-31', law: { available: true, rule: 'reassessmentLimit', text: 'LPF, art. L169 A, LPF, art. L169' } })
    expect(step?.detail).toContain('LPF, art. L55')
  })

  it('a 2494 of the fourth quarter: the limit of LPF L169 counted from the day its retenues were due (doctrine), no taxation d’office', () => {
    const w = deadline({ id: 'retenue-2494:2025-T4', ruleId: 'retenue-2494', form: '2494-SD', label: '2494 du 4e trimestre 2025', category: 'paie', date: '2026-01-15', legalDate: '2026-01-15', period: { start: '2025-10-01', end: '2025-12-31' } })
    const item = assessLateObligation(lateFactsOf([tracked(w, record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    expect(item.steps.find((s) => s.code === 'official-assessment')).toMatchObject({ title: 'Pas de taxation d’office', date: '2029-12-31' })
    expect(item.steps.find((s) => s.code === 'reassessment')).toMatchObject({ date: '2029-12-31', law: { available: true, rule: 'reassessmentLimit', text: 'LPF, art. L169, BOI-CF-PGR-10-20, § 290 (doctrine)' } })
  })

  it('the vehicle taxes: taxation d’office without notice (LPF L66, 3°, by CIBS L180-1) and the limit of VAT (LPF L176)', () => {
    const v = deadline({ id: 'taxes-vehicules:2025', ruleId: 'taxes-vehicules', form: '3310-A', label: 'Taxes sur les véhicules 2025', category: 'tva', date: '2026-01-26', legalDate: '2026-01-26', period: { start: '2025-01-01', end: '2025-12-31' } })
    const item = assessLateObligation(lateFactsOf([tracked(v, record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    expect(item.steps.find((s) => s.code === 'official-assessment')).toMatchObject({ title: 'Taxation d’office possible', law: { available: true, rule: 'officialAssessment' } })
    expect(item.steps.find((s) => s.code === 'reassessment')).toMatchObject({ date: '2028-12-31', law: { available: true, text: 'CIBS, art. L180-1 (version 2022-2026), LPF, art. L176' } })
  })

  it('a return filed: correcting it, with the rates of CGI 1729 and the droit à l’erreur', () => {
    const item = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ filedOn: '2026-12-01', paidOn: '2026-12-01', amountCents: 50_000 }))], TODAY)[0], TODAY, COMPANY)
    const correct = item.actions.find((a) => a.code === 'correct')!
    expect(correct.detail).toContain('majoration de 0\u00a0%')
    expect(correct.detail).toContain('réduit de 50\u00a0%')
    expect(correct.detail).toContain('majoration de 40\u00a0%')
    expect(correct.detail).toContain('droit à l’erreur')
    expect(correct.law).toMatchObject({ available: true, rule: 'rightToError, inaccuracySurcharge' })
    // Paid on 1 December 2026: the tax can be contested until the end of 2028 (R*196-1, b).
    expect(item.actions.find((a) => a.code === 'contest')?.detail).toContain('Pour contester l’impôt payé le 01/12/2026, jusqu’au 31/12/2028.')
  })

  it('the président’s personal exposure: LPF L267, and the tax fraud of CGI 1741 as information only', () => {
    const item = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ amountCents: BIG }))], TODAY)[0], TODAY, COMPANY)
    expect(item.exposure.map((e) => e.code)).toEqual(['director-liability', 'tax-fraud'])
    expect(item.exposure[0]).toMatchObject({ law: { available: true, rule: 'directorTaxLiability' } })
    expect(item.exposure[0].conditions).toHaveLength(3)
    expect(item.exposure[0].detail).toContain('président du tribunal judiciaire')
    expect(item.exposure[1]).toMatchObject({ title: 'Fraude fiscale (pour information)', maxFineCents: 50_000_000, law: { rule: 'taxFraudOffence' } })
    expect(item.exposure[1].detail).toContain('Pour information seulement')
    // Paid late but filed: no exposure is listed.
    const settled = assessLateObligation(lateFactsOf([tracked(deadline({}), record({ filedOn: '2026-12-01', paidOn: '2026-12-01', amountCents: 50_000 }))], TODAY)[0], TODAY, COMPANY)
    expect(settled.exposure).toEqual([])
  })

  it('a DSN not filed is paid to the URSSAF through net-entreprises, with its letters addressed to the URSSAF', () => {
    const dsn = deadline({ id: 'dsn:2026-11', ruleId: 'dsn', form: 'DSN', category: 'paie', date: '2026-12-05', legalDate: '2026-12-05' })
    const item = assessLateObligation(lateFactsOf([tracked(dsn, record({ amountCents: 120_000 }))], TODAY)[0], TODAY, COMPANY)
    expect(item.risk.lines.map((l) => l.law.rule)).toEqual(expect.arrayContaining(['dsnLatePenalty']))
    expect(item.letters.map((l) => l.kind)).toEqual(['payment-plan', 'remission'])
    expect(item.letters[1].body).toContain('URSSAF de [à compléter]')
    expect(item.letters[1].body).toContain('article R243-20 du code de la sécurité sociale')
    // The amount in the tracker wins over the payroll.
    expect(item.risk.lines[0]).toMatchObject({ kind: 'social-surcharge', amountCents: 6_240 })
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
    expect(remission.body).toContain('je sollicite une transaction')
    expect(remission.body).toContain('- Majoration pour dépôt tardif\u00a0: 3 000 000,00 €')
  })

  it('offers no letter where the action names none', () => {
    expect(lettersFor({ deadlineId: 'x:1', label: 'X', form: 'X', dueDate: TODAY, amountCents: null, regime: 'other', actions: [], risk: { lines: [] }, remission: null }, regimeOf('vigilance')!, COMPANY, TODAY)).toEqual([])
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
    expect(summary).toMatchObject({ count: 2, open: 1, complete: true, notComputed: [] })
    expect(summary.knownCents).toBe(items[0].risk.knownCents + items[1].risk.knownCents)
  })

  it('computes the CFE now: no case left without rule, the totals complete', () => {
    const cfe = (year: number) => tracked(cfeDeadline(year), record({ amountCents: 50_000 }))
    const { items, summary } = assessLateObligations([cfe(2025), cfe(2026)], TODAY, COMPANY)
    expect(summary.notComputed).toEqual([])
    expect(items.map((i) => i.risk.lines.find((l) => l.kind === 'payment-surcharge')?.amountCents)).toEqual([2_500, 2_500])
  })
})
