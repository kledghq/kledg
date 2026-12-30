/**
 * Content of the annexe per size category (règlement ANC 2014-03, PCG
 * version of 1 January 2026): micro-entreprise (C. com. L123-16-1, PCG art.
 * 811-7), small company under the régime simplifié (C. com. L123-25, PCG
 * art. 811-8), small company (C. com. L123-16, PCG art. 811-9), medium and
 * large (every article of chapter III). Nothing is invented: what only the
 * user knows is listed as missing until answered.
 */

import { describe, expect, it } from 'vitest'
import type { SizeCategory } from '@/lib/approval/size'
import { accrualAccounts, annexeListOf, buildAnnexe, isHoldingActivityCode, type AccountYear, type AnnexeData } from '../build-annexe'
import { buildFixedAssetReport } from '../fixed-asset-report'
import { AnnexeDetailsSchema, emptyAnnexeDetails, type AnnexeDetails } from '../schemas'
import { annexeDocument } from '../annexe-document'
import { renderMarkdown } from '@/lib/approval/documents/markdown'

const acc = (code: string, label: string, openingCents: number, debitCents: number, creditCents: number): AccountYear => ({ code, label, openingCents, debitCents, creditCents })

// A small company: capital 10 000 €, a loan, a vehicle, a provision, sales and charges.
const ACCOUNTS: AccountYear[] = [
  acc('101000', 'Capital', -1_000_000, 0, 0),
  acc('106100', 'Réserve légale', -50_000, 0, 50_000),
  acc('120000', "Résultat de l'exercice (bénéfice)", -500_000, 500_000, 0),
  acc('110000', 'Report à nouveau', 0, 0, 450_000),
  acc('151100', 'Provisions pour litiges', 0, 0, 200_000),
  acc('164000', 'Emprunts', -1_200_000, 300_000, 0),
  acc('218200', 'Matériel de transport', 2_000_000, 0, 0),
  acc('281820', 'Amortissement du matériel de transport', -400_000, 0, 400_000),
  acc('401000', 'Fournisseurs', 0, 100_000, 350_000),
  acc('411000', 'Clients', 0, 900_000, 600_000),
  acc('408000', 'Fournisseurs, factures non parvenues', 0, 0, 40_000),
  acc('512000', 'Banque', 1_150_000, 600_000, 400_000),
  acc('706000', 'Prestations de services', 0, 0, 900_000),
  acc('681100', 'Dotations aux amortissements', 0, 400_000, 0),
  acc('681500', 'Dotations aux provisions', 0, 200_000, 0),
  acc('678000', 'Autres charges exceptionnelles', 0, 10_000, 0),
]

const fixedAssets = buildFixedAssetReport({
  fiscalYear: { id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' },
  lines: [
    { entryId: 'an', reversalOfId: null, opening: true, code: '218200', debitCents: 2_000_000, creditCents: 0 },
    { entryId: 'an', reversalOfId: null, opening: true, code: '281820', debitCents: 0, creditCents: 400_000 },
    { entryId: 'dot', reversalOfId: null, opening: false, code: '281820', debitCents: 0, creditCents: 400_000 },
  ],
  impairmentCents: 0,
  balanceSheet: { grossCents: 2_000_000, depreciationCents: 800_000 },
  register: [],
  draftEntries: 0,
})

function data(category: SizeCategory, patch: Partial<AnnexeData> = {}): AnnexeData {
  return {
    company: { name: 'Atelier Lumen', siren: '111111111', totalShares: 1000, nominalCents: 1000, shareCapitalCents: 1_000_000, corporateTaxRegime: 'normal' },
    fiscalYear: { id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: true },
    size: { category, confirmed: true },
    groupMember: false,
    approvalEmployees: null,
    accounts: ACCOUNTS,
    resultCents: 290_000,
    fixedAssets,
    register: [{ rubrique: 'tangible', methods: ['linéaire'], minYears: 5, maxYears: 5, assets: 1 }],
    methods: [{ id: 'm1', topic: 'depreciation', label: 'Linéaire', description: "Sur la durée d'utilisation", adoptedOn: null, referenceMethod: false }],
    changes: [],
    participations: { rows: [], unattributedCents: 0 },
    ...patch,
  }
}

const answered = (patch: Partial<AnnexeDetails> = {}): AnnexeDetails =>
  AnnexeDetailsSchema.parse({
    derogations: { none: true },
    postClosingEvents: { none: true },
    relatedParties: { none: true },
    commitments: { none: false, items: [{ kind: 'leasing', description: 'Crédit-bail du véhicule', amountCents: 1_200_000, residualCents: 100_000 }] },
    directorAdvances: { none: true },
    directorRemuneration: { omitted: true },
    employees: 4,
    taxCredits: { none: true },
    receivableMaturities: { overOneYearCents: 0 },
    debtMaturities: { overOneYearCents: 600_000, overFiveYearsCents: 0 },
    ...patch,
  })

const ids = (a: ReturnType<typeof buildAnnexe>) => a.notes.map((n) => n.id)

describe('list of articles per category', () => {
  it('micro: art. 811-7; small at the régime simplifié: 811-8; small: 811-9; medium and large: all', () => {
    expect(annexeListOf('micro', 'simplified')).toBe('micro')
    expect(annexeListOf('small', 'simplified')).toBe('simplified')
    expect(annexeListOf('small', 'normal')).toBe('small')
    expect(annexeListOf('medium', 'normal')).toBe('full')
    expect(annexeListOf('large', null)).toBe('full')
  })
})

describe('micro-entreprise managing participations and securities (C. com. art. L123-16-1, LEGIARTI000028556285)', () => {
  it('is not exempted from the annexe: the list of its regime applies', () => {
    expect(annexeListOf('micro', 'normal', true)).toBe('small')
    expect(annexeListOf('micro', 'simplified', true)).toBe('simplified')
    expect(annexeListOf('micro', null, false)).toBe('micro')
    // The régime réel simplifié gives the abridged annex whatever the size (C. com. art. L123-25, al. 2)
    expect(['micro', 'small', 'medium', 'large'].map((c) => annexeListOf(c as 'micro', 'simplified', true))).toEqual(['simplified', 'simplified', 'simplified', 'simplified'])
    expect(['micro', 'small', 'medium', 'large'].map((c) => annexeListOf(c as 'micro', 'normal', false))).toEqual(['micro', 'small', 'full', 'full'])
  })

  it('builds the annexe of a petite entreprise once the user says so, and says why', () => {
    const annexe = buildAnnexe(data('micro'), answered({ securitiesHolding: true }))
    expect(annexe.list).toBe('small')
    expect(annexe.required).toBe(true)
    expect(annexe.category).toBe('micro')
    expect(annexe.listLabel).toContain('gérant des titres de participations')
    expect(annexe.listSource).toContain('L123-16-1')
    expect(ids(annexe)).toContain('rules')
    expect(ids(annexe)).not.toContain('micro')
  })

  it('asks a micro company with a holding APE code that has not answered, and stays exempt meanwhile', () => {
    const holding = data('micro', { company: { ...data('micro').company, activityCode: '64.20Z' } })
    const unanswered = buildAnnexe(holding, emptyAnnexeDetails())
    expect(unanswered.list).toBe('micro')
    expect(unanswered.warnings.join(' ')).toContain('L123-16-1')
    expect(buildAnnexe(holding, answered({ securitiesHolding: false })).warnings.join(' ')).not.toContain('L123-16-1')
    expect(buildAnnexe(data('micro', { company: { ...data('micro').company, activityCode: '6201Z' } }), emptyAnnexeDetails()).warnings.join(' ')).not.toContain('L123-16-1')
    expect([isHoldingActivityCode('6420Z'), isHoldingActivityCode('64.30Z'), isHoldingActivityCode('70.10Z'), isHoldingActivityCode(null)]).toEqual([true, true, false, false])
  })
})

describe('abridged annexe of the régime réel simplifié (C. com. art. L123-25, al. 2, LEGIARTI000028556295)', () => {
  it('is open to a legal person under that regime whatever its size, as an option', () => {
    expect(annexeListOf('medium', 'simplified')).toBe('simplified')
    expect(annexeListOf('large', 'simplified')).toBe('simplified')
    const annexe = buildAnnexe(data('medium', { company: { ...data('medium').company, corporateTaxRegime: 'simplified' } }), answered())
    expect(annexe.list).toBe('simplified')
    expect(annexe.listLabel).toContain('sur option')
    expect(annexe.warnings.join(' ')).toContain('une annexe plus complète reste permise')
    // A small company keeps its label
    expect(buildAnnexe(data('small', { company: { ...data('small').company, corporateTaxRegime: 'simplified' } }), answered()).listLabel).toContain('Petite entreprise')
  })
})

describe('accounts of the chart in force (PCG art. 1121-1, version of 1 January 2026)', () => {
  const withAccounts = (extra: AccountYear[]) => buildAnnexe(data('small', { accounts: [...ACCOUNTS.filter((a) => a.code !== '408000'), ...extra] }), answered())
  const noteText = (annexe: ReturnType<typeof buildAnnexe>, id: string) => JSON.stringify(annexe.notes.find((n) => n.id === id)?.blocks ?? [])

  it('accrued charges: 408, 428, 438, 4481, 468; accrued income: 418, 4482, 467 (PCG art. 832-19)', () => {
    const annexe = withAccounts([
      acc('408100', 'Factures non parvenues', 0, 0, 10_000),
      acc('428200', 'Congés à payer', 0, 0, 20_000),
      acc('428400', 'Participation des salariés', 0, 0, 30_000),
      acc('438600', 'Organismes sociaux, autres charges à payer', 0, 0, 40_000),
      acc('448110', 'Charges fiscales sur congés à payer', 0, 0, 50_000),
      acc('448120', 'État, charges à payer', 0, 0, 60_000),
      acc('468000', 'Divers, charges à payer', 0, 0, 70_000),
      acc('418100', 'Factures à établir', 0, 100_000, 0),
      acc('448200', 'État, produits à recevoir', 0, 200_000, 0),
      acc('467000', 'Divers, produits à recevoir', 0, 300_000, 0),
    ])
    const text = noteText(annexe, 'accruals')
    // 100 + 200 + 300 + 400 + 500 + 600 + 700 = 2 800 € of charges; 1 000 + 2 000 + 3 000 = 6 000 € of income
    expect(text).toMatch(/Charges à payer","2\s800,00\s€/)
    expect(text).toMatch(/Produits à recevoir","6\s000,00\s€/)
  })

  it('4482 is a produit à recevoir, no longer a charge à payer; the accounts removed from the chart are not read', () => {
    const { charges: ACCRUED_CHARGES, income: ACCRUED_INCOME } = accrualAccounts('2026-12-31')
    expect(ACCRUED_CHARGES).not.toContain('4482')
    expect(ACCRUED_INCOME).toContain('4482')
    // The list of 2019 before 2025: 4482 a charge à payer, 4287 a produit à recevoir; 4558 in both lists
    expect(accrualAccounts('2024-12-31')).toMatchObject({ charges: expect.arrayContaining(['4482', '4558']), income: expect.arrayContaining(['4287']) })
    expect(ACCRUED_CHARGES).toContain('4558')
    // 4486 and 4487 are gone; a balance left on a former 4287, 4387, 4686 or 4687 falls under 428, 438 or 468, read on the credit side only
    for (const gone of ['4486', '4487']) expect([...ACCRUED_CHARGES, ...ACCRUED_INCOME].some((p) => gone.startsWith(p))).toBe(false)
    expect(noteText(withAccounts([acc('428700', 'Ancien compte de produits à recevoir', 0, 50_000, 0)]), 'accruals')).not.toContain('Charges à payer')
    // A credit balance on 4482 is not a charge à payer
    expect(noteText(withAccounts([acc('448200', 'État, produits à recevoir', 0, 0, 90_000)]), 'accruals')).not.toContain('Charges à payer')
  })

  it('the provisions pour charges (152) are in the provisions note, placed by balanceSheetPlacement with the provisions pour risques (151)', () => {
    // 2 000 € of 151100 in the fixture, 1 000 € of 152500
    expect(noteText(withAccounts([acc('152500', 'Provisions pour gros entretien', 0, 0, 100_000)]), 'provisions')).toMatch(/Provisions pour risques et charges","0,00\s€","3\s000,00\s€/)
  })

  it('the receivables statement leaves out the securities of account 27 and the debts statement no longer reads 514', () => {
    const annexe = withAccounts([
      acc('271100', 'Actions', 0, 500_000, 0),
      acc('273000', 'TIAP', 0, 600_000, 0),
      acc('274000', 'Prêts', 0, 70_000, 0),
      acc('275000', 'Dépôts et cautionnements versés', 0, 80_000, 0),
      acc('276100', 'Créances diverses', 0, 90_000, 0),
    ])
    // The lines of the 2057-SD (liasseTableLines): 700 € of loans, 800 + 900 = 1 700 € of other financial assets, without the 11 000 € of securities
    expect(noteText(annexe, 'receivables')).toMatch(/Prêts","700,00\s€/)
    expect(noteText(annexe, 'receivables')).toMatch(/Autres immobilisations financières","1\s700,00\s€/)
    expect(noteText(annexe, 'receivables')).not.toMatch(/11\s000|Actions|TIAP/)
  })
})

describe('micro-entreprise (C. com. L123-16-1, PCG art. 811-7)', () => {
  it('no annexe required: only the information after the balance sheet, commitments and advances asked', () => {
    const annexe = buildAnnexe(data('micro'), emptyAnnexeDetails())
    expect(annexe.required).toBe(false)
    expect(ids(annexe)).toEqual(['micro'])
    expect(annexe.missing.map((m) => m.id)).toEqual(['commitments', 'directorAdvances'])
    const done = buildAnnexe(data('micro'), answered())
    expect(done.missing).toEqual([])
    const md = renderMarkdown(annexeDocument(done, { name: 'Atelier Lumen', siren: '111111111' }, { year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }))
    expect(md).toContain('# Informations à la suite du bilan')
    expect(md).toContain('règlement ANC n° 2014-03')
    expect(md).toContain('Crédit-bail du véhicule')
  })
})

describe('small company at the régime simplifié (PCG art. 811-8)', () => {
  it('rules, fixed assets, provisions, maturities and commitments; no equity table, headcount or tax credits', () => {
    const annexe = buildAnnexe(data('small', { company: { ...data('small').company, corporateTaxRegime: 'simplified' } }), answered())
    expect(annexe.list).toBe('simplified')
    expect(ids(annexe)).toEqual(['rules', 'changes', 'fixed-assets', 'depreciation', 'provisions', 'receivables', 'debts', 'related-parties', 'commitments', 'other'])
    expect(annexe.missing).toEqual([])
  })
})

describe('small company (PCG art. 811-9)', () => {
  const annexe = buildAnnexe(data('small'), answered())

  it('adds equity, accruals, exceptional result, tax credits, officers and headcount', () => {
    expect(ids(annexe)).toEqual([
      'rules', 'changes', 'fixed-assets', 'depreciation', 'provisions', 'receivables', 'equity', 'debts', 'accruals', 'exceptional',
      'tax-credits', 'related-parties', 'officers', 'commitments', 'headcount', 'other',
    ])
    expect(annexe.missing).toEqual([])
  })

  it('reads its figures in the books', () => {
    const text = (id: string) => JSON.stringify(annexe.notes.find((n) => n.id === id)?.blocks)
    expect(text('fixed-assets')).toMatch(/20\s000,00\s€/)
    expect(text('depreciation')).toMatch(/4\s000,00\s€.*4\s000,00\s€.*8\s000,00\s€/)
    expect(text('provisions')).toContain('Provisions pour risques et charges')
    expect(text('receivables')).toMatch(/3\s000,00\s€/) // clients 9 000 - 6 000
    expect(text('debts')).toContain('Échéance à un an au plus')
    expect(text('equity')).toMatch(/Report à nouveau/)
    expect(text('accruals')).toMatch(/400,00\s€/) // 408
    expect(text('exceptional')).toContain('678000')
    expect(text('headcount')).toMatch(/\s: 4\./)
    // Not asked of a small company: director remuneration (PCG art. 835-2)
    expect(text('officers')).not.toMatch(/Rémunérations/)
  })

  it('asks every answer it needs, never fills one', () => {
    const empty = buildAnnexe(data('small'), emptyAnnexeDetails())
    // The receivables (customers only) are due within the year: the books tell, nothing is asked
    expect(empty.missing.map((m) => m.id).sort()).toEqual(
      ['commitments', 'debtMaturities', 'derogations', 'directorAdvances', 'employees', 'postClosingEvents', 'relatedParties', 'taxCredits'].sort(),
    )
    expect(empty.missing.find((m) => m.id === 'debtMaturities')?.source).toBe('PCG art. 832-15')
    // The related-party note is the SA's only (PCG art. 834-2, relatedPartyTransactions; GAPS 169)
    expect(buildAnnexe(data('small', { company: { ...data('small').company, legalType: 'SAS' } }), emptyAnnexeDetails()).missing.map((m) => m.id)).not.toContain('relatedParties')
    expect(buildAnnexe(data('small', { company: { ...data('small').company, legalType: 'SA' } }), emptyAnnexeDetails()).missing.map((m) => m.id)).toContain('relatedParties')
    // The headcount of the approval page is the user's answer too
    expect(buildAnnexe(data('small', { approvalEmployees: 3 }), emptyAnnexeDetails()).missing.map((m) => m.id)).not.toContain('employees')
  })
})

describe('medium company (all articles)', () => {
  it('asks the remuneration of the officers and the consolidating entity of a group member', () => {
    const annexe = buildAnnexe(data('medium', { groupMember: true }), answered({ directorRemuneration: null }))
    expect(annexe.missing.map((m) => m.id)).toEqual(['directorRemuneration', 'consolidatingEntity'])
    const done = buildAnnexe(data('medium', { groupMember: true }), answered({ directorRemuneration: { omitted: false, amountCents: 9_000_000 }, consolidatingEntity: { name: 'Groupe Lumen', seat: 'Lyon', siren: '333333333', copiesAt: null } }))
    expect(done.missing).toEqual([])
    expect(JSON.stringify(done.notes.find((n) => n.id === 'officers'))).toMatch(/90\s000,00\s€/)
    expect(ids(done)).toContain('consolidating-entity')
  })

  it('lists the changes of the year with their treatment and warns of an entry not prepared', () => {
    const change = { id: 'c1', fiscalYearId: 'fy', fiscalYear: 2026, kind: 'METHOD_CHANGE' as const, treatment: 'EQUITY' as const, method: null, label: 'Stocks au CMUP', description: 'Meilleure information', impactCents: 1_000_000, taxEffectCents: 250_000, netImpactCents: 750_000, accountCode: '310000', entryDate: null, entry: null, entryExpected: true }
    const annexe = buildAnnexe(data('medium', { changes: [change] }), answered())
    const text = JSON.stringify(annexe.notes.find((n) => n.id === 'changes'))
    expect(text).toContain('Changement de méthode comptable')
    expect(text).toMatch(/impact après impôt 7\s500,00\s€/)
    expect(annexe.warnings.join(' ')).toMatch(/Stocks au CMUP.*pas préparée/)
  })

  it('asks the figures of companies held outside Kledg, shows those followed in Kledg', () => {
    const held = { rows: [{ name: 'Filiale', siren: '444444444', ownershipBp: 8_000, capitalCents: 500_000, equityCents: 900_000, bookValueGrossCents: 400_000, bookValueNetCents: 400_000, loansCents: 0, revenueCents: 2_000_000, resultCents: 100_000, dividendsCents: 0 }], unattributedCents: 50_000 }
    const annexe = buildAnnexe(data('medium', { participations: held }), answered())
    expect(annexe.missing.map((m) => m.id)).toEqual(['externalParticipations'])
    expect(JSON.stringify(annexe.notes.find((n) => n.id === 'participations'))).toContain('80 %')
  })
})

describe('table of subsidiaries and participations (C. com. L233-15, Ccom_l233_15.tableau, Ccom_l233_13.detenteur, Ccom_l233_6.priseDeParticipation of @kledg/law)', () => {
  const row = (ownershipBp: number) => ({ name: 'Filiale', siren: '444444444', ownershipBp, capitalCents: 500_000, equityCents: 900_000, bookValueGrossCents: 400_000, bookValueNetCents: 400_000, loansCents: 0, revenueCents: 2_000_000, resultCents: 100_000, dividendsCents: 0 })

  it('says the table is required by L233-15 when a holding exceeds its fraction', () => {
    const annexe = buildAnnexe(data('medium', { participations: { rows: [row(8_000)], unattributedCents: 0 } }), answered())
    expect(JSON.stringify(annexe.notes.find((n) => n.id === 'participations'))).toContain("Tableau établi en application de l'article L233-15 du Code de commerce")
  })

  it('does not say so for a holding of 5 %', () => {
    const annexe = buildAnnexe(data('medium', { participations: { rows: [row(500)], unattributedCents: 0 } }), answered())
    expect(JSON.stringify(annexe.notes.find((n) => n.id === 'participations') ?? null)).not.toContain('Tableau établi en application')
    expect(annexe.warnings.join(' ')).not.toContain("fraction de l'article L233-15")
  })
})

describe('notes from the books and the records of Kledg, not typed (simple SASU)', () => {
  // The bank loan of 12 000 € (164000, balance 9 000 €): 3 000 € due after one year, nothing after five, by the register schedule
  const records = {
    loans: [{ accountCode: '164', kind: 'bank' as const, remainingCents: 900_000, overOneYearCents: 300_000, overFiveYearsCents: 0 }],
    taxCredits: [] as Array<{ label: string; amountCents: number }>,
    headcount: 0,
  }

  it('debts by maturity from the loan register (PCG art. 832-15), with how they were obtained', () => {
    const annexe = buildAnnexe(data('small', { records }), emptyAnnexeDetails())
    const debts = JSON.stringify(annexe.notes.find((n) => n.id === 'debts')?.blocks)
    expect(annexe.missing.map((m) => m.id)).not.toContain('debtMaturities')
    expect(debts).toMatch(/plus d'un an et cinq ans au plus\s: 3\s000,00\s€/)
    expect(debts).toMatch(/plus de cinq ans\s: 0,00\s€/)
    expect(debts).toContain('registre des emprunts')
  })

  it('asks the maturities of a borrowing the register does not cover, naming its account', () => {
    const annexe = buildAnnexe(data('small', { records: { ...records, loans: [] } }), emptyAnnexeDetails())
    expect(annexe.missing.find((m) => m.id === 'debtMaturities')?.label).toContain('164000')
  })

  it("the user's answer prevails over the books", () => {
    const annexe = buildAnnexe(data('small', { records }), answered({ debtMaturities: { overOneYearCents: 500_000, overFiveYearsCents: 100_000 } }))
    const debts = JSON.stringify(annexe.notes.find((n) => n.id === 'debts')?.blocks)
    expect(debts).toMatch(/plus de cinq ans\s: 1\s000,00\s€/)
    expect(debts).not.toContain('registre des emprunts')
  })

  it('tax credits from the IS return (PCG art. 833-2) and headcount from the payroll (837-1)', () => {
    const annexe = buildAnnexe(data('small', { records: { ...records, taxCredits: [{ label: 'Crédit d’impôt recherche', amountCents: 120_000 }] } }), emptyAnnexeDetails())
    const text = (id: string) => JSON.stringify(annexe.notes.find((n) => n.id === id)?.blocks)
    expect(text('tax-credits')).toMatch(/Crédit d’impôt recherche.*1\s200,00\s€/)
    expect(text('tax-credits')).toContain("déclaration d'impôt sur les sociétés")
    expect(text('headcount')).toMatch(/\s: 0\./)
    expect(annexe.missing.map((m) => m.id).sort()).toEqual(['commitments', 'derogations', 'directorAdvances', 'postClosingEvents', 'relatedParties'])
    // No IS return recorded: the credits are asked
    expect(buildAnnexe(data('small', { records: { ...records, taxCredits: null } }), emptyAnnexeDetails()).missing.map((m) => m.id)).toContain('taxCredits')
  })

  it('states the valuation methods Kledg applies; asks the methods only beyond the register of fixed assets', () => {
    const annexe = buildAnnexe(data('small', { methods: [], records }), answered())
    const rules = JSON.stringify(annexe.notes.find((n) => n.id === 'rules')?.blocks)
    expect(rules).toContain("Méthodes d'évaluation")
    expect(rules).toContain('R123-178')
    expect(annexe.missing.map((m) => m.id)).not.toContain('methods')
    expect(buildAnnexe(data('small', { methods: [], register: [], records }), answered()).missing.map((m) => m.id)).toContain('methods')
  })

  it('the micro-entreprise states its dispensation of annexe (C. com. art. L123-16-1)', () => {
    const md = JSON.stringify(buildAnnexe(data('micro', { records }), answered()).notes[0].blocks)
    expect(md).toContain("Dispense d'annexe")
    expect(md).toContain('L123-16-1')
  })
})
