/**
 * The commissaire aux comptes (auditor.ts), the documents de gestion
 * prévisionnelle (provisional-documents.ts) and the participations
 * disclosures (participations-disclosure.ts) with the results @kledg/law
 * 0.36.0 gives: thresholds of D221-5 since 2024 (5 M€ of balance sheet,
 * 10 M€ of turnover, 50 employees, two of three exceeded), six exercices
 * of mandate (L821-44), three on the request of a third of the capital;
 * the documents of R232-3 from 300 employees or 18 M€ of turnover, the
 * first ones by 30 April after a closing on 31 December, sent within eight
 * days (R232-6); the mention of L233-13 and the annex table of L233-15.
 * Amounts above 2^31 cents.
 */

import { describe, expect, it } from 'vitest'
import { auditorObligation, type AuditorFacts } from '../auditor'
import { provisionalDocumentsOf } from '../provisional-documents'
import { disclosureHolders, disclosureStakes, participationsDisclosureOf } from '../participations-disclosure'
import { buildApprovalPack } from '../pack'
import { buildDocument } from '../documents/build'
import { renderMarkdown } from '../documents/markdown'
import { complete, contextFor } from './fixtures'

const SMALL = { balanceSheetTotalCents: 20_000_000, turnoverCents: 30_000_000, averageHeadcount: 3 }
const LARGE = { balanceSheetTotalCents: 6_000_000_000, turnoverCents: 12_000_000_000, averageHeadcount: 10 }

const facts = (over: Partial<AuditorFacts> = {}): AuditorFacts => ({
  legalType: 'SASU',
  fiscalYear: { startDate: '2025-01-01', endDate: '2025-12-31' },
  figures: LARGE,
  previous: LARGE,
  holdings: [],
  corporateHolders: [],
  groupFigures: null,
  groupHeadRequired: null,
  associatesRequest: false,
  hasAuditor: null,
  auditorName: null,
  ...over,
})

describe('commissaire aux comptes (auditorRequired)', () => {
  it('above two of the three thresholds: required, six exercices, a warning when none is recorded', () => {
    const view = auditorObligation(facts())!
    expect(view).toMatchObject({ required: true, thresholdsExceeded: true, mandateExercices: 6, noLongerRequiredAtMandateExpiry: false, thresholds: { balanceSheetTotalCents: 500_000_000, turnoverCents: 1_000_000_000, averageHeadcount: 50 } })
    expect(view.grounds.map((g) => g.id)).toEqual(['thresholds'])
    expect(view.summary).toContain('La société doit désigner un commissaire aux comptes\u00a0: elle dépasse à la clôture deux des trois seuils')
    expect(view.warning).toContain('aucun n’est enregistré')
    expect(view.sources.map((s) => s.label)).toContain('C. com., art. L227-9-1')
    expect(auditorObligation(facts({ hasAuditor: true }))!.warning).toBeNull()
  })

  it('below the thresholds: not required; with an auditor and two years below, the obligation ends at the expiry', () => {
    const view = auditorObligation(facts({ figures: SMALL, previous: SMALL, hasAuditor: true }))!
    expect(view).toMatchObject({ required: false, warning: null, noLongerRequiredAtMandateExpiry: true })
    expect(view.summary).toContain('La société n’est pas tenue de désigner un commissaire aux comptes')
    expect(view.summary).toContain('l’obligation cesse à l’expiration de son mandat')
  })

  it('without the headcount, it depends on it when the two other figures split', () => {
    const view = auditorObligation(facts({ figures: { balanceSheetTotalCents: 6_000_000_000, turnoverCents: 30_000_000, averageHeadcount: null }, previous: null }))!
    expect(view.required).toBeNull()
    expect(view.unknown[0]).toContain('l’effectif moyen')
    expect(view.warning).toBeNull()
    // Two figures already above: the headcount does not matter
    expect(auditorObligation(facts({ figures: { ...LARGE, averageHeadcount: null } }))!.required).toBe(true)
  })

  it('a company it controls (majority of the votes): the group figures entered decide', () => {
    const holdings = [{ name: 'Filiale Gamma', ownershipBp: 8_000 }, { name: 'Minoritaire Delta', ownershipBp: 2_000 }]
    const unknown = auditorObligation(facts({ figures: SMALL, previous: null, holdings }))!
    expect(unknown.controls).toEqual([{ name: 'Filiale Gamma', ownershipBp: 8_000 }])
    expect(unknown.required).toBeNull()
    expect(unknown.unknown[0]).toContain('Filiale Gamma')
    const head = auditorObligation(facts({ figures: SMALL, previous: null, holdings, groupFigures: LARGE }))!
    expect(head).toMatchObject({ required: true, threeExerciceMandatePossible: true })
    expect(head.grounds.map((g) => g.id)).toEqual(['group-head'])
  })

  it('on the request of a third of the capital: three exercices', () => {
    const view = auditorObligation(facts({ figures: SMALL, previous: SMALL, associatesRequest: true }))!
    expect(view).toMatchObject({ required: true, threeExerciceMandate: true })
    expect(view.summary).toContain('Le mandat est de trois exercices')
  })

  // Ordonnance_2023_77_40.formeDuLivreIIDuJour: an SEL in SAS form follows Book II of the Code de commerce (C. com. L227-9-1), by loi n° 90-1258, art. 1 from 2001-05-16, by the ordonnance n° 2023-77, art. 40 from 1 September 2024
  it('a SELAS: the rule of a SAS, under loi n° 90-1258 then the ordonnance n° 2023-77; a notice before 2001-05-16', () => {
    const before = auditorObligation(facts({ legalType: 'SELAS', fiscalYear: { startDate: '2023-07-01', endDate: '2024-06-30' } }))!
    expect(before).toMatchObject({ required: true, thresholdsExceeded: true })
    expect(before.sources.map((s) => s.label)).toContain('Loi n° 90-1258 du 31 décembre 1990, art. 1')
    const after = auditorObligation(facts({ legalType: 'SELAS' }))!
    expect(after.required).not.toBeNull()
    expect(after.sources.map((s) => s.label)).toContain('Ordonnance n° 2023-77 du 8 février 2023, art. 40')
    // Exercices closed from 2009 to 2016-04-01 (GAPS 301): the rule of a SAS too
    const old = auditorObligation(facts({ legalType: 'SELAS', fiscalYear: { startDate: '2015-01-01', endDate: '2015-12-31' } }))!
    expect(old.required).not.toBeNull()
    // Before the first version held of loi n° 90-1258, art. 1: no rule
    const oldest = auditorObligation(facts({ legalType: 'SELAS', fiscalYear: { startDate: '2000-01-01', endDate: '2000-12-31' } }))!
    expect(oldest.required).toBeNull()
    expect(oldest.summary).toContain('d’une SELAS')
    expect(oldest.summary).toContain('loi n° 90-1258')
  })

  it('no rule for a SARL: no answer', () => {
    expect(auditorObligation(facts({ legalType: 'SARL' }))).toBeNull()
  })

  it('in the pack: from the books and the payroll headcount, the warning in the pack', () => {
    const context = contextFor('SASU', {
      figures: { revenueCents: LARGE.turnoverCents, totalAssetsCents: LARGE.balanceSheetTotalCents, previous: null },
      companyFacts: { averageHeadcount: 12, previousAverageHeadcount: null, employeesAtClosing: 12, previousEmployeesAtClosing: null, holdings: [], corporateHolders: [], nextFiscalYearEnd: '2026-12-31' },
    })
    const pack = buildApprovalPack(context, complete({ hasAuditor: false }))
    expect(pack.auditor).toMatchObject({ required: true, figures: { averageHeadcount: 12 } })
    expect(pack.warnings).toContain(pack.auditor!.warning)
    // 120 M€ of turnover: above the threshold of R232-2 as well
    expect(pack.provisionalDocuments?.required).toBe(true)
    expect(pack.provisionalDocuments?.documents).toHaveLength(6)
    expect(pack.warnings.some((w) => w.startsWith('La société établit les documents de gestion prévisionnelle'))).toBe(true)
  })
})

describe('documents de gestion prévisionnelle (provisionalDocuments)', () => {
  const base = { closing: '2025-12-31', nextFiscalYearEnd: '2026-12-31', previous: null, today: '2026-04-30' }

  it('from 300 employees: the six documents and their days', () => {
    const view = provisionalDocumentsOf({ ...base, employees: 320, turnoverCents: 1_000_000_000 })!
    expect(view.required).toBe(true)
    expect(view.documents.map((d) => [d.ruleId, d.dueBy, d.communicateBy])).toEqual([
      ['previsionnel-plan-financement', '2026-04-30', '2026-05-08'],
      ['previsionnel-compte-resultat', '2026-04-30', '2026-05-08'],
      ['previsionnel-situation-s1', '2026-10-31', '2026-11-08'],
      ['previsionnel-compte-resultat-revision', '2026-10-31', '2026-11-08'],
      ['previsionnel-situation-s2', '2027-04-30', '2027-05-08'],
      ['previsionnel-tableau-financement', '2027-04-30', '2027-05-08'],
    ])
    expect(view.communicateIfDrawnUpToday).toBe('2026-05-08')
  })

  it('below both: not due; without the payroll, it depends on the headcount unless the turnover is enough', () => {
    expect(provisionalDocumentsOf({ ...base, employees: 4, turnoverCents: 1_000_000_000 })).toMatchObject({ required: false, documents: [] })
    const unknown = provisionalDocumentsOf({ ...base, employees: null, turnoverCents: 1_000_000_000 })!
    expect(unknown.required).toBeNull()
    expect(unknown.unknown[0]).toContain('l’effectif salarié à la clôture')
    expect(provisionalDocumentsOf({ ...base, employees: null, turnoverCents: 2_000_000_000 })!.required).toBe(true)
  })
})

describe('participations and holders (participationsDisclosure)', () => {
  it('stakes taken, the holders of L233-13 and the annex table of L233-15', () => {
    const stakes = disclosureStakes([{ company: 'Filiale Gamma', seatInFrance: true, openingPercent: 0, closingPercent: 60, controlTaken: true }], [{ name: 'Filiale Gamma', ownershipBp: 6_000 }, { name: 'Atelier Epsilon', ownershipBp: 1_500 }])
    expect(stakes).toHaveLength(2)
    const view = participationsDisclosureOf({ asOf: '2025-12-31', stakes, holders: disclosureHolders([{ name: 'Holding Alpha', shares: 3_000_000_000 }], 3_000_000_000) })!
    expect(view.stakesToMention).toEqual([{ name: 'Filiale Gamma', thresholdExceeded: 'half', controlTaken: true }])
    expect(view.annexTableRequired).toBe(true)
    expect(view.holdersToMention.map((h) => h.mention)).toEqual(['Holding Alpha détient plus des dix-neuf vingtièmes du capital social ou des droits de vote.'])
  })

  it('the management report names the holders of the capital', () => {
    const context = contextFor('SAS')
    const d = complete()
    const pack = buildApprovalPack(context, d)
    expect(pack.managementReport.disclosure?.holdersToMention.map((h) => h.name)).toEqual(['Jeanne Martin', 'Holding Beta'])
    const md = renderMarkdown(buildDocument('management-report', { context, details: d, pack }))
    expect(md).toContain('Répartition du capital')
    expect(md).toContain('Jeanne Martin détient plus de la moitié du capital social ou des droits de vote.')
    expect(md).toContain('Holding Beta détient plus du tiers du capital social ou des droits de vote.')
  })
})
