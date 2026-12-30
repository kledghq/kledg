/**
 * Standing checks of a company: no bank account known (C. com. L123-24);
 * an associé current account (455, Pcg_1214_45.comptesCourants of @kledg/law)
 * in debit, presumed distributed (CGI 111 a) and, for a président natural
 * person, a forbidden loan (C. com. L227-12). Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { companyChecks, type CompanyCheckFacts } from '../rules'

const facts = (overrides: Partial<CompanyCheckFacts> = {}): CompanyCheckFacts => ({
  asOf: '2026-12-14',
  bankAccounts: 1,
  bankLedgerAccountsUsed: 1,
  commercial: true,
  president: { name: 'Camille Martin', naturalPerson: true },
  currentAccounts: [],
  fiscalYear: { year: 2026 },
  ...overrides,
})

describe('companyChecks', () => {
  it('says nothing for a company with a bank and a current account in credit', () => {
    expect(companyChecks(facts({ currentAccounts: [{ code: '455100', label: 'Associé', debitBalanceCents: -50_000 }] }))).toEqual([])
  })

  it('warns a commercial company that Kledg knows no bank account', () => {
    const [check] = companyChecks(facts({ bankAccounts: 0, bankLedgerAccountsUsed: 0 }))
    expect(check).toMatchObject({ id: 'bank-account', severity: 'warning', action: { path: 'banking/connect' } })
    expect(check.sources.map((s) => s.label)).toEqual(['Code de commerce, art. L123-24'])
    // A 512 account in the books is a bank account, even without a connection
    expect(companyChecks(facts({ bankAccounts: 0, bankLedgerAccountsUsed: 1 }))).toEqual([])
    expect(companyChecks(facts({ bankAccounts: 0, bankLedgerAccountsUsed: 0, commercial: false }))).toEqual([])
  })

  it('flags an associé current account in debit: presumed distribution, forbidden loan to a président natural person', () => {
    const [check] = companyChecks(facts({ currentAccounts: [{ code: '455100', label: 'Camille Martin', debitBalanceCents: 120_000 }] }))
    expect(check).toMatchObject({ id: 'partner-current-account-debit', severity: 'danger' })
    expect(check.message).toMatch(/débiteur de 1\s200,00\s€ sur l’exercice 2026/)
    expect(check.message).toContain('Camille Martin')
    expect(check.message).toContain('C. com., art. L227-12')
    expect(check.message).toContain('30 jours')
    expect(check.message).toContain('100 %')
    expect(check.sources.map((s) => s.label)).toEqual(['CGI, art. 111', 'CGI, art. 117', 'CGI, art. 1759', 'Code de commerce, art. L227-12', 'Code de commerce, art. L225-43'])
  })

  it('keeps the presumption alone when the président is a company, and ignores the group accounts (451)', () => {
    const [check] = companyChecks(facts({ president: { name: 'Holding Martin', naturalPerson: false }, currentAccounts: [{ code: '455', label: 'Associés', debitBalanceCents: 1 }] }))
    expect(check.message).not.toContain('L227-12')
    expect(check.sources.map((s) => s.label)).toEqual(['CGI, art. 111', 'CGI, art. 117', 'CGI, art. 1759'])
    expect(companyChecks(facts({ currentAccounts: [{ code: '451000', label: 'Groupe', debitBalanceCents: 10_000 }] }))).toEqual([])
  })
  it('asks a SAS to appoint the commissaire aux comptes its last closing requires, and says nothing once one is recorded', () => {
    const sources = [{ label: 'C. com., art. L227-9-1', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000038589895' }]
    const [check] = companyChecks(facts({ auditor: { fiscalYearId: 'fy25', summary: 'La société doit désigner un commissaire aux comptes.', warning: 'Aucun n’est enregistré.', sources } }))
    expect(check).toMatchObject({ id: 'auditor-required', severity: 'danger', action: { path: 'approval' }, sources })
    expect(check.message).toBe('Aucun n’est enregistré. La société doit désigner un commissaire aux comptes.')
    expect(companyChecks(facts({ auditor: { fiscalYearId: 'fy25', summary: 'Désigné.', warning: null, sources } }))).toEqual([])
  })
})
