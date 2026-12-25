# Coverage of Kledg's rules by @kledg/law

Written by `python3 -I compliance/matrix.py rules` from Kledg's `lib/` (tests left
out). A rule module is a file that holds a constant named like a legal value
(rate, threshold, ceiling, day count, scale) with a number in it, or that cites
a text and computes on amounts or dates. Its status: it imports `@kledg/law`;
a test compares it with `@kledg/law` (allowed for modules a client component
imports); it is set by hand in `kledg-rules.json` (not suited, no rule); or it
is local. A parity test checks a local copy and does not count: client code
calls `@kledg/law` too, with named imports (one rule adds about 15 KB gzipped).
The goal is no local module. A module that imports `@kledg/law` may still hold local
constants: they are listed under it, and counted below.

**175 of 215 rule modules covered (81 %).** 59 constants named like legal values remain in modules that call `@kledg/law`.

| Status | Modules |
|---|---|
| Calls @kledg/law | 131 |
| Not suited | 8 |
| No rule | 36 |
| Local, parity-tested (should call @kledg/law) | 21 |
| Local | 19 |

## Local

- `lib/companies/payment-terms.service.ts`
- `lib/corporate-tax/export-corporate-tax.service.tsx`
- `lib/corporate-tax/law-missing.ts`
- `lib/e-invoicing/load-document.service.ts`
- `lib/late-payments/load-late-payments.service.ts`
- `lib/loans/load-loans.service.ts`: `MAX_SHAREHOLDERS`
- `lib/loans/schemas.ts`
- `lib/mcp/drafts/e-invoicing.ts`
- `lib/mcp/drafts/small-returns.ts`
- `lib/mcp/group-tools.ts`
- `lib/other-taxes/schemas.ts`
- `lib/payroll/dsn/deadline-facts.service.ts`: `MAX_MONTHS`
- `lib/payroll/payslip-layout.ts`
- `lib/payroll/schemas.ts`: `MONTH`
- `lib/pdf/templates/article-117-answer-pdf.tsx`
- `lib/pdf/templates/payslip-pdf.tsx`
- `lib/premises/load-premises.service.ts`: `MAX_SHAREHOLDERS`
- `lib/registers/record-decision.service.ts`
- `lib/simple/expenses-to-review.service.ts`: `HISTORY_DAYS`

## Local, parity-tested (should call @kledg/law)

- `lib/annexe/schemas.ts`
- `lib/e-invoicing/document.ts`
- `lib/e-invoicing/e-reporting.ts`
- `lib/e-invoicing/lifecycle.ts`
- `lib/e-invoicing/load-e-invoicing.service.ts`
- `lib/e-invoicing/validate.ts`
- `lib/fees-return/rules.ts`
- `lib/general-expenses/load-general-expenses.service.ts`: `MAX_SHAREHOLDERS`
- `lib/late-obligations/assess.ts`: `PROJECTION_DAYS`
- `lib/late-payments/documents.ts`
- `lib/late-payments/law-missing.ts`
- `lib/loans/rules.ts`
- `lib/payroll/annual/annual.service.ts`: `DEADLINE_YEARS`
- `lib/payroll/dsn/codes.ts`: `MONTHLY_REPLACEMENT_DAYS_BEFORE_DUE`
- `lib/payroll/dsn/write-dsn.ts`
- `lib/payroll/headcount.service.ts`
- `lib/payroll/pay-period.service.ts`
- `lib/payroll/payroll-settings.service.ts`
- `lib/premises/schemas.ts`
- `lib/registers/share-ledger.ts`
- `lib/remuneration/schemas.ts`: `MAX_CENTS`

## Calls @kledg/law

- `lib/accounting/pcg-labels.ts`: `PARIS_DAY`
- `lib/annexe/build-annexe.ts`
- `lib/annexe/fixed-asset-report.ts`
- `lib/annexe/headcount.ts`
- `lib/approval/auditor.ts`
- `lib/approval/documents/build.ts`
- `lib/approval/equity.ts`
- `lib/approval/get-approval.service.ts`
- `lib/approval/legal-regime.ts`
- `lib/approval/pack.ts`
- `lib/approval/participations-disclosure.ts`
- `lib/approval/size.ts`: `FIRST_THRESHOLDS_DAY`
- `lib/approval/stakes.ts`
- `lib/approval/votes.ts`
- `lib/banking/bank-vat.ts`
- `lib/companies/regime-turnover.ts`
- `lib/companies/siren-lookup.ts`: `ISO_DAY`
- `lib/corporate-tax/acomptes.ts`
- `lib/corporate-tax/adjustments.ts`: `LIST_DAY`
- `lib/corporate-tax/compute.ts`
- `lib/corporate-tax/form-2572.ts`
- `lib/corporate-tax/forms.ts`
- `lib/corporate-tax/international.ts`
- `lib/corporate-tax/non-professional-assets.ts`
- `lib/corporate-tax/partner-interest-rate.ts`: `BOFIP_LIMIT_RATE`
- `lib/corporate-tax/partner-interest.ts`
- `lib/corporate-tax/related-loans.ts`
- `lib/corporate-tax/rules.ts`: `INSTALMENT_THRESHOLDS`
- `lib/corporate-tax/vehicle-depreciation.ts`
- `lib/deadlines/engine.ts`: `INSTALMENT_SCHEDULE_PROBE_CENTS`
- `lib/deadlines/rules.ts`: `CVAE_DECLARATION_CENTS`, `CVAE_INSTALMENT_CENTS`, `CFE_INSTALMENT_CENTS`, `SUMMARY_DAY`, `CA3_VAT_THRESHOLD_CENTS`, `IS_DAYS_DECEMBER`, `IS_DAYS_MARCH`, `SHARE_TRANSFER`, `SHARE_TRANSFER_PARTS`, `WITHHOLDING_DAY`, `COEFFICIENT_SOURCES`, `ROLL_DAYS`
- `lib/declarations/electronic-means.ts`: `RATE_PROBE_CENTS`
- `lib/dividends/law.ts`
- `lib/dividends/load-dividends.service.ts`: `MAX_SHAREHOLDERS`
- `lib/dividends/rules.ts`
- `lib/expense-reports/amounts.ts`
- `lib/expense-reports/categories.ts`: `PCG_LIST_DAY`
- `lib/expense-reports/exploitant-meals.ts`
- `lib/expense-reports/vat-recovery.ts`: `VAT_TOLERANCE_CENTS`
- `lib/fees-return/load-fees-return.service.ts`: `MAX_SHAREHOLDERS`
- `lib/fixed-assets/depreciation-plan.ts`: `ART22_SCAN_DAYS`, `DECLINING_ANNUITY_FIRST_KNOWN_DAY`
- `lib/fixed-assets/disposal.ts`
- `lib/fixed-assets/manage-depreciation-records.service.ts`: `ALLOWANCE_DEBITS_FR`
- `lib/fixed-assets/record-disposal.service.ts`
- `lib/general-expenses/rules.ts`
- `lib/group/export-space.ts`
- `lib/group/tax-integration.ts`
- `lib/import/fec/parser.ts`: `TOLERATED_SENSE`
- `lib/import/fec/plan.ts`
- `lib/investment-grants/schedule.ts`
- `lib/invoices/amounts.ts`
- `lib/invoices/create-in-qonto.service.ts`
- `lib/invoices/form-2494.ts`
- `lib/invoices/non-resident-withholding.ts`: `NON_RESIDENT_THRESHOLD_WORDING`
- `lib/invoices/posting-plan.ts`
- `lib/invoices/reverse-charge.ts`
- `lib/invoices/vat-citations.ts`: `LAST_CGI_DAY`
- `lib/invoices/vat-rates.ts`: `VAT_RATES_HELD_FROM`, `NO_VAT_BP`
- `lib/late-obligations/law.ts`
- `lib/late-payments/legal-interest-rate.ts`
- `lib/late-payments/payment-delays.ts`
- `lib/late-payments/rules.ts`
- `lib/liasse/form-2058c.ts`
- `lib/liasse/form-2065.ts`
- `lib/local-taxes/cfe-check.ts`
- `lib/local-taxes/cfe-declaration.service.tsx`
- `lib/local-taxes/cvae.ts`: `CVAE_INSTALMENT_DISPENSE_CENTS`
- `lib/local-taxes/export-local-taxes.service.tsx`
- `lib/local-taxes/ifer.ts`
- `lib/local-taxes/law-missing.ts`: `BOI_CFE_MINIMUM`, `CFE_MAX_RATE_OF_BASE`
- `lib/mcp/drafts/expense-reports.ts`: `TICKET_CEILING`, `GIFT_CEILING`
- `lib/mcp/drafts/simple-mode.ts`: `GIFT_CEILING`
- `lib/mcp/expense-report-tools.ts`: `TICKET_CEILING`
- `lib/mcp/full-control/settings.ts`
- `lib/mcp/tools.ts`
- `lib/other-taxes/law.ts`
- `lib/other-taxes/rules.ts`
- `lib/other-taxes/tgap-law.ts`
- `lib/other-taxes/tgap.ts`
- `lib/payroll-tax/rules.ts`: `HIGHER_RATES_MONTHS`
- `lib/payroll-tax/sources.ts`
- `lib/payroll/annual/obligations.ts`: `CSA_DSN_MONTH`
- `lib/payroll/annual/rules.ts`: `SAMPLE_DAY`, `OETH_THRESHOLD`, `OETH_RATE_BP`, `PEEC_THRESHOLD`, `PEEC_CONTRIBUTION_BP`
- `lib/payroll/benefits-in-kind.ts`
- `lib/payroll/collective-agreement.ts`
- `lib/payroll/complementary-pension.ts`
- `lib/payroll/compute-payslip.ts`: `FIRST_PAYROLL_MONTH`, `MONTH`
- `lib/payroll/dsn/dsn.service.ts`
- `lib/payroll/end-of-contract-documents.service.ts`
- `lib/payroll/end-of-contract.ts`: `WORKING_DAYS_OF_A_MONTH`
- `lib/payroll/headcount.ts`
- `lib/pcg/assets/depreciation.ts`
- `lib/pdf/templates/corporate-tax-pdf.tsx`
- `lib/premises/law.ts`
- `lib/premises/rules.ts`
- `lib/provisions/rules.ts`: `DEFAULT_ALLOWANCE_ACCOUNTS`
- `lib/provisions/tax.ts`
- `lib/reconciliation/prefill.ts`
- `lib/reconciliation/validation.ts`
- `lib/registers/beneficial-owners.ts`
- `lib/registers/decision-text.ts`
- `lib/registers/sme-statement.ts`
- `lib/registration-duties/law.ts`
- `lib/registration-duties/rules.ts`
- `lib/remuneration/breakdown.ts`
- `lib/remuneration/income-tax.ts`
- `lib/remuneration/rules.ts`: `ASSIETTE_UNIQUE_FIRST_DAY`
- `lib/remuneration/simulate.ts`: `MIN_STEP_CENTS`
- `lib/remuneration/social-contributions.ts`
- `lib/remuneration/sources.ts`
- `lib/reports/capital-composition/compute.ts`
- `lib/reports/third-parties/payment-terms.ts`: `MAX_TERMS_DAYS`, `SAMPLE_DAYS`
- `lib/rules-library/template.ts`: `PCG_LIST_DAY`
- `lib/simple/categories.ts`
- `lib/tax-audit/audit-rules.ts`: `PROBE_DUTIES_CENTS`
- `lib/tax-audit/distribution-inquiry.ts`
- `lib/tax-audit/export-audit-pack.service.ts`
- `lib/tax-audit/law-missing.ts`
- `lib/training-report/compute.ts`
- `lib/vat-deduction/fixed-asset-regularisation.ts`
- `lib/vat-deduction/share.ts`
- `lib/vat-returns/annexes.ts`
- `lib/vat-returns/compute.ts`
- `lib/vat-returns/franchise.ts`
- `lib/vat-returns/imports.ts`
- `lib/vat-returns/instalments.service.ts`: `NOTICE_MONTHS`
- `lib/vat-returns/instalments.ts`
- `lib/vat-returns/oss-return.ts`
- `lib/vigilance/rules.ts`: `EXPIRING_DAYS`
- `lib/year-end/accruals.ts`
- `lib/year-end/foreign-currency.ts`: `CLOSING_RATE_PATTERN`

## Not suited

- `lib/companies/company-wizard.ts`: `MAX_SHAREHOLDERS` (same 24-month practice for the first fiscal year; shareholder count is a product limit)
- `lib/invoices/oss.ts`: `MAX_EU_VAT_RATE_BP` (highest standard rate of the member states (27 %); the other states' laws are not held here)
- `lib/lettering/rules.ts` (which accounts are lettered is bookkeeping practice: PCG 1214-40 and 1214-46 describe the accounts, not lettering)
- `lib/management-fees/rules.ts`: `USUAL_MARKUP_RANGE_BP` (usual markup of 5 to 10 % is administrative practice on intra-group services, not a text)
- `lib/provisions/doubtful-receivables.service.ts`: `OVERDUE_THRESHOLDS` (30, 60 and 90 days are review buckets, not a legal rule)
- `lib/receipts/match-receipt.ts`: `MATCH_THRESHOLD`, `MERCHANT_ONLY_THRESHOLD` (receipt matching scores, a product heuristic)
- `lib/reports/financial-indicators/indicators.ts` (management ratios with no text)
- `lib/simple/asset-lifetimes.ts`: `USUAL_RATES` (usual useful lives are BOFiP (BOI-BIC-AMT-10-40-30), outside the texts held here)

## No rule

- `lib/accounting/fiscal-year-closure/close-fiscal-year.service.ts` (books the closing and opening entries; the result in euros is a display conversion)
- `lib/accounting/services/entry-lifecycle.service.ts` (entry workflow; cites the texts on records, computes no legal value)
- `lib/annexe/get-annexe.service.ts` (loads the annex; converts a rate for display)
- `lib/approval/schemas.ts`: `MAX_SHARE_CATEGORIES` (input schema; MAX_SHARE_CATEGORIES is a form limit, the legal quorums are votes.ts's (@kledg/law))
- `lib/budgets/report.ts` (budget variance, a management figure)
- `lib/cash-forecast/flows.ts`: `CADENCE_MONTHS` (cadence of recurring flows)
- `lib/corporate-tax/checks.ts` (messages on figures computed elsewhere, by @kledg/law)
- `lib/corporate-tax/deadline-links.ts`: `CORPORATE_TAX_DEADLINE_PATTERN` (links deadlines to the page; a pattern, no value)
- `lib/corporate-tax/load-corporate-tax.service.ts`: `MAX_SHAREHOLDERS` (loads the worksheet; MAX_SHAREHOLDERS is a query bound, the deadlines come from the calendar)
- `lib/corporate-tax/record-corporate-tax.service.ts` (stores the user's answers within input bounds)
- `lib/deadlines/load-deadlines.service.ts`: `WIDGET_HORIZON_DAYS` (loads the facts; the rules are in engine.ts)
- `lib/fixed-assets/create-fixed-asset.service.ts` (stores an asset; the rules are in plan-rules.ts and depreciation-plan.ts)
- `lib/fixed-assets/depreciation-entries.ts` (books the allowances depreciation-plan.ts computes)
- `lib/invoices/manage-invoices.service.ts` (invoice workflow; the rules are in vat-rates.ts, status.ts, reverse-charge.ts and vat-regime-on.ts)
- `lib/invoices/stripe-mapping.ts` (converts Stripe's tax percentages to basis points)
- `lib/liasse/get-liasse.service.ts` (loads the liasse; converts a share percentage)
- `lib/local-taxes/load-local-taxes.service.ts` (loads the page; the rules are in cfe.ts and cvae.ts)
- `lib/management-fees/compute.ts` (invoice line rounding of a contractual fee)
- `lib/mcp/corporate-tax-tools.ts` (tool output in euros)
- `lib/mcp/full-control/chart.ts` (upload size limit)
- `lib/mcp/full-control/invoices.ts` (upload size limit)
- `lib/mcp/full-control/year-end.ts` (tool descriptions and unit conversions)
- `lib/mcp/remuneration-tools.ts` (tool output in euros)
- `lib/mcp/views/builders.ts` (view formatting)
- `lib/payroll-tax/load-payroll-tax.service.ts` (converts a typed percentage)
- `lib/payroll-tax/schemas.ts` (input validation of typed percentages)
- `lib/remuneration/load-remuneration.service.ts`: `MAX_SHAREHOLDERS` (loads the simulator inputs)
- `lib/reports/get-monthly-pnl.service.ts`: `MAX_PNL_MONTHS`, `DEFAULT_PNL_MONTHS` (report window in months)
- `lib/rules-library/catalog/sources.ts` (labels and links of sources)
- `lib/vat-deduction/coefficient.ts` (loads the coefficients; the rules are in rules.ts)
- `lib/vat-deduction/load-vat-deduction.service.ts` (loads the coefficients; the rules are in rules.ts and fixed-asset-regularisation.ts)
- `lib/vat-deduction/prepare-fixed-asset-regularisation.service.ts` (drafts the entries fixed-asset-regularisation.ts computes)
- `lib/vat-returns/load-vat-return.service.ts`: `DEADLINE_HORIZON_DAYS` (loads the return; DEADLINE_HORIZON_DAYS is how far ahead the calendar is read)
- `lib/vat-returns/periods.ts` (months and quarters of the periods vatFilingAt (deadline engine) decides)
- `lib/vat-returns/record-vat-filing.service.ts` (records a filing; the rules are in compute.ts and checks.ts)
- `lib/year-end/set-closing-rate.service.ts`: `CLOSING_RATE_INVALID` (stores a closing rate; CLOSING_RATE_INVALID is an error message)
