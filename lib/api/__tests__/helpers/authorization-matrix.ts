/**
 * Authorization matrix, shared part: real route handlers against PostgreSQL
 * (see lib/__tests__/helpers/test-db.ts), with only the session mocked. The
 * cases and their setup live here; the checks are split by role across
 * lib/api/__tests__/authorization-matrix*.test.ts so they run in parallel,
 * each file on its own database.
 *
 * - viewer: 403 on every write
 * - accountant: can keep the books, but can't manage bank credentials,
 *   delete the company or manage members
 * - a member of company B: 404 on every resource of company A
 * - anonymous: 401
 * - no response carries a secret: credentials, tokens, password hashes,
 *   API key hashes (keys and values scanned in every read)
 * - every handler built with companyRoute under app/api has a case here
 *   (KLEDG-R3-AUTHZ-06, checked by authorization-matrix.test.ts)
 */

import { createHash } from 'node:crypto'
import { afterAll, beforeAll, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { createStripeAppState } from '@/lib/banking/providers/stripe/app'
import { getEncryptionKey } from '@/lib/crypto/encryption-key'

/** The signed-in user the mocked session returns: every matrix file mocks @/lib/session with it. */
export const session: { user: null | { id: string; email: string; name: string | null; role: string | null } } = { user: null }

export const available = await testDatabaseAvailable()

export type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
export type Prisma = typeof import('@/lib/prisma').prisma

export let prisma: Prisma
export const routes: Record<string, Record<string, Handler>> = {}

export const USERS = {
  admin: { id: 'u-admin', email: 'admin@test.local', name: 'Admin', role: 'admin' },
  companyAdmin: { id: 'u-cadmin', email: 'cadmin@test.local', name: 'Company admin', role: 'user' },
  accountant: { id: 'u-accountant', email: 'accountant@test.local', name: 'Accountant', role: 'user' },
  viewer: { id: 'u-viewer', email: 'viewer@test.local', name: 'Viewer', role: 'user' },
  memberB: { id: 'u-member-b', email: 'b@test.local', name: 'Member of B', role: 'user' },
} as const
export type Who = keyof typeof USERS | 'anonymous'

/** Ids of the seeded rows of company A and B. */
export const ids = {} as Record<string, string>

export const SECRET = 'qonto-secret-key-never-returned-9876'

export async function seedCompany(prefix: 'a' | 'b', name: string, slug: string, siren: string) {
  // Founded before its first fiscal year in Kledg: the deadlines of 2025 (CFE 2025) are its own (gap 207)
  const company = await prisma.company.create({ data: { name, slug, siren, foundationDate: new Date('2019-03-01T00:00:00Z') } })
  await prisma.organization.create({
    data: { id: `org-${prefix}`, name, slug: `org-${slug}`, createdAt: new Date(), companyId: company.id },
  })
  const fy = await prisma.fiscalYear.create({
    data: {
      companyId: company.id,
      year: 2026,
      startDate: new Date('2026-01-01T00:00:00Z'),
      endDate: new Date('2026-12-31T00:00:00Z'),
    },
  })
  const bank = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code: '512000', label: 'Banque' } })
  const sales = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code: '706000', label: 'Ventes' } })
  const spare = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code: '471000', label: 'Attente' } })
  const journal = await prisma.journal.create({ data: { companyId: company.id, code: 'BQ', label: 'Banque' } })
  const entry = await prisma.accountingEntry.create({
    data: {
      companyId: company.id,
      fiscalYearId: fy.id,
      journalId: journal.id,
      entryNumber: '1',
      date: new Date('2026-03-01T00:00:00Z'),
      description: 'Vente',
      status: 'draft',
    },
  })
  await prisma.entryLine.createMany({
    data: [
      { accountingEntryId: entry.id, accountId: bank.id, accountFiscalYearId: fy.id, accountingEntryNumber: '1', debit: 100, credit: 0 },
      { accountingEntryId: entry.id, accountId: sales.id, accountFiscalYearId: fy.id, accountingEntryNumber: '1', debit: 0, credit: 100 },
    ],
  })
  const validated = await prisma.accountingEntry.create({
    data: {
      companyId: company.id,
      fiscalYearId: fy.id,
      journalId: journal.id,
      entryNumber: '2',
      date: new Date('2026-03-02T00:00:00Z'),
      description: 'Validée',
      status: 'draft',
    },
  })
  // Created as a draft, then validated: the database refuses an entry inserted as validated (#161)
  await prisma.entryLine.createMany({
    data: [
      { accountingEntryId: validated.id, accountId: bank.id, accountFiscalYearId: fy.id, accountingEntryNumber: '2', debit: 50, credit: 0 },
      { accountingEntryId: validated.id, accountId: sales.id, accountFiscalYearId: fy.id, accountingEntryNumber: '2', debit: 0, credit: 50 },
    ],
  })
  await prisma.accountingEntry.update({ where: { id: validated.id }, data: { status: 'validated' } })
  // A validated invoice and its payment on the customer account, lettered AA (unlettering succeeds, lettering again is a 409)
  const receivable = await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code: '411000', label: 'Clients' } })
  const invoice = await prisma.accountingEntry.create({
    data: { companyId: company.id, fiscalYearId: fy.id, journalId: journal.id, entryNumber: '3', date: new Date('2026-03-03T00:00:00Z'), description: 'Facture', status: 'draft' },
  })
  const payment = await prisma.accountingEntry.create({
    data: { companyId: company.id, fiscalYearId: fy.id, journalId: journal.id, entryNumber: '4', date: new Date('2026-03-04T00:00:00Z'), description: 'Règlement', status: 'draft' },
  })
  const invoiceLine = await prisma.entryLine.create({
    data: { accountingEntryId: invoice.id, accountId: receivable.id, accountFiscalYearId: fy.id, accountingEntryNumber: '3', debit: 120, credit: 0, auxiliaryAccountNumber: 'C001', letteringCode: 'AA', letteringDate: new Date('2026-03-04T00:00:00Z') },
  })
  await prisma.entryLine.create({ data: { accountingEntryId: invoice.id, accountId: sales.id, accountFiscalYearId: fy.id, accountingEntryNumber: '3', debit: 0, credit: 120 } })
  const paymentLine = await prisma.entryLine.create({
    data: { accountingEntryId: payment.id, accountId: receivable.id, accountFiscalYearId: fy.id, accountingEntryNumber: '4', debit: 0, credit: 120, auxiliaryAccountNumber: 'C001', letteringCode: 'AA', letteringDate: new Date('2026-03-04T00:00:00Z') },
  })
  await prisma.entryLine.create({ data: { accountingEntryId: payment.id, accountId: bank.id, accountFiscalYearId: fy.id, accountingEntryNumber: '4', debit: 120, credit: 0 } })
  // A second validated invoice of the customer, left unpaid (not lettered): the one a write-off preview can read
  const unpaid = await prisma.accountingEntry.create({
    data: { companyId: company.id, fiscalYearId: fy.id, journalId: journal.id, entryNumber: '5', date: new Date('2026-03-06T00:00:00Z'), description: 'Facture impayée', status: 'draft' },
  })
  await prisma.entryLine.createMany({
    data: [
      { accountingEntryId: unpaid.id, accountId: receivable.id, accountFiscalYearId: fy.id, accountingEntryNumber: '5', debit: 120, credit: 0, auxiliaryAccountNumber: 'C001' },
      { accountingEntryId: unpaid.id, accountId: sales.id, accountFiscalYearId: fy.id, accountingEntryNumber: '5', debit: 0, credit: 120 },
    ],
  })
  await prisma.accountingEntry.updateMany({ where: { id: { in: [invoice.id, payment.id, unpaid.id] } }, data: { status: 'validated' } })
  // Tiers and invoices: the customer of the lettered invoice above (posted, paid) and of the unpaid one, a draft invoice and a tiers without invoices
  const customer = await prisma.tiers.create({ data: { companyId: company.id, kind: 'CUSTOMER', name: `Client ${prefix}`, auxiliaryAccountNumber: 'C001' } })
  const freeTiers = await prisma.tiers.create({ data: { companyId: company.id, kind: 'SUPPLIER', name: `Fournisseur ${prefix}`, auxiliaryAccountNumber: 'F001' } })
  const invoiceLines = (vatRateBp: number) => ({
    lines: { create: [{ position: 1, label: 'Vente', quantity: 1, unitPrice: 100, vatRateBp, totalExclTax: 100, accountCode: '706000' }] },
    vatBreakdown: { create: [{ vatRateBp, baseAmount: 100, vatAmount: vatRateBp ? 20 : 0 }] },
  })
  const postedInvoice = await prisma.invoice.create({
    data: {
      companyId: company.id, direction: 'SALE', tiersId: customer.id, number: 'V-1', issueDate: new Date('2026-03-03T00:00:00Z'), dueDate: new Date('2026-04-02T00:00:00Z'),
      totalExclTax: 100, totalVat: 20, totalInclTax: 120, entryId: invoice.id, ...invoiceLines(2000),
    },
  })
  const unpaidInvoice = await prisma.invoice.create({
    data: {
      companyId: company.id, direction: 'SALE', tiersId: customer.id, number: 'V-3', issueDate: new Date('2026-03-06T00:00:00Z'), dueDate: new Date('2026-04-05T00:00:00Z'),
      totalExclTax: 100, totalVat: 20, totalInclTax: 120, entryId: unpaid.id, ...invoiceLines(2000),
    },
  })
  const draftInvoice = await prisma.invoice.create({
    data: {
      companyId: company.id, direction: 'SALE', tiersId: customer.id, number: 'V-2', issueDate: new Date('2026-03-05T00:00:00Z'), dueDate: new Date('2026-04-04T00:00:00Z'),
      totalExclTax: 100, totalVat: 0, totalInclTax: 100, ...invoiceLines(0),
    },
    include: { lines: true },
  })
  Object.assign(ids, {
    [`${prefix}Tiers`]: customer.id,
    [`${prefix}FreeTiers`]: freeTiers.id,
    [`${prefix}PostedInvoice`]: postedInvoice.id,
    [`${prefix}UnpaidInvoice`]: unpaidInvoice.id,
    [`${prefix}DraftInvoice`]: draftInvoice.id,
    [`${prefix}DraftInvoiceLine`]: draftInvoice.lines[0].id,
  })
  const connection = await prisma.bankConnection.create({
    data: { companyId: company.id, login: `login-${prefix}`, secretKeyEncrypted: 'encrypted-secret' },
  })
  const bankAccount = await prisma.bankAccount.create({
    data: { bankConnectionId: connection.id, externalAccountId: `ext-${prefix}`, name: 'Compte courant' },
  })
  const transaction = await prisma.bankTransaction.create({
    data: {
      bankAccountId: bankAccount.id,
      externalTransactionId: `tx-${prefix}`,
      amount: 100,
      date: new Date('2026-03-05T00:00:00Z'),
      side: 'credit',
      label: 'Virement client',
    },
  })
  // A monthly subscription (three debits to the same counterparty), detected by /api/subscriptions
  const subscriptionPayments = []
  for (const day of ['2026-01-10', '2026-02-10', '2026-03-10']) {
    subscriptionPayments.push(
      await prisma.bankTransaction.create({
        data: { bankAccountId: bankAccount.id, externalTransactionId: `sub-${prefix}-${day}`, amount: 29.9, date: new Date(`${day}T00:00:00Z`), side: 'debit', label: 'CB LOGICIEL', counterpartyName: 'Logiciel' },
      }),
    )
  }
  ids[`${prefix}Subscription`] = subscriptionPayments[0].id
  const rule = await prisma.transactionRule.create({
    data: { companyId: company.id, name: 'Règle', entryLines: { create: [{ accountCode: '706000', lineType: 'auto', amountType: 'full', order: 0 }] } },
  })
  // Expense reports: the viewer's (company A) or the member's (company B) claimant, a report in each state, a free claimant and a category rule
  const claimant = await prisma.expenseClaimant.create({
    data: { companyId: company.id, kind: 'EMPLOYEE', name: `Salarié ${prefix}`, userId: prefix === 'a' ? 'u-viewer' : 'u-member-b', auxiliaryAccountNumber: 'S00001' },
  })
  const freeClaimant = await prisma.expenseClaimant.create({ data: { companyId: company.id, kind: 'ASSOCIE', name: `Associé ${prefix}`, auxiliaryAccountNumber: 'A00001' } })
  const expenseReport = (number: string, status: 'DRAFT' | 'SUBMITTED' | 'VALIDATED') =>
    prisma.expenseReport.create({
      data: {
        companyId: company.id,
        claimantId: claimant.id,
        number,
        status,
        periodStart: new Date('2026-03-01T00:00:00Z'),
        periodEnd: new Date('2026-03-31T00:00:00Z'),
        totalInclTax: 120,
        recoverableVat: 20,
        totalExpense: 100,
        lines: { create: [{ position: 1, date: new Date('2026-03-10T00:00:00Z'), label: 'Fournitures', category: 'SUPPLIES', accountCode: '706000', amountInclTax: 120, vatRateBp: 2000, vatAmount: 20, recoverableVat: 20, receiptKind: 'INVOICE' }] },
      },
    })
  const draftReport = await expenseReport('NDF-0001', 'DRAFT')
  const submittedReport = await expenseReport('NDF-0002', 'SUBMITTED')
  const validatedReport = await expenseReport('NDF-0003', 'VALIDATED')
  const expenseRule = await prisma.expenseCategoryRule.create({ data: { companyId: company.id, keyword: 'sncf', category: 'TRANSPORT' } })
  Object.assign(ids, {
    [`${prefix}DraftReport`]: draftReport.id,
    [`${prefix}SubmittedReport`]: submittedReport.id,
    [`${prefix}ValidatedReport`]: validatedReport.id,
    [`${prefix}FreeClaimant`]: freeClaimant.id,
    [`${prefix}ExpenseRule`]: expenseRule.id,
  })
  // Budget of the fiscal year, with a line
  const budget = await prisma.budget.create({
    data: {
      companyId: company.id,
      fiscalYearId: fy.id,
      lines: { create: [{ accountPrefix: '706', label: 'Prestations de services', amounts: { create: [{ month: '2026-01', amount: 1000 }] } }, { accountPrefix: '613', label: 'Locations' }] },
    },
    include: { lines: true },
  })
  Object.assign(ids, {
    [`${prefix}Budget`]: budget.id,
    [`${prefix}BudgetLine`]: budget.lines.find((l) => l.accountPrefix === '706')!.id,
    [`${prefix}ChargesLine`]: budget.lines.find((l) => l.accountPrefix === '613')!.id,
  })
  // Management fees: a convention without subsidiary, so no other company is involved in the role checks
  const feeConvention = await prisma.managementFeeConvention.create({
    data: { companyId: company.id, label: 'Convention', costAccountPrefixes: ['6'], excludedAccountPrefixes: ['695'], startDate: new Date('2026-01-01T00:00:00Z') },
  })
  ids[`${prefix}FeeConvention`] = feeConvention.id
  // Year-end work: a provision assessed for the year and an investment grant
  const provision = await prisma.provision.create({
    data: { companyId: company.id, category: 'RISK_CHARGE', label: 'Litige', justification: 'Assignation reçue', accountCode: '1511', openedOn: new Date('2026-02-01T00:00:00Z') },
  })
  await prisma.provisionAssessment.create({ data: { companyId: company.id, provisionId: provision.id, fiscalYearId: fy.id, amount: 500 } })
  const grant = await prisma.investmentGrant.create({
    data: { companyId: company.id, label: 'Subvention', amount: 1000, grantedOn: new Date('2026-02-01T00:00:00Z'), spreading: 'TENTHS' },
  })
  ids[`${prefix}Provision`] = provision.id
  // Annexe: a method of the register and a change of method of the year (no entry yet)
  const method = await prisma.accountingMethod.create({ data: { companyId: company.id, topic: 'inventory_valuation', label: 'CMUP', description: 'Coût moyen pondéré' } })
  const change = await prisma.accountingChange.create({
    data: { companyId: company.id, fiscalYearId: fy.id, kind: 'METHOD_CHANGE', treatment: 'EQUITY', label: 'Stocks au CMUP', description: 'Meilleure information', impact: 100, accountCode: '310000' },
  })
  ids[`${prefix}Method`] = method.id
  ids[`${prefix}Change`] = change.id
  ids[`${prefix}Grant`] = grant.id
  // A movement of the register of goods moved with another member state (lib/vat-returns/eu-goods-register.service.ts)
  const euMovement = await prisma.euGoodsMovement.create({ data: { companyId: company.id, situation: 'callOffStockSent', memberState: 'DE', movedOn: new Date('2026-03-15T00:00:00Z'), description: 'Pièces détachées' } })
  ids[`${prefix}EuMovement`] = euMovement.id
  // A stock regularisation event (lib/vat-returns/stock-regularisations.service.ts)
  const stockEvent = await prisma.vatStockRegularisation.create({ data: { companyId: company.id, eventOn: new Date('2026-03-20T00:00:00Z'), kind: 'disappearance', cause: 'theft', proven: false, vat: 200, description: 'Marchandises volées' } })
  ids[`${prefix}StockEvent`] = stockEvent.id
  const fixedAsset = await prisma.fixedAsset.create({
    data: {
      companyId: company.id,
      label: 'Ordinateur',
      acquisitionDate: new Date('2026-01-01T00:00:00Z'),
      acquisitionValue: 1200,
      depreciationDuration: 3,
      depreciationStartDate: new Date('2026-01-01T00:00:00Z'),
      assetAccountId: spare.id,
      depreciationAccountId: spare.id,
      expenseAccountId: sales.id,
    },
  })
  const depreciation = await prisma.fixedAssetDepreciation.create({
    data: { companyId: company.id, fixedAssetId: fixedAsset.id, fiscalYearId: fy.id, periodType: 'year', year: 2026, amount: 400 },
  })
  // Layout lines of the simplified statements, and a Revolut connection being set up (its callback resolves the company from it)
  const bsLine = await prisma.balanceSheetLineConfig.create({
    data: { companyId: company.id, reportVariant: 'simplified', section: 'actif', lineLabel: 'Disponibilités', accountCodes: ['51'], balanceType: 'debit', order: 1 },
  })
  const isLine = await prisma.incomeStatementLineConfig.create({
    data: { companyId: company.id, reportVariant: 'simplified', section: 'produits', lineLabel: 'Ventes', accountCodes: ['70'], balanceType: 'credit', order: 1 },
  })
  await prisma.integration.create({
    data: { id: `revolut${prefix}integration0`, companyId: company.id, provider: 'REVOLUT', type: 'BANKING', name: 'Revolut', credentials: {}, credentialsEncrypted: false },
  })
  // A Stripe connection, so the Stripe invoices import gets past "not connected" (#189)
  await prisma.integration.create({
    data: { companyId: company.id, provider: 'STRIPE', type: 'BANKING', name: 'Stripe', credentials: { secretKey: 'rk_test_matrix0123456789' }, credentialsEncrypted: false },
  })
  const template = await prisma.balanceSheetConfigTemplate.create({ data: { companyId: company.id, name: 'Modèle maison', reportVariant: 'simplified', configData: {} } })
  Object.assign(ids, { [`${prefix}BsLine`]: bsLine.id, [`${prefix}IsLine`]: isLine.id, [`${prefix}Connection`]: connection.id, [`${prefix}Template`]: template.id })
  const integration = await prisma.integration.create({
    data: {
      companyId: company.id,
      provider: 'QONTO',
      type: 'BANKING',
      name: 'Qonto',
      credentials: { login: `login-${prefix}`, secretKey: SECRET },
      credentialsEncrypted: false,
    },
  })
  const address = await prisma.address.create({
    data: { companyId: company.id, street: `1 rue ${name}`, postalCode: '75001', city: 'Paris', country: 'FR' },
  })
  const establishment = await prisma.establishment.create({
    data: { companyId: company.id, siret: `${siren}00011`, siren, name: 'Siège', isMain: true, addressId: address.id },
  })
  const shareholder = await prisma.shareholder.create({
    data: { companyId: company.id, type: 'LEGAL', name: 'Fonds', sharePercentage: 10 },
  })
  const person = await prisma.person.create({ data: { companyId: company.id, firstName: 'Léa', name: `Martin ${prefix}` } })
  const taxRegime = await prisma.taxRegimeHistory.create({
    data: { companyId: company.id, regimeType: 'vat', regime: 'normal', startDate: new Date('2026-01-01T00:00:00Z') },
  })
  // An analytic axis with a tag (#197), unused so deleting either is allowed by role (not a 404)
  const axis = await prisma.analyticAxis.create({ data: { companyId: company.id, name: 'Projet' } })
  const tag = await prisma.analyticTag.create({ data: { companyId: company.id, axisId: axis.id, name: 'Chantier' } })
  // An allocation key on its own tag, so the tag above stays deletable (#197 phase 2)
  const keyTag = await prisma.analyticTag.create({ data: { companyId: company.id, axisId: axis.id, name: 'Siège' } })
  const key = await prisma.analyticKey.create({ data: { companyId: company.id, axisId: axis.id, name: 'Loyer', shares: { create: [{ tagId: keyTag.id, basisPoints: 10000 }] } } })
  Object.assign(ids, {
    [`${prefix}Axis`]: axis.id,
    [`${prefix}Tag`]: tag.id,
    [`${prefix}KeyTag`]: keyTag.id,
    [`${prefix}Key`]: key.id,
    [`${prefix}Establishment`]: establishment.id,
    [`${prefix}Address`]: address.id,
    [`${prefix}Shareholder`]: shareholder.id,
    [`${prefix}Person`]: person.id,
    [`${prefix}TaxRegime`]: taxRegime.id,
    [`${prefix}Company`]: company.id,
    [`${prefix}Slug`]: slug,
    [`${prefix}Fy`]: fy.id,
    [`${prefix}Account`]: bank.id,
    [`${prefix}Spare`]: spare.id,
    [`${prefix}Journal`]: journal.id,
    [`${prefix}Entry`]: entry.id,
    [`${prefix}Validated`]: validated.id,
    [`${prefix}Transaction`]: transaction.id,
    [`${prefix}BankAccount`]: bankAccount.id,
    [`${prefix}Rule`]: rule.id,
    [`${prefix}Integration`]: integration.id,
    [`${prefix}FixedAsset`]: fixedAsset.id,
    [`${prefix}Depreciation`]: depreciation.id,
    [`${prefix}Receivable`]: receivable.id,
    [`${prefix}InvoiceLine`]: invoiceLine.id,
    [`${prefix}PaymentLine`]: paymentLine.id,
  })
}

export async function seed() {
  for (const user of Object.values(USERS)) {
    await prisma.user.create({ data: { id: user.id, email: user.email, name: user.name ?? '', role: user.role } })
  }
  await seedCompany('a', 'Atelier Alpha', 'atelier-alpha', '111111111')
  await seedCompany('b', 'Bureau Beta', 'bureau-beta', '222222222')
  // A VAT return recorded as filed, so removing the record is allowed by role (not a 404)
  await prisma.vatReturnFiling.create({
    data: { companyId: ids.aCompany, form: 'CA3', periodKey: '2026-03', periodStart: new Date('2026-03-01T00:00:00Z'), periodEnd: new Date('2026-03-31T00:00:00Z'), filedOn: new Date('2026-04-20T00:00:00Z'), amountDue: 100, creditAmount: 0 },
  })
  // An IS company whose 2026 return is recorded as filed, so removing the record is allowed by role (not a 404)
  await prisma.company.update({ where: { id: ids.aCompany }, data: { legalType: 'SAS', corporateTaxRegime: 'simplified' } })
  await prisma.corporateTaxReturn.create({
    data: { companyId: ids.aCompany, fiscalYearId: ids.aFy, filedOn: new Date('2027-01-15T00:00:00Z'), resultBeforeDeficits: 0, deficitsImputed: 0, corporateTax: 0, reducedRate: false },
  })
  // Two vehicles of the register, so replacing one and deleting the other is allowed by role (not a 404)
  for (const [key, registration] of [['aVehicle', 'AA-001-AA'], ['aVehicleToDelete', 'AA-002-AA']] as const) {
    const vehicle = await prisma.companyVehicle.create({
      data: { companyId: ids.aCompany, registration, firstRegistrationDate: new Date('2024-03-01T00:00:00Z'), co2Scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1', usedFrom: new Date('2024-03-01T00:00:00Z'), holding: 'leased' },
    })
    ids[key] = vehicle.id
  }
  // An employee with a contract and a payslip imported from a DSN, so the payroll writes are allowed by role (not a 404)
  await prisma.employee.create({ data: { id: 'employee-a', companyId: ids.aCompany, firstName: 'Alice', lastName: 'Martin' } })
  await prisma.employmentContract.create({ data: { id: 'contract-a', companyId: ids.aCompany, employeeId: 'employee-a', startDate: new Date('2026-01-01T00:00:00Z'), monthlyGross: 2_500 } })
  await prisma.employmentContract.create({ data: { id: 'contract-a-ended', companyId: ids.aCompany, employeeId: 'employee-a', startDate: new Date('2025-01-01T00:00:00Z'), endDate: new Date('2025-12-31T00:00:00Z'), endReason: '059', monthlyGross: 2_500 } })
  await prisma.payrollPeriod.create({ data: { id: 'pay-period-a', companyId: ids.aCompany, month: new Date('2026-01-01T00:00:00Z'), source: 'dsn', status: 'closed', closedAt: new Date('2026-02-05T00:00:00Z') } })
  await prisma.payslip.create({
    data: { id: 'payslip-a', companyId: ids.aCompany, payrollPeriodId: 'pay-period-a', employeeId: 'employee-a', contractId: 'contract-a', gross: 2_500, employeeContributions: 500, employerContributions: 600, taxable: 2_050, withholding: 0, netPay: 2_000, employerCost: 3_100, detail: { source: 'dsn' } },
  })
  await prisma.workStoppage.create({ data: { id: 'stoppage-a', companyId: ids.aCompany, contractId: 'contract-a', reason: '01', lastWorkedDay: new Date('2026-01-09T00:00:00Z'), expectedEndDate: new Date('2026-01-20T00:00:00Z'), knownOn: new Date('2026-01-10T00:00:00Z') } })
  await prisma.workStoppage.create({ data: { id: 'stoppage-a-del', companyId: ids.aCompany, contractId: 'contract-a', reason: '01', lastWorkedDay: new Date('2026-01-09T00:00:00Z'), expectedEndDate: new Date('2026-01-20T00:00:00Z'), knownOn: new Date('2026-01-10T00:00:00Z') } })
  await prisma.equityGain.create({ data: { id: 'equity-gain-a', companyId: ids.aCompany, beneficiaryName: 'Alice Martin', plan: 'bspce', acquiredOn: new Date('2026-02-02T00:00:00Z') } })
  await prisma.equityGain.create({ data: { id: 'equity-gain-a-del', companyId: ids.aCompany, beneficiaryName: 'Alice Martin', plan: 'bspce', acquiredOn: new Date('2026-02-02T00:00:00Z') } })
  // A saved remuneration scenario, so deleting it or proposing its dividends is allowed by role (not a 404)
  await prisma.remunerationScenario.create({
    data: {
      id: 'rem-scenario-a',
      companyId: ids.aCompany,
      fiscalYearId: ids.aFy,
      name: 'Optimum',
      inputs: { resultBeforePayCents: 5_000_000, status: 'assimile', reducedRate: true, reducedRateCeilingCents: 4_250_000, legalReserveRequired: true, capitalCents: 100_000, legalReserveCents: 0, priorLossesCents: 0, shareBp: 10_000, premiumsCents: 0, currentAccountCents: 0, householdParts: 1, otherIncomeCents: 0, dividendTaxation: 'best', distributionBp: 10_000, mixBp: 5_000 },
      rulesYear: 2026,
      remunerationCost: 0,
      dividends: 30_000,
      netIncome: 20_000,
    },
  })
  // Dividend distributions and a payment, so replacing, paying and deleting them is allowed by role (not a 404)
  const beneficiaries = [{ id: 'b1', shareholderId: null, name: 'Alice Martin', kind: 'natural', resident: true, withholdingExempt: false, rateOverrideBp: null, grossCents: 1_000_000 }]
  for (const id of ['div-a', 'div-a-del', 'div-a-paid']) {
    await prisma.dividendDistribution.create({ data: { id, companyId: ids.aCompany, fiscalYearId: ids.aFy, decidedOn: new Date('2026-03-01T00:00:00Z'), beneficiaries, totalAmount: 10_000 } })
  }
  await prisma.dividendPayment.create({
    data: { id: 'divpay-a', companyId: ids.aCompany, distributionId: 'div-a-paid', beneficiaryId: 'b1', paidOn: new Date('2026-06-01T00:00:00Z'), regime: 'pfnl-dispensed', incomeTaxRateBp: 0, gross: 1_000, incomeTax: 0, csg: 0, crds: 0, solidarity: 0, net: 1_000, reference: 'DIV-MATRIX-A' },
  })
  // A life cycle status typed by the user on the posted sale, so deleting it is allowed by role (not a 404)
  await prisma.eInvoiceStatusEvent.create({ data: { id: 'einv-status-a', companyId: ids.aCompany, invoiceId: ids.aPostedInvoice, status: 'deposee', occurredOn: new Date('2026-03-04T00:00:00Z'), source: 'user' } })
  // A share movement, a decision and a declaration of the registers, so cancelling the last ones and removing the record is allowed by role (not a 404)
  await prisma.shareMovement.create({ data: { id: 'mov-a', companyId: ids.aCompany, number: 2, date: new Date('2026-01-02T00:00:00Z'), kind: 'opening', toShareholderId: ids.aShareholder, shares: 100 } })
  // A cash subscription of a natural person, numbered before mov-a so it stays the last movement: its état individuel IR-PME is readable by role (not a 404)
  await prisma.shareholder.create({ data: { id: 'sh-sme-a', companyId: ids.aCompany, type: 'PHYSICAL', name: 'Jeanne Martin', sharePercentage: 0 } })
  await prisma.shareMovement.create({ data: { id: 'mov-sme-a', companyId: ids.aCompany, number: 1, date: new Date('2026-01-01T00:00:00Z'), kind: 'subscription', toShareholderId: 'sh-sme-a', shares: 10, amount: 1_000 } })
  await prisma.companyDecision.create({ data: { id: 'dec-a', companyId: ids.aCompany, number: 1, decidedOn: new Date('2026-01-02T00:00:00Z'), kind: 'other', title: 'Décision', blocks: [] } })
  await prisma.beneficialOwnerDeclaration.create({ data: { companyId: ids.aCompany, effectiveOn: new Date('2026-01-02T00:00:00Z'), declaredOn: new Date('2026-01-20T00:00:00Z'), owners: [] } })
  // Loans, premises and a vigilance document with its file, so replacing, deleting and reading them is allowed by role (not a 404)
  for (const id of ['loan-a', 'loan-a-del']) {
    await prisma.loan.create({ data: { id, companyId: ids.aCompany, kind: 'associate-current-account', lenderName: 'Alice Martin', concludedOn: new Date('2026-03-01T00:00:00Z'), principal: 10_000, repayment: 'on-demand' } })
  }
  for (const id of ['premises-a', 'premises-a-del']) {
    await prisma.premises.create({ data: { id, companyId: ids.aCompany, label: 'Bureau', street: '1 rue de la Paix', postalCode: '75002', city: 'Paris', occupancy: 'lease', startOn: new Date('2025-01-01T00:00:00Z') } })
  }
  const vigilancePdf = new TextEncoder().encode('%PDF-1.4\n% attestation\n%%EOF\n')
  const vigilanceFile = await prisma.receiptFile.create({ data: { companyId: ids.aCompany, sha256: createHash('sha256').update(vigilancePdf).digest('hex'), contentType: 'application/pdf', size: vigilancePdf.length, storageDriver: 'postgres', content: new Uint8Array(vigilancePdf) } })
  for (const id of ['vigdoc-a', 'vigdoc-a-del']) {
    await prisma.vigilanceDocument.create({ data: { id, companyId: ids.aCompany, tiersId: ids.aTiers, kind: 'urssaf', issuedOn: new Date('2026-10-01T00:00:00Z'), fileId: vigilanceFile.id, fileName: 'attestation.pdf' } })
  }
  // A change of the company, an unpaid incorporation capital and a call (without decisions, so the register of decisions keeps dec-a last), so applying, recording formalities and cancelling are allowed by role (not a 404)
  await prisma.companyChange.create({
    data: { id: 'chg-a', companyId: ids.aCompany, kind: 'name', decidedOn: new Date('2026-01-02T00:00:00Z'), effectiveOn: new Date('2026-01-02T00:00:00Z'), details: { kind: 'name', decidedOn: '2026-01-02', effectiveOn: null, rcsCity: null, text: null, note: null, newName: 'Nouvelle dénomination' }, previous: { name: 'Ancienne' } },
  })
  // The text of the statuts, so the updated statuts export (not a 404)
  await prisma.companyStatutes.create({ data: { companyId: ids.aCompany, asOf: new Date('2026-01-01T00:00:00Z'), articles: [{ number: '1', title: 'Forme', text: 'Société par actions simplifiée.', clause: 'form' }] } })
  await prisma.capitalSubscription.create({ data: { id: 'sub-a', companyId: ids.aCompany, origin: 'incorporation', startsOn: new Date('2026-01-02T00:00:00Z'), nominal: 1_000, paidAtSubscription: 500 } })
  await prisma.capitalCall.create({ data: { id: 'call-a', companyId: ids.aCompany, subscriptionId: 'sub-a', decidedOn: new Date('2026-01-10T00:00:00Z'), amount: 100, payBy: new Date('2026-02-10T00:00:00Z') } })
  // A deadline marked in the tracker, so removing the mark is allowed by role (not a 404)
  await prisma.declarationStatus.create({ data: { companyId: ids.aCompany, deadlineId: 'cfe:2025', note: 'CFE 2025 réglée par prélèvement' } })
  // Two requests of CGI art. 117, so answering one and deleting the other is allowed by role (not a 404)
  await prisma.distributionInquiry.create({ data: { id: 'inq-a', companyId: ids.aCompany, receivedOn: new Date('2026-09-01T00:00:00Z'), amount: 1_200 } })
  await prisma.distributionInquiry.create({ data: { id: 'inq-a-del', companyId: ids.aCompany, receivedOn: new Date('2026-09-02T00:00:00Z') } })
  // An archive of the ledger on its seal, so downloading and verifying it is allowed by role (not a 404)
  await prisma.ledgerSeal.create({ data: { id: 'seal-a', companyId: ids.aCompany, fiscalYearId: ids.aFy, reason: 'period_lock', entryCount: 0, sealHash: 'a'.repeat(64) } })
  await prisma.ledgerArchive.create({
    data: {
      id: 'archive-a',
      companyId: ids.aCompany,
      fiscalYearId: ids.aFy,
      sealId: 'seal-a',
      reason: 'period_lock',
      periodStart: new Date('2026-01-01T00:00:00Z'),
      periodEnd: new Date('2026-01-31T00:00:00Z'),
      entryCount: 0,
      entriesHash: 'a'.repeat(64),
      sealHash: 'a'.repeat(64),
      fileName: 'archive.zip',
      sha256: 'a'.repeat(64),
      sizeBytes: 4,
      content: Buffer.from([0x50, 0x4b, 0x05, 0x06]),
      keepUntil: new Date('2036-12-31T00:00:00Z'),
    },
  })
  const members: Array<[string, string, string]> = [
    ['u-cadmin', 'org-a', 'companyAdmin'],
    ['u-accountant', 'org-a', 'accountant'],
    ['u-viewer', 'org-a', 'viewer'],
    ['u-member-b', 'org-b', 'companyAdmin'],
  ]
  for (const [userId, organizationId, role] of members) {
    await prisma.member.create({ data: { id: `m-${userId}`, userId, organizationId, role, createdAt: new Date() } })
  }
  // A pending invitation of company A, so sending it again or revoking it is allowed by role (not a 404)
  await prisma.companyInvitation.create({
    data: { id: 'inv-a', companyId: ids.aCompany, email: 'pending@test.local', role: 'viewer', tokenHash: 'a'.repeat(64), expiresAt: new Date(Date.now() + 7 * 86_400_000) },
  })
}

export const ROUTE_MODULES = {
  entries: () => import('@/app/api/entries/route'),
  entry: () => import('@/app/api/entries/[id]/route'),
  entryDuplicate: () => import('@/app/api/entries/[id]/duplicate/route'),
  entryReverse: () => import('@/app/api/entries/[id]/reverse/route'),
  bulkValidate: () => import('@/app/api/entries/bulk-validate/route'),
  bulkDelete: () => import('@/app/api/entries/bulk-delete/route'),
  entryNextNumber: () => import('@/app/api/entries/next-number/route'),
  accounts: () => import('@/app/api/accounts/route'),
  account: () => import('@/app/api/accounts/[id]/route'),
  accountEntries: () => import('@/app/api/accounts/[id]/entries/route'),
  accountBalanceEvolution: () => import('@/app/api/accounts/[id]/balance-evolution/route'),
  accountCheckExists: () => import('@/app/api/accounts/check-exists/route'),
  pcgCompliance: () => import('@/app/api/accounts/check-pcg-compliance/route'),
  deleteNonPcg: () => import('@/app/api/accounts/delete-non-pcg/route'),
  seedPcg: () => import('@/app/api/accounts/seed-pcg/route'),
  journals: () => import('@/app/api/journals/route'),
  journal: () => import('@/app/api/journals/[id]/route'),
  rules: () => import('@/app/api/transaction-rules/route'),
  rule: () => import('@/app/api/transaction-rules/[id]/route'),
  transactions: () => import('@/app/api/transactions/route'),
  reconcile: () => import('@/app/api/transactions/[id]/reconcile/route'),
  applyRule: () => import('@/app/api/transactions/[id]/apply-rule/route'),
  bulkReconcile: () => import('@/app/api/transactions/bulk-reconcile/route'),
  bulkUnreconcile: () => import('@/app/api/transactions/bulk-unreconcile/route'),
  bulkDeleteTransactions: () => import('@/app/api/transactions/bulk-delete/route'),
  ruleDraft: () => import('@/app/api/transactions/[id]/create-rule/route'),
  suggest: () => import('@/app/api/transactions/[id]/suggest/route'),
  ruleDuplicate: () => import('@/app/api/transaction-rules/[id]/duplicate/route'),
  ruleSimulate: () => import('@/app/api/transaction-rules/[id]/simulate/route'),
  rulesSimulate: () => import('@/app/api/transaction-rules/simulate/route'),
  rulesExecute: () => import('@/app/api/transaction-rules/execute/route'),
  rulesCopy: () => import('@/app/api/transaction-rules/copy/route'),
  ruleTemplates: () => import('@/app/api/rule-templates/route'),
  ruleTemplate: () => import('@/app/api/rule-templates/[id]/route'),
  ruleTemplateAccounts: () => import('@/app/api/rule-templates/[id]/accounts/route'),
  establishments: () => import('@/app/api/companies/[id]/establishments/route'),
  addresses: () => import('@/app/api/addresses/route'),
  address: () => import('@/app/api/addresses/[id]/route'),
  tasksCount: () => import('@/app/api/tasks/count/route'),
  dashboardWidgets: () => import('@/app/api/dashboard/widgets/route'),
  dashboardLayout: () => import('@/app/api/dashboard/layout/route'),
  appearance: () => import('@/app/api/account/appearance/route'),
  displayMode: () => import('@/app/api/account/display-mode/route'),
  accountNotifications: () => import('@/app/api/account/notifications/route'),
  simpleCounts: () => import('@/app/api/companies/[id]/simple/counts/route'),
  sidebarPreferences: () => import('@/app/api/companies/[id]/sidebar-preferences/route'),
  importFile: () => import('@/app/api/import/route'),
  importPreview: () => import('@/app/api/import/preview-fiscal-years/route'),
  establishment: () => import('@/app/api/companies/[id]/establishments/[establishmentId]/route'),
  shareholders: () => import('@/app/api/companies/[id]/shareholders/route'),
  persons: () => import('@/app/api/companies/[id]/persons/route'),
  person: () => import('@/app/api/companies/[id]/persons/[personId]/route'),
  shareholder: () => import('@/app/api/companies/[id]/shareholders/[shareholderId]/route'),
  taxRegimes: () => import('@/app/api/companies/[id]/tax-regimes/route'),
  deadlines: () => import('@/app/api/deadlines/route'),
  lateObligations: () => import('@/app/api/companies/[id]/late-obligations/route'),
  correctiveReturns: () => import('@/app/api/companies/[id]/corrective-returns/route'),
  deadlineSettings: () => import('@/app/api/companies/[id]/deadline-settings/route'),
  cashForecastSettings: () => import('@/app/api/companies/[id]/cash-forecast-settings/route'),
  cashForecast: () => import('@/app/api/cash-forecast/route'),
  cashForecastAlert: () => import('@/app/api/cash-forecast/alert/route'),
  cashForecastExport: () => import('@/app/api/cash-forecast/export/route'),
  vatReturns: () => import('@/app/api/companies/[id]/vat-returns/route'),
  vatOssReturn: () => import('@/app/api/companies/[id]/vat-returns/oss/route'),
  vatEuStatements: () => import('@/app/api/companies/[id]/vat-returns/eu-statements/route'),
  vatEuVatRefund: () => import('@/app/api/companies/[id]/vat-returns/eu-vat-refund/route'),
  vatEuGoodsRegister: () => import('@/app/api/companies/[id]/vat-returns/eu-goods-register/route'),
  vatEuGoodsMovement: () => import('@/app/api/companies/[id]/vat-returns/eu-goods-register/[movementId]/route'),
  vatStockRegularisations: () => import('@/app/api/companies/[id]/vat-returns/stock-regularisations/route'),
  vatStockRegularisation: () => import('@/app/api/companies/[id]/vat-returns/stock-regularisations/[eventId]/route'),
  vatStockRegularisationEntry: () => import('@/app/api/companies/[id]/vat-returns/stock-regularisations/[eventId]/entry/route'),
  form2494: () => import('@/app/api/companies/[id]/non-resident-withholding/route'),
  form2494Export: () => import('@/app/api/companies/[id]/non-resident-withholding/export/route'),
  vatReturnExport: () => import('@/app/api/companies/[id]/vat-returns/export/route'),
  vatOssReturnExport: () => import('@/app/api/companies/[id]/vat-returns/oss/export/route'),
  vatSettlement: () => import('@/app/api/companies/[id]/vat-returns/settlement/route'),
  vatFiling: () => import('@/app/api/companies/[id]/vat-returns/filing/route'),
  vatAdjustments: () => import('@/app/api/companies/[id]/vat-returns/adjustments/route'),
  vatInstalments: () => import('@/app/api/companies/[id]/vat-returns/instalments/route'),
  corporateTax: () => import('@/app/api/companies/[id]/corporate-tax/route'),
  corporateTaxExport: () => import('@/app/api/companies/[id]/corporate-tax/export/route'),
  corporateTaxInputs: () => import('@/app/api/companies/[id]/corporate-tax/inputs/route'),
  corporateTaxFiling: () => import('@/app/api/companies/[id]/corporate-tax/filing/route'),
  corporateTaxEntries: () => import('@/app/api/companies/[id]/corporate-tax/entries/route'),
  corporateTaxVehicles: () => import('@/app/api/companies/[id]/corporate-tax/vehicles/route'),
  corporateTaxVehicle: () => import('@/app/api/companies/[id]/corporate-tax/vehicles/[vehicleId]/route'),
  corporateTaxVehicleStatement: () => import('@/app/api/companies/[id]/corporate-tax/vehicles/statement/route'),
  corporateTaxVehicleAllocation: () => import('@/app/api/companies/[id]/corporate-tax/vehicles/allocation-statement/route'),
  corporateTaxVehicleAllocationExport: () => import('@/app/api/companies/[id]/corporate-tax/vehicles/allocation-statement/export/route'),
  remuneration: () => import('@/app/api/companies/[id]/remuneration/route'),
  remunerationExport: () => import('@/app/api/companies/[id]/remuneration/export/route'),
  remunerationScenarios: () => import('@/app/api/companies/[id]/remuneration/scenarios/route'),
  remunerationPropose: () => import('@/app/api/companies/[id]/remuneration/propose-dividends/route'),
  localTaxes: () => import('@/app/api/companies/[id]/local-taxes/route'),
  localTaxesExport: () => import('@/app/api/companies/[id]/local-taxes/export/route'),
  localTaxesCfeDeclaration: () => import('@/app/api/companies/[id]/local-taxes/cfe-declaration/route'),
  localTaxesEntries: () => import('@/app/api/companies/[id]/local-taxes/entries/route'),
  localTaxesCvaeEntries: () => import('@/app/api/companies/[id]/local-taxes/cvae-entries/route'),
  ledgerArchives: () => import('@/app/api/companies/[id]/ledger-archives/route'),
  ledgerArchive: () => import('@/app/api/companies/[id]/ledger-archives/[archiveId]/route'),
  ledgerArchiveVerify: () => import('@/app/api/companies/[id]/ledger-archives/[archiveId]/verify/route'),
  vatDeduction: () => import('@/app/api/companies/[id]/vat-deduction/route'),
  vatRegularisation: () => import('@/app/api/companies/[id]/vat-deduction/regularisation/route'),
  vatFixedAssetRegularisation: () => import('@/app/api/companies/[id]/vat-deduction/fixed-assets/route'),
  trainingReport: () => import('@/app/api/companies/[id]/training-report/route'),
  trainingOrigins: () => import('@/app/api/companies/[id]/training-report/origins/route'),
  trainingReportExport: () => import('@/app/api/companies/[id]/training-report/export/route'),
  payrollTax: () => import('@/app/api/companies/[id]/payroll-tax/route'),
  dividends: () => import('@/app/api/companies/[id]/dividends/route'),
  dividend: () => import('@/app/api/companies/[id]/dividends/[distributionId]/route'),
  dividendPayments: () => import('@/app/api/companies/[id]/dividends/payments/route'),
  dividendPayment: () => import('@/app/api/companies/[id]/dividends/payments/[paymentId]/route'),
  dividend2777Entry: () => import('@/app/api/companies/[id]/dividends/2777-entry/route'),
  dividendsExport: () => import('@/app/api/companies/[id]/dividends/export/route'),
  generalExpenses: () => import('@/app/api/companies/[id]/general-expenses/route'),
  generalExpensesExport: () => import('@/app/api/companies/[id]/general-expenses/export/route'),
  feesReturn: () => import('@/app/api/companies/[id]/fees-return/route'),
  feesReturnExport: () => import('@/app/api/companies/[id]/fees-return/export/route'),
  feesReturnBeneficiary: () => import('@/app/api/companies/[id]/fees-return/beneficiaries/[tiersId]/route'),
  loans: () => import('@/app/api/companies/[id]/loans/route'),
  loan: () => import('@/app/api/companies/[id]/loans/[loanId]/route'),
  loansExport: () => import('@/app/api/companies/[id]/loans/export/route'),
  premises: () => import('@/app/api/companies/[id]/premises/route'),
  premisesOne: () => import('@/app/api/companies/[id]/premises/[premisesId]/route'),
  premisesExport: () => import('@/app/api/companies/[id]/premises/export/route'),
  otherTaxes: () => import('@/app/api/companies/[id]/other-taxes/route'),
  otherTaxesTgap: () => import('@/app/api/companies/[id]/other-taxes/tgap/route'),
  localTaxesIfer: () => import('@/app/api/companies/[id]/local-taxes/ifer/route'),
  vigilance: () => import('@/app/api/companies/[id]/vigilance/route'),
  vigilanceSupplier: () => import('@/app/api/companies/[id]/vigilance/suppliers/[tiersId]/route'),
  vigilanceDocuments: () => import('@/app/api/companies/[id]/vigilance/documents/route'),
  vigilanceDocument: () => import('@/app/api/companies/[id]/vigilance/documents/[documentId]/route'),
  vigilanceDocumentFile: () => import('@/app/api/companies/[id]/vigilance/documents/[documentId]/file/route'),
  eInvoicing: () => import('@/app/api/companies/[id]/e-invoicing/route'),
  eReporting: () => import('@/app/api/companies/[id]/e-invoicing/e-reporting/route'),
  eReportingExport: () => import('@/app/api/companies/[id]/e-invoicing/e-reporting/export/route'),
  invoiceEInvoice: () => import('@/app/api/invoices/[id]/e-invoice/route'),
  invoiceEInvoiceStatuses: () => import('@/app/api/invoices/[id]/e-invoice/statuses/route'),
  invoiceEInvoiceStatus: () => import('@/app/api/invoices/[id]/e-invoice/statuses/[eventId]/route'),
  registers: () => import('@/app/api/companies/[id]/registers/route'),
  legalMentions: () => import('@/app/api/companies/[id]/legal-mentions/route'),
  registerMovements: () => import('@/app/api/companies/[id]/registers/movements/route'),
  registerMovement: () => import('@/app/api/companies/[id]/registers/movements/[movementId]/route'),
  registerOpen: () => import('@/app/api/companies/[id]/registers/open/route'),
  registerDecisions: () => import('@/app/api/companies/[id]/registers/decisions/route'),
  registerDecision: () => import('@/app/api/companies/[id]/registers/decisions/[decisionId]/route'),
  registerControls: () => import('@/app/api/companies/[id]/registers/beneficial-owners/controls/route'),
  registerDeclarations: () => import('@/app/api/companies/[id]/registers/beneficial-owners/declarations/route'),
  registersExport: () => import('@/app/api/companies/[id]/registers/export/route'),
  registerAgreements: () => import('@/app/api/companies/[id]/registers/agreements/route'),
  registerSmeStatements: () => import('@/app/api/companies/[id]/registers/sme-statements/route'),
  registerSmeStatement: () => import('@/app/api/companies/[id]/registers/movements/[movementId]/sme-statement/route'),
  companyChanges: () => import('@/app/api/companies/[id]/company-changes/route'),
  companyChange: () => import('@/app/api/companies/[id]/company-changes/[changeId]/route'),
  companyChangeApply: () => import('@/app/api/companies/[id]/company-changes/[changeId]/apply/route'),
  companyChangeExport: () => import('@/app/api/companies/[id]/company-changes/[changeId]/export/route'),
  capitalPayUp: () => import('@/app/api/companies/[id]/capital-payup/route'),
  latePayments: () => import('@/app/api/companies/[id]/late-payments/route'),
  statutes: () => import('@/app/api/companies/[id]/statutes/route'),
  statutesExport: () => import('@/app/api/companies/[id]/statutes/export/route'),
  latePaymentReminder: () => import('@/app/api/companies/[id]/late-payments/[invoiceId]/reminder/route'),
  capitalSubscription: () => import('@/app/api/companies/[id]/capital-payup/subscriptions/[subscriptionId]/route'),
  capitalCalls: () => import('@/app/api/companies/[id]/capital-payup/calls/route'),
  capitalCall: () => import('@/app/api/companies/[id]/capital-payup/calls/[callId]/route'),
  capitalEntries: () => import('@/app/api/companies/[id]/capital-payup/entries/route'),
  payrollTaxEntries: () => import('@/app/api/companies/[id]/payroll-tax/entries/route'),
  payrollTaxExport: () => import('@/app/api/companies/[id]/payroll-tax/export/route'),
  payrollEmployees: () => import('@/app/api/companies/[id]/payroll/employees/route'),
  payrollPeriods: () => import('@/app/api/companies/[id]/payroll/periods/route'),
  payrollMonths: () => import('@/app/api/companies/[id]/payroll/months/route'),
  payrollEntries: () => import('@/app/api/companies/[id]/payroll/entries/route'),
  payrollSettings: () => import('@/app/api/companies/[id]/payroll/settings/route'),
  payrollElements: () => import('@/app/api/companies/[id]/payroll/elements/route'),
  payrollPeriodClose: () => import('@/app/api/companies/[id]/payroll/periods/close/route'),
  payrollPayslips: () => import('@/app/api/companies/[id]/payroll/payslips/route'),
  payrollDsn: () => import('@/app/api/companies/[id]/payroll/dsn/route'),
  payrollDsnSignals: () => import('@/app/api/companies/[id]/payroll/dsn/signals/route'),
  payrollPeriodReopen: () => import('@/app/api/companies/[id]/payroll/periods/reopen/route'),
  payrollStoppages: () => import('@/app/api/companies/[id]/payroll/stoppages/route'),
  payrollEndOfContract: () => import('@/app/api/companies/[id]/payroll/end-of-contract/route'),
  payrollEquityGains: () => import('@/app/api/companies/[id]/payroll/equity-gains/route'),
  payrollAnnual: () => import('@/app/api/companies/[id]/payroll/annual/route'),
  declarationStatus: () => import('@/app/api/companies/[id]/declarations/status/route'),
  users: () => import('@/app/api/users/route'),
  reconciliation: () => import('@/app/api/banking/reconciliation/route'),
  selectAccount: () => import('@/app/api/banking/select-account/route'),
  fiscalYears: () => import('@/app/api/companies/[id]/fiscal-years/route'),
  fiscalYear: () => import('@/app/api/companies/[id]/fiscal-years/[fiscalYearId]/route'),
  close: () => import('@/app/api/companies/[id]/fiscal-years/[fiscalYearId]/close/route'),
  closeSimulation: () => import('@/app/api/companies/[id]/fiscal-years/[fiscalYearId]/close/simulate/route'),
  periodLock: () => import('@/app/api/companies/[id]/fiscal-years/[fiscalYearId]/period-lock/route'),
  yearDepreciation: () => import('@/app/api/companies/[id]/fiscal-years/[fiscalYearId]/depreciation/route'),
  resultAllocation: () => import('@/app/api/companies/[id]/fiscal-years/[fiscalYearId]/result-allocation/route'),
  approval: () => import('@/app/api/companies/[id]/fiscal-years/[fiscalYearId]/approval/route'),
  approvalDocument: () => import('@/app/api/companies/[id]/fiscal-years/[fiscalYearId]/approval/documents/[document]/route'),
  company: () => import('@/app/api/companies/[id]/route'),
  companies: () => import('@/app/api/companies/route'),
  credentials: () => import('@/app/api/integrations/[id]/credentials/route'),
  integration: () => import('@/app/api/integrations/[id]/route'),
  integrations: () => import('@/app/api/integrations/route'),
  integrationFeatures: () => import('@/app/api/integrations/[id]/features/route'),
  integrationResources: () => import('@/app/api/integrations/[id]/resources/route'),
  integrationVerify: () => import('@/app/api/integrations/verify/route'),
  members: () => import('@/app/api/companies/[id]/members/route'),
  invitations: () => import('@/app/api/companies/[id]/invitations/route'),
  invitation: () => import('@/app/api/companies/[id]/invitations/[invitationId]/route'),
  invitationResend: () => import('@/app/api/companies/[id]/invitations/[invitationId]/resend/route'),
  onboarding: () => import('@/app/api/companies/[id]/onboarding/route'),
  openingBalances: () => import('@/app/api/companies/[id]/opening-balances/route'),
  member: () => import('@/app/api/companies/[id]/members/[memberId]/route'),
  membership: () => import('@/app/api/companies/[id]/membership/route'),
  fec: () => import('@/app/api/fec/route'),
  balanceSheetPdf: () => import('@/app/api/companies/[id]/balance-sheet/export-pdf/route'),
  bankConnections: () => import('@/app/api/banking/connections/route'),
  bankAccounts: () => import('@/app/api/banking/accounts/route'),
  qontoStatus: () => import('@/app/api/qonto/status/route'),
  qontoConnect: () => import('@/app/api/qonto/connect/route'),
  qontoTestConnection: () => import('@/app/api/qonto/test-connection/route'),
  qontoVerify: () => import('@/app/api/qonto/verify/route'),
  importStatement: () => import('@/app/api/banking/import-statement/route'),
  grants: () => import('@/app/api/ai-access/grants/route'),
  fixedAssets: () => import('@/app/api/fixed-assets/route'),
  fixedAsset: () => import('@/app/api/fixed-assets/[id]/route'),
  fixedAssetStats: () => import('@/app/api/fixed-assets/stats/route'),
  depreciationStatus: () => import('@/app/api/fixed-assets/[id]/depreciation-status/route'),
  depreciationRecords: () => import('@/app/api/fixed-assets/[id]/depreciation/route'),
  depreciationRecord: () => import('@/app/api/fixed-assets/[id]/depreciation/[entryId]/route'),
  depreciationCandidates: () => import('@/app/api/fixed-assets/[id]/depreciation/[entryId]/candidates/route'),
  depreciationPost: () => import('@/app/api/fixed-assets/[id]/depreciation/[entryId]/post/route'),
  fixedAssetDisposal: () => import('@/app/api/fixed-assets/[id]/disposal/route'),
  fixedAssetVatChange: () => import('@/app/api/fixed-assets/[id]/vat-change/route'),
  trialBalance: () => import('@/app/api/reports/trial-balance/route'),
  grandLivre: () => import('@/app/api/reports/grand-livre/route'),
  journalReport: () => import('@/app/api/reports/journal/route'),
  journalExcel: () => import('@/app/api/reports/journal/export-excel/route'),
  depreciationReport: () => import('@/app/api/reports/depreciation/route'),
  balanceSheet: () => import('@/app/api/companies/[id]/balance-sheet/route'),
  balanceSheetExcel: () => import('@/app/api/companies/[id]/balance-sheet/export-excel/route'),
  balanceSheetLayout: () => import('@/app/api/companies/[id]/balance-sheet/config/route'),
  balanceSheetLayoutReset: () => import('@/app/api/companies/[id]/balance-sheet/config/default/route'),
  incomeStatement: () => import('@/app/api/companies/[id]/income-statement/route'),
  incomeStatementLine: () => import('@/app/api/companies/[id]/income-statement/config/line/route'),
  lettering: () => import('@/app/api/lettering/route'),
  letteringAccounts: () => import('@/app/api/lettering/accounts/route'),
  letteringSuggestions: () => import('@/app/api/lettering/suggestions/route'),
  letteringUnletter: () => import('@/app/api/lettering/unletter/route'),
  letteringAuto: () => import('@/app/api/lettering/auto/route'),
  agedBalance: () => import('@/app/api/reports/aged-balance/route'),
  agedBalanceExcel: () => import('@/app/api/reports/aged-balance/export-excel/route'),
  financialIndicators: () => import('@/app/api/reports/financial-indicators/route'),
  financialIndicatorsExport: () => import('@/app/api/reports/financial-indicators/export/route'),
  auxiliaryBalance: () => import('@/app/api/reports/auxiliary-balance/route'),
  auxiliaryBalanceExcel: () => import('@/app/api/reports/auxiliary-balance/export-excel/route'),
  tiersFlows: () => import('@/app/api/reports/tiers-flows/route'),
  missingReceipts: () => import('@/app/api/banking/missing-receipts/route'),
  paymentTerms: () => import('@/app/api/companies/[id]/payment-terms/route'),
  tiers: () => import('@/app/api/tiers/route'),
  tiersOne: () => import('@/app/api/tiers/[id]/route'),
  tiersAttach: () => import('@/app/api/tiers/attach-auxiliary/route'),
  invoices: () => import('@/app/api/invoices/route'),
  invoice: () => import('@/app/api/invoices/[id]/route'),
  invoiceLines: () => import('@/app/api/invoices/[id]/lines/route'),
  invoicePost: () => import('@/app/api/invoices/[id]/post/route'),
  invoicePayments: () => import('@/app/api/invoices/[id]/payments/route'),
  invoicePaymentCandidates: () => import('@/app/api/invoices/[id]/payments/candidates/route'),
  invoicePayment: () => import('@/app/api/invoices/[id]/payments/[paymentId]/route'),
  invoiceSettle: () => import('@/app/api/invoices/[id]/settle/route'),
  invoiceWriteOff: () => import('@/app/api/invoices/[id]/write-off/route'),
  invoiceAttachment: () => import('@/app/api/invoices/[id]/attachment/route'),
  invoicesImportQonto: () => import('@/app/api/invoices/import-qonto/route'),
  invoicesImportStripe: () => import('@/app/api/invoices/import-stripe/route'),
  invoicesImportEInvoice: () => import('@/app/api/invoices/import-e-invoice/route'),
  vatSettings: () => import('@/app/api/companies/[id]/vat-settings/route'),
  invoiceNumbering: () => import('@/app/api/companies/[id]/invoice-numbering/route'),
  invoiceQonto: () => import('@/app/api/invoices/[id]/qonto/route'),
  expenseReports: () => import('@/app/api/expense-reports/route'),
  expenseReport: () => import('@/app/api/expense-reports/[id]/route'),
  expenseWorkflow: () => import('@/app/api/expense-reports/[id]/workflow/route'),
  expensePost: () => import('@/app/api/expense-reports/[id]/post/route'),
  expenseReimbursement: () => import('@/app/api/expense-reports/[id]/reimbursement/route'),
  expenseReceipts: () => import('@/app/api/expense-reports/receipts/route'),
  expenseMealRule: () => import('@/app/api/expense-reports/meal-rule/route'),
  expenseClaimants: () => import('@/app/api/expense-claimants/route'),
  expenseClaimant: () => import('@/app/api/expense-claimants/[id]/route'),
  expenseClaimantOptions: () => import('@/app/api/expense-claimants/options/route'),
  expenseRules: () => import('@/app/api/expense-category-rules/route'),
  expenseRule: () => import('@/app/api/expense-category-rules/[id]/route'),
  budgets: () => import('@/app/api/budgets/route'),
  analyticAxes: () => import('@/app/api/analytics/axes/route'),
  analyticAxis: () => import('@/app/api/analytics/axes/[id]/route'),
  analyticAxisTags: () => import('@/app/api/analytics/axes/[id]/tags/route'),
  analyticTag: () => import('@/app/api/analytics/tags/[id]/route'),
  analyticAxisKeys: () => import('@/app/api/analytics/axes/[id]/keys/route'),
  analyticKey: () => import('@/app/api/analytics/keys/[id]/route'),
  analyticImport: () => import('@/app/api/analytics/import/route'),
  entryAnalytics: () => import('@/app/api/entries/[id]/analytics/route'),
  invoiceAnalytics: () => import('@/app/api/invoices/[id]/analytics/route'),
  expenseReportAnalytics: () => import('@/app/api/expense-reports/[id]/analytics/route'),
  analyticReport: () => import('@/app/api/reports/analytic/route'),
  analyticExcel: () => import('@/app/api/reports/analytic/export-excel/route'),
  analyticLines: () => import('@/app/api/analytics/lines/route'),
  analyticLinesTag: () => import('@/app/api/analytics/lines/tag/route'),
  ruleApplyAnalytics: () => import('@/app/api/transaction-rules/[id]/apply-analytics/route'),
  budget: () => import('@/app/api/budgets/[id]/route'),
  budgetLines: () => import('@/app/api/budgets/[id]/lines/route'),
  budgetReport: () => import('@/app/api/budgets/[id]/report/route'),
  budgetLine: () => import('@/app/api/budget-lines/[id]/route'),
  feeConventions: () => import('@/app/api/management-fees/conventions/route'),
  subscriptions: () => import('@/app/api/subscriptions/route'),
  simpleExpenses: () => import('@/app/api/simple/expenses/route'),
  simpleConfirm: () => import('@/app/api/simple/expenses/[id]/confirm/route'),
  simpleConfirmAll: () => import('@/app/api/simple/expenses/confirm-all/route'),
  simpleReceipt: () => import('@/app/api/simple/expenses/[id]/receipt/route'),
  receiptInbox: () => import('@/app/api/receipts/inbox/route'),
  receiptMailbox: () => import('@/app/api/receipts/mailbox/route'),
  receiptMailboxFolders: () => import('@/app/api/receipts/mailbox/folders/route'),
  receiptMailboxRead: () => import('@/app/api/receipts/mailbox/read/route'),
  receiptMailboxOAuth: () => import('@/app/api/receipts/mailbox/oauth/route'),
  receiptMailboxOAuthCallback: () => import('@/app/api/receipts/mailbox/oauth/callback/route'),
  stagedReceipts: () => import('@/app/api/receipts/staged/route'),
  stagedReceipt: () => import('@/app/api/receipts/staged/[id]/route'),
  stagedReceiptMatch: () => import('@/app/api/receipts/staged/[id]/match/route'),
  stagedReceiptAttach: () => import('@/app/api/receipts/staged/[id]/attach/route'),
  stagedReceiptExpense: () => import('@/app/api/receipts/staged/[id]/expense/route'),
  simpleEntries: () => import('@/app/api/simple/entries/route'),
  simpleSettings: () => import('@/app/api/companies/[id]/simple-mode-settings/route'),
  subscriptionDecision: () => import('@/app/api/subscriptions/decision/route'),
  subscriptionBudgetItem: () => import('@/app/api/subscriptions/budget-item/route'),
  feeConvention: () => import('@/app/api/management-fees/conventions/[id]/route'),
  feePreview: () => import('@/app/api/management-fees/conventions/[id]/preview/route'),
  feeInvoices: () => import('@/app/api/management-fees/conventions/[id]/invoices/route'),
  feeSubsidiaries: () => import('@/app/api/management-fees/subsidiaries/route'),
  groupView: () => import('@/app/api/group/view/route'),
  groupParticipations: () => import('@/app/api/group/participations/route'),
  groupExport: () => import('@/app/api/group/export/route'),
  groupSummary: () => import('@/app/api/group/summary/route'),
  groupAlerts: () => import('@/app/api/group/alerts/route'),
  groupCompanies: () => import('@/app/api/group/companies/route'),
  groupIndicators: () => import('@/app/api/group/indicators/route'),
  groupEvolution: () => import('@/app/api/group/evolution/route'),
  groupTreasury: () => import('@/app/api/group/treasury/route'),
  groupPersons: () => import('@/app/api/group/persons/route'),
  groupDeadlines: () => import('@/app/api/group/deadlines/route'),
  groupTransactions: () => import('@/app/api/group/transactions/route'),
  groupLedger: () => import('@/app/api/group/ledger/route'),
  groupStructure: () => import('@/app/api/group/structure/route'),
  groupTax: () => import('@/app/api/group/tax/route'),
  groupSimpleHome: () => import('@/app/api/group/simple-home/route'),
  provisions: () => import('@/app/api/provisions/route'),
  accountingMethods: () => import('@/app/api/accounting-methods/route'),
  accountingMethod: () => import('@/app/api/accounting-methods/[id]/route'),
  accountingChanges: () => import('@/app/api/accounting-changes/route'),
  accountingChange: () => import('@/app/api/accounting-changes/[id]/route'),
  accountingChangeEntry: () => import('@/app/api/accounting-changes/[id]/entry/route'),
  annexe: () => import('@/app/api/annexe/route'),
  annexeExport: () => import('@/app/api/annexe/export/route'),
  accountingProcedures: () => import('@/app/api/accounting-procedures/route'),
  accountingProceduresExport: () => import('@/app/api/accounting-procedures/export/route'),
  taxAudit: () => import('@/app/api/tax-audit/route'),
  taxAuditPack: () => import('@/app/api/tax-audit/pack/route'),
  taxAuditSeal: () => import('@/app/api/tax-audit/seal-invoices/route'),
  distributionInquiries: () => import('@/app/api/tax-audit/distribution-inquiries/route'),
  distributionInquiry: () => import('@/app/api/tax-audit/distribution-inquiries/[id]/route'),
  distributionInquiryAnswer: () => import('@/app/api/tax-audit/distribution-inquiries/[id]/answer/route'),
  companyChecks: () => import('@/app/api/company-checks/route'),
  fixedAssetMovements: () => import('@/app/api/reports/fixed-asset-movements/route'),
  fixedAssetMovementsExport: () => import('@/app/api/reports/fixed-asset-movements/export/route'),
  liasse: () => import('@/app/api/reports/liasse/route'),
  liasseExport: () => import('@/app/api/reports/liasse/export/route'),
  liasseAnswers: () => import('@/app/api/reports/liasse/answers/route'),
  provision: () => import('@/app/api/provisions/[id]/route'),
  provisionAssessment: () => import('@/app/api/provisions/[id]/assessment/route'),
  doubtfulReceivables: () => import('@/app/api/provisions/doubtful-receivables/route'),
  doubtfulReclassify: () => import('@/app/api/provisions/doubtful-receivables/reclassify/route'),
  investmentGrants: () => import('@/app/api/investment-grants/route'),
  investmentGrant: () => import('@/app/api/investment-grants/[id]/route'),
  yearEnd: () => import('@/app/api/year-end/route'),
  yearEndEntries: () => import('@/app/api/year-end/entries/route'),
  closingRates: () => import('@/app/api/year-end/closing-rates/route'),
  capitalComposition: () => import('@/app/api/reports/capital-composition/route'),
  // KLEDG-R3-AUTHZ-06: the company routes the matrix did not call before
  bankAccount: () => import('@/app/api/banking/accounts/[id]/route'),
  bankAccountsSync: () => import('@/app/api/banking/accounts/sync/route'),
  qontoReceiptProxy: () => import('@/app/api/banking/attachments/[attachmentId]/proxy/route'),
  qontoReceiptsSync: () => import('@/app/api/banking/attachments/sync/route'),
  bankConnection: () => import('@/app/api/banking/connections/[id]/route'),
  bankConnectionRefresh: () => import('@/app/api/banking/connections/[id]/refresh/route'),
  bankInstitutions: () => import('@/app/api/banking/institutions/route'),
  manualAccounts: () => import('@/app/api/banking/manual-accounts/route'),
  ponto: () => import('@/app/api/banking/ponto/route'),
  autoReconcile: () => import('@/app/api/banking/reconciliation/auto-reconcile/route'),
  revolut: () => import('@/app/api/banking/revolut/route'),
  revolutAuthorize: () => import('@/app/api/banking/revolut/authorize/route'),
  revolutCallback: () => import('@/app/api/banking/revolut/callback/route'),
  stripeApp: () => import('@/app/api/banking/stripe/app/route'),
  stripeAppAuthorize: () => import('@/app/api/banking/stripe/authorize/route'),
  stripeAppCallback: () => import('@/app/api/banking/stripe/callback/route'),
  balanceSheetCompare: () => import('@/app/api/companies/[id]/balance-sheet/compare/route'),
  balanceSheetHistory: () => import('@/app/api/companies/[id]/balance-sheet/config/history/route'),
  balanceSheetLine: () => import('@/app/api/companies/[id]/balance-sheet/config/line/route'),
  balanceSheetLineOne: () => import('@/app/api/companies/[id]/balance-sheet/config/line/[lineId]/route'),
  balanceSheetTemplates: () => import('@/app/api/companies/[id]/balance-sheet/config/templates/route'),
  balanceSheetTemplate: () => import('@/app/api/companies/[id]/balance-sheet/config/templates/[templateId]/route'),
  validateIncomeStatement: () => import('@/app/api/companies/[id]/balance-sheet/validate-income-statement/route'),
  incomeStatementLayout: () => import('@/app/api/companies/[id]/income-statement/config/route'),
  incomeStatementLayoutReset: () => import('@/app/api/companies/[id]/income-statement/config/default/route'),
  incomeStatementLineOne: () => import('@/app/api/companies/[id]/income-statement/config/line/[lineId]/route'),
  incomeStatementExcel: () => import('@/app/api/companies/[id]/income-statement/export-excel/route'),
  incomeStatementPdf: () => import('@/app/api/companies/[id]/income-statement/export-pdf/route'),
  integrationSync: () => import('@/app/api/integrations/[id]/sync/route'),
  integrationsSync: () => import('@/app/api/integrations/sync/route'),
  journalsDefaults: () => import('@/app/api/journals/defaults/route'),
  qontoAccounts: () => import('@/app/api/qonto/accounts/route'),
  qontoStatements: () => import('@/app/api/qonto/statements/route'),
  qontoStatement: () => import('@/app/api/qonto/statements/[id]/route'),
  qontoStatementProxy: () => import('@/app/api/qonto/statements/[id]/proxy/route'),
  qontoTransactionAttachments: () => import('@/app/api/qonto/transactions/[id]/attachments/route'),
  qontoAttachmentUpload: () => import('@/app/api/qonto/transactions/[id]/attachments/upload/route'),
  tasksRefresh: () => import('@/app/api/tasks/refresh/route'),
}

export interface Call {
  label: string
  route: keyof typeof ROUTE_MODULES
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** Built lazily: ids exist once the database is seeded. */
  path: () => string
  params?: () => Record<string, string>
  body?: () => unknown
  /** Multipart form fields (file upload routes), instead of a JSON body. */
  form?: () => Record<string, string>
}

export async function call(who: Who, c: Call): Promise<Response> {
  session.user = who === 'anonymous' ? null : { ...USERS[who] }
  const handler = routes[c.route][c.method]
  if (!handler) throw new Error(`${c.method} not exported by ${c.route}`)
  const body = c.body?.()
  const fields = c.form?.()
  const form = new FormData()
  for (const [name, value] of Object.entries(fields ?? {})) form.set(name, value)
  const request = new NextRequest(`http://localhost${c.path()}`, {
    method: c.method,
    ...(fields ? { body: form } : body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
  })
  return handler(request, { params: Promise.resolve(c.params?.() ?? {}) })
}

export const A = () => ids.aCompany
/** The 18 fields of a FEC header (LPF art. A47 A-1): a file without lines covers no fiscal year. */
export const FEC_HEADER = [
  'JournalCode', 'JournalLib', 'EcritureNum', 'EcritureDate', 'CompteNum', 'CompteLib', 'CompAuxNum', 'CompAuxLib', 'PieceRef',
  'PieceDate', 'EcritureLib', 'Debit', 'Credit', 'EcritureLet', 'DateLet', 'ValidDate', 'Montantdevise', 'Idevise',
].join('\t')
export const p = (o: Record<string, () => string>) => () => Object.fromEntries(Object.entries(o).map(([k, f]) => [k, f()]))

/** Write operations on company A (viewer: 403, non-member: 404, anonymous: 401). */
export const WRITES: Call[] = [
  { label: 'create entry', route: 'entries', method: 'POST', path: () => '/api/entries', body: () => ({ companyId: A(), journalId: ids.aJournal, date: '2026-03-10', description: 'x', lines: [] }) },
  { label: 'update entry', route: 'entry', method: 'PATCH', path: () => `/api/entries/${ids.aEntry}`, params: p({ id: () => ids.aEntry }), body: () => ({ description: 'changed' }) },
  { label: 'delete entry', route: 'entry', method: 'DELETE', path: () => `/api/entries/${ids.aEntry}`, params: p({ id: () => ids.aEntry }) },
  { label: 'duplicate entry', route: 'entryDuplicate', method: 'POST', path: () => `/api/entries/${ids.aEntry}/duplicate`, params: p({ id: () => ids.aEntry }), body: () => ({}) },
  { label: 'reverse entry', route: 'entryReverse', method: 'POST', path: () => `/api/entries/${ids.aValidated}/reverse`, params: p({ id: () => ids.aValidated }), body: () => ({}) },
  { label: 'validate entries', route: 'bulkValidate', method: 'POST', path: () => '/api/entries/bulk-validate', body: () => ({ companyId: A(), entryIds: [ids.aEntry] }) },
  { label: 'delete entries', route: 'bulkDelete', method: 'POST', path: () => '/api/entries/bulk-delete', body: () => ({ companyId: A(), entryIds: [ids.aEntry] }) },
  { label: 'create account', route: 'accounts', method: 'POST', path: () => '/api/accounts', body: () => ({ companyId: A(), code: '401000', label: 'Fournisseurs', fiscalYearId: ids.aFy }) },
  { label: 'update account', route: 'account', method: 'PATCH', path: () => `/api/accounts/${ids.aAccount}`, params: p({ id: () => ids.aAccount }), body: () => ({ label: 'Banque 2' }) },
  { label: 'delete account', route: 'account', method: 'DELETE', path: () => `/api/accounts/${ids.aSpare}`, params: p({ id: () => ids.aSpare }) },
  { label: 'complete chart with PCG', route: 'pcgCompliance', method: 'POST', path: () => '/api/accounts/check-pcg-compliance', body: () => ({ companyId: A(), fiscalYearId: ids.aFy }) },
  { label: 'delete non PCG accounts', route: 'deleteNonPcg', method: 'POST', path: () => '/api/accounts/delete-non-pcg', body: () => ({ companyId: A(), fiscalYearId: ids.aFy }) },
  { label: 'seed PCG chart', route: 'seedPcg', method: 'POST', path: () => '/api/accounts/seed-pcg', form: () => ({ companyId: A(), fiscalYearId: ids.aFy }) },
  { label: 'create journal', route: 'journals', method: 'POST', path: () => '/api/journals', body: () => ({ companyId: A(), code: 'OD2', label: 'Divers' }) },
  { label: 'update journal', route: 'journal', method: 'PATCH', path: () => `/api/journals/${ids.aJournal}`, params: p({ id: () => ids.aJournal }), body: () => ({ label: 'Banque 2' }) },
  { label: 'delete journal', route: 'journal', method: 'DELETE', path: () => `/api/journals/${ids.aJournal}`, params: p({ id: () => ids.aJournal }) },
  { label: 'create rule', route: 'rules', method: 'POST', path: () => '/api/transaction-rules', body: () => ({ companyId: A(), name: 'Nouvelle règle', conditions: [], entryLines: [] }) },
  { label: 'delete rule', route: 'rule', method: 'DELETE', path: () => `/api/transaction-rules/${ids.aRule}`, params: p({ id: () => ids.aRule }) },
  { label: 'reconcile transaction', route: 'reconcile', method: 'POST', path: () => `/api/transactions/${ids.aTransaction}/reconcile`, params: p({ id: () => ids.aTransaction }), body: () => ({ entryId: ids.aEntry }) },
  { label: 'apply rule', route: 'applyRule', method: 'POST', path: () => `/api/transactions/${ids.aTransaction}/apply-rule`, params: p({ id: () => ids.aTransaction }), body: () => ({ ruleId: ids.aRule }) },
  { label: 'bulk reconcile', route: 'bulkReconcile', method: 'POST', path: () => '/api/transactions/bulk-reconcile', body: () => ({ companyId: A(), transactionIds: [ids.aTransaction] }) },
  { label: 'bulk unreconcile', route: 'bulkUnreconcile', method: 'POST', path: () => '/api/transactions/bulk-unreconcile', body: () => ({ companyId: A(), transactionIds: [ids.aTransaction] }) },
  { label: 'bulk delete transactions', route: 'bulkDeleteTransactions', method: 'POST', path: () => '/api/transactions/bulk-delete', body: () => ({ companyId: A(), transactionIds: [ids.aTransaction] }) },
  { label: 'update rule', route: 'rule', method: 'PUT', path: () => `/api/transaction-rules/${ids.aRule}`, params: p({ id: () => ids.aRule }), body: () => ({ name: 'Règle 2' }) },
  { label: 'duplicate rule', route: 'ruleDuplicate', method: 'POST', path: () => `/api/transaction-rules/${ids.aRule}/duplicate`, params: p({ id: () => ids.aRule }) },
  { label: 'run rules', route: 'rulesExecute', method: 'POST', path: () => '/api/transaction-rules/execute', body: () => ({ companyId: A(), autoApply: false }) },
  // The source is the company itself: refused with a 400 once the role allows it (a source of another company is checked by rules-library.db.test.ts)
  { label: 'copy rules from another company', route: 'rulesCopy', method: 'POST', path: () => '/api/transaction-rules/copy', body: () => ({ companyId: A(), sourceCompanyId: A(), ruleIds: [ids.aRule] }) },
  { label: 'create accounts of a rule template', route: 'ruleTemplateAccounts', method: 'POST', path: () => '/api/rule-templates/ovhcloud/accounts', params: () => ({ id: 'ovhcloud' }), body: () => ({ companyId: A() }) },
  { label: 'create establishment', route: 'establishments', method: 'POST', path: () => `/api/companies/${A()}/establishments`, params: p({ id: A }), body: () => ({ siret: '99999999900011' }) },
  { label: 'update establishment', route: 'establishment', method: 'PATCH', path: () => `/api/companies/${A()}/establishments/${ids.aEstablishment}`, params: p({ id: A, establishmentId: () => ids.aEstablishment }), body: () => ({ name: 'Agence' }) },
  { label: 'delete establishment', route: 'establishment', method: 'DELETE', path: () => `/api/companies/${A()}/establishments/${ids.aEstablishment}`, params: p({ id: A, establishmentId: () => ids.aEstablishment }) },
  { label: 'create address', route: 'addresses', method: 'POST', path: () => '/api/addresses', body: () => ({ companyId: A(), street: '2 rue Neuve', postalCode: '69001', city: 'Lyon' }) },
  { label: 'preview FEC fiscal years', route: 'importPreview', method: 'POST', path: () => '/api/import/preview-fiscal-years', body: () => ({ companyId: A(), content: `${FEC_HEADER}\n` }) },
  { label: 'import file', route: 'importFile', method: 'POST', path: () => '/api/import', form: () => ({ companyId: A(), type: 'csv' }) },
  { label: 'rectify person', route: 'person', method: 'PATCH', path: () => `/api/companies/${A()}/persons/${ids.aPerson}`, params: p({ id: A, personId: () => ids.aPerson }), body: () => ({ notes: 'x' }) },
  { label: 'erase person', route: 'person', method: 'DELETE', path: () => `/api/companies/${A()}/persons/${ids.aPerson}`, params: p({ id: A, personId: () => ids.aPerson }) },
  { label: 'create person', route: 'persons', method: 'POST', path: () => `/api/companies/${A()}/persons`, params: p({ id: A }), body: () => ({ firstName: 'Jeanne', name: 'Martin' }) },
  { label: 'create shareholder', route: 'shareholders', method: 'POST', path: () => `/api/companies/${A()}/shareholders`, params: p({ id: A }), body: () => ({ type: 'LEGAL', name: 'Holding', sharePercentage: 5 }) },
  { label: 'update shareholder', route: 'shareholder', method: 'PATCH', path: () => `/api/companies/${A()}/shareholders/${ids.aShareholder}`, params: p({ id: A, shareholderId: () => ids.aShareholder }), body: () => ({ notes: 'x' }) },
  { label: 'delete shareholder', route: 'shareholder', method: 'DELETE', path: () => `/api/companies/${A()}/shareholders/${ids.aShareholder}`, params: p({ id: A, shareholderId: () => ids.aShareholder }) },
  { label: 'add tax regime', route: 'taxRegimes', method: 'POST', path: () => `/api/companies/${A()}/tax-regimes`, params: p({ id: A }), body: () => ({ regimeType: 'vat', regime: 'simplified', startDate: '2026-07-01' }) },
  { label: 'update tax regime', route: 'taxRegimes', method: 'PATCH', path: () => `/api/companies/${A()}/tax-regimes`, params: p({ id: A }), body: () => ({ id: ids.aTaxRegime, notes: 'x' }) },
  { label: 'delete tax regime', route: 'taxRegimes', method: 'DELETE', path: () => `/api/companies/${A()}/tax-regimes?id=${ids.aTaxRegime}`, params: p({ id: A }) },
  { label: 'update deadline settings', route: 'deadlineSettings', method: 'PUT', path: () => `/api/companies/${A()}/deadline-settings`, params: p({ id: A }), body: () => ({ vatFilingDay: 21, vatCa3Frequency: 'auto', vatSimplifiedAcomptes: true, isAcomptes: false, cfeAcompte: false, das2: false, cvae: false, accountsFiledOnline: true }) },
  { label: 'change member role', route: 'member', method: 'PATCH', path: () => `/api/companies/${A()}/members/m-u-viewer`, params: p({ id: A, memberId: () => 'm-u-viewer' }), body: () => ({ role: 'accountant' }) },
  { label: 'reconciliation', route: 'reconciliation', method: 'POST', path: () => '/api/banking/reconciliation', body: () => ({ transactionId: ids.aTransaction, entryId: ids.aEntry }) },
  { label: 'select bank account', route: 'selectAccount', method: 'POST', path: () => '/api/banking/select-account', body: () => ({ companyId: A(), accountId: ids.aBankAccount }) },
  { label: 'undo reconciliation', route: 'reconciliation', method: 'DELETE', path: () => `/api/banking/reconciliation?transactionId=${ids.aTransaction}` },
  { label: 'import bank statement', route: 'importStatement', method: 'POST', path: () => '/api/banking/import-statement', form: () => ({ companyId: A(), bankAccountId: ids.aBankAccount, mode: 'preview' }) },
  { label: 'connect Qonto', route: 'qontoConnect', method: 'POST', path: () => '/api/qonto/connect', body: () => ({ companyId: A(), login: 'acme', secretKey: 'typed-secret' }) },
  { label: 'test Qonto connection', route: 'qontoTestConnection', method: 'POST', path: () => '/api/qonto/test-connection', body: () => ({ companyId: A() }) },
  { label: 'verify Qonto credentials', route: 'qontoVerify', method: 'POST', path: () => '/api/qonto/verify', body: () => ({ companyId: A(), login: 'acme', secretKey: 'typed-secret' }) },
  { label: 'create fiscal year', route: 'fiscalYears', method: 'POST', path: () => `/api/companies/${A()}/fiscal-years`, params: p({ id: A }), body: () => ({ year: 2027 }) },
  { label: 'update fiscal year dates', route: 'fiscalYear', method: 'PATCH', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}`, params: p({ id: A, fiscalYearId: () => ids.aFy }), body: () => ({ startDate: '2026-01-01', endDate: '2026-12-30' }) },
  { label: 'delete fiscal year', route: 'fiscalYear', method: 'DELETE', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}`, params: p({ id: A, fiscalYearId: () => ids.aFy }) },
  { label: 'simulate closing', route: 'closeSimulation', method: 'GET', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/close/simulate`, params: p({ id: A, fiscalYearId: () => ids.aFy }) },
  { label: 'generate depreciation entries', route: 'yearDepreciation', method: 'POST', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/depreciation`, params: p({ id: A, fiscalYearId: () => ids.aFy }) },
  { label: 'save accounts approval', route: 'approval', method: 'PUT', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/approval`, params: p({ id: A, fiscalYearId: () => ids.aFy }), body: () => ({ rcsCity: 'Lyon' }) },
  { label: 'export VAT return', route: 'vatReturnExport', method: 'GET', path: () => `/api/companies/${A()}/vat-returns/export?period=2026-03&format=csv`, params: p({ id: A }) },
  { label: 'export OSS return', route: 'vatOssReturnExport', method: 'GET', path: () => `/api/companies/${A()}/vat-returns/oss/export?quarter=2026-T1`, params: p({ id: A }) },
  { label: 'prepare VAT settlement', route: 'vatSettlement', method: 'POST', path: () => `/api/companies/${A()}/vat-returns/settlement`, params: p({ id: A }), body: () => ({ period: '2026-03' }) },
  { label: 'record VAT filing', route: 'vatFiling', method: 'PUT', path: () => `/api/companies/${A()}/vat-returns/filing`, params: p({ id: A }), body: () => ({ period: '2026-03', filedOn: '2026-04-20', amountDueCents: 100, creditCents: 0 }) },
  { label: 'record a movement of the EU goods register', route: 'vatEuGoodsRegister', method: 'POST', path: () => `/api/companies/${A()}/vat-returns/eu-goods-register`, params: p({ id: A }), body: () => ({ situation: 'processing', memberState: 'IT', movedOn: '2026-04-01', description: 'Tissus' }) },
  { label: 'delete a movement of the EU goods register', route: 'vatEuGoodsMovement', method: 'DELETE', path: () => `/api/companies/${A()}/vat-returns/eu-goods-register/${ids.aEuMovement}`, params: p({ id: A, movementId: () => ids.aEuMovement }) },
  { label: 'record a stock regularisation', route: 'vatStockRegularisations', method: 'POST', path: () => `/api/companies/${A()}/vat-returns/stock-regularisations`, params: p({ id: A }), body: () => ({ eventOn: '2026-04-02', kind: 'disappearance', cause: 'breakage', vatCents: 10_000, description: 'Casse' }) },
  { label: 'prepare the entry of a stock regularisation', route: 'vatStockRegularisationEntry', method: 'POST', path: () => `/api/companies/${A()}/vat-returns/stock-regularisations/${ids.aStockEvent}/entry`, params: p({ id: A, eventId: () => ids.aStockEvent }) },
  { label: 'delete a stock regularisation', route: 'vatStockRegularisation', method: 'DELETE', path: () => `/api/companies/${A()}/vat-returns/stock-regularisations/${ids.aStockEvent}`, params: p({ id: A, eventId: () => ids.aStockEvent }) },
  { label: 'save VAT return adjustments', route: 'vatAdjustments', method: 'PUT', path: () => `/api/companies/${A()}/vat-returns/adjustments`, params: p({ id: A }), body: () => ({ period: '2026-03', assimilatedTaxesCents: 100 }) },
  { label: 'save VAT instalments', route: 'vatInstalments', method: 'PUT', path: () => `/api/companies/${A()}/vat-returns/instalments`, params: p({ id: A }), body: () => ({ year: 2026, previousVatCents: 400_000 }) },
  { label: 'delete VAT filing', route: 'vatFiling', method: 'DELETE', path: () => `/api/companies/${A()}/vat-returns/filing?period=2026-03`, params: p({ id: A }) },
  { label: 'export vehicle allocation statement', route: 'corporateTaxVehicleAllocationExport', method: 'GET', path: () => `/api/companies/${A()}/corporate-tax/vehicles/allocation-statement/export?fiscalYearId=${ids.aFy}&format=csv`, params: p({ id: A }) },
  { label: 'export vehicle statement', route: 'corporateTaxVehicleStatement', method: 'GET', path: () => `/api/companies/${A()}/corporate-tax/vehicles/statement?year=2026&format=csv`, params: p({ id: A }) },
  { label: 'payroll tax export', route: 'payrollTaxExport', method: 'GET', path: () => `/api/companies/${A()}/payroll-tax/export?year=2026&format=csv`, params: p({ id: A }) },
  { label: 'export corporate tax', route: 'corporateTaxExport', method: 'GET', path: () => `/api/companies/${A()}/corporate-tax/export?fiscalYearId=${ids.aFy}&format=csv`, params: p({ id: A }) },
  { label: 'save corporate tax inputs', route: 'corporateTaxInputs', method: 'PUT', path: () => `/api/companies/${A()}/corporate-tax/inputs`, params: p({ id: A }), body: () => ({ fiscalYearId: ids.aFy, capitalPaidUp: true }) },
  { label: 'record corporate tax filing', route: 'corporateTaxFiling', method: 'PUT', path: () => `/api/companies/${A()}/corporate-tax/filing`, params: p({ id: A }), body: () => ({ fiscalYearId: ids.aFy, filedOn: '2027-01-15', resultBeforeDeficitsCents: 0, deficitsImputedCents: 0, corporateTaxCents: 0, reducedRate: false }) },
  { label: 'delete corporate tax filing', route: 'corporateTaxFiling', method: 'DELETE', path: () => `/api/companies/${A()}/corporate-tax/filing?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'add company vehicle', route: 'corporateTaxVehicles', method: 'POST', path: () => `/api/companies/${A()}/corporate-tax/vehicles`, params: p({ id: A }), body: () => ({ registration: 'AB-123-CD', firstRegistrationDate: '2024-03-01', co2Scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1', usedFrom: '2024-03-01', holding: 'leased' }) },
  { label: 'replace company vehicle', route: 'corporateTaxVehicle', method: 'PUT', path: () => `/api/companies/${A()}/corporate-tax/vehicles/${ids.aVehicle}`, params: p({ id: A, vehicleId: () => ids.aVehicle }), body: () => ({ registration: 'AB-123-CD', firstRegistrationDate: '2024-03-01', co2Scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1', usedFrom: '2024-03-01', holding: 'leased' }) },
  { label: 'delete company vehicle', route: 'corporateTaxVehicle', method: 'DELETE', path: () => `/api/companies/${A()}/corporate-tax/vehicles/${ids.aVehicleToDelete}`, params: p({ id: A, vehicleId: () => ids.aVehicleToDelete }) },
  { label: 'prepare corporate tax entry', route: 'corporateTaxEntries', method: 'POST', path: () => `/api/companies/${A()}/corporate-tax/entries`, params: p({ id: A }), body: () => ({ kind: 'charge', fiscalYearId: ids.aFy }) },
  { label: 'export remuneration simulation', route: 'remunerationExport', method: 'GET', path: () => `/api/companies/${A()}/remuneration/export?fiscalYearId=${ids.aFy}&format=csv`, params: p({ id: A }) },
  { label: 'save remuneration scenario', route: 'remunerationScenarios', method: 'PUT', path: () => `/api/companies/${A()}/remuneration/scenarios`, params: p({ id: A }), body: () => ({ fiscalYearId: ids.aFy, name: 'Mixte', pick: 'mix', inputs: { resultBeforePayCents: 5_000_000, status: 'assimile', reducedRate: true, reducedRateCeilingCents: 4_250_000, legalReserveRequired: true, capitalCents: 100_000, legalReserveCents: 0, priorLossesCents: 0, shareBp: 10_000, premiumsCents: 0, currentAccountCents: 0, householdParts: 1, otherIncomeCents: 0, dividendTaxation: 'best', distributionBp: 10_000, mixBp: 5_000 } }) },
  { label: 'delete remuneration scenario', route: 'remunerationScenarios', method: 'DELETE', path: () => `/api/companies/${A()}/remuneration/scenarios?scenarioId=rem-scenario-a`, params: p({ id: A }) },
  { label: 'propose scenario dividends', route: 'remunerationPropose', method: 'POST', path: () => `/api/companies/${A()}/remuneration/propose-dividends`, params: p({ id: A }), body: () => ({ scenarioId: 'rem-scenario-a' }) },
  { label: 'export local taxes', route: 'localTaxesExport', method: 'GET', path: () => `/api/companies/${A()}/local-taxes/export?year=2026&format=csv`, params: p({ id: A }) },
  { label: 'export CFE declaration worksheet', route: 'localTaxesCfeDeclaration', method: 'GET', path: () => `/api/companies/${A()}/local-taxes/cfe-declaration?year=2026&form=C`, params: p({ id: A }) },
  { label: 'save local taxes', route: 'localTaxes', method: 'PUT', path: () => `/api/companies/${A()}/local-taxes`, params: p({ id: A }), body: () => ({ year: 2026, cfe: { totalCents: 100_000 } }) },
  { label: 'save VAT deduction settings', route: 'vatDeduction', method: 'PUT', path: () => `/api/companies/${A()}/vat-deduction`, params: p({ id: A }), body: () => ({ year: 2026, assujettissementPercent: 100 }) },
  { label: 'prepare VAT coefficient regularisation', route: 'vatRegularisation', method: 'POST', path: () => `/api/companies/${A()}/vat-deduction/regularisation`, params: p({ id: A }), body: () => ({ year: 2025 }) },
  { label: 'prepare fixed asset VAT regularisations', route: 'vatFixedAssetRegularisation', method: 'POST', path: () => `/api/companies/${A()}/vat-deduction/fixed-assets`, params: p({ id: A }), body: () => ({ year: 2025 }) },
  { label: 'save training report', route: 'trainingReport', method: 'PUT', path: () => `/api/companies/${A()}/training-report`, params: p({ id: A }), body: () => ({ fiscalYearId: ids.aFy, data: {} }) },
  { label: 'save training origins', route: 'trainingOrigins', method: 'PUT', path: () => `/api/companies/${A()}/training-report/origins`, params: p({ id: A }), body: () => ({ accounts: [{ accountCode: '706', trainingOrigin: 'c1' }] }) },
  { label: 'export training report', route: 'trainingReportExport', method: 'GET', path: () => `/api/companies/${A()}/training-report/export?fiscalYearId=${ids.aFy}&format=csv`, params: p({ id: A }) },
  { label: 'save payroll tax', route: 'payrollTax', method: 'PUT', path: () => `/api/companies/${A()}/payroll-tax`, params: p({ id: A }), body: () => ({ year: 2026, data: { employees: [] } }) },
  { label: 'record dividend distribution', route: 'dividends', method: 'POST', path: () => `/api/companies/${A()}/dividends`, params: p({ id: A }), body: () => ({ fiscalYearId: ids.aFy, decidedOn: '2027-04-01', beneficiaries: [{ id: 'b1', name: 'Alice Martin', kind: 'natural', resident: true, grossCents: 1_000_000 }] }) },
  { label: 'replace dividend distribution', route: 'dividend', method: 'PUT', path: () => `/api/companies/${A()}/dividends/div-a`, params: p({ id: A, distributionId: () => 'div-a' }), body: () => ({ fiscalYearId: ids.aFy, decidedOn: '2027-04-01', beneficiaries: [{ id: 'b1', name: 'Alice Martin', kind: 'natural', resident: true, grossCents: 1_000_000 }] }) },
  { label: 'delete dividend distribution', route: 'dividend', method: 'DELETE', path: () => `/api/companies/${A()}/dividends/div-a-del`, params: p({ id: A, distributionId: () => 'div-a-del' }) },
  { label: 'record dividend payment', route: 'dividendPayments', method: 'POST', path: () => `/api/companies/${A()}/dividends/payments`, params: p({ id: A }), body: () => ({ distributionId: 'div-a', beneficiaryId: 'b1', paidOn: '2026-06-15', grossCents: 100_000 }) },
  { label: 'delete dividend payment', route: 'dividendPayment', method: 'DELETE', path: () => `/api/companies/${A()}/dividends/payments/divpay-a`, params: p({ id: A, paymentId: () => 'divpay-a' }) },
  { label: 'prepare 2777 entry', route: 'dividend2777Entry', method: 'POST', path: () => `/api/companies/${A()}/dividends/2777-entry`, params: p({ id: A }), body: () => ({ month: '2026-06' }) },
  { label: 'save e-invoicing settings', route: 'eInvoicing', method: 'PUT', path: () => `/api/companies/${A()}/e-invoicing`, params: p({ id: A }), body: () => ({ headcount: 2, category: null, singleTaxableMember: false, platformName: null }) },
  { label: 'record e-invoice status', route: 'invoiceEInvoiceStatuses', method: 'POST', path: () => `/api/invoices/${ids.aPostedInvoice}/e-invoice/statuses`, params: p({ id: () => ids.aPostedInvoice }), body: () => ({ status: 'approuvee', occurredOn: '2026-03-10' }) },
  { label: 'delete e-invoice status', route: 'invoiceEInvoiceStatus', method: 'DELETE', path: () => `/api/invoices/${ids.aPostedInvoice}/e-invoice/statuses/einv-status-a`, params: p({ id: () => ids.aPostedInvoice, eventId: () => 'einv-status-a' }) },
  { label: 'export e-invoice', route: 'invoiceEInvoice', method: 'GET', path: () => `/api/invoices/${ids.aPostedInvoice}/e-invoice?format=cii`, params: p({ id: () => ids.aPostedInvoice }) },
  { label: 'export e-reporting', route: 'eReportingExport', method: 'GET', path: () => `/api/companies/${A()}/e-invoicing/e-reporting/export?from=2026-09-01&to=2026-09-30&format=csv`, params: p({ id: A }) },
  { label: 'record share movement', route: 'registerMovements', method: 'POST', path: () => `/api/companies/${A()}/registers/movements`, params: p({ id: A }), body: () => ({ kind: 'subscription', date: '2026-02-01', toShareholderId: ids.aShareholder, shares: 10 }) },
  { label: 'cancel last share movement', route: 'registerMovement', method: 'DELETE', path: () => `/api/companies/${A()}/registers/movements/mov-a`, params: p({ id: A, movementId: () => 'mov-a' }) },
  { label: 'correct the registration facts of a share transfer', route: 'registerMovement', method: 'PATCH', path: () => `/api/companies/${A()}/registers/movements/mov-a`, params: p({ id: A, movementId: () => 'mov-a' }), body: () => ({ registration: null }) },
  { label: 'open share register', route: 'registerOpen', method: 'POST', path: () => `/api/companies/${A()}/registers/open`, params: p({ id: A }), body: () => ({ date: '2026-01-01' }) },
  { label: 'record company decision', route: 'registerDecisions', method: 'POST', path: () => `/api/companies/${A()}/registers/decisions`, params: p({ id: A }), body: () => ({ kind: 'other', decidedOn: '2026-02-01', title: 'Décision', text: 'Texte de la décision.' }) },
  { label: 'cancel last company decision', route: 'registerDecision', method: 'DELETE', path: () => `/api/companies/${A()}/registers/decisions/dec-a`, params: p({ id: A, decisionId: () => 'dec-a' }) },
  { label: 'save beneficial owner controls', route: 'registerControls', method: 'PUT', path: () => `/api/companies/${A()}/registers/beneficial-owners/controls`, params: p({ id: A }), body: () => ({ controls: [] }) },
  { label: 'record beneficial owner declaration', route: 'registerDeclarations', method: 'PUT', path: () => `/api/companies/${A()}/registers/beneficial-owners/declarations`, params: p({ id: A }), body: () => ({ effectiveOn: '2026-01-02', declaredOn: null }) },
  { label: 'record company change', route: 'companyChanges', method: 'POST', path: () => `/api/companies/${A()}/company-changes`, params: p({ id: A }), body: () => ({ kind: 'statutes', decidedOn: '2026-02-01', articles: 'Article 12', description: 'Durée des fonctions du président.' }) },
  { label: 'record company change formalities', route: 'companyChange', method: 'PATCH', path: () => `/api/companies/${A()}/company-changes/chg-a`, params: p({ id: A, changeId: () => 'chg-a' }), body: () => ({ noticePublishedOn: '2026-01-10', noticeMedium: 'Journal' }) },
  { label: 'cancel company change', route: 'companyChange', method: 'DELETE', path: () => `/api/companies/${A()}/company-changes/chg-a`, params: p({ id: A, changeId: () => 'chg-a' }) },
  { label: 'apply company change', route: 'companyChangeApply', method: 'POST', path: () => `/api/companies/${A()}/company-changes/chg-a/apply`, params: p({ id: A, changeId: () => 'chg-a' }) },
  { label: 'export company change', route: 'companyChangeExport', method: 'GET', path: () => `/api/companies/${A()}/company-changes/chg-a/export`, params: p({ id: A, changeId: () => 'chg-a' }) },
  { label: 'record unpaid capital', route: 'capitalPayUp', method: 'POST', path: () => `/api/companies/${A()}/capital-payup`, params: p({ id: A }), body: () => ({ startsOn: '2026-01-02', nominalCents: 100_000, paidAtSubscriptionCents: 50_000 }) },
  { label: 'delete unpaid capital', route: 'capitalSubscription', method: 'DELETE', path: () => `/api/companies/${A()}/capital-payup/subscriptions/sub-a`, params: p({ id: A, subscriptionId: () => 'sub-a' }) },
  { label: 'record capital call', route: 'capitalCalls', method: 'POST', path: () => `/api/companies/${A()}/capital-payup/calls`, params: p({ id: A }), body: () => ({ subscriptionId: 'sub-a', decidedOn: '2026-02-01', amountCents: 10_000, payBy: '2026-03-01', presidentName: 'Jean Martin' }) },
  { label: 'record capital call payment', route: 'capitalCall', method: 'PATCH', path: () => `/api/companies/${A()}/capital-payup/calls/call-a`, params: p({ id: A, callId: () => 'call-a' }), body: () => ({ paidOn: '2026-02-01' }) },
  { label: 'cancel capital call', route: 'capitalCall', method: 'DELETE', path: () => `/api/companies/${A()}/capital-payup/calls/call-a`, params: p({ id: A, callId: () => 'call-a' }) },
  { label: 'prepare capital entry', route: 'capitalEntries', method: 'POST', path: () => `/api/companies/${A()}/capital-payup/entries`, params: p({ id: A }), body: () => ({ kind: 'call', callId: 'call-a' }) },
  { label: 'save statutes', route: 'statutes', method: 'PUT', path: () => `/api/companies/${A()}/statutes`, params: p({ id: A }), body: () => ({ asOf: '2026-01-01', articles: [{ number: '1', title: 'Forme', text: 'Société par actions simplifiée.', clause: 'form' }] }) },
  { label: 'export statutes', route: 'statutesExport', method: 'GET', path: () => `/api/companies/${A()}/statutes/export`, params: p({ id: A }) },
  { label: 'export late payment reminder', route: 'latePaymentReminder', method: 'GET', path: () => `/api/companies/${A()}/late-payments/${ids.aUnpaidInvoice}/reminder`, params: p({ id: A, invoiceId: () => ids.aUnpaidInvoice }) },
  { label: 'export registers', route: 'registersExport', method: 'GET', path: () => `/api/companies/${A()}/registers/export?document=movements`, params: p({ id: A }) },
  { label: 'export état individuel IR-PME', route: 'registerSmeStatement', method: 'GET', path: () => `/api/companies/${A()}/registers/movements/mov-sme-a/sme-statement?yes=A1b,C7&no=A1a,A1c,C1,C2,C3,C4,C5,C6,C8,C9,C10`, params: p({ id: A, movementId: () => 'mov-sme-a' }) },
  { label: 'export dividends IFU', route: 'dividendsExport', method: 'GET', path: () => `/api/companies/${A()}/dividends/export?document=ifu&year=2026`, params: p({ id: A }) },
  { label: 'general expenses statement', route: 'generalExpenses', method: 'GET', path: () => `/api/companies/${A()}/general-expenses?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'save general expenses inputs', route: 'generalExpenses', method: 'PUT', path: () => `/api/companies/${A()}/general-expenses`, params: p({ id: A }), body: () => ({ fiscalYearId: ids.aFy, giftsCents: 100_000 }) },
  { label: 'export general expenses statement', route: 'generalExpensesExport', method: 'GET', path: () => `/api/companies/${A()}/general-expenses/export?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'export fees return', route: 'feesReturnExport', method: 'GET', path: () => `/api/companies/${A()}/fees-return/export?year=2026&format=csv`, params: p({ id: A }) },
  { label: 'record a loan', route: 'loans', method: 'POST', path: () => `/api/companies/${A()}/loans`, params: p({ id: A }), body: () => ({ kind: 'associate-current-account', lenderName: 'Alice Martin', concludedOn: '2026-03-01', principalCents: 1_000_000, repayment: 'on-demand' }) },
  { label: 'replace a loan', route: 'loan', method: 'PUT', path: () => `/api/companies/${A()}/loans/loan-a`, params: p({ id: A, loanId: () => 'loan-a' }), body: () => ({ kind: 'associate-current-account', lenderName: 'Alice Martin', concludedOn: '2026-03-01', principalCents: 1_000_000, repayment: 'on-demand' }) },
  { label: 'delete a loan', route: 'loan', method: 'DELETE', path: () => `/api/companies/${A()}/loans/loan-a-del`, params: p({ id: A, loanId: () => 'loan-a-del' }) },
  { label: 'export loans return', route: 'loansExport', method: 'GET', path: () => `/api/companies/${A()}/loans/export?year=2026`, params: p({ id: A }) },
  { label: 'record premises', route: 'premises', method: 'POST', path: () => `/api/companies/${A()}/premises`, params: p({ id: A }), body: () => ({ label: 'Bureau', street: '1 rue de la Paix', postalCode: '75002', city: 'Paris', occupancy: 'lease', startOn: '2025-01-01' }) },
  { label: 'replace premises', route: 'premisesOne', method: 'PUT', path: () => `/api/companies/${A()}/premises/premises-a`, params: p({ id: A, premisesId: () => 'premises-a' }), body: () => ({ label: 'Bureau', street: '1 rue de la Paix', postalCode: '75002', city: 'Paris', occupancy: 'lease', startOn: '2025-01-01' }) },
  { label: 'delete premises', route: 'premisesOne', method: 'DELETE', path: () => `/api/companies/${A()}/premises/premises-a-del`, params: p({ id: A, premisesId: () => 'premises-a-del' }) },
  { label: 'save other tax facts', route: 'otherTaxes', method: 'PUT', path: () => `/api/companies/${A()}/other-taxes?year=2026`, params: p({ id: A }), body: () => ({ crypto: [] }) },
  { label: 'save TGAP facts', route: 'otherTaxesTgap', method: 'PUT', path: () => `/api/companies/${A()}/other-taxes/tgap`, params: p({ id: A }), body: () => ({ year: 2026, components: [], lines: [], waste: [] }) },
  { label: 'save IFER installations', route: 'localTaxesIfer', method: 'PUT', path: () => `/api/companies/${A()}/local-taxes/ifer`, params: p({ id: A }), body: () => ({ year: 2026, installations: [] }) },
  { label: 'export DECLOYER', route: 'premisesExport', method: 'GET', path: () => `/api/companies/${A()}/premises/export?year=2026`, params: p({ id: A }) },
  { label: 'save supplier vigilance', route: 'vigilanceSupplier', method: 'PUT', path: () => `/api/companies/${A()}/vigilance/suppliers/${ids.aTiers}`, params: p({ id: A, tiersId: () => ids.aTiers }), body: () => ({ notConcerned: true }) },
  { label: 'add vigilance document', route: 'vigilanceDocuments', method: 'POST', path: () => `/api/companies/${A()}/vigilance/documents`, params: p({ id: A }), form: () => ({ tiersId: ids.aTiers, kind: 'urssaf', issuedOn: '2026-10-01' }) },
  { label: 'delete vigilance document', route: 'vigilanceDocument', method: 'DELETE', path: () => `/api/companies/${A()}/vigilance/documents/vigdoc-a-del`, params: p({ id: A, documentId: () => 'vigdoc-a-del' }) },
  { label: 'save fees return beneficiary', route: 'feesReturnBeneficiary', method: 'PUT', path: () => `/api/companies/${A()}/fees-return/beneficiaries/${ids.aTiers}`, params: p({ id: A, tiersId: () => ids.aTiers }), body: () => ({ profession: 'Avocat' }) },
  { label: 'form 2494 of a quarter', route: 'form2494', method: 'GET', path: () => `/api/companies/${A()}/non-resident-withholding?quarter=2026-T1`, params: p({ id: A }) },
  { label: 'export form 2494', route: 'form2494Export', method: 'GET', path: () => `/api/companies/${A()}/non-resident-withholding/export?quarter=2026-T1&format=csv`, params: p({ id: A }) },
  { label: 'payroll employees', route: 'payrollEmployees', method: 'GET', path: () => `/api/companies/${A()}/payroll/employees`, params: p({ id: A }) },
  { label: 'create payroll employee', route: 'payrollEmployees', method: 'POST', path: () => `/api/companies/${A()}/payroll/employees`, params: p({ id: A }), body: () => ({ firstName: 'Alice', lastName: 'Martin', contract: { startDate: '2025-09-01', monthlyGrossCents: 250_000 } }) },
  { label: 'payroll months', route: 'payrollMonths', method: 'GET', path: () => `/api/companies/${A()}/payroll/months`, params: p({ id: A }) },
  { label: 'payslip JSON', route: 'payrollPayslips', method: 'GET', path: () => `/api/companies/${A()}/payroll/payslips?payslipId=payslip-a&format=json`, params: p({ id: A }) },
  { label: 'pay period', route: 'payrollPeriods', method: 'GET', path: () => `/api/companies/${A()}/payroll/periods?month=2026-03`, params: p({ id: A }) },
  { label: 'compute pay period', route: 'payrollPeriods', method: 'PUT', path: () => `/api/companies/${A()}/payroll/periods`, params: p({ id: A }), body: () => ({ month: '2026-03', settings: { headcount: 1, accidentRateBp: 75 } }) },
  { label: 'delete pay period', route: 'payrollPeriods', method: 'DELETE', path: () => `/api/companies/${A()}/payroll/periods?month=2026-03`, params: p({ id: A }) },
  { label: 'update payroll employee', route: 'payrollEmployees', method: 'PATCH', path: () => `/api/companies/${A()}/payroll/employees`, params: p({ id: A }), body: () => ({ employeeId: 'employee-a', jobTitle: 'Comptable' }) },
  { label: 'payroll settings', route: 'payrollSettings', method: 'GET', path: () => `/api/companies/${A()}/payroll/settings`, params: p({ id: A }) },
  { label: 'save payroll settings', route: 'payrollSettings', method: 'PUT', path: () => `/api/companies/${A()}/payroll/settings`, params: p({ id: A }), body: () => ({ contactName: 'Alice Martin' }) },
  { label: 'save pay elements', route: 'payrollElements', method: 'PUT', path: () => `/api/companies/${A()}/payroll/elements`, params: p({ id: A }), body: () => ({ month: '2026-03', contractId: 'contract-a', elements: {} }) },
  { label: 'close pay period', route: 'payrollPeriodClose', method: 'POST', path: () => `/api/companies/${A()}/payroll/periods/close`, params: p({ id: A }), body: () => ({ month: '2026-03' }) },
  { label: 'payslip PDF', route: 'payrollPayslips', method: 'GET', path: () => `/api/companies/${A()}/payroll/payslips?payslipId=payslip-a`, params: p({ id: A }) },
  { label: 'export DSN', route: 'payrollDsn', method: 'GET', path: () => `/api/companies/${A()}/payroll/dsn?month=2026-03`, params: p({ id: A }) },
  { label: 'import DSN', route: 'payrollDsn', method: 'POST', path: () => `/api/companies/${A()}/payroll/dsn`, params: p({ id: A }), body: () => ({ fileName: 'mars.dsn', content: "S10.G00.00.001,'Kledg'" }) },
  { label: 'reopen pay period', route: 'payrollPeriodReopen', method: 'POST', path: () => `/api/companies/${A()}/payroll/periods/reopen`, params: p({ id: A }), body: () => ({ month: '2026-01' }) },
  { label: 'end of contract', route: 'payrollEndOfContract', method: 'GET', path: () => `/api/companies/${A()}/payroll/end-of-contract?contractId=contract-a-ended&document=certificate&format=pdf`, params: p({ id: A }) },
  { label: 'work stoppages', route: 'payrollStoppages', method: 'GET', path: () => `/api/companies/${A()}/payroll/stoppages`, params: p({ id: A }) },
  { label: 'record work stoppage', route: 'payrollStoppages', method: 'POST', path: () => `/api/companies/${A()}/payroll/stoppages`, params: p({ id: A }), body: () => ({ contractId: 'contract-a', reason: '01', lastWorkedDay: '2026-02-02', expectedEndDate: '2026-02-10', knownOn: '2026-02-03' }) },
  { label: 'update work stoppage', route: 'payrollStoppages', method: 'PATCH', path: () => `/api/companies/${A()}/payroll/stoppages`, params: p({ id: A }), body: () => ({ stoppageId: 'stoppage-a', returnDate: '2026-01-15', returnReason: '01' }) },
  { label: 'delete work stoppage', route: 'payrollStoppages', method: 'DELETE', path: () => `/api/companies/${A()}/payroll/stoppages?stoppageId=stoppage-a-del`, params: p({ id: A }) },
  { label: 'equity gains', route: 'payrollEquityGains', method: 'GET', path: () => `/api/companies/${A()}/payroll/equity-gains`, params: p({ id: A }) },
  { label: 'record equity gain', route: 'payrollEquityGains', method: 'POST', path: () => `/api/companies/${A()}/payroll/equity-gains`, params: p({ id: A }), body: () => ({ beneficiaryName: 'Alice Martin', plan: 'bspce', acquiredOn: '2026-02-02' }) },
  { label: 'update equity gain', route: 'payrollEquityGains', method: 'PATCH', path: () => `/api/companies/${A()}/payroll/equity-gains`, params: p({ id: A }), body: () => ({ equityGainId: 'equity-gain-a', beneficiaryName: 'Alice Martin', plan: 'bspce', acquiredOn: '2026-02-02' }) },
  { label: 'delete equity gain', route: 'payrollEquityGains', method: 'DELETE', path: () => `/api/companies/${A()}/payroll/equity-gains?equityGainId=equity-gain-a-del`, params: p({ id: A }) },
  { label: 'annual payroll obligations', route: 'payrollAnnual', method: 'GET', path: () => `/api/companies/${A()}/payroll/annual?year=2026`, params: p({ id: A }) },
  { label: 'save annual payroll facts', route: 'payrollAnnual', method: 'PUT', path: () => `/api/companies/${A()}/payroll/annual`, params: p({ id: A }), body: () => ({ year: 2026, facts: { disabledBeneficiaries: 1 } }) },
  { label: 'export DSN signalement', route: 'payrollDsnSignals', method: 'GET', path: () => `/api/companies/${A()}/payroll/dsn/signals?kind=work_stoppage&id=stoppage-a&test=true`, params: p({ id: A }) },
  { label: 'prepare payroll entry', route: 'payrollEntries', method: 'POST', path: () => `/api/companies/${A()}/payroll/entries`, params: p({ id: A }), body: () => ({ month: '2026-03' }) },
  { label: 'prepare payroll tax entry', route: 'payrollTaxEntries', method: 'POST', path: () => `/api/companies/${A()}/payroll-tax/entries`, params: p({ id: A }), body: () => ({ year: 2026 }) },
  { label: 'prepare CFE entry', route: 'localTaxesEntries', method: 'POST', path: () => `/api/companies/${A()}/local-taxes/entries`, params: p({ id: A }), body: () => ({ year: 2026, kind: 'solde' }) },
  { label: 'archive ledger period', route: 'ledgerArchives', method: 'POST', path: () => `/api/companies/${A()}/ledger-archives`, params: p({ id: A }), body: () => ({ fiscalYearId: ids.aFy }) },
  { label: 'download ledger archive', route: 'ledgerArchive', method: 'GET', path: () => `/api/companies/${A()}/ledger-archives/archive-a`, params: p({ id: A, archiveId: () => 'archive-a' }) },
  { label: 'prepare CVAE entry', route: 'localTaxesCvaeEntries', method: 'POST', path: () => `/api/companies/${A()}/local-taxes/cvae-entries`, params: p({ id: A }), body: () => ({ year: 2026, kind: 'liquidation' }) },
  { label: 'mark declaration', route: 'declarationStatus', method: 'PUT', path: () => `/api/companies/${A()}/declarations/status`, params: p({ id: A }), body: () => ({ deadlineId: 'cfe:2026', paidOn: '2026-01-15', amountCents: 100 }) },
  { label: 'clear declaration', route: 'declarationStatus', method: 'DELETE', path: () => `/api/companies/${A()}/declarations/status?deadlineId=cfe:2025`, params: p({ id: A }) },
  { label: 'draft corrective return', route: 'correctiveReturns', method: 'PUT', path: () => `/api/companies/${A()}/corrective-returns`, params: p({ id: A }), body: () => ({ deadlineId: 'tva-ca3:2026-01', correctedCents: 100 }) },
  { label: 'delete corrective return', route: 'correctiveReturns', method: 'DELETE', path: () => `/api/companies/${A()}/corrective-returns?deadlineId=tva-ca3:2026-01`, params: p({ id: A }) },
  { label: 'export approval document', route: 'approvalDocument', method: 'GET', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/approval/documents/decision?format=md`, params: p({ id: A, fiscalYearId: () => ids.aFy, document: () => 'decision' }) },
  { label: 'allocate result', route: 'resultAllocation', method: 'POST', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/result-allocation`, params: p({ id: A, fiscalYearId: () => ids.aFy }), body: () => ({ date: '2026-06-30' }) },
  { label: 'close period', route: 'periodLock', method: 'POST', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/period-lock`, params: p({ id: A, fiscalYearId: () => ids.aFy }), body: () => ({ through: '2026-01-31' }) },
  { label: 'close fiscal year', route: 'close', method: 'POST', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/close`, params: p({ id: A, fiscalYearId: () => ids.aFy }), body: () => ({}) },
  { label: 'update company', route: 'company', method: 'PATCH', path: () => `/api/companies/${A()}`, params: p({ id: A }), body: () => ({ name: 'Renamed' }) },
  { label: 'delete company', route: 'company', method: 'DELETE', path: () => `/api/companies/${A()}`, params: p({ id: A }) },
  { label: 'read bank credentials', route: 'credentials', method: 'GET', path: () => `/api/integrations/${ids.aIntegration}/credentials`, params: p({ id: () => ids.aIntegration }) },
  { label: 'update integration', route: 'integration', method: 'PUT', path: () => `/api/integrations/${ids.aIntegration}`, params: p({ id: () => ids.aIntegration }), body: () => ({ name: 'Qonto 2' }) },
  { label: 'create integration', route: 'integrations', method: 'POST', path: () => '/api/integrations', body: () => ({ companyId: A(), provider: 'PONTO', type: 'BANKING', credentials: { clientId: 'ponto-client', clientSecret: 'ponto-secret' } }) },
  { label: 'integration features', route: 'integrationFeatures', method: 'POST', path: () => `/api/integrations/${ids.aIntegration}/features`, params: p({ id: () => ids.aIntegration }), body: () => ({ features: [{ feature: 'BANKING_ACCOUNTS', enabled: false }] }) },
  { label: 'integration synced resources', route: 'integrationResources', method: 'POST', path: () => `/api/integrations/${ids.aIntegration}/resources`, params: p({ id: () => ids.aIntegration }), body: () => ({ resourceIds: [] }) },
  { label: 'verify bank credentials', route: 'integrationVerify', method: 'POST', path: () => '/api/integrations/verify', body: () => ({ companyId: A(), provider: 'QONTO', credentials: { login: 'l', secretKey: 's' } }) },
  { label: 'add member', route: 'members', method: 'POST', path: () => `/api/companies/${A()}/members`, params: p({ id: A }), body: () => ({ email: 'new@test.local', role: 'viewer' }) },
  // Invitations (issue #13): members:manage, company administrators included; the list is a privileged read
  { label: 'list invitations', route: 'invitations', method: 'GET', path: () => `/api/companies/${A()}/invitations`, params: p({ id: A }) },
  { label: 'invite member', route: 'invitations', method: 'POST', path: () => `/api/companies/${A()}/invitations`, params: p({ id: A }), body: () => ({ email: 'invitee@test.local', role: 'viewer' }) },
  { label: 'resend invitation', route: 'invitationResend', method: 'POST', path: () => `/api/companies/${A()}/invitations/inv-a/resend`, params: p({ id: A, invitationId: () => 'inv-a' }) },
  { label: 'revoke invitation', route: 'invitation', method: 'DELETE', path: () => `/api/companies/${A()}/invitations/inv-a`, params: p({ id: A, invitationId: () => 'inv-a' }) },
  { label: 'remove member', route: 'member', method: 'DELETE', path: () => `/api/companies/${A()}/members/m-u-viewer`, params: p({ id: A, memberId: () => 'm-u-viewer' }) },
  { label: 'export FEC', route: 'fec', method: 'GET', path: () => `/api/fec?companyId=${A()}` },
  { label: 'hide onboarding checklist', route: 'onboarding', method: 'POST', path: () => `/api/companies/${A()}/onboarding`, params: p({ id: A }), body: () => ({ action: 'dismiss' }) },
  { label: 'create fixed asset', route: 'fixedAssets', method: 'POST', path: () => '/api/fixed-assets', body: () => ({ companyId: A(), label: 'Serveur', acquisitionDate: '2026-02-01', acquisitionValue: 900, depreciationDuration: 3, depreciationStartDate: '2026-02-01', assetAccountId: ids.aSpare, depreciationAccountId: ids.aSpare, expenseAccountId: ids.aAccount }) },
  { label: 'update fixed asset', route: 'fixedAsset', method: 'PATCH', path: () => `/api/fixed-assets/${ids.aFixedAsset}`, params: p({ id: () => ids.aFixedAsset }), body: () => ({ comment: 'Poste 2' }) },
  { label: 'delete fixed asset', route: 'fixedAsset', method: 'DELETE', path: () => `/api/fixed-assets/${ids.aFixedAsset}`, params: p({ id: () => ids.aFixedAsset }) },
  { label: 'preview fixed asset disposal', route: 'fixedAssetDisposal', method: 'POST', path: () => `/api/fixed-assets/${ids.aFixedAsset}/disposal`, params: p({ id: () => ids.aFixedAsset }), body: () => ({ disposalDate: '2026-06-30', kind: 'scrap', dryRun: true }) },
  { label: 'cancel fixed asset disposal', route: 'fixedAssetDisposal', method: 'DELETE', path: () => `/api/fixed-assets/${ids.aFixedAsset}/disposal`, params: p({ id: () => ids.aFixedAsset }) },
  { label: 'preview fixed asset VAT change of use', route: 'fixedAssetVatChange', method: 'POST', path: () => `/api/fixed-assets/${ids.aFixedAsset}/vat-change`, params: p({ id: () => ids.aFixedAsset }), body: () => ({ date: '2026-06-30', kind: 'taxation_change', newPercent: 50, dryRun: true }) },
  { label: 'record depreciation', route: 'depreciationRecords', method: 'POST', path: () => `/api/fixed-assets/${ids.aFixedAsset}/depreciation`, params: p({ id: () => ids.aFixedAsset }), body: () => ({ fiscalYearId: ids.aFy, periodType: 'year', amount: 350 }) },
  { label: 'link depreciation entry', route: 'depreciationRecord', method: 'PATCH', path: () => `/api/fixed-assets/${ids.aFixedAsset}/depreciation/${ids.aDepreciation}`, params: p({ id: () => ids.aFixedAsset, entryId: () => ids.aDepreciation }), body: () => ({ accountingEntryId: null }) },
  { label: 'delete depreciation record', route: 'depreciationRecord', method: 'DELETE', path: () => `/api/fixed-assets/${ids.aFixedAsset}/depreciation/${ids.aDepreciation}`, params: p({ id: () => ids.aFixedAsset, entryId: () => ids.aDepreciation }) },
  { label: 'book depreciation record', route: 'depreciationPost', method: 'POST', path: () => `/api/fixed-assets/${ids.aFixedAsset}/depreciation/${ids.aDepreciation}/post`, params: p({ id: () => ids.aFixedAsset, entryId: () => ids.aDepreciation }), body: () => ({}) },
  { label: 'export journal', route: 'journalExcel', method: 'GET', path: () => `/api/reports/journal/export-excel?companyId=${A()}` },
  { label: 'export analytic report', route: 'analyticExcel', method: 'GET', path: () => `/api/reports/analytic/export-excel?companyId=${A()}&axisId=${ids.aAxis}&fiscalYearId=${ids.aFy}` },
  { label: 'export balance sheet', route: 'balanceSheetExcel', method: 'GET', path: () => `/api/companies/${A()}/balance-sheet/export-excel?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'reset balance sheet layout', route: 'balanceSheetLayoutReset', method: 'POST', path: () => `/api/companies/${A()}/balance-sheet/config/default`, params: p({ id: A }), body: () => ({ variant: 'simplified' }) },
  { label: 'create income statement line', route: 'incomeStatementLine', method: 'POST', path: () => `/api/companies/${A()}/income-statement/config/line`, params: p({ id: A }), body: () => ({ lineLabel: 'Divers', accountCodes: ['758'] }) },
  { label: 'letter lines', route: 'lettering', method: 'POST', path: () => '/api/lettering', body: () => ({ companyId: A(), accountId: ids.aReceivable, lineIds: [ids.aInvoiceLine, ids.aPaymentLine] }) },
  { label: 'unletter lines', route: 'letteringUnletter', method: 'POST', path: () => '/api/lettering/unletter', body: () => ({ companyId: A(), accountId: ids.aReceivable, code: 'AA' }) },
  { label: 'automatic lettering', route: 'letteringAuto', method: 'POST', path: () => '/api/lettering/auto', body: () => ({ companyId: A(), accountId: ids.aReceivable }) },
  { label: 'export aged balance', route: 'agedBalanceExcel', method: 'GET', path: () => `/api/reports/aged-balance/export-excel?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'update cash forecast settings', route: 'cashForecastSettings', method: 'PUT', path: () => `/api/companies/${A()}/cash-forecast-settings`, params: p({ id: A }), body: () => ({ thresholdCents: 500_000, horizonMonths: 3, components: ['receivables', 'payables'] }) },
  { label: 'export cash forecast', route: 'cashForecastExport', method: 'GET', path: () => `/api/cash-forecast/export?companyId=${A()}` },
  { label: 'export financial indicators', route: 'financialIndicatorsExport', method: 'GET', path: () => `/api/reports/financial-indicators/export?companyId=${A()}&fiscalYearId=${ids.aFy}&format=csv` },
  { label: 'export group view', route: 'groupExport', method: 'GET', path: () => `/api/group/export?companyId=${A()}&fiscalYearId=${ids.aFy}&format=csv` },
  { label: 'export auxiliary balance', route: 'auxiliaryBalanceExcel', method: 'GET', path: () => `/api/reports/auxiliary-balance/export-excel?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'update payment terms', route: 'paymentTerms', method: 'PUT', path: () => `/api/companies/${A()}/payment-terms`, params: p({ id: A }), body: () => ({ days: 45, endOfMonth: true }) },
  { label: 'create tiers', route: 'tiers', method: 'POST', path: () => '/api/tiers', body: () => ({ companyId: A(), kind: 'CUSTOMER', name: 'Nouveau client' }) },
  { label: 'update tiers', route: 'tiersOne', method: 'PATCH', path: () => `/api/tiers/${ids.aTiers}`, params: p({ id: () => ids.aTiers }), body: () => ({ name: 'Client renommé' }) },
  { label: 'delete tiers', route: 'tiersOne', method: 'DELETE', path: () => `/api/tiers/${ids.aFreeTiers}`, params: p({ id: () => ids.aFreeTiers }) },
  { label: 'create tiers from auxiliary accounts', route: 'tiersAttach', method: 'POST', path: () => '/api/tiers/attach-auxiliary', body: () => ({ companyId: A() }) },
  {
    label: 'create invoice',
    route: 'invoices',
    method: 'POST',
    path: () => '/api/invoices',
    body: () => ({ companyId: A(), direction: 'SALE', tiersId: ids.aTiers, number: 'V-9', numbering: 'recorded', issueDate: '2026-03-10', lines: [{ label: 'A', quantity: '1', unitPriceCents: 1000, vatRateBp: 0 }] }),
  },
  {
    label: 'update invoice',
    route: 'invoice',
    method: 'PATCH',
    path: () => `/api/invoices/${ids.aDraftInvoice}`,
    params: p({ id: () => ids.aDraftInvoice }),
    body: () => ({ tiersId: ids.aTiers, number: 'V-2', issueDate: '2026-03-05', lines: [{ label: 'B', quantity: '2', unitPriceCents: 1000, vatRateBp: 0 }] }),
  },
  { label: 'update invoice line accounts', route: 'invoiceLines', method: 'PATCH', path: () => `/api/invoices/${ids.aDraftInvoice}/lines`, params: p({ id: () => ids.aDraftInvoice }), body: () => ({ lines: [{ id: ids.aDraftInvoiceLine, accountCode: '706000' }] }) },
  { label: 'delete invoice', route: 'invoice', method: 'DELETE', path: () => `/api/invoices/${ids.aDraftInvoice}`, params: p({ id: () => ids.aDraftInvoice }) },
  { label: 'post invoice', route: 'invoicePost', method: 'POST', path: () => `/api/invoices/${ids.aDraftInvoice}/post`, params: p({ id: () => ids.aDraftInvoice }) },
  { label: 'unpost invoice', route: 'invoicePost', method: 'DELETE', path: () => `/api/invoices/${ids.aPostedInvoice}/post`, params: p({ id: () => ids.aPostedInvoice }) },
  { label: 'record invoice payment', route: 'invoicePayments', method: 'POST', path: () => `/api/invoices/${ids.aPostedInvoice}/payments`, params: p({ id: () => ids.aPostedInvoice }), body: () => ({ entryLineId: ids.aPaymentLine }) },
  { label: 'remove invoice payment', route: 'invoicePayment', method: 'DELETE', path: () => `/api/invoices/${ids.aPostedInvoice}/payments/none`, params: p({ id: () => ids.aPostedInvoice, paymentId: () => 'none' }) },
  { label: 'settle invoice', route: 'invoiceSettle', method: 'POST', path: () => `/api/invoices/${ids.aPostedInvoice}/settle`, params: p({ id: () => ids.aPostedInvoice }) },
  {
    label: 'write off invoice',
    route: 'invoiceWriteOff',
    method: 'POST',
    path: () => `/api/invoices/${ids.aPostedInvoice}/write-off`,
    params: p({ id: () => ids.aPostedInvoice }),
    body: () => ({ date: '2026-11-30', event: 'irrecoverable', invoiceCorrected: true }),
  },
  { label: 'cancel invoice write-off', route: 'invoiceWriteOff', method: 'DELETE', path: () => `/api/invoices/${ids.aPostedInvoice}/write-off`, params: p({ id: () => ids.aPostedInvoice }) },
  { label: 'import invoices from Qonto', route: 'invoicesImportQonto', method: 'POST', path: () => '/api/invoices/import-qonto', body: () => ({ companyId: A() }) },
  { label: 'import invoices from Stripe', route: 'invoicesImportStripe', method: 'POST', path: () => '/api/invoices/import-stripe', body: () => ({ companyId: A() }) },
  { label: 'import an e-invoice', route: 'invoicesImportEInvoice', method: 'POST', path: () => '/api/invoices/import-e-invoice', form: () => ({ companyId: A(), mode: 'preview' }) },
  { label: 'update VAT settings', route: 'vatSettings', method: 'PUT', path: () => `/api/companies/${A()}/vat-settings`, params: p({ id: A }), body: () => ({ servicesVatOnDebits: true }) },
  {
    label: 'update invoice numbering',
    route: 'invoiceNumbering',
    method: 'PUT',
    path: () => `/api/companies/${A()}/invoice-numbering`,
    params: p({ id: A }),
    body: () => ({ settings: { mode: 'AUTO', prefix: 'FA', year: 'YYYY', month: false, separator: '-', padding: 4, reset: 'YEARLY', creditNotes: 'SAME_SERIES', creditNotePrefix: 'A', qontoFirst: false } }),
  },
  { label: 'resume invoice creation in Qonto', route: 'invoiceQonto', method: 'POST', path: () => `/api/invoices/${ids.aDraftInvoice}/qonto`, params: p({ id: () => ids.aDraftInvoice }) },
  { label: 'book opening balances', route: 'openingBalances', method: 'POST', path: () => `/api/companies/${A()}/opening-balances`, params: p({ id: A }), body: () => ({ lines: [{ accountCode: '512000', debitCents: 10_000, creditCents: 0 }, { accountCode: '471000', debitCents: 0, creditCents: 10_000 }] }) },
  { label: 'validate expense report', route: 'expenseWorkflow', method: 'POST', path: () => `/api/expense-reports/${ids.aSubmittedReport}/workflow`, params: p({ id: () => ids.aSubmittedReport }), body: () => ({ action: 'validate' }) },
  { label: 'return expense report', route: 'expenseWorkflow', method: 'POST', path: () => `/api/expense-reports/${ids.aSubmittedReport}/workflow`, params: p({ id: () => ids.aSubmittedReport }), body: () => ({ action: 'return', note: 'Joindre la facture' }) },
  { label: 'post expense report', route: 'expensePost', method: 'POST', path: () => `/api/expense-reports/${ids.aValidatedReport}/post`, params: p({ id: () => ids.aValidatedReport }) },
  { label: 'unpost expense report', route: 'expensePost', method: 'DELETE', path: () => `/api/expense-reports/${ids.aValidatedReport}/post`, params: p({ id: () => ids.aValidatedReport }) },
  { label: 'expense reimbursement candidates', route: 'expenseReimbursement', method: 'GET', path: () => `/api/expense-reports/${ids.aValidatedReport}/reimbursement`, params: p({ id: () => ids.aValidatedReport }) },
  { label: 'reimburse expense report', route: 'expenseReimbursement', method: 'POST', path: () => `/api/expense-reports/${ids.aValidatedReport}/reimbursement`, params: p({ id: () => ids.aValidatedReport }), body: () => ({ entryLineIds: ['none'] }) },
  { label: 'create expense claimant', route: 'expenseClaimants', method: 'POST', path: () => '/api/expense-claimants', body: () => ({ companyId: A(), kind: 'DIRIGEANT', name: 'Dirigeant' }) },
  { label: 'update expense claimant', route: 'expenseClaimant', method: 'PATCH', path: () => `/api/expense-claimants/${ids.aFreeClaimant}`, params: p({ id: () => ids.aFreeClaimant }), body: () => ({ accountCode: '4551' }) },
  { label: 'delete expense claimant', route: 'expenseClaimant', method: 'DELETE', path: () => `/api/expense-claimants/${ids.aFreeClaimant}`, params: p({ id: () => ids.aFreeClaimant }) },
  { label: 'expense claimant options', route: 'expenseClaimantOptions', method: 'GET', path: () => `/api/expense-claimants/options?companyId=${A()}` },
  { label: 'create expense category rule', route: 'expenseRules', method: 'POST', path: () => '/api/expense-category-rules', body: () => ({ companyId: A(), keyword: 'uber', category: 'TRANSPORT' }) },
  { label: 'update expense category rule', route: 'expenseRule', method: 'PATCH', path: () => `/api/expense-category-rules/${ids.aExpenseRule}`, params: p({ id: () => ids.aExpenseRule }), body: () => ({ priority: 2 }) },
  { label: 'delete expense category rule', route: 'expenseRule', method: 'DELETE', path: () => `/api/expense-category-rules/${ids.aExpenseRule}`, params: p({ id: () => ids.aExpenseRule }) },
  { label: 'create budget', route: 'budgets', method: 'POST', path: () => '/api/budgets', body: () => ({ companyId: A(), fiscalYearId: ids.aFy }) },
  { label: 'create analytic axis', route: 'analyticAxes', method: 'POST', path: () => '/api/analytics/axes', body: () => ({ companyId: A(), name: 'Activité' }) },
  { label: 'rename analytic axis', route: 'analyticAxis', method: 'PATCH', path: () => `/api/analytics/axes/${ids.aAxis}`, params: p({ id: () => ids.aAxis }), body: () => ({ name: 'Projets' }) },
  { label: 'delete analytic axis', route: 'analyticAxis', method: 'DELETE', path: () => `/api/analytics/axes/${ids.aAxis}`, params: p({ id: () => ids.aAxis }) },
  { label: 'create analytic tag', route: 'analyticAxisTags', method: 'POST', path: () => `/api/analytics/axes/${ids.aAxis}/tags`, params: p({ id: () => ids.aAxis }), body: () => ({ name: 'Rénovation' }) },
  { label: 'rename analytic tag', route: 'analyticTag', method: 'PATCH', path: () => `/api/analytics/tags/${ids.aTag}`, params: p({ id: () => ids.aTag }), body: () => ({ name: 'Chantier B' }) },
  { label: 'delete analytic tag', route: 'analyticTag', method: 'DELETE', path: () => `/api/analytics/tags/${ids.aTag}`, params: p({ id: () => ids.aTag }) },
  { label: 'create analytic key', route: 'analyticAxisKeys', method: 'POST', path: () => `/api/analytics/axes/${ids.aAxis}/keys`, params: p({ id: () => ids.aAxis }), body: () => ({ name: 'Électricité', shares: [{ tagId: ids.aKeyTag, percent: 100 }] }) },
  { label: 'change analytic key', route: 'analyticKey', method: 'PATCH', path: () => `/api/analytics/keys/${ids.aKey}`, params: p({ id: () => ids.aKey }), body: () => ({ name: 'Loyers' }) },
  { label: 'delete analytic key', route: 'analyticKey', method: 'DELETE', path: () => `/api/analytics/keys/${ids.aKey}`, params: p({ id: () => ids.aKey }) },
  { label: 'import analytic tags', route: 'analyticImport', method: 'POST', path: () => '/api/analytics/import', form: () => ({ companyId: A(), fiscalYearId: ids.aFy, mode: 'preview' }) },
  { label: 'set entry analytics', route: 'entryAnalytics', method: 'PUT', path: () => `/api/entries/${ids.aEntry}/analytics`, params: p({ id: () => ids.aEntry }), body: () => ({ lines: [] }) },
  { label: 'set invoice analytics', route: 'invoiceAnalytics', method: 'PUT', path: () => `/api/invoices/${ids.aDraftInvoice}/analytics`, params: p({ id: () => ids.aDraftInvoice }), body: () => ({ analytics: [] }) },
  { label: 'set expense report analytics', route: 'expenseReportAnalytics', method: 'PUT', path: () => `/api/expense-reports/${ids.aValidatedReport}/analytics`, params: p({ id: () => ids.aValidatedReport }), body: () => ({ analytics: [] }) },
  { label: 'tag lines', route: 'analyticLinesTag', method: 'POST', path: () => '/api/analytics/lines/tag', body: () => ({ companyId: A(), axisId: ids.aAxis, lineIds: [ids.aInvoiceLine], tagId: ids.aTag }) },
  { label: 'apply rule analytics', route: 'ruleApplyAnalytics', method: 'POST', path: () => `/api/transaction-rules/${ids.aRule}/apply-analytics`, params: p({ id: () => ids.aRule }), body: () => ({ dryRun: true }) },
  { label: 'delete budget', route: 'budget', method: 'DELETE', path: () => `/api/budgets/${ids.aBudget}`, params: p({ id: () => ids.aBudget }) },
  { label: 'create budget line', route: 'budgetLines', method: 'POST', path: () => `/api/budgets/${ids.aBudget}/lines`, params: p({ id: () => ids.aBudget }), body: () => ({ accountPrefix: '6064' }) },
  { label: 'update budget line', route: 'budgetLine', method: 'PATCH', path: () => `/api/budget-lines/${ids.aBudgetLine}`, params: p({ id: () => ids.aBudgetLine }), body: () => ({ amounts: [{ month: '2026-02', amountCents: 5_000 }] }) },
  { label: 'delete budget line', route: 'budgetLine', method: 'DELETE', path: () => `/api/budget-lines/${ids.aBudgetLine}`, params: p({ id: () => ids.aBudgetLine }) },
  { label: 'confirm a simple mode expense', route: 'simpleConfirm', method: 'POST', path: () => `/api/simple/expenses/${ids.aTransaction}/confirm`, params: p({ id: () => ids.aTransaction }), body: () => ({ categoryId: 'paiement-client' }) },
  { label: 'confirm a simple mode income with its invoice', route: 'simpleConfirm', method: 'POST', path: () => `/api/simple/expenses/${ids.aTransaction}/confirm`, params: p({ id: () => ids.aTransaction }), body: () => ({ invoiceId: ids.aPostedInvoice }) },
  { label: 'confirm simple mode expenses in bulk', route: 'simpleConfirmAll', method: 'POST', path: () => '/api/simple/expenses/confirm-all', body: () => ({ companyId: A(), transactionIds: [ids.aTransaction] }) },
  { label: 'send a simple mode receipt', route: 'simpleReceipt', method: 'POST', path: () => `/api/simple/expenses/${ids.aTransaction}/receipt`, params: p({ id: () => ids.aTransaction }), form: () => ({ note: 'sans fichier' }) },
  { label: 'update simple mode settings', route: 'simpleSettings', method: 'PUT', path: () => `/api/companies/${A()}/simple-mode-settings`, params: p({ id: A }), body: () => ({ accountantReview: true }) },
  { label: 'decide on a subscription', route: 'subscriptionDecision', method: 'PUT', path: () => '/api/subscriptions/decision', body: () => ({ companyId: A(), subscriptionId: ids.aSubscription, status: 'ignored' }) },
  { label: 'add a subscription to the budget', route: 'subscriptionBudgetItem', method: 'POST', path: () => '/api/subscriptions/budget-item', body: () => ({ companyId: A(), subscriptionId: ids.aSubscription, budgetLineId: ids.aChargesLine }) },
  { label: 'create management fee convention', route: 'feeConventions', method: 'POST', path: () => '/api/management-fees/conventions', body: () => ({ companyId: A(), label: 'Convention', startDate: '2026-01-01', subsidiaries: [] }) },
  { label: 'update management fee convention', route: 'feeConvention', method: 'PATCH', path: () => `/api/management-fees/conventions/${ids.aFeeConvention}`, params: p({ id: () => ids.aFeeConvention }), body: () => ({ label: 'Convention', startDate: '2026-01-01', subsidiaries: [] }) },
  { label: 'delete management fee convention', route: 'feeConvention', method: 'DELETE', path: () => `/api/management-fees/conventions/${ids.aFeeConvention}`, params: p({ id: () => ids.aFeeConvention }) },
  { label: 'create accounting method', route: 'accountingMethods', method: 'POST', path: () => '/api/accounting-methods', body: () => ({ companyId: A(), topic: 'depreciation', label: 'Linéaire', description: "Durée d'utilisation" }) },
  { label: 'update accounting method', route: 'accountingMethod', method: 'PATCH', path: () => `/api/accounting-methods/${ids.aMethod}`, params: p({ id: () => ids.aMethod }), body: () => ({ topic: 'inventory_valuation', label: 'PEPS', description: 'Premier entré, premier sorti' }) },
  { label: 'delete accounting method', route: 'accountingMethod', method: 'DELETE', path: () => `/api/accounting-methods/${ids.aMethod}`, params: p({ id: () => ids.aMethod }) },
  { label: 'create accounting change', route: 'accountingChanges', method: 'POST', path: () => '/api/accounting-changes', body: () => ({ companyId: A(), fiscalYearId: ids.aFy, kind: 'ESTIMATE_CHANGE', label: 'Durée', description: 'Allongée' }) },
  { label: 'update accounting change', route: 'accountingChange', method: 'PATCH', path: () => `/api/accounting-changes/${ids.aChange}`, params: p({ id: () => ids.aChange }), body: () => ({ fiscalYearId: ids.aFy, kind: 'METHOD_CHANGE', label: 'Stocks', description: 'CMUP', impactCents: 20_000, accountCode: '310000' }) },
  { label: 'delete accounting change', route: 'accountingChange', method: 'DELETE', path: () => `/api/accounting-changes/${ids.aChange}`, params: p({ id: () => ids.aChange }) },
  { label: 'prepare accounting change entry', route: 'accountingChangeEntry', method: 'POST', path: () => `/api/accounting-changes/${ids.aChange}/entry`, params: p({ id: () => ids.aChange }) },
  { label: 'save annexe', route: 'annexe', method: 'PUT', path: () => '/api/annexe', body: () => ({ companyId: A(), fiscalYearId: ids.aFy, details: { commitments: { none: true } } }) },
  { label: 'export annexe', route: 'annexeExport', method: 'GET', path: () => `/api/annexe/export?companyId=${A()}&fiscalYearId=${ids.aFy}&format=md` },
  { label: 'accounting procedures', route: 'accountingProcedures', method: 'GET', path: () => `/api/accounting-procedures?companyId=${A()}` },
  { label: 'export accounting procedures', route: 'accountingProceduresExport', method: 'GET', path: () => `/api/accounting-procedures/export?companyId=${A()}&format=md` },
  { label: 'tax audit pack', route: 'taxAuditPack', method: 'GET', path: () => `/api/tax-audit/pack?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'seal posted invoices', route: 'taxAuditSeal', method: 'POST', path: () => '/api/tax-audit/seal-invoices', body: () => ({ companyId: A() }) },
  { label: 'record article 117 request', route: 'distributionInquiries', method: 'POST', path: () => '/api/tax-audit/distribution-inquiries', body: () => ({ companyId: A(), receivedOn: '2026-10-01', amountCents: 50_000 }) },
  { label: 'answer article 117 request', route: 'distributionInquiry', method: 'PATCH', path: () => `/api/tax-audit/distribution-inquiries/inq-a?companyId=${A()}`, params: p({ id: () => 'inq-a' }), body: () => ({ answeredOn: '2026-09-20' }) },
  { label: 'delete article 117 request', route: 'distributionInquiry', method: 'DELETE', path: () => `/api/tax-audit/distribution-inquiries/inq-a-del?companyId=${A()}`, params: p({ id: () => 'inq-a-del' }) },
  { label: 'article 117 answer draft', route: 'distributionInquiryAnswer', method: 'GET', path: () => `/api/tax-audit/distribution-inquiries/inq-a/answer?companyId=${A()}`, params: p({ id: () => 'inq-a' }) },
  { label: 'export fixed asset forms', route: 'fixedAssetMovementsExport', method: 'GET', path: () => `/api/reports/fixed-asset-movements/export?companyId=${A()}&fiscalYearId=${ids.aFy}&format=csv` },
  { label: 'export liasse fiscale', route: 'liasseExport', method: 'GET', path: () => `/api/reports/liasse/export?companyId=${A()}&fiscalYearId=${ids.aFy}&format=csv` },
  { label: 'save liasse answers', route: 'liasseAnswers', method: 'PUT', path: () => '/api/reports/liasse/answers', body: () => ({ companyId: A(), fiscalYearId: ids.aFy, answers: { origin2054: { land: { origin: 100 } } } }) },
  { label: 'create provision', route: 'provisions', method: 'POST', path: () => '/api/provisions', body: () => ({ companyId: A(), category: 'RISK_CHARGE', label: 'Garantie', justification: 'Retours clients', accountCode: '1512', openedOn: '2026-01-10' }) },
  { label: 'update provision', route: 'provision', method: 'PATCH', path: () => `/api/provisions/${ids.aProvision}`, params: p({ id: () => ids.aProvision }), body: () => ({ category: 'RISK_CHARGE', label: 'Litige', justification: 'Assignation', accountCode: '1511', openedOn: '2026-02-01' }) },
  { label: 'delete provision', route: 'provision', method: 'DELETE', path: () => `/api/provisions/${ids.aProvision}`, params: p({ id: () => ids.aProvision }) },
  { label: 'assess provision', route: 'provisionAssessment', method: 'PUT', path: () => `/api/provisions/${ids.aProvision}/assessment`, params: p({ id: () => ids.aProvision }), body: () => ({ fiscalYearId: ids.aFy, amountCents: 80_000 }) },
  { label: 'delete provision assessment', route: 'provisionAssessment', method: 'DELETE', path: () => `/api/provisions/${ids.aProvision}/assessment?fiscalYearId=${ids.aFy}`, params: p({ id: () => ids.aProvision }) },
  { label: 'prepare year-end entries', route: 'yearEndEntries', method: 'POST', path: () => '/api/year-end/entries', body: () => ({ companyId: A(), fiscalYearId: ids.aFy }) },
  { label: 'record closing exchange rate', route: 'closingRates', method: 'PUT', path: () => '/api/year-end/closing-rates', body: () => ({ companyId: A(), fiscalYearId: ids.aFy, currency: 'USD', rate: '0.925' }) },
  { label: 'reclassify doubtful receivable', route: 'doubtfulReclassify', method: 'POST', path: () => '/api/provisions/doubtful-receivables/reclassify', body: () => ({ companyId: A(), fiscalYearId: ids.aFy, tiersCode: 'C00001' }) },
  { label: 'create investment grant', route: 'investmentGrants', method: 'POST', path: () => '/api/investment-grants', body: () => ({ companyId: A(), label: 'Aide', amountCents: 100_000, grantedOn: '2026-03-01', spreading: 'TENTHS' }) },
  { label: 'update investment grant', route: 'investmentGrant', method: 'PATCH', path: () => `/api/investment-grants/${ids.aGrant}`, params: p({ id: () => ids.aGrant }), body: () => ({ label: 'Aide', amountCents: 100_000, grantedOn: '2026-02-01', spreading: 'TENTHS' }) },
  { label: 'delete investment grant', route: 'investmentGrant', method: 'DELETE', path: () => `/api/investment-grants/${ids.aGrant}`, params: p({ id: () => ids.aGrant }) },
  // KLEDG-R3-AUTHZ-06: company routes added to the matrix
  { label: 'update bank account', route: 'bankAccount', method: 'PUT', path: () => `/api/banking/accounts/${ids.aBankAccount}`, params: p({ id: () => ids.aBankAccount }), body: () => ({ displayName: 'Compte principal' }) },
  { label: 'choose synced bank accounts', route: 'bankAccountsSync', method: 'POST', path: () => '/api/banking/accounts/sync', body: () => ({ bankConnectionId: ids.aConnection, accountIds: [] }) },
  { label: 'sync Qonto receipts', route: 'qontoReceiptsSync', method: 'POST', path: () => '/api/banking/attachments/sync', body: () => ({ companyId: A() }) },
  { label: 'disconnect bank connection', route: 'bankConnection', method: 'DELETE', path: () => `/api/banking/connections/${ids.aConnection}`, params: p({ id: () => ids.aConnection }) },
  { label: 'refresh bank connection', route: 'bankConnectionRefresh', method: 'POST', path: () => `/api/banking/connections/${ids.aConnection}/refresh`, params: p({ id: () => ids.aConnection }) },
  { label: 'create manual bank account', route: 'manualAccounts', method: 'POST', path: () => '/api/banking/manual-accounts', body: () => ({ companyId: A(), name: 'Compte manuel', ledgerAccountCode: '512000' }) },
  { label: 'connect Ponto', route: 'ponto', method: 'POST', path: () => '/api/banking/ponto', body: () => ({ companyId: A(), clientId: 'client', clientSecret: 'typed-secret' }) },
  { label: 'auto reconcile', route: 'autoReconcile', method: 'POST', path: () => '/api/banking/reconciliation/auto-reconcile', body: () => ({ companyId: A() }) },
  { label: 'read Revolut setup', route: 'revolut', method: 'GET', path: () => `/api/banking/revolut?companyId=${A()}` },
  { label: 'set up Revolut', route: 'revolut', method: 'POST', path: () => '/api/banking/revolut', body: () => ({ companyId: A() }) },
  { label: 'authorize Revolut', route: 'revolutAuthorize', method: 'POST', path: () => '/api/banking/revolut/authorize', body: () => ({ companyId: A(), clientId: 'client-id-123' }) },
  { label: 'finish Revolut consent', route: 'revolutCallback', method: 'GET', path: () => '/api/banking/revolut/callback?state=revolutaintegration0.nonce&code=abc' },
  // No Stripe app on this instance: starting is refused (400) before any redirection
  { label: 'connect Stripe through the Stripe app', route: 'stripeAppAuthorize', method: 'POST', path: () => '/api/banking/stripe/authorize', body: () => ({ companyId: A(), balanceAccount: '517', granularity: 'payment' }) },
  // A state signed for company A, started by someone else, without this browser's cookie
  {
    label: 'come back from the Stripe app',
    route: 'stripeAppCallback',
    method: 'GET',
    path: () =>
      `/api/banking/stripe/callback?code=ac_abc&state=${encodeURIComponent(createStripeAppState({ companyId: A(), userId: 'someone-else', integrationId: null, balanceAccount: '517', granularity: 'payment' }, getEncryptionKey() as string))}`,
  },
  { label: 'sync integration', route: 'integrationSync', method: 'POST', path: () => `/api/integrations/${ids.aIntegration}/sync`, params: p({ id: () => ids.aIntegration }), body: () => ({}) },
  { label: 'sync integrations', route: 'integrationsSync', method: 'POST', path: () => '/api/integrations/sync', body: () => ({ companyId: A() }) },
  { label: 'refresh company data', route: 'tasksRefresh', method: 'POST', path: () => '/api/tasks/refresh', body: () => ({ companyId: A() }) },
  { label: 'upload Qonto receipt', route: 'qontoAttachmentUpload', method: 'POST', path: () => `/api/qonto/transactions/${'00000000-0000-4000-8000-000000000001'}/attachments/upload`, params: () => ({ id: '00000000-0000-4000-8000-000000000001' }), form: () => ({ companyId: A() }) },
  { label: 'undo reconciliation of a transaction', route: 'reconcile', method: 'DELETE', path: () => `/api/transactions/${ids.aTransaction}/reconcile`, params: p({ id: () => ids.aTransaction }) },
  { label: 'restore default journals', route: 'journalsDefaults', method: 'POST', path: () => '/api/journals/defaults', body: () => ({ companyId: A() }) },
  { label: 'record invoice', route: 'invoices', method: 'POST', path: () => '/api/invoices', body: () => ({ companyId: A(), direction: 'SALE', tiersId: ids.aTiers, number: 'V-9', issueDate: '2026-03-10', lines: [{ label: 'A', quantity: '1', unitPriceCents: 1000, vatRateBp: 0 }] }) },
  { label: 'update draft invoice', route: 'invoice', method: 'PATCH', path: () => `/api/invoices/${ids.aDraftInvoice}`, params: p({ id: () => ids.aDraftInvoice }), body: () => ({ label: 'Vente' }) },
  { label: 'create balance sheet line through the layout action', route: 'balanceSheetLayout', method: 'POST', path: () => `/api/companies/${A()}/balance-sheet/config`, params: p({ id: A }), body: () => ({ action: 'create_line', reportVariant: 'simplified', section: 'actif', lineLabel: 'Stocks' }) },
  { label: 'snapshot balance sheet line', route: 'balanceSheetHistory', method: 'POST', path: () => `/api/companies/${A()}/balance-sheet/config/history`, params: p({ id: A }), body: () => ({ action: 'create_snapshot', configId: ids.aBsLine }) },
  { label: 'create balance sheet line', route: 'balanceSheetLine', method: 'POST', path: () => `/api/companies/${A()}/balance-sheet/config/line`, params: p({ id: A }), body: () => ({ reportVariant: 'simplified', lineLabel: 'Créances' }) },
  { label: 'update balance sheet line', route: 'balanceSheetLineOne', method: 'PATCH', path: () => `/api/companies/${A()}/balance-sheet/config/line/${ids.aBsLine}`, params: p({ id: A, lineId: () => ids.aBsLine }), body: () => ({ lineLabel: 'Trésorerie' }) },
  { label: 'delete balance sheet line', route: 'balanceSheetLineOne', method: 'DELETE', path: () => `/api/companies/${A()}/balance-sheet/config/line/${ids.aBsLine}`, params: p({ id: A, lineId: () => ids.aBsLine }) },
  { label: 'save balance sheet template', route: 'balanceSheetTemplates', method: 'POST', path: () => `/api/companies/${A()}/balance-sheet/config/templates`, params: p({ id: A }), body: () => ({ action: 'create', name: 'Modèle', variant: 'simplified' }) },
  { label: 'delete balance sheet template', route: 'balanceSheetTemplate', method: 'DELETE', path: () => `/api/companies/${A()}/balance-sheet/config/templates/${ids.aTemplate}`, params: p({ id: A, templateId: () => ids.aTemplate }) },
  { label: 'add income statement layout line', route: 'incomeStatementLayout', method: 'POST', path: () => `/api/companies/${A()}/income-statement/config`, params: p({ id: A }), body: () => ({ reportVariant: 'simplified', section: 'charges', lineLabel: 'Achats', accountCodes: ['60'], balanceType: 'debit', order: 2 }) },
  { label: 'reset income statement layout', route: 'incomeStatementLayoutReset', method: 'POST', path: () => `/api/companies/${A()}/income-statement/config/default`, params: p({ id: A }), body: () => ({ variant: 'simplified' }) },
  { label: 'update income statement line', route: 'incomeStatementLineOne', method: 'PATCH', path: () => `/api/companies/${A()}/income-statement/config/line/${ids.aIsLine}`, params: p({ id: A, lineId: () => ids.aIsLine }), body: () => ({ lineLabel: 'Chiffre d’affaires' }) },
  { label: 'delete income statement line', route: 'incomeStatementLineOne', method: 'DELETE', path: () => `/api/companies/${A()}/income-statement/config/line/${ids.aIsLine}`, params: p({ id: A, lineId: () => ids.aIsLine }) },
  { label: 'export balance sheet PDF', route: 'balanceSheetPdf', method: 'GET', path: () => `/api/companies/${A()}/balance-sheet/export-pdf?fiscalYearId=${ids.aFy}&variant=simplified`, params: p({ id: A }) },
  { label: 'export income statement Excel', route: 'incomeStatementExcel', method: 'GET', path: () => `/api/companies/${A()}/income-statement/export-excel?fiscalYearId=${ids.aFy}&variant=simplified`, params: p({ id: A }) },
  { label: 'export income statement PDF', route: 'incomeStatementPdf', method: 'GET', path: () => `/api/companies/${A()}/income-statement/export-pdf?fiscalYearId=${ids.aFy}&variant=simplified`, params: p({ id: A }) },
  { label: 'invoice management fees', route: 'feeInvoices', method: 'POST', path: () => `/api/management-fees/conventions/${ids.aFeeConvention}/invoices`, params: p({ id: () => ids.aFeeConvention }), body: () => ({ periodStart: '2026-01-01', periodEnd: '2026-03-31' }) },
]

/** Reads of company A (viewer: allowed, non-member: 404, anonymous: 401). */
export const READS: Call[] = [
  { label: 'list entries', route: 'entries', method: 'GET', path: () => `/api/entries?companyId=${A()}` },
  { label: 'tax audit', route: 'taxAudit', method: 'GET', path: () => `/api/tax-audit?companyId=${A()}` },
  { label: 'article 117 requests', route: 'distributionInquiries', method: 'GET', path: () => `/api/tax-audit/distribution-inquiries?companyId=${A()}` },
  { label: 'company checks', route: 'companyChecks', method: 'GET', path: () => `/api/company-checks?companyId=${A()}` },
  { label: 'onboarding checklist', route: 'onboarding', method: 'GET', path: () => `/api/companies/${A()}/onboarding`, params: p({ id: A }) },
  { label: 'opening balances target', route: 'openingBalances', method: 'GET', path: () => `/api/companies/${A()}/opening-balances`, params: p({ id: A }) },
  { label: 'get entry', route: 'entry', method: 'GET', path: () => `/api/entries/${ids.aEntry}`, params: p({ id: () => ids.aEntry }) },
  { label: 'get account', route: 'account', method: 'GET', path: () => `/api/accounts/${ids.aAccount}`, params: p({ id: () => ids.aAccount }) },
  { label: 'list accounts', route: 'accounts', method: 'GET', path: () => `/api/accounts?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'account ledger', route: 'accountEntries', method: 'GET', path: () => `/api/accounts/${ids.aAccount}/entries`, params: p({ id: () => ids.aAccount }) },
  { label: 'account balance evolution', route: 'accountBalanceEvolution', method: 'GET', path: () => `/api/accounts/${ids.aAccount}/balance-evolution`, params: p({ id: () => ids.aAccount }) },
  { label: 'account number exists', route: 'accountCheckExists', method: 'GET', path: () => `/api/accounts/check-exists?companyId=${A()}&code=512000&fiscalYearId=${ids.aFy}` },
  { label: 'next entry number', route: 'entryNextNumber', method: 'GET', path: () => `/api/entries/next-number?companyId=${A()}&date=2026-03-10` },
  { label: 'get fiscal year', route: 'fiscalYear', method: 'GET', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}`, params: p({ id: A, fiscalYearId: () => ids.aFy }) },
  { label: 'unposted depreciation', route: 'yearDepreciation', method: 'GET', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/depreciation`, params: p({ id: A, fiscalYearId: () => ids.aFy }) },
  { label: 'accounts approval', route: 'approval', method: 'GET', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/approval`, params: p({ id: A, fiscalYearId: () => ids.aFy }) },
  { label: 'result allocation preview', route: 'resultAllocation', method: 'GET', path: () => `/api/companies/${A()}/fiscal-years/${ids.aFy}/result-allocation`, params: p({ id: A, fiscalYearId: () => ids.aFy }) },
  { label: 'list journals', route: 'journals', method: 'GET', path: () => `/api/journals?companyId=${A()}` },
  { label: 'list transactions', route: 'transactions', method: 'GET', path: () => `/api/transactions?companyId=${A()}` },
  { label: 'reconciliation overview', route: 'reconciliation', method: 'GET', path: () => `/api/banking/reconciliation?companyId=${A()}` },
  { label: 'list fiscal years', route: 'fiscalYears', method: 'GET', path: () => `/api/companies/${A()}/fiscal-years`, params: p({ id: A }) },
  { label: 'get company', route: 'company', method: 'GET', path: () => `/api/companies/${A()}`, params: p({ id: A }) },
  { label: 'list members', route: 'members', method: 'GET', path: () => `/api/companies/${A()}/members`, params: p({ id: A }) },
  { label: 'list integrations', route: 'integrations', method: 'GET', path: () => `/api/integrations?companyId=${A()}` },
  { label: 'list fixed assets', route: 'fixedAssets', method: 'GET', path: () => `/api/fixed-assets?companyId=${A()}` },
  { label: 'get fixed asset', route: 'fixedAsset', method: 'GET', path: () => `/api/fixed-assets/${ids.aFixedAsset}`, params: p({ id: () => ids.aFixedAsset }) },
  { label: 'fixed asset totals', route: 'fixedAssetStats', method: 'GET', path: () => `/api/fixed-assets/stats?companyId=${A()}` },
  { label: 'depreciation status', route: 'depreciationStatus', method: 'GET', path: () => `/api/fixed-assets/${ids.aFixedAsset}/depreciation-status`, params: p({ id: () => ids.aFixedAsset }) },
  { label: 'depreciation link candidates', route: 'depreciationCandidates', method: 'GET', path: () => `/api/fixed-assets/${ids.aFixedAsset}/depreciation/${ids.aDepreciation}/candidates`, params: p({ id: () => ids.aFixedAsset, entryId: () => ids.aDepreciation }) },
  { label: 'trial balance', route: 'trialBalance', method: 'GET', path: () => `/api/reports/trial-balance?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'general ledger', route: 'grandLivre', method: 'GET', path: () => `/api/reports/grand-livre?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'journal report', route: 'journalReport', method: 'GET', path: () => `/api/reports/journal?companyId=${A()}` },
  { label: 'depreciation report', route: 'depreciationReport', method: 'GET', path: () => `/api/reports/depreciation?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'balance sheet', route: 'balanceSheet', method: 'GET', path: () => `/api/companies/${A()}/balance-sheet?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'income statement', route: 'incomeStatement', method: 'GET', path: () => `/api/companies/${A()}/income-statement?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'balance sheet layout', route: 'balanceSheetLayout', method: 'GET', path: () => `/api/companies/${A()}/balance-sheet/config`, params: p({ id: A }) },
  { label: 'list rules', route: 'rules', method: 'GET', path: () => `/api/transaction-rules?companyId=${A()}` },
  { label: 'rules library', route: 'ruleTemplates', method: 'GET', path: () => `/api/rule-templates?companyId=${A()}` },
  { label: 'rule template prefill', route: 'ruleTemplate', method: 'GET', path: () => `/api/rule-templates/ovhcloud?companyId=${A()}`, params: () => ({ id: 'ovhcloud' }) },
  { label: 'rules of the other companies', route: 'rulesCopy', method: 'GET', path: () => `/api/transaction-rules/copy?companyId=${A()}` },
  { label: 'rule draft from a transaction', route: 'ruleDraft', method: 'GET', path: () => `/api/transactions/${ids.aTransaction}/create-rule`, params: p({ id: () => ids.aTransaction }) },
  { label: 'rule suggestions', route: 'suggest', method: 'GET', path: () => `/api/transactions/${ids.aTransaction}/suggest`, params: p({ id: () => ids.aTransaction }) },
  { label: 'simulate rule', route: 'ruleSimulate', method: 'POST', path: () => `/api/transaction-rules/${ids.aRule}/simulate`, params: p({ id: () => ids.aRule }), body: () => ({ transactionExample: { amount: 10, side: 'debit' } }) },
  { label: 'simulate rule data', route: 'rulesSimulate', method: 'POST', path: () => '/api/transaction-rules/simulate', body: () => ({ companyId: A(), ruleData: { entryLines: [{ accountCode: '706000', lineType: 'auto', amountType: 'full' }] }, transactionExample: { amount: 10, side: 'credit' } }) },
  { label: 'list establishments', route: 'establishments', method: 'GET', path: () => `/api/companies/${A()}/establishments`, params: p({ id: A }) },
  { label: 'search addresses', route: 'addresses', method: 'GET', path: () => `/api/addresses?companyId=${A()}&search=Paris` },
  { label: 'get address', route: 'address', method: 'GET', path: () => `/api/addresses/${ids.aAddress}?companyId=${A()}`, params: p({ id: () => ids.aAddress }) },
  { label: 'tasks count', route: 'tasksCount', method: 'GET', path: () => `/api/tasks/count?companyId=${A()}` },
  { label: 'simple navigation counts', route: 'simpleCounts', method: 'GET', path: () => `/api/companies/${A()}/simple/counts`, params: p({ id: A }) },
  { label: 'dashboard widget data', route: 'dashboardWidgets', method: 'GET', path: () => `/api/dashboard/widgets?companyId=${A()}&source=ledger&fiscalYearId=${ids.aFy}` },
  { label: 'dashboard bank accounts widget', route: 'dashboardWidgets', method: 'GET', path: () => `/api/dashboard/widgets?companyId=${A()}&source=bank-accounts` },
  { label: 'own dashboard layout', route: 'dashboardLayout', method: 'GET', path: () => `/api/dashboard/layout?companyId=${A()}` },
  { label: 'own sidebar menu', route: 'sidebarPreferences', method: 'GET', path: () => `/api/companies/${A()}/sidebar-preferences`, params: p({ id: A }) },
  { label: 'export person', route: 'person', method: 'GET', path: () => `/api/companies/${A()}/persons/${ids.aPerson}`, params: p({ id: A, personId: () => ids.aPerson }) },
  { label: 'list persons', route: 'persons', method: 'GET', path: () => `/api/companies/${A()}/persons`, params: p({ id: A }) },
  { label: 'list shareholders', route: 'shareholders', method: 'GET', path: () => `/api/companies/${A()}/shareholders`, params: p({ id: A }) },
  { label: 'lettering lines', route: 'lettering', method: 'GET', path: () => `/api/lettering?companyId=${A()}&accountId=${ids.aReceivable}` },
  { label: 'letterable accounts', route: 'letteringAccounts', method: 'GET', path: () => `/api/lettering/accounts?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'lettering suggestions', route: 'letteringSuggestions', method: 'GET', path: () => `/api/lettering/suggestions?companyId=${A()}&accountId=${ids.aReceivable}` },
  { label: 'aged balance', route: 'agedBalance', method: 'GET', path: () => `/api/reports/aged-balance?companyId=${A()}&fiscalYearId=${ids.aFy}&asOf=2026-06-30` },
  { label: 'financial indicators', route: 'financialIndicators', method: 'GET', path: () => `/api/reports/financial-indicators?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'dashboard financial indicators widget', route: 'dashboardWidgets', method: 'GET', path: () => `/api/dashboard/widgets?companyId=${A()}&source=indicators&fiscalYearId=${ids.aFy}` },
  { label: 'auxiliary balance', route: 'auxiliaryBalance', method: 'GET', path: () => `/api/reports/auxiliary-balance?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'tiers flows', route: 'tiersFlows', method: 'GET', path: () => `/api/reports/tiers-flows?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'missing receipts', route: 'missingReceipts', method: 'GET', path: () => `/api/banking/missing-receipts?companyId=${A()}&fiscalYearId=${ids.aFy}&minAmount=10` },
  { label: 'payment terms', route: 'paymentTerms', method: 'GET', path: () => `/api/companies/${A()}/payment-terms`, params: p({ id: A }) },
  { label: 'list tiers', route: 'tiers', method: 'GET', path: () => `/api/tiers?companyId=${A()}` },
  { label: 'read tiers', route: 'tiersOne', method: 'GET', path: () => `/api/tiers/${ids.aTiers}`, params: p({ id: () => ids.aTiers }) },
  { label: 'list invoices', route: 'invoices', method: 'GET', path: () => `/api/invoices?companyId=${A()}&direction=SALE` },
  { label: 'read invoice', route: 'invoice', method: 'GET', path: () => `/api/invoices/${ids.aPostedInvoice}`, params: p({ id: () => ids.aPostedInvoice }) },
  { label: 'invoice write-off preview', route: 'invoiceWriteOff', method: 'GET', path: () => `/api/invoices/${ids.aUnpaidInvoice}/write-off?date=2026-11-30`, params: p({ id: () => ids.aUnpaidInvoice }) },
  { label: 'invoice payment candidates', route: 'invoicePaymentCandidates', method: 'GET', path: () => `/api/invoices/${ids.aPostedInvoice}/payments/candidates`, params: p({ id: () => ids.aPostedInvoice }) },
  { label: 'VAT settings', route: 'vatSettings', method: 'GET', path: () => `/api/companies/${A()}/vat-settings`, params: p({ id: A }) },
  { label: 'invoice numbering', route: 'invoiceNumbering', method: 'GET', path: () => `/api/companies/${A()}/invoice-numbering`, params: p({ id: A }) },
  { label: 'tax regime history', route: 'taxRegimes', method: 'GET', path: () => `/api/companies/${A()}/tax-regimes?regimeType=vat`, params: p({ id: A }) },
  { label: 'deadlines of a fiscal year', route: 'deadlines', method: 'GET', path: () => `/api/deadlines?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'late obligations', route: 'lateObligations', method: 'GET', path: () => `/api/companies/${A()}/late-obligations`, params: p({ id: A }) },
  { label: 'corrective returns', route: 'correctiveReturns', method: 'GET', path: () => `/api/companies/${A()}/corrective-returns`, params: p({ id: A }) },
  { label: 'VAT return worksheet', route: 'vatReturns', method: 'GET', path: () => `/api/companies/${A()}/vat-returns`, params: p({ id: A }) },
  { label: 'VAT instalments of a year', route: 'vatInstalments', method: 'GET', path: () => `/api/companies/${A()}/vat-returns/instalments?year=2026`, params: p({ id: A }) },
  { label: 'OSS return', route: 'vatOssReturn', method: 'GET', path: () => `/api/companies/${A()}/vat-returns/oss?quarter=2026-T1`, params: p({ id: A }) },
  { label: 'EU recapitulative statements', route: 'vatEuStatements', method: 'GET', path: () => `/api/companies/${A()}/vat-returns/eu-statements?month=2026-03`, params: p({ id: A }) },
  { label: 'stock regularisations', route: 'vatStockRegularisations', method: 'GET', path: () => `/api/companies/${A()}/vat-returns/stock-regularisations`, params: p({ id: A }) },
  { label: 'register of goods moved with other member states', route: 'vatEuGoodsRegister', method: 'GET', path: () => `/api/companies/${A()}/vat-returns/eu-goods-register`, params: p({ id: A }) },
  { label: 'refund claim of the VAT of other member states', route: 'vatEuVatRefund', method: 'GET', path: () => `/api/companies/${A()}/vat-returns/eu-vat-refund?year=2026`, params: p({ id: A }) },
  { label: 'vehicle allocation statement', route: 'corporateTaxVehicleAllocation', method: 'GET', path: () => `/api/companies/${A()}/corporate-tax/vehicles/allocation-statement?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'company vehicles register', route: 'corporateTaxVehicles', method: 'GET', path: () => `/api/companies/${A()}/corporate-tax/vehicles`, params: p({ id: A }) },
  { label: 'corporate tax worksheet', route: 'corporateTax', method: 'GET', path: () => `/api/companies/${A()}/corporate-tax?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'remuneration simulation', route: 'remuneration', method: 'GET', path: () => `/api/companies/${A()}/remuneration?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'coefficient de déduction', route: 'vatDeduction', method: 'GET', path: () => `/api/companies/${A()}/vat-deduction?year=2026`, params: p({ id: A }) },
  { label: 'training report', route: 'trainingReport', method: 'GET', path: () => `/api/companies/${A()}/training-report`, params: p({ id: A }) },
  { label: 'e-invoicing readiness', route: 'eInvoicing', method: 'GET', path: () => `/api/companies/${A()}/e-invoicing`, params: p({ id: A }) },
  { label: 'e-reporting data', route: 'eReporting', method: 'GET', path: () => `/api/companies/${A()}/e-invoicing/e-reporting?from=2026-09-01&to=2026-09-30`, params: p({ id: A }) },
  { label: 'e-invoice statuses', route: 'invoiceEInvoiceStatuses', method: 'GET', path: () => `/api/invoices/${ids.aPostedInvoice}/e-invoice/statuses`, params: p({ id: () => ids.aPostedInvoice }) },
  { label: 'registers', route: 'registers', method: 'GET', path: () => `/api/companies/${A()}/registers`, params: p({ id: A }) },
  { label: 'états individuels IR-PME', route: 'registerSmeStatements', method: 'GET', path: () => `/api/companies/${A()}/registers/sme-statements`, params: p({ id: A }) },
  { label: 'legal mentions', route: 'legalMentions', method: 'GET', path: () => `/api/companies/${A()}/legal-mentions`, params: p({ id: A }) },
  { label: 'company changes', route: 'companyChanges', method: 'GET', path: () => `/api/companies/${A()}/company-changes`, params: p({ id: A }) },
  { label: 'company change', route: 'companyChange', method: 'GET', path: () => `/api/companies/${A()}/company-changes/chg-a`, params: p({ id: A, changeId: () => 'chg-a' }) },
  { label: 'agreements review', route: 'registerAgreements', method: 'GET', path: () => `/api/companies/${A()}/registers/agreements?fiscalYearId=${ids.aFy}`, params: p({ id: A }) },
  { label: 'statutes', route: 'statutes', method: 'GET', path: () => `/api/companies/${A()}/statutes`, params: p({ id: A }) },
  { label: 'late payments', route: 'latePayments', method: 'GET', path: () => `/api/companies/${A()}/late-payments`, params: p({ id: A }) },
  { label: 'capital paid up', route: 'capitalPayUp', method: 'GET', path: () => `/api/companies/${A()}/capital-payup`, params: p({ id: A }) },
  { label: 'dividends', route: 'dividends', method: 'GET', path: () => `/api/companies/${A()}/dividends`, params: p({ id: A }) },
  { label: 'loans', route: 'loans', method: 'GET', path: () => `/api/companies/${A()}/loans?year=2026`, params: p({ id: A }) },
  { label: 'premises', route: 'premises', method: 'GET', path: () => `/api/companies/${A()}/premises?year=2026`, params: p({ id: A }) },
  { label: 'other taxes', route: 'otherTaxes', method: 'GET', path: () => `/api/companies/${A()}/other-taxes?year=2026`, params: p({ id: A }) },
  { label: 'TGAP', route: 'otherTaxesTgap', method: 'GET', path: () => `/api/companies/${A()}/other-taxes/tgap?year=2026`, params: p({ id: A }) },
  { label: 'IFER', route: 'localTaxesIfer', method: 'GET', path: () => `/api/companies/${A()}/local-taxes/ifer?year=2026`, params: p({ id: A }) },
  { label: 'vigilance', route: 'vigilance', method: 'GET', path: () => `/api/companies/${A()}/vigilance`, params: p({ id: A }) },
  { label: 'fees return', route: 'feesReturn', method: 'GET', path: () => `/api/companies/${A()}/fees-return?year=2026`, params: p({ id: A }) },
  { label: 'payroll tax', route: 'payrollTax', method: 'GET', path: () => `/api/companies/${A()}/payroll-tax?year=2026`, params: p({ id: A }) },
  { label: 'local taxes', route: 'localTaxes', method: 'GET', path: () => `/api/companies/${A()}/local-taxes?year=2026`, params: p({ id: A }) },
  { label: 'cash forecast', route: 'cashForecast', method: 'GET', path: () => `/api/cash-forecast?companyId=${A()}&horizon=3&granularity=week` },
  { label: 'cash forecast alert', route: 'cashForecastAlert', method: 'GET', path: () => `/api/cash-forecast/alert?companyId=${A()}` },
  { label: 'cash forecast settings', route: 'cashForecastSettings', method: 'GET', path: () => `/api/companies/${A()}/cash-forecast-settings`, params: p({ id: A }) },
  { label: 'deadline settings', route: 'deadlineSettings', method: 'GET', path: () => `/api/companies/${A()}/deadline-settings`, params: p({ id: A }) },
  { label: 'dashboard deadlines widget', route: 'dashboardWidgets', method: 'GET', path: () => `/api/dashboard/widgets?companyId=${A()}&source=deadlines` },
  { label: 'list expense reports', route: 'expenseReports', method: 'GET', path: () => `/api/expense-reports?companyId=${A()}` },
  { label: 'read own expense report', route: 'expenseReport', method: 'GET', path: () => `/api/expense-reports/${ids.aDraftReport}`, params: p({ id: () => ids.aDraftReport }) },
  { label: 'list expense claimants', route: 'expenseClaimants', method: 'GET', path: () => `/api/expense-claimants?companyId=${A()}` },
  { label: 'list expense category rules', route: 'expenseRules', method: 'GET', path: () => `/api/expense-category-rules?companyId=${A()}` },
  { label: 'list expense receipts', route: 'expenseReceipts', method: 'GET', path: () => `/api/expense-reports/receipts?companyId=${A()}` },
  { label: 'expense meal rule', route: 'expenseMealRule', method: 'GET', path: () => `/api/expense-reports/meal-rule?companyId=${A()}` },
  { label: 'list budgets', route: 'budgets', method: 'GET', path: () => `/api/budgets?companyId=${A()}` },
  { label: 'list analytic axes', route: 'analyticAxes', method: 'GET', path: () => `/api/analytics/axes?companyId=${A()}` },
  { label: 'entry analytics', route: 'entryAnalytics', method: 'GET', path: () => `/api/entries/${ids.aEntry}/analytics`, params: p({ id: () => ids.aEntry }) },
  { label: 'invoice analytics', route: 'invoiceAnalytics', method: 'GET', path: () => `/api/invoices/${ids.aDraftInvoice}/analytics`, params: p({ id: () => ids.aDraftInvoice }) },
  { label: 'expense report analytics', route: 'expenseReportAnalytics', method: 'GET', path: () => `/api/expense-reports/${ids.aValidatedReport}/analytics`, params: p({ id: () => ids.aValidatedReport }) },
  { label: 'analytic report', route: 'analyticReport', method: 'GET', path: () => `/api/reports/analytic?companyId=${A()}&axisId=${ids.aAxis}&fiscalYearId=${ids.aFy}` },
  { label: 'lines to tag', route: 'analyticLines', method: 'GET', path: () => `/api/analytics/lines?companyId=${A()}&axisId=${ids.aAxis}` },
  { label: 'read budget', route: 'budget', method: 'GET', path: () => `/api/budgets/${ids.aBudget}`, params: p({ id: () => ids.aBudget }) },
  { label: 'budget against the books', route: 'budgetReport', method: 'GET', path: () => `/api/budgets/${ids.aBudget}/report`, params: p({ id: () => ids.aBudget }) },
  { label: 'list simple mode expenses', route: 'simpleExpenses', method: 'GET', path: () => `/api/simple/expenses?companyId=${A()}` },
  { label: 'list simple mode income', route: 'simpleExpenses', method: 'GET', path: () => `/api/simple/expenses?companyId=${A()}&side=credit` },
  { label: 'list simple mode entries', route: 'simpleEntries', method: 'GET', path: () => `/api/simple/entries?companyId=${A()}` },
  { label: 'read simple mode settings', route: 'simpleSettings', method: 'GET', path: () => `/api/companies/${A()}/simple-mode-settings`, params: p({ id: A }) },
  { label: 'list detected subscriptions', route: 'subscriptions', method: 'GET', path: () => `/api/subscriptions?companyId=${A()}` },
  { label: 'list management fee conventions', route: 'feeConventions', method: 'GET', path: () => `/api/management-fees/conventions?companyId=${A()}` },
  { label: 'read management fee convention', route: 'feeConvention', method: 'GET', path: () => `/api/management-fees/conventions/${ids.aFeeConvention}`, params: p({ id: () => ids.aFeeConvention }) },
  { label: 'list management fee invoices', route: 'feeInvoices', method: 'GET', path: () => `/api/management-fees/conventions/${ids.aFeeConvention}/invoices`, params: p({ id: () => ids.aFeeConvention }) },
  { label: 'list subsidiaries of a holding', route: 'feeSubsidiaries', method: 'GET', path: () => `/api/management-fees/subsidiaries?companyId=${A()}` },
  { label: 'group view', route: 'groupView', method: 'GET', path: () => `/api/group/view?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group participations', route: 'groupParticipations', method: 'GET', path: () => `/api/group/participations?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space summary', route: 'groupSummary', method: 'GET', path: () => `/api/group/summary?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space alerts', route: 'groupAlerts', method: 'GET', path: () => `/api/group/alerts?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space companies', route: 'groupCompanies', method: 'GET', path: () => `/api/group/companies?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space indicators', route: 'groupIndicators', method: 'GET', path: () => `/api/group/indicators?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space evolution', route: 'groupEvolution', method: 'GET', path: () => `/api/group/evolution?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space treasury', route: 'groupTreasury', method: 'GET', path: () => `/api/group/treasury?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space persons', route: 'groupPersons', method: 'GET', path: () => `/api/group/persons?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space deadlines', route: 'groupDeadlines', method: 'GET', path: () => `/api/group/deadlines?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space transactions', route: 'groupTransactions', method: 'GET', path: () => `/api/group/transactions?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group space ledger', route: 'groupLedger', method: 'GET', path: () => `/api/group/ledger?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group structure', route: 'groupStructure', method: 'GET', path: () => `/api/group/structure?companyId=${A()}` },
  { label: 'group tax and integration', route: 'groupTax', method: 'GET', path: () => `/api/group/tax?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'group simple home', route: 'groupSimpleHome', method: 'GET', path: () => `/api/group/simple-home?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'accounting methods', route: 'accountingMethods', method: 'GET', path: () => `/api/accounting-methods?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'annexe', route: 'annexe', method: 'GET', path: () => `/api/annexe?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'fixed asset forms', route: 'fixedAssetMovements', method: 'GET', path: () => `/api/reports/fixed-asset-movements?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'liasse fiscale', route: 'liasse', method: 'GET', path: () => `/api/reports/liasse?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'liasse answers', route: 'liasseAnswers', method: 'GET', path: () => `/api/reports/liasse/answers?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'list provisions', route: 'provisions', method: 'GET', path: () => `/api/provisions?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'list investment grants', route: 'investmentGrants', method: 'GET', path: () => `/api/investment-grants?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'year-end inventory', route: 'yearEnd', method: 'GET', path: () => `/api/year-end?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'list doubtful receivables', route: 'doubtfulReceivables', method: 'GET', path: () => `/api/provisions/doubtful-receivables?companyId=${A()}&fiscalYearId=${ids.aFy}` },
  { label: 'capital composition', route: 'capitalComposition', method: 'GET', path: () => `/api/reports/capital-composition?companyId=${A()}` },
  // KLEDG-R3-AUTHZ-06: company routes added to the matrix
  { label: 'compare balance sheets', route: 'balanceSheetCompare', method: 'GET', path: () => `/api/companies/${A()}/balance-sheet/compare?currentFiscalYearId=${ids.aFy}&previousFiscalYearId=${ids.aFy}&variant=simplified`, params: p({ id: A }) },
  { label: 'check balance sheet against income statement', route: 'validateIncomeStatement', method: 'GET', path: () => `/api/companies/${A()}/balance-sheet/validate-income-statement?fiscalYearId=${ids.aFy}&variant=simplified`, params: p({ id: A }) },
  { label: 'balance sheet line history', route: 'balanceSheetHistory', method: 'GET', path: () => `/api/companies/${A()}/balance-sheet/config/history?configId=${ids.aBsLine}`, params: p({ id: A }) },
  { label: 'read balance sheet line', route: 'balanceSheetLineOne', method: 'GET', path: () => `/api/companies/${A()}/balance-sheet/config/line/${ids.aBsLine}`, params: p({ id: A, lineId: () => ids.aBsLine }) },
  { label: 'balance sheet templates', route: 'balanceSheetTemplates', method: 'GET', path: () => `/api/companies/${A()}/balance-sheet/config/templates?variant=simplified`, params: p({ id: A }) },
  { label: 'income statement layout', route: 'incomeStatementLayout', method: 'GET', path: () => `/api/companies/${A()}/income-statement/config?variant=simplified`, params: p({ id: A }) },
  { label: 'read income statement line', route: 'incomeStatementLineOne', method: 'GET', path: () => `/api/companies/${A()}/income-statement/config/line/${ids.aIsLine}`, params: p({ id: A, lineId: () => ids.aIsLine }) },
  { label: 'reconciliation context of a transaction', route: 'reconcile', method: 'GET', path: () => `/api/transactions/${ids.aTransaction}/reconcile`, params: p({ id: () => ids.aTransaction }) },
  { label: 'Stripe app availability', route: 'stripeApp', method: 'GET', path: () => `/api/banking/stripe/app?companyId=${A()}` },
  { label: 'ledger archives', route: 'ledgerArchives', method: 'GET', path: () => `/api/companies/${A()}/ledger-archives`, params: p({ id: A }) },
  { label: 'verify ledger archive', route: 'ledgerArchiveVerify', method: 'GET', path: () => `/api/companies/${A()}/ledger-archives/archive-a/verify`, params: p({ id: A, archiveId: () => 'archive-a' }) },
]

/**
 * Reads of company A that do not answer 200 with the seeded data: those that
 * reach the bank (Qonto, Ponto: the call fails locally, closed port), the
 * fee preview of a convention without subsidiary (400) and the file of a
 * vigilance document (a PDF, not JSON) or the draft attestation of the
 * publisher (text). The viewer is let
 * through (not 401 nor 403), the non-member gets a 404, anonymous a 401.
 * KLEDG-R3-AUTHZ-06.
 */
export const READS_LET_THROUGH: Call[] = [
  { label: 'preview management fees', route: 'feePreview', method: 'GET', path: () => `/api/management-fees/conventions/${ids.aFeeConvention}/preview?periodStart=2026-01-01&periodEnd=2026-03-31`, params: p({ id: () => ids.aFeeConvention }) },
  { label: 'read vigilance document file', route: 'vigilanceDocumentFile', method: 'GET', path: () => `/api/companies/${A()}/vigilance/documents/vigdoc-a/file`, params: p({ id: A, documentId: () => 'vigdoc-a' }) },
  { label: 'read Qonto receipt', route: 'qontoReceiptProxy', method: 'GET', path: () => `/api/banking/attachments/unknown-receipt/proxy?companyId=${A()}`, params: () => ({ attachmentId: 'unknown-receipt' }) },
  { label: 'list bank institutions', route: 'bankInstitutions', method: 'GET', path: () => `/api/banking/institutions?companyId=${A()}` },
  { label: 'list Qonto accounts', route: 'qontoAccounts', method: 'GET', path: () => `/api/qonto/accounts?companyId=${A()}` },
  { label: 'list Qonto statements', route: 'qontoStatements', method: 'GET', path: () => `/api/qonto/statements?companyId=${A()}` },
  { label: 'list Qonto statements (body)', route: 'qontoStatements', method: 'POST', path: () => '/api/qonto/statements', body: () => ({ companyId: A() }) },
  { label: 'read Qonto statement', route: 'qontoStatement', method: 'GET', path: () => `/api/qonto/statements/st-1?companyId=${A()}`, params: () => ({ id: 'st-1' }) },
  { label: 'download Qonto statement', route: 'qontoStatementProxy', method: 'GET', path: () => `/api/qonto/statements/st-1/proxy?companyId=${A()}`, params: () => ({ id: 'st-1' }) },
  { label: 'list Qonto receipts of a transaction', route: 'qontoTransactionAttachments', method: 'GET', path: () => `/api/qonto/transactions/${ids.aTransaction}/attachments?companyId=${A()}`, params: p({ id: () => ids.aTransaction }) },
]

/** The user's own dashboard of company A: every member, a viewer included (a preference); non-member 404, anonymous 401. */
export const OWN_PREFERENCES: Call[] = [
  { label: 'save own dashboard layout', route: 'dashboardLayout', method: 'PUT', path: () => `/api/dashboard/layout?companyId=${A()}`, body: () => ({ items: [] }) },
  { label: 'reset own dashboard layout', route: 'dashboardLayout', method: 'DELETE', path: () => `/api/dashboard/layout?companyId=${A()}` },
  { label: 'save own sidebar menu', route: 'sidebarPreferences', method: 'PUT', path: () => `/api/companies/${A()}/sidebar-preferences`, params: p({ id: A }), body: () => ({ hiddenItems: [], hiddenGroups: [] }) },
]

/** The signed-in user leaves company A (any member; tested on its own, it ends the membership). */
export const LEAVE_COMPANY: Call = { label: 'leave company', route: 'membership', method: 'DELETE', path: () => `/api/companies/${A()}/membership`, params: p({ id: A }) }

/** What the accountant must not do. */
export const ACCOUNTANT_FORBIDDEN = new Set([
  'delete company',
  'save e-invoicing settings',
  'update company',
  'read bank credentials',
  'update integration',
  'create integration',
  'integration features',
  'integration synced resources',
  'verify bank credentials',
  'select bank account',
  'connect Qonto',
  'test Qonto connection',
  'verify Qonto credentials',
  'add member',
  'remove member',
  'list invitations',
  'invite member',
  'resend invitation',
  'revoke invitation',
  'reset balance sheet layout',
  'create income statement line',
  'change member role',
  'bulk delete transactions',
  'create establishment',
  'create address',
  'update establishment',
  'delete establishment',
  'create person',
  'rectify person',
  'erase person',
  'create shareholder',
  'update shareholder',
  'delete shareholder',
  'record share movement',
  'cancel last share movement',
  'correct the registration facts of a share transfer',
  'open share register',
  'record company decision',
  'cancel last company decision',
  'save beneficial owner controls',
  'record beneficial owner declaration',
  'record company change',
  'save statutes',
  'record company change formalities',
  'cancel company change',
  'apply company change',
  'record unpaid capital',
  'delete unpaid capital',
  'record capital call',
  'record capital call payment',
  'cancel capital call',
  'prepare capital entry',
  'add tax regime',
  'update tax regime',
  'delete tax regime',
  'update payment terms',
  'update deadline settings',
  'update cash forecast settings',
  'update VAT settings',
  'update invoice numbering',
  'update simple mode settings',
  // KLEDG-R3-AUTHZ-06: bank connections (banking:manage) and report layouts (settings:update)
  'update bank account',
  'choose synced bank accounts',
  'disconnect bank connection',
  'create manual bank account',
  'connect Ponto',
  'read Revolut setup',
  'set up Revolut',
  'authorize Revolut',
  'finish Revolut consent',
  'connect Stripe through the Stripe app',
  'come back from the Stripe app',
  'create balance sheet line through the layout action',
  'snapshot balance sheet line',
  'create balance sheet line',
  'update balance sheet line',
  'delete balance sheet line',
  'save balance sheet template',
  'delete balance sheet template',
  'add income statement layout line',
  'reset income statement layout',
  'update income statement line',
  'delete income statement line',
])

/**
 * Registers the matrix setup in the calling describe (network stubbed, the
 * file's database migrated, the route modules loaded) and returns `reseed`,
 * which empties and seeds that database: every write is attempted on fresh
 * data, so each group seeds before it runs.
 */
export function useMatrix(database: string): () => Promise<void> {
  beforeAll(async () => {
    // No route of the matrix reaches the network: the bank providers point to a closed local port, anything else fails here.
    const realFetch = globalThis.fetch
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return Promise.reject(new TypeError(`fetch failed: ${url.hostname} is not reachable from the matrix`))
      return realFetch(input, init)
    })
    await prepareTestDatabase(database)
    ;({ prisma } = await import('@/lib/prisma'))
    for (const [name, load] of Object.entries(ROUTE_MODULES)) {
      routes[name] = (await load()) as unknown as Record<string, Handler>
    }
  }, 60_000)


  afterAll(async () => {
    vi.unstubAllGlobals()
    await prisma?.$disconnect()
  })

  return async () => {
    await prepareTestDatabase(database)
    await seed()
  }
}
