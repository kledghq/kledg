/**
 * Two tenants with a row in every table that carries row level security
 * (docs/rls.md), for the isolation tests. Company `a` and company `b` get the
 * same rows, with ids `<prefix>-<table>`; company `c` only has its company
 * and organization (a second membership of the multi-company user).
 *
 * Users: `u-a` (member of a), `u-b` (member of b), `u-ac` (member of a and c),
 * `u-admin` (instance administrator, no membership), `u-banned` (member of a,
 * banned).
 */

import type { PrismaClient } from '@prisma/client'
import { withSystemContext } from '@/lib/rls/context'

export const USER_A = 'u-a'
export const USER_B = 'u-b'
export const USER_AC = 'u-ac'
export const ADMIN = 'u-admin'
export const BANNED = 'u-banned'

export const COMPANY = { a: 'company-a', b: 'company-b', c: 'company-c' } as const
type Tenant = 'a' | 'b'

/** How to name a row of each table in SQL (tables without an `id` column). */
export const ROW_KEY: Readonly<Record<string, string>> = {
  ai_access_grant_companies: `"grantId" || ':' || "companyId"`,
  company_onboarding: `"companyId"`,
}

export const rowKey = (table: string) => ROW_KEY[table] ?? `"id"`

/** Seeded keys per table and tenant. */
export type SeededKeys = Record<string, Record<Tenant, string>>

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

export async function seedTenants(prisma: PrismaClient): Promise<SeededKeys> {
  return withSystemContext('test', async () => {
    const keys: SeededKeys = {}
    const record = (table: string, tenant: Tenant, key: string) => {
      keys[table] ??= { a: '', b: '' }
      keys[table][tenant] = key
    }

    await prisma.user.createMany({
      data: [
        { id: USER_A, email: 'a@rls.test', name: 'A' },
        { id: USER_B, email: 'b@rls.test', name: 'B' },
        { id: USER_AC, email: 'ac@rls.test', name: 'AC' },
        { id: ADMIN, email: 'admin@rls.test', name: 'Admin', role: 'admin' },
        { id: BANNED, email: 'banned@rls.test', name: 'Banned', banned: true },
      ],
    })
    await prisma.company.create({ data: { id: COMPANY.c, name: 'Compagnie C', slug: 'compagnie-c', siren: '333333333' } })
    await prisma.organization.create({ data: { id: 'c-organization', name: 'C', slug: 'org-c', createdAt: new Date(), companyId: COMPANY.c } })
    await prisma.member.create({ data: { id: 'ac-member-c', organizationId: 'c-organization', userId: USER_AC, createdAt: new Date() } })

    for (const p of ['a', 'b'] as const) {
      const id = (table: string) => `${p}-${table}`
      const companyId = COMPANY[p]
      const owner = p === 'a' ? USER_A : USER_B
      await prisma.company.create({
        data: { id: companyId, name: `Societe ${p}`, slug: `societe-${p}`, siren: p === 'a' ? '111111111' : '222222222' },
      })
      record('companies', p, companyId)
      await prisma.organization.create({ data: { id: id('organization'), name: p, slug: `org-${p}`, createdAt: new Date(), companyId } })
      record('organization', p, id('organization'))
      await prisma.member.create({ data: { id: id('member'), organizationId: id('organization'), userId: owner, createdAt: new Date(), role: 'owner' } })
      record('member', p, id('member'))
      if (p === 'a') {
        await prisma.member.createMany({
          data: [
            { id: 'ac-member-a', organizationId: id('organization'), userId: USER_AC, createdAt: new Date() },
            { id: 'banned-member-a', organizationId: id('organization'), userId: BANNED, createdAt: new Date() },
          ],
        })
      }
      await prisma.invitation.create({
        data: { id: id('invitation'), organizationId: id('organization'), email: `invite-${p}@rls.test`, expiresAt: day('2030-01-01'), inviterId: owner },
      })
      record('invitation', p, id('invitation'))

      await prisma.address.create({ data: { id: id('addresses'), companyId, street: '1 rue', postalCode: '75001', city: 'Paris' } })
      record('addresses', p, id('addresses'))
      await prisma.establishment.create({ data: { id: id('establishments'), companyId, siret: `${p === 'a' ? '111111111' : '222222222'}00011` } })
      record('establishments', p, id('establishments'))
      await prisma.person.create({ data: { id: id('persons'), companyId, firstName: 'Jeanne', name: p } })
      record('persons', p, id('persons'))
      await prisma.shareholder.create({
        data: { id: id('shareholders'), companyId, type: 'PHYSICAL', personId: id('persons'), sharePercentage: 100 },
      })
      record('shareholders', p, id('shareholders'))

      await prisma.fiscalYear.create({
        data: { id: id('fiscal_years'), companyId, year: 2026, startDate: day('2026-01-01'), endDate: day('2026-12-31') },
      })
      record('fiscal_years', p, id('fiscal_years'))
      await prisma.account.createMany({
        data: [
          { id: id('accounts'), companyId, fiscalYearId: id('fiscal_years'), code: '512000', label: 'Banque' },
          { id: `${p}-account-sales`, companyId, fiscalYearId: id('fiscal_years'), code: '706000', label: 'Ventes' },
        ],
      })
      record('accounts', p, id('accounts'))
      await prisma.journal.create({ data: { id: id('journals'), companyId, code: 'OD', label: 'Operations diverses' } })
      record('journals', p, id('journals'))
      await prisma.accountingEntry.create({
        data: {
          id: id('accounting_entries'),
          companyId,
          fiscalYearId: id('fiscal_years'),
          journalId: id('journals'),
          entryNumber: 'BR-1',
          date: day('2026-03-01'),
          status: 'draft',
        },
      })
      record('accounting_entries', p, id('accounting_entries'))
      await prisma.entryLine.createMany({
        data: [
          {
            id: id('entry_lines'),
            accountingEntryId: id('accounting_entries'),
            accountingEntryNumber: 'BR-1',
            accountId: id('accounts'),
            accountFiscalYearId: id('fiscal_years'),
            debit: 100,
          },
          {
            id: `${p}-entry-line-2`,
            accountingEntryId: id('accounting_entries'),
            accountingEntryNumber: 'BR-1',
            accountId: `${p}-account-sales`,
            accountFiscalYearId: id('fiscal_years'),
            credit: 100,
          },
        ],
      })
      record('entry_lines', p, id('entry_lines'))
      // Analytic tags (#197): an axis, a tag and a share of the first line
      await prisma.analyticAxis.create({ data: { id: id('analytic_axes'), companyId, name: 'Projet' } })
      record('analytic_axes', p, id('analytic_axes'))
      await prisma.analyticTag.create({ data: { id: id('analytic_tags'), companyId, axisId: id('analytic_axes'), name: 'Nord' } })
      record('analytic_tags', p, id('analytic_tags'))
      await prisma.entryLineAllocation.create({
        data: { id: id('entry_line_allocations'), companyId, entryLineId: id('entry_lines'), axisId: id('analytic_axes'), tagId: id('analytic_tags'), amount: 100 },
      })
      record('entry_line_allocations', p, id('entry_line_allocations'))
      // Allocation key (#197 phase 2): all of the axis on the tag
      await prisma.analyticKey.create({ data: { id: id('analytic_keys'), companyId, axisId: id('analytic_axes'), name: 'Loyer' } })
      record('analytic_keys', p, id('analytic_keys'))
      await prisma.analyticKeyShare.create({
        data: { id: id('analytic_key_shares'), companyId, keyId: id('analytic_keys'), axisId: id('analytic_axes'), tagId: id('analytic_tags'), basisPoints: 10000 },
      })
      record('analytic_key_shares', p, id('analytic_key_shares'))

      await prisma.bankConnection.create({ data: { id: id('bank_connections'), companyId } })
      record('bank_connections', p, id('bank_connections'))
      await prisma.bankAccount.create({
        data: { id: id('bank_accounts'), bankConnectionId: id('bank_connections'), externalAccountId: `ext-${p}`, name: 'Compte' },
      })
      record('bank_accounts', p, id('bank_accounts'))
      await prisma.bankTransaction.createMany({
        data: [
          { id: id('bank_transactions'), bankAccountId: id('bank_accounts'), externalTransactionId: `tx-${p}`, amount: 10, date: day('2026-03-02'), side: 'credit' },
          { id: `${p}-bank-transaction-2`, bankAccountId: id('bank_accounts'), externalTransactionId: `tx2-${p}`, amount: 10, date: day('2026-03-03'), side: 'credit' },
        ],
      })
      record('bank_transactions', p, id('bank_transactions'))
      await prisma.bankTransactionMatch.create({
        data: { id: id('bank_transaction_matches'), bankAccountId: id('bank_accounts'), externalTransactionId: `dup-${p}`, bankTransactionId: `${p}-bank-transaction-2` },
      })
      record('bank_transaction_matches', p, id('bank_transaction_matches'))
      await prisma.transactionMapping.create({ data: { id: id('transaction_mappings'), bankConnectionId: id('bank_connections') } })
      record('transaction_mappings', p, id('transaction_mappings'))

      await prisma.transactionRule.create({ data: { id: id('transaction_rules'), companyId, name: 'Regle' } })
      record('transaction_rules', p, id('transaction_rules'))
      await prisma.transactionRuleAnalytic.create({
        data: { id: id('transaction_rule_analytics'), companyId, ruleId: id('transaction_rules'), axisId: id('analytic_axes'), tagId: id('analytic_tags') },
      })
      record('transaction_rule_analytics', p, id('transaction_rule_analytics'))
      await prisma.transactionRuleCondition.create({
        data: { id: id('transaction_rule_conditions'), ruleId: id('transaction_rules'), conditionType: 'label', operator: 'contains', value: 'x' },
      })
      record('transaction_rule_conditions', p, id('transaction_rule_conditions'))
      await prisma.transactionRuleEntryLine.create({
        data: { id: id('transaction_rule_entry_lines'), ruleId: id('transaction_rules'), accountCode: '706000', lineType: 'auto', amountType: 'full', order: 0 },
      })
      record('transaction_rule_entry_lines', p, id('transaction_rule_entry_lines'))

      await prisma.integration.create({
        data: { id: id('integrations'), companyId, provider: 'QONTO', type: 'BANKING', name: 'Qonto', credentials: {} },
      })
      record('integrations', p, id('integrations'))
      await prisma.integrationFeatureConfig.create({
        data: { id: id('integration_features'), integrationId: id('integrations'), feature: 'BANKING_TRANSACTIONS' },
      })
      record('integration_features', p, id('integration_features'))
      await prisma.integrationResource.create({
        data: { id: id('integration_resources'), integrationId: id('integrations'), resourceType: 'account', externalId: `res-${p}`, name: 'R', data: {} },
      })
      record('integration_resources', p, id('integration_resources'))
      await prisma.integrationSyncLog.create({
        data: { id: id('integration_sync_logs'), integrationId: id('integrations'), status: 'success', startedAt: new Date() },
      })
      record('integration_sync_logs', p, id('integration_sync_logs'))

      await prisma.importJob.create({ data: { id: id('import_jobs'), companyId, type: 'csv', fileName: 'f.csv' } })
      record('import_jobs', p, id('import_jobs'))
      await prisma.importMapping.create({ data: { id: id('import_mappings'), importJobId: id('import_jobs'), sourceColumn: 'a', targetField: 'b' } })
      record('import_mappings', p, id('import_mappings'))

      await prisma.fixedAsset.create({
        data: {
          id: id('fixed_assets'),
          companyId,
          label: 'Ordinateur',
          acquisitionDate: day('2026-01-10'),
          acquisitionValue: 1200,
          depreciationStartDate: day('2026-01-10'),
          assetAccountId: id('accounts'),
          depreciationAccountId: id('accounts'),
          expenseAccountId: id('accounts'),
        },
      })
      record('fixed_assets', p, id('fixed_assets'))
      await prisma.fixedAssetDepreciation.create({
        data: { id: id('fixed_asset_depreciations'), companyId, fixedAssetId: id('fixed_assets'), fiscalYearId: id('fiscal_years'), periodType: 'year', year: 2026, amount: 400 },
      })
      record('fixed_asset_depreciations', p, id('fixed_asset_depreciations'))
      await prisma.taxRegimeHistory.create({
        data: { id: id('tax_regime_history'), companyId, regimeType: 'IS', regime: 'reel', startDate: day('2026-01-01') },
      })
      record('tax_regime_history', p, id('tax_regime_history'))
      await prisma.attachment.create({ data: { id: id('attachments'), companyId, fileName: 'piece.pdf' } })
      record('attachments', p, id('attachments'))

      await prisma.balanceSheetLineConfig.create({
        data: { id: id('balance_sheet_line_configs'), companyId, lineLabel: 'Actif', balanceType: 'asset', order: 0 },
      })
      record('balance_sheet_line_configs', p, id('balance_sheet_line_configs'))
      await prisma.balanceSheetConfigHistory.create({
        data: { id: id('balance_sheet_config_history'), configId: id('balance_sheet_line_configs'), version: 1, data: {} },
      })
      record('balance_sheet_config_history', p, id('balance_sheet_config_history'))
      await prisma.incomeStatementLineConfig.create({
        data: { id: id('income_statement_line_configs'), companyId, lineLabel: 'Produits', balanceType: 'income', order: 0 },
      })
      record('income_statement_line_configs', p, id('income_statement_line_configs'))
      await prisma.incomeStatementConfigHistory.create({
        data: { id: id('income_statement_config_history'), configId: id('income_statement_line_configs'), version: 1, data: {} },
      })
      record('income_statement_config_history', p, id('income_statement_config_history'))
      await prisma.balanceSheetConfigTemplate.create({
        data: { id: id('balance_sheet_config_templates'), companyId, name: 'Modele', reportVariant: 'complete', configData: {} },
      })
      record('balance_sheet_config_templates', p, id('balance_sheet_config_templates'))
      await prisma.incomeStatementConfigTemplate.create({
        data: { id: id('income_statement_config_templates'), companyId, name: 'Modele', reportVariant: 'complete', configData: {} },
      })
      record('income_statement_config_templates', p, id('income_statement_config_templates'))

      await prisma.auditLog.createMany({ data: { id: id('audit_logs'), companyId, message: 'Ecriture creee', userId: owner } })
      record('audit_logs', p, id('audit_logs'))
      await prisma.companyOnboarding.create({ data: { companyId } })
      record('company_onboarding', p, companyId)
      await prisma.dashboardLayout.create({ data: { id: id('dashboard_layouts'), userId: owner, companyId, layout: {} } })
      record('dashboard_layouts', p, id('dashboard_layouts'))
      await prisma.sidebarPreference.create({ data: { id: id('sidebar_preferences'), userId: owner, companyId, hiddenItems: ['/journals'], hiddenGroups: ['saisie'] } })
      record('sidebar_preferences', p, id('sidebar_preferences'))
      await prisma.mcpConfirmation.create({
        data: { id: id('mcp_confirmations'), tokenHash: `hash-${p}`, userId: owner, caller: 'apiKey:k', tool: 't', companyId, argsHash: 'h', expiresAt: day('2030-01-01') },
      })
      record('mcp_confirmations', p, id('mcp_confirmations'))
      await prisma.mcpPendingAction.create({
        data: { id: id('mcp_pending_actions'), userId: owner, caller: 'apiKey:k', tool: 't', companyId, args: {}, argsHash: 'h', preview: {}, expiresAt: day('2030-01-01') },
      })
      record('mcp_pending_actions', p, id('mcp_pending_actions'))
      // A grant targets an OAuth client or an API key (check constraint).
      await prisma.apikey.create({ data: { id: `${p}-key`, referenceId: owner, key: `hash-key-${p}`, createdAt: new Date(), updatedAt: new Date() } })
      await prisma.aiAccessGrant.create({ data: { id: id('ai_access_grants'), userId: owner, apiKeyId: `${p}-key`, allCompanies: false } })
      record('ai_access_grants', p, id('ai_access_grants'))
      await prisma.aiAccessGrantCompany.create({ data: { grantId: id('ai_access_grants'), companyId } })
      record('ai_access_grant_companies', p, `${id('ai_access_grants')}:${companyId}`)
      await prisma.userPreference.create({ data: { id: id('user_preferences'), userId: owner, appearance: {} } })
      record('user_preferences', p, id('user_preferences'))

      await prisma.tiers.create({ data: { id: id('tiers'), companyId, kind: 'CUSTOMER', name: 'Client', auxiliaryAccountNumber: `411${p.toUpperCase()}` } })
      record('tiers', p, id('tiers'))
      await prisma.invoice.create({
        data: {
          id: id('invoices'),
          companyId,
          direction: 'SALE',
          tiersId: id('tiers'),
          number: `F-${p}`,
          issueDate: day('2026-03-01'),
          dueDate: day('2026-03-31'),
          totalExclTax: 100,
          totalVat: 20,
          totalInclTax: 120,
        },
      })
      record('invoices', p, id('invoices'))
      await prisma.invoiceLine.create({
        data: { id: id('invoice_lines'), invoiceId: id('invoices'), position: 1, label: 'Prestation', quantity: 1, unitPrice: 100, vatRateBp: 2000, totalExclTax: 100 },
      })
      record('invoice_lines', p, id('invoice_lines'))
      await prisma.invoiceVatBreakdown.create({
        data: { id: id('invoice_vat_breakdowns'), invoiceId: id('invoices'), vatRateBp: 2000, baseAmount: 100, vatAmount: 20 },
      })
      record('invoice_vat_breakdowns', p, id('invoice_vat_breakdowns'))
      await prisma.invoicePayment.create({
        data: { id: id('invoice_payments'), invoiceId: id('invoices'), entryLineId: `${p}-entry-line-2`, amount: 50 },
      })
      record('invoice_payments', p, id('invoice_payments'))
      await prisma.invoiceAnalytic.create({
        data: { id: id('invoice_analytics'), companyId, invoiceId: id('invoices'), axisId: id('analytic_axes'), tagId: id('analytic_tags') },
      })
      record('invoice_analytics', p, id('invoice_analytics'))

      await prisma.expenseClaimant.create({
        data: { id: id('expense_claimants'), companyId, kind: 'EMPLOYEE', name: 'Salarie', userId: owner, auxiliaryAccountNumber: `S${p.toUpperCase()}` },
      })
      record('expense_claimants', p, id('expense_claimants'))
      await prisma.expenseReport.create({
        data: {
          id: id('expense_reports'),
          companyId,
          claimantId: id('expense_claimants'),
          number: `NDF-${p}`,
          periodStart: day('2026-03-01'),
          periodEnd: day('2026-03-31'),
          totalInclTax: 60,
          recoverableVat: 10,
          totalExpense: 50,
        },
      })
      record('expense_reports', p, id('expense_reports'))
      await prisma.expenseReportAnalytic.create({
        data: { id: id('expense_report_analytics'), companyId, reportId: id('expense_reports'), axisId: id('analytic_axes'), tagId: id('analytic_tags') },
      })
      record('expense_report_analytics', p, id('expense_report_analytics'))
      await prisma.expenseLine.create({
        data: {
          id: id('expense_lines'),
          reportId: id('expense_reports'),
          position: 1,
          date: day('2026-03-10'),
          label: 'Fournitures',
          category: 'SUPPLIES',
          amountInclTax: 60,
          vatRateBp: 2000,
          vatAmount: 10,
          recoverableVat: 10,
          receiptKind: 'INVOICE',
        },
      })
      record('expense_lines', p, id('expense_lines'))
      await prisma.expenseCategoryRule.create({ data: { id: id('expense_category_rules'), companyId, keyword: 'sncf', category: 'TRANSPORT' } })
      record('expense_category_rules', p, id('expense_category_rules'))

      await prisma.budget.create({ data: { id: id('budgets'), companyId, fiscalYearId: id('fiscal_years') } })
      record('budgets', p, id('budgets'))
      await prisma.budgetLine.create({ data: { id: id('budget_lines'), budgetId: id('budgets'), accountPrefix: '706', label: 'Ventes' } })
      record('budget_lines', p, id('budget_lines'))
      await prisma.budgetLineAmount.create({ data: { id: id('budget_line_amounts'), lineId: id('budget_lines'), month: '2026-03', amount: 1000 } })
      record('budget_line_amounts', p, id('budget_line_amounts'))
      await prisma.budgetRecurringItem.create({
        data: { id: id('budget_recurring_items'), lineId: id('budget_lines'), label: 'Abonnement', amount: 50, frequency: 'MONTHLY', startMonth: '2026-01' },
      })
      record('budget_recurring_items', p, id('budget_recurring_items'))
      await prisma.subscriptionDecision.create({
        data: { id: id('subscription_decisions'), companyId, counterpartyKey: 'NUAGE PRO', cadence: 'MONTHLY', referenceAmount: 29.9, status: 'CONFIRMED', budgetLineId: id('budget_lines') },
      })
      record('subscription_decisions', p, id('subscription_decisions'))
      await prisma.simpleModeEntry.create({
        data: { id: id('simple_mode_entries'), companyId, entryId: id('accounting_entries'), bankTransactionId: id('bank_transactions'), categoryId: 'telephone-internet', counterpartyKey: 'FREE PRO' },
      })
      record('simple_mode_entries', p, id('simple_mode_entries'))
      // Management fees: the company is the holding; company c stands for the subsidiary (only its id is referenced).
      await prisma.managementFeeConvention.create({
        data: { id: id('management_fee_conventions'), companyId, label: 'Convention', costAccountPrefixes: ['6'], excludedAccountPrefixes: ['695'], startDate: day('2026-01-01') },
      })
      record('management_fee_conventions', p, id('management_fee_conventions'))
      await prisma.managementFeeSubsidiary.create({
        data: { id: id('management_fee_subsidiaries'), conventionId: id('management_fee_conventions'), subsidiaryId: COMPANY.c },
      })
      record('management_fee_subsidiaries', p, id('management_fee_subsidiaries'))
      await prisma.managementFeeBilling.create({
        data: {
          id: id('management_fee_billings'),
          companyId,
          conventionId: id('management_fee_conventions'),
          subsidiaryId: COMPANY.c,
          periodStart: day('2026-01-01'),
          periodEnd: day('2026-03-31'),
          amountExclTax: 100,
          vatRateBp: 2000,
          vatAmount: 20,
          amountInclTax: 120,
          details: {},
        },
      })
      record('management_fee_billings', p, id('management_fee_billings'))
      // Provisions, impairments and investment grants (lib/provisions, lib/investment-grants)
      await prisma.provision.create({
        data: { id: id('provisions'), companyId, category: 'RISK_CHARGE', label: 'Litige', justification: 'Assignation reçue', accountCode: '1511', openedOn: day('2026-02-01') },
      })
      record('provisions', p, id('provisions'))
      await prisma.provisionAssessment.create({
        data: { id: id('provision_assessments'), companyId, provisionId: id('provisions'), fiscalYearId: id('fiscal_years'), amount: 1500 },
      })
      record('provision_assessments', p, id('provision_assessments'))
      await prisma.investmentGrant.create({
        data: { id: id('investment_grants'), companyId, label: 'Subvention', amount: 3000, grantedOn: day('2026-03-01'), spreading: 'TENTHS' },
      })
      record('investment_grants', p, id('investment_grants'))
      await prisma.investmentGrantTransfer.create({
        data: { id: id('investment_grant_transfers'), companyId, grantId: id('investment_grants'), fiscalYearId: id('fiscal_years') },
      })
      record('investment_grant_transfers', p, id('investment_grant_transfers'))
      // Closing rate of a foreign currency for the fiscal year (migration 20270203090000)
      await prisma.closingExchangeRate.create({ data: { id: id('closing_exchange_rates'), companyId, fiscalYearId: id('fiscal_years'), currency: 'USD', rate: '0.9' } })
      record('closing_exchange_rates', p, id('closing_exchange_rates'))
      // A passenger vehicle of the register (migration 20270202090000, lib/corporate-tax/vehicle-register.service.ts)
      await prisma.companyVehicle.create({
        data: {
          id: id('company_vehicles'),
          companyId,
          registration: `AA-00${p.charCodeAt(0) % 10}-AA`,
          firstRegistrationDate: day('2025-01-15'),
          co2Scale: 'wltp',
          co2GramsPerKm: 120,
          pollutantCategory: '1',
          usedFrom: day('2026-01-01'),
          holding: 'owned',
        },
      })
      record('company_vehicles', p, id('company_vehicles'))
      // A gain on stock options, free shares or BSPCE (migration 20270325090000, lib/payroll/equity-gains.ts)
      await prisma.equityGain.create({
        data: { id: id('equity_gains'), companyId, beneficiaryName: `Bénéficiaire ${p}`, plan: 'free_shares', acquiredOn: day('2026-03-01') },
      })
      record('equity_gains', p, id('equity_gains'))
      // A corrective return drafted for a filed return (migration 20270402090000, lib/late-obligations/corrective-returns.service.ts)
      await prisma.correctiveReturn.create({ data: { id: id('corrective_returns'), companyId, deadlineId: 'tva-ca3:2026-09', filedAmount: 120, correctedAmount: 150 } })
      record('corrective_returns', p, id('corrective_returns'))
      // Facts of a year for the yearly payroll obligations (migration 20270327090000, lib/payroll/annual)
      await prisma.payrollAnnualFacts.create({ data: { id: id('payroll_annual_facts'), companyId, year: 2026, facts: { disabledBeneficiaries: 1 } } })
      record('payroll_annual_facts', p, id('payroll_annual_facts'))
      // Approval of the accounts (lib/approval)
      await prisma.accountsApproval.create({
        data: { id: id('accounts_approvals'), companyId, fiscalYearId: id('fiscal_years'), details: {}, approvedOn: day('2026-06-15') },
      })
      record('accounts_approvals', p, id('accounts_approvals'))
      // Annexe: register of methods, a change of method, the answers of the annexe (lib/annexe)
      await prisma.accountingMethod.create({ data: { id: id('accounting_methods'), companyId, topic: 'depreciation', label: 'Linéaire', description: "Sur la durée d'utilisation" } })
      record('accounting_methods', p, id('accounting_methods'))
      await prisma.accountingChange.create({
        data: { id: id('accounting_changes'), companyId, fiscalYearId: id('fiscal_years'), kind: 'METHOD_CHANGE', treatment: 'PROSPECTIVE', methodId: id('accounting_methods'), label: 'Durée', description: 'Allongée' },
      })
      record('accounting_changes', p, id('accounting_changes'))
      await prisma.annexeNote.create({ data: { id: id('annexe_notes'), companyId, fiscalYearId: id('fiscal_years'), details: {} } })
      record('annexe_notes', p, id('annexe_notes'))
      // A VAT return recorded as filed (lib/vat-returns)
      await prisma.vatReturnFiling.create({
        data: { id: id('vat_return_filings'), companyId, form: 'CA3', periodKey: '2026-09', periodStart: day('2026-09-01'), periodEnd: day('2026-09-30'), filedOn: day('2026-10-15'), amountDue: 120, creditAmount: 0 },
      })
      record('vat_return_filings', p, id('vat_return_filings'))
      // What the user typed for that return and the books do not hold (lib/vat-returns/adjustments.ts)
      await prisma.vatReturnAdjustment.create({ data: { id: id('vat_return_adjustments'), companyId, form: 'CA3', periodKey: '2026-09', assimilatedTaxes: 70 } })
      record('vat_return_adjustments', p, id('vat_return_adjustments'))
      // A movement of the register of goods moved with another member state (migration 20270324090000, lib/vat-returns/eu-goods-register.service.ts)
      await prisma.euGoodsMovement.create({ data: { id: id('eu_goods_movements'), companyId, situation: 'callOffStockSent', memberState: 'DE', movedOn: day('2026-09-10'), description: 'Pièces détachées' } })
      record('eu_goods_movements', p, id('eu_goods_movements'))
      // An event on stock whose VAT was deducted (migration 20270403090000, lib/vat-returns/stock-regularisations.service.ts)
      await prisma.vatStockRegularisation.create({ data: { id: id('vat_stock_regularisations'), companyId, eventOn: day('2026-09-12'), kind: 'disappearance', cause: 'theft', vat: 200, description: 'Marchandises volées' } })
      record('vat_stock_regularisations', p, id('vat_stock_regularisations'))
      // What the user typed once for the VAT instalments of a year (migration 20270122000003_vat, lib/vat-returns/instalments.service.ts)
      await prisma.vatInstalmentBasis.create({ data: { id: id('vat_instalment_bases'), companyId, year: 2026, previousVat: 4000, creditOnInstalments: 300 } })
      record('vat_instalment_bases', p, id('vat_instalment_bases'))
      // The impôt sur les sociétés of the fiscal year, filed (lib/corporate-tax)
      await prisma.corporateTaxReturn.create({
        data: {
          id: id('corporate_tax_returns'),
          companyId,
          fiscalYearId: id('fiscal_years'),
          capitalPaidUp: true,
          naturalPersons75: true,
          filedOn: day('2027-05-05'),
          resultBeforeDeficits: 30_000,
          deficitsImputed: 0,
          corporateTax: 4_500,
          reducedRate: true,
        },
      })
      record('corporate_tax_returns', p, id('corporate_tax_returns'))
      // A saved remuneration and dividends scenario of the fiscal year (lib/remuneration)
      await prisma.remunerationScenario.create({
        data: { id: id('remuneration_scenarios'), companyId, fiscalYearId: id('fiscal_years'), name: 'Optimum', inputs: {}, rulesYear: 2026, remunerationCost: 0, dividends: 30_000, netIncome: 20_000 },
      })
      record('remuneration_scenarios', p, id('remuneration_scenarios'))
      // The CFE avis of a year and a deadline marked paid (lib/local-taxes, lib/declarations)
      await prisma.localTaxYear.create({ data: { id: id('local_taxes'), companyId, year: 2026, cfeTotal: 1_200 } })
      record('local_taxes', p, id('local_taxes'))
      await prisma.declarationStatus.create({ data: { id: id('declaration_statuses'), companyId, deadlineId: 'cfe:2026', paidOn: day('2026-12-10'), amount: 1_200 } })
      record('declaration_statuses', p, id('declaration_statuses'))
      // Invoice numbering counter, VAT deduction year, revenue account setting,
      // training report and payroll tax year (migrations 20261115090000 and 20261116090000)
      await prisma.invoiceNumberCounter.create({
        data: { id: id('invoice_number_counters'), companyId, series: 'INVOICE', periodKey: '2026', lastValue: 1 },
      })
      record('invoice_number_counters', p, id('invoice_number_counters'))
      await prisma.vatDeductionYear.create({ data: { id: id('vat_deduction_years'), companyId, year: 2026 } })
      record('vat_deduction_years', p, id('vat_deduction_years'))
      await prisma.revenueAccountSetting.create({ data: { id: id('revenue_account_settings'), companyId, accountCode: '706000', vatTreatment: 'taxable' } })
      record('revenue_account_settings', p, id('revenue_account_settings'))
      await prisma.trainingReport.create({ data: { id: id('training_reports'), companyId, fiscalYearId: id('fiscal_years') } })
      record('training_reports', p, id('training_reports'))
      await prisma.payrollTaxYear.create({ data: { id: id('payroll_tax_years'), companyId, year: 2026 } })
      record('payroll_tax_years', p, id('payroll_tax_years'))
      // A dividend distribution and one payment (migration 20270216090000)
      await prisma.dividendDistribution.create({
        data: { id: id('dividend_distributions'), companyId, fiscalYearId: id('fiscal_years'), decidedOn: day('2027-05-20'), beneficiaries: [{ id: 'a', name: 'Associé', kind: 'natural', resident: true, grossCents: 100_000 }], totalAmount: 1_000 },
      })
      record('dividend_distributions', p, id('dividend_distributions'))
      await prisma.dividendPayment.create({
        data: { id: id('dividend_payments'), companyId, distributionId: id('dividend_distributions'), beneficiaryId: 'a', paidOn: day('2027-06-15'), regime: 'pfnl-dispensed', incomeTaxRateBp: 0, gross: 1_000, incomeTax: 0, csg: 0, crds: 0, solidarity: 0, net: 1_000, reference: `DIV-RLS-${p}` },
      })
      record('dividend_payments', p, id('dividend_payments'))
      // The inputs of the relevé des frais généraux and a beneficiary of the DAS2 (migration 20270220090000)
      await prisma.generalExpensesStatement.create({ data: { id: id('general_expenses_statements'), companyId, fiscalYearId: id('fiscal_years'), inputs: { giftsCents: 100_000 } } })
      record('general_expenses_statements', p, id('general_expenses_statements'))
      await prisma.feesReturnBeneficiary.create({ data: { id: id('fees_return_beneficiaries'), companyId, tiersId: id('tiers'), profession: 'Avocat' } })
      record('fees_return_beneficiaries', p, id('fees_return_beneficiaries'))
      // A life cycle status of an e-invoice (migration 20270219090000)
      await prisma.eInvoiceStatusEvent.create({ data: { id: id('e_invoice_status_events'), companyId, invoiceId: id('invoices'), status: 'deposee', occurredOn: day('2027-09-15'), source: 'user' } })
      record('e_invoice_status_events', p, id('e_invoice_status_events'))
      // Payroll: an employee, its contract, settings, pay elements, a pay period, a payslip and a DSN file (migration 20270122000004_payroll_dsn)
      await prisma.employee.create({ data: { id: id('employees'), companyId, firstName: 'Alice', lastName: 'Martin' } })
      record('employees', p, id('employees'))
      await prisma.employmentContract.create({ data: { id: id('employment_contracts'), companyId, employeeId: id('employees'), startDate: day('2025-09-01'), monthlyGross: 2_500 } })
      record('employment_contracts', p, id('employment_contracts'))
      await prisma.payrollSettings.create({ data: { id: id('payroll_settings'), companyId } })
      record('payroll_settings', p, id('payroll_settings'))
      await prisma.payElement.create({ data: { id: id('pay_elements'), companyId, contractId: id('employment_contracts'), month: day('2026-03-01') } })
      record('pay_elements', p, id('pay_elements'))
      // A work stoppage of the contract (migration of claude/dsn-events)
      await prisma.workStoppage.create({ data: { id: id('work_stoppages'), companyId, contractId: id('employment_contracts'), reason: '01', lastWorkedDay: day('2026-03-10'), expectedEndDate: day('2026-03-20'), knownOn: day('2026-03-11') } })
      record('work_stoppages', p, id('work_stoppages'))
      await prisma.dsnFile.create({ data: { id: id('dsn_files'), companyId, month: day('2026-02-01'), direction: 'import', fileName: 'fevrier.dsn', content: "S10.G00.00.001,'Kledg'" } })
      record('dsn_files', p, id('dsn_files'))
      await prisma.payrollPeriod.create({ data: { id: id('payroll_periods'), companyId, month: day('2026-03-01'), accidentRateBp: 75 } })
      record('payroll_periods', p, id('payroll_periods'))
      await prisma.payslip.create({
        data: { id: id('payslips'), companyId, payrollPeriodId: id('payroll_periods'), employeeId: id('employees'), contractId: id('employment_contracts'), gross: 2_500, employeeContributions: 500, employerContributions: 600, taxable: 2_050, withholding: 0, netPay: 2_000, employerCost: 3_100 },
      })
      record('payslips', p, id('payslips'))
      // The registers of a share company (migration 20270218090000): a decision, a movement, a control, a declaration
      await prisma.companyDecision.create({
        data: { id: id('company_decisions'), companyId, number: 1, decidedOn: day('2026-02-01'), kind: 'president-appointment', title: 'Nomination du président', blocks: [], details: { name: 'Jeanne' } },
      })
      record('company_decisions', p, id('company_decisions'))
      await prisma.shareMovement.create({
        data: { id: id('share_movements'), companyId, number: 1, date: day('2026-01-01'), kind: 'opening', toShareholderId: id('shareholders'), shares: 100 },
      })
      record('share_movements', p, id('share_movements'))
      await prisma.beneficialOwnerControl.create({
        data: { id: id('beneficial_owner_controls'), companyId, name: 'Jeanne', criterion: 'identity', nationality: 'française', startedOn: day('2026-01-01') },
      })
      record('beneficial_owner_controls', p, id('beneficial_owner_controls'))
      await prisma.beneficialOwnerDeclaration.create({
        data: { id: id('beneficial_owner_declarations'), companyId, effectiveOn: day('2026-01-01'), owners: [], declaredOn: day('2026-01-15') },
      })
      record('beneficial_owner_declarations', p, id('beneficial_owner_declarations'))
      // A change of the company and the paying up of its capital (migration 20270221090000)
      await prisma.companyChange.create({
        data: { id: id('company_changes'), companyId, kind: 'name', decidedOn: day('2026-03-01'), effectiveOn: day('2026-03-01'), details: { name: 'Nouveau nom' }, previous: { name: 'Ancien nom' } },
      })
      record('company_changes', p, id('company_changes'))
      await prisma.capitalSubscription.create({
        data: { id: id('capital_subscriptions'), companyId, origin: 'incorporation', startsOn: day('2026-01-01'), nominal: 1_000, paidAtSubscription: 500 },
      })
      record('capital_subscriptions', p, id('capital_subscriptions'))
      await prisma.capitalCall.create({
        data: { id: id('capital_calls'), companyId, subscriptionId: id('capital_subscriptions'), decidedOn: day('2026-06-01'), amount: 500, payBy: day('2026-07-01') },
      })
      record('capital_calls', p, id('capital_calls'))
      // A request to name the beneficiaries of an excess of distribution (migration 20270315090000)
      await prisma.distributionInquiry.create({ data: { id: id('distribution_inquiries'), companyId, receivedOn: day('2026-09-01'), amount: 1_200 } })
      record('distribution_inquiries', p, id('distribution_inquiries'))
      // The text of the statuts (migration 20270302090000)
      await prisma.companyStatutes.create({
        data: { id: id('company_statutes'), companyId, asOf: day('2026-01-01'), articles: [{ number: '1', title: 'Forme', text: 'Société par actions simplifiée.', clause: null }] },
      })
      record('company_statutes', p, id('company_statutes'))
      // Invitation of a member by email (migration 20261128090000)
      await prisma.companyInvitation.create({
        data: { id: id('company_invitations'), companyId, email: `invite-${p}@rls.test`, role: 'viewer', tokenHash: p.charCodeAt(0).toString(16).padStart(64, '0'), expiresAt: new Date('2099-01-01') },
      })
      record('company_invitations', p, id('company_invitations'))
      // A seal of the validated entries of a fiscal year (migration 20261221090000)
      await prisma.ledgerSeal.create({
        data: { id: id('ledger_seals'), companyId, fiscalYearId: id('fiscal_years'), reason: 'period_lock', entryCount: 0, sealHash: p.charCodeAt(0).toString(16).padStart(64, '0') },
      })
      record('ledger_seals', p, id('ledger_seals'))
      // An archive of a closed period resting on that seal (migration 20270122000001_accounting_closing)
      await prisma.ledgerArchive.create({
        data: {
          id: id('ledger_archives'),
          companyId,
          fiscalYearId: id('fiscal_years'),
          sealId: id('ledger_seals'),
          reason: 'period_lock',
          periodStart: day('2026-01-01'),
          periodEnd: day('2026-03-31'),
          entryCount: 0,
          entriesHash: p.charCodeAt(0).toString(16).padStart(64, '0'),
          sealHash: p.charCodeAt(0).toString(16).padStart(64, '0'),
          fileName: 'archive.zip',
          sha256: p.charCodeAt(0).toString(16).padStart(64, '0'),
          sizeBytes: 4,
          content: Buffer.from([0x50, 0x4b, 0x05, 0x06]),
          keepUntil: day('2032-12-31'),
        },
      })
      record('ledger_archives', p, id('ledger_archives'))
      // A receipt photographed in an assistant, staged with its stored file (migration 20261201090000)
      const sha256 = p.charCodeAt(0).toString(16).padStart(64, '0')
      await prisma.receiptFile.create({ data: { id: id('receipt_files'), companyId, sha256, contentType: 'image/jpeg', size: 4, content: Buffer.from([0xff, 0xd8, 0xff, 0xe0]) } })
      record('receipt_files', p, id('receipt_files'))
      // The register of loans (2062), a premises (DECLOYER) and the vigilance of a supplier with an attestation (migration 20270223090000)
      await prisma.loan.create({ data: { id: id('loans'), companyId, kind: 'associate-current-account', lenderName: 'Associé', concludedOn: day('2026-02-01'), principal: 10_000, repayment: 'on-demand' } })
      record('loans', p, id('loans'))
      await prisma.premises.create({ data: { id: id('premises'), companyId, label: 'Bureau', street: '1 rue de la Paix', postalCode: '75002', city: 'Paris', occupancy: 'lease', startOn: day('2025-01-01') } })
      record('premises', p, id('premises'))
      await prisma.supplierVigilance.create({ data: { id: id('supplier_vigilances'), companyId, tiersId: id('tiers'), notConcerned: true } })
      record('supplier_vigilances', p, id('supplier_vigilances'))
      await prisma.vigilanceDocument.create({ data: { id: id('vigilance_documents'), companyId, tiersId: id('tiers'), kind: 'urssaf', issuedOn: day('2026-03-01'), fileId: id('receipt_files') } })
      record('vigilance_documents', p, id('vigilance_documents'))
      await prisma.stagedReceipt.create({
        data: { id: id('staged_receipts'), companyId, fileId: id('receipt_files'), sha256, fileName: 'ticket.jpg', contentType: 'image/jpeg', size: 4, source: 'view', expiresAt: new Date('2099-01-01') },
      })
      record('staged_receipts', p, id('staged_receipts'))
    }
    return keys
  })
}
