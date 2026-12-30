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
constants: they are listed under it, and counted below unless `kledg-rules.json`
classifies them (product, technical, labels, no-text: their status follows them).

**201 of 203 rule modules covered (99 %).** 0 constants named like legal values remain in modules that call `@kledg/law` (30 more classified as kept).

| Status | Modules |
|---|---|
| Calls @kledg/law | 123 |
| Not suited | 12 |
| No rule | 66 |
| Local, parity-tested (should call @kledg/law) | 2 |

## Local, parity-tested (should call @kledg/law)

- `lib/e-invoicing/load-e-invoicing.service.ts`
- `lib/payroll/annual/annual.service.ts`: `DEADLINE_YEARS`

## Calls @kledg/law

- `lib/accounting/pcg-labels.ts`: `PARIS_DAY` (technical: date formatter of the Paris day)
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
- `lib/approval/size.ts`
- `lib/approval/stakes.ts`
- `lib/approval/votes.ts`
- `lib/banking/bank-vat.ts`
- `lib/companies/regime-turnover.ts`
- `lib/companies/siren-lookup.ts`: `ISO_DAY` (technical: format check of a yyyy-mm-dd day)
- `lib/corporate-tax/acomptes.ts`
- `lib/corporate-tax/adjustments.ts`: `LIST_DAY` (technical: day the list of accounts of PCG art. 1121-1 is read on to name the accounts; the fiscal years before it read the list of art. 932-1)
- `lib/corporate-tax/compute.ts`
- `lib/corporate-tax/form-2572.ts`
- `lib/corporate-tax/forms.ts`
- `lib/corporate-tax/international.ts`
- `lib/corporate-tax/non-professional-assets.ts`
- `lib/corporate-tax/partner-interest-rate.ts`: `BOFIP_LIMIT_RATE` (labels: citation of the BOFiP doctrine on the monthly weighting)
- `lib/corporate-tax/partner-interest.ts`
- `lib/corporate-tax/related-loans.ts`
- `lib/corporate-tax/rules.ts`: `INSTALMENT_THRESHOLDS` (labels: wording of an error message)
- `lib/corporate-tax/vehicle-depreciation.ts`
- `lib/deadlines/engine.ts`
- `lib/deadlines/rules.ts`: `SUMMARY_DAY` (product: the day the summaries are written (today)), `WITHHOLDING_DAY` (product: fixed sample day of the withholding summaries), `COEFFICIENT_SOURCES` (technical: citation of CGI ann. II art. 206 on a fixed day)
- `lib/dividends/law.ts`
- `lib/dividends/load-dividends.service.ts`: `MAX_SHAREHOLDERS` (product: bound of the query)
- `lib/dividends/rules.ts`
- `lib/e-invoicing/validate.ts`
- `lib/expense-reports/amounts.ts`
- `lib/expense-reports/categories.ts`: `PCG_LIST_DAY` (product: fixed day for the static catalogue check (Pcg_1121_1 starts 2025-01-01))
- `lib/expense-reports/exploitant-meals.ts`
- `lib/expense-reports/vat-recovery.ts`: `VAT_TOLERANCE_CENTS` (product: rounding gap allowed between a typed VAT and the computed one)
- `lib/fees-return/load-fees-return.service.ts`: `MAX_SHAREHOLDERS` (product: bound of the query)
- `lib/fixed-assets/depreciation-plan.ts`
- `lib/fixed-assets/disposal.ts`
- `lib/fixed-assets/manage-depreciation-records.service.ts`: `ALLOWANCE_DEBITS_FR` (labels: French list of the accounts @kledg/law names)
- `lib/general-expenses/rules.ts`
- `lib/group/export-space.ts`
- `lib/group/tax-integration.ts`
- `lib/import/fec/parser.ts`: `TOLERATED_SENSE` (product: spellings of the Sens column Kledg accepts beyond the article)
- `lib/import/fec/plan.ts`
- `lib/investment-grants/schedule.ts`
- `lib/invoices/create-in-qonto.service.ts`
- `lib/invoices/form-2494.ts`
- `lib/invoices/posting-plan.ts`
- `lib/invoices/reverse-charge.ts`
- `lib/invoices/vat-citations.ts`: `LAST_CGI_DAY` (technical: the day before Ordonnance_2025_1247_49.entreeEnVigueur, read from the law)
- `lib/invoices/vat-rates.ts`: `NO_VAT_BP` (product: the 0 Kledg writes for a line without VAT)
- `lib/late-payments/legal-interest-rate.ts`
- `lib/late-payments/payment-delays.ts`
- `lib/late-payments/rules.ts`
- `lib/liasse/form-2058c.ts`
- `lib/liasse/form-2065.ts`
- `lib/loans/rules.ts`
- `lib/local-taxes/cfe-check.ts`
- `lib/local-taxes/cfe-declaration.service.tsx`
- `lib/local-taxes/cvae.ts`
- `lib/local-taxes/export-local-taxes.service.tsx`
- `lib/local-taxes/ifer.ts`
- `lib/local-taxes/law-missing.ts`: `BOI_CFE_MINIMUM` (labels: citation of the BOFiP doctrine), `CFE_MAX_RATE_OF_BASE` (no-text: sanity bound; no text gives the national average rate or the additional rates)
- `lib/mcp/full-control/settings.ts`
- `lib/mcp/tools.ts`
- `lib/other-taxes/rules.ts`
- `lib/other-taxes/tgap-law.ts`
- `lib/other-taxes/tgap.ts`
- `lib/payroll-tax/rules.ts`: `HIGHER_RATES_MONTHS` (product: Kledg holds one territory a year, so the higher rates apply to twelve months or none)
- `lib/payroll-tax/sources.ts`
- `lib/payroll/annual/obligations.ts`
- `lib/payroll/annual/rules.ts`: `SAMPLE_DAY` (product: sample day of the calendar summaries)
- `lib/payroll/collective-agreement.ts`
- `lib/payroll/complementary-pension.ts`
- `lib/payroll/compute-payslip.ts`: `FIRST_PAYROLL_MONTH` (product: first month Kledg computes), `MONTH` (technical: format check of a yyyy-mm month)
- `lib/payroll/dsn/dsn.service.ts`
- `lib/payroll/end-of-contract-documents.service.ts`
- `lib/payroll/end-of-contract.ts`: `WORKING_DAYS_OF_A_MONTH` (product: stand-in schedule; L3141-24 sets no number)
- `lib/payroll/headcount.service.ts`
- `lib/payroll/headcount.ts`
- `lib/pcg/assets/depreciation.ts`
- `lib/pdf/templates/corporate-tax-pdf.tsx`
- `lib/premises/law.ts`
- `lib/premises/rules.ts`
- `lib/provisions/rules.ts`: `DEFAULT_ALLOWANCE_ACCOUNTS` (product: Kledg's default account of each category, checked against the PCG)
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
- `lib/remuneration/rules.ts`
- `lib/remuneration/simulate.ts`: `MIN_STEP_CENTS` (technical: step of the optimiser)
- `lib/remuneration/social-contributions.ts`
- `lib/remuneration/sources.ts`
- `lib/reports/capital-composition/compute.ts`
- `lib/reports/third-parties/payment-terms.ts`: `MAX_TERMS_DAYS` (product: bound on typing errors, not a legal cap), `SAMPLE_DAYS` (product: invoice days the terms are tried on)
- `lib/rules-library/template.ts`: `PCG_LIST_DAY` (product: fixed day for the static catalogue check (Pcg_1121_1 starts 2025-01-01))
- `lib/simple/categories.ts`
- `lib/tax-audit/audit-rules.ts`
- `lib/tax-audit/export-audit-pack.service.ts`
- `lib/tax-audit/law-missing.ts`
- `lib/training-report/compute.ts`
- `lib/vat-deduction/fixed-asset-regularisation.ts`
- `lib/vat-deduction/share.ts`
- `lib/vat-returns/annexes.ts`
- `lib/vat-returns/compute.ts`
- `lib/vat-returns/franchise.ts`
- `lib/vat-returns/imports.ts`
- `lib/vat-returns/instalments.service.ts`
- `lib/vat-returns/instalments.ts`
- `lib/vat-returns/oss-return.ts`
- `lib/vigilance/rules.ts`: `EXPIRING_DAYS` (product: days before the end of validity a document shows as expiring)
- `lib/year-end/accruals.ts`
- `lib/year-end/foreign-currency.ts`: `CLOSING_RATE_PATTERN` (technical: format check of a closing rate)

## Not suited

- `lib/companies/company-wizard.ts`: `MAX_SHAREHOLDERS` (same 24-month practice for the first fiscal year; shareholder count is a product limit)
- `lib/corporate-tax/law-missing.ts` (splits the minoration of CIBS art. L421-111 between the CO2 and pollutant tax lines, CO2 first: no text sets it (the amount due is companyBorneVehicleMinoration's))
- `lib/e-invoicing/lifecycle.ts` (splits each payment over the invoice's rates in proportion of their amounts: CGI ann. II art. 242 nonies P asks the amount received by rate (Cgian2_242_nonies_p.donneesDePaiement) and sets no split; the statuses come from law-missing.ts (@kledg/law))
- `lib/invoices/oss.ts`: `MAX_EU_VAT_RATE_BP` (highest standard rate of the member states (27 %); the other states' laws are not held here)
- `lib/late-payments/law-missing.ts` (the ECB main refinancing rate is published by the ECB (OJEU C series), not a text held here; Ccom_l441_10.tauxPenalitesRetard takes it as input)
- `lib/lettering/rules.ts` (which accounts are lettered is bookkeeping practice: PCG 1214-40 and 1214-46 describe the accounts, not lettering)
- `lib/management-fees/rules.ts`: `USUAL_MARKUP_RANGE_BP` (usual markup of 5 to 10 % is administrative practice on intra-group services, not a text)
- `lib/payroll/dsn/codes.ts`: `MONTHLY_REPLACEMENT_DAYS_BEFORE_DUE` (DSN codes of the cahier technique; MONTHLY_REPLACEMENT_DAYS_BEFORE_DUE is its window for a replacement (CT 1.4.3.3), no legal text; the due date is Securite_sociale_r133_14 (@kledg/law))
- `lib/provisions/doubtful-receivables.service.ts`: `OVERDUE_THRESHOLDS` (30, 60 and 90 days are review buckets, not a legal rule)
- `lib/receipts/match-receipt.ts`: `MATCH_THRESHOLD`, `MERCHANT_ONLY_THRESHOLD` (receipt matching scores, a product heuristic)
- `lib/reports/financial-indicators/indicators.ts` (management ratios with no text)
- `lib/simple/asset-lifetimes.ts`: `USUAL_RATES` (usual useful lives are BOFiP (BOI-BIC-AMT-10-40-30), outside the texts held here)

## No rule

- `lib/accounting/fiscal-year-closure/close-fiscal-year.service.ts` (books the closing and opening entries; the result in euros is a display conversion)
- `lib/accounting/services/entry-lifecycle.service.ts` (entry workflow; cites the texts on records, computes no legal value)
- `lib/annexe/get-annexe.service.ts` (loads the annex; converts a rate for display)
- `lib/annexe/schemas.ts` (input schema of the annex answers; computes no legal value)
- `lib/approval/schemas.ts`: `MAX_SHARE_CATEGORIES` (input schema; MAX_SHARE_CATEGORIES is a form limit, the legal quorums are votes.ts's (@kledg/law))
- `lib/budgets/report.ts` (budget variance, a management figure)
- `lib/cash-forecast/flows.ts`: `CADENCE_MONTHS` (cadence of recurring flows)
- `lib/companies/payment-terms.service.ts` (stores the payment terms within input bounds; the caps of C. com. L441-10 are warned by lib/reports/third-parties/payment-terms.ts)
- `lib/corporate-tax/checks.ts` (messages on figures computed elsewhere, by @kledg/law)
- `lib/corporate-tax/deadline-links.ts`: `CORPORATE_TAX_DEADLINE_PATTERN` (links deadlines to the page; a pattern, no value)
- `lib/corporate-tax/export-corporate-tax.service.tsx` (writes the worksheet as a PDF or a CSV; the figures come from load-corporate-tax.service.ts)
- `lib/corporate-tax/load-corporate-tax.service.ts`: `MAX_SHAREHOLDERS` (loads the worksheet; MAX_SHAREHOLDERS is a query bound, the deadlines come from the calendar)
- `lib/corporate-tax/record-corporate-tax.service.ts` (stores the user's answers within input bounds)
- `lib/deadlines/load-deadlines.service.ts`: `WIDGET_HORIZON_DAYS` (loads the facts; the rules are in engine.ts)
- `lib/e-invoicing/document.ts` (types of the outbound e-invoice and the EN 16931 number formats)
- `lib/e-invoicing/e-reporting.ts` (aggregates the e-reporting data; the periods, due days and transaction categories come from law-missing.ts (@kledg/law))
- `lib/e-invoicing/load-document.service.ts` (loads the invoice for the writers; converts quantities to thousandths)
- `lib/fees-return/rules.ts` (reads the fees paid in the year from the entries (lettering, then first in, first out); the fee categories come from law-missing.ts (@kledg/law))
- `lib/fixed-assets/create-fixed-asset.service.ts` (stores an asset; the rules are in plan-rules.ts and depreciation-plan.ts)
- `lib/fixed-assets/depreciation-entries.ts` (books the allowances depreciation-plan.ts computes)
- `lib/general-expenses/load-general-expenses.service.ts`: `MAX_SHAREHOLDERS` (loads the worksheet; MAX_SHAREHOLDERS is a query bound)
- `lib/invoices/manage-invoices.service.ts` (invoice workflow; the rules are in vat-rates.ts, status.ts, reverse-charge.ts and vat-regime-on.ts)
- `lib/invoices/stripe-mapping.ts` (converts Stripe's tax percentages to basis points)
- `lib/late-obligations/assess.ts`: `PROJECTION_DAYS` (assesses the risk with the rules law.ts calls (@kledg/law); PROJECTION_DAYS are the days after today the page projects)
- `lib/late-payments/documents.ts` (writes the reminder letter; the rates and periods come from rules.ts (@kledg/law))
- `lib/late-payments/load-late-payments.service.ts` (loads the late invoices; the penalties come from rules.ts (@kledg/law))
- `lib/liasse/get-liasse.service.ts` (loads the liasse; converts a share percentage)
- `lib/loans/load-loans.service.ts`: `MAX_SHAREHOLDERS` (loads the loans register; MAX_SHAREHOLDERS is a query bound)
- `lib/loans/schemas.ts` (input schema of the loans)
- `lib/local-taxes/load-local-taxes.service.ts` (loads the page; the rules are in cfe.ts and cvae.ts)
- `lib/management-fees/compute.ts` (invoice line rounding of a contractual fee)
- `lib/mcp/corporate-tax-tools.ts` (tool output in euros)
- `lib/mcp/drafts/e-invoicing.ts` (tool input in euros converted to cents)
- `lib/mcp/drafts/small-returns.ts` (tool descriptions; the base64 size bound of an upload)
- `lib/mcp/full-control/chart.ts` (upload size limit)
- `lib/mcp/full-control/invoices.ts` (upload size limit)
- `lib/mcp/full-control/year-end.ts` (tool descriptions and unit conversions)
- `lib/mcp/remuneration-tools.ts` (tool output in euros)
- `lib/mcp/views/builders.ts` (view formatting)
- `lib/other-taxes/schemas.ts` (input schema of the vehicle and other taxes)
- `lib/payroll-tax/load-payroll-tax.service.ts` (converts a typed percentage)
- `lib/payroll-tax/schemas.ts` (input validation of typed percentages)
- `lib/payroll/dsn/deadline-facts.service.ts`: `MAX_MONTHS` (loads the DSN months for the deadlines; MAX_MONTHS is a query bound)
- `lib/payroll/dsn/write-dsn.ts` (writes the DSN file of the cahier technique; the amounts come from the payslips (compute-payslip.ts, @kledg/law))
- `lib/payroll/pay-period.service.ts` (workflow of the pay months; the payslips are computed by compute-payslip.ts (@kledg/law))
- `lib/payroll/payroll-settings.service.ts` (stores the payroll settings within input bounds)
- `lib/payroll/payslip-layout.ts` (lays the payslip lines out in the order and with the labels of the model (arrêté du 25 février 2016); the amounts come from compute-payslip.ts (@kledg/law))
- `lib/payroll/schemas.ts`: `MONTH` (input schema of the payroll; MONTH is a month pattern)
- `lib/pdf/templates/article-117-answer-pdf.tsx` (PDF of the answer; amounts in euros for display)
- `lib/pdf/templates/payslip-pdf.tsx` (PDF of the payslip; amounts in euros for display)
- `lib/premises/load-premises.service.ts`: `MAX_SHAREHOLDERS` (loads the premises; MAX_SHAREHOLDERS is a query bound)
- `lib/premises/schemas.ts` (input schema of the premises and their real-estate taxes)
- `lib/registers/record-decision.service.ts` (records a decision; the capital is the shares times the nominal)
- `lib/registers/share-ledger.ts` (movements and holdings of the share register; the percentages are an arithmetic split (largest remainder))
- `lib/remuneration/load-remuneration.service.ts`: `MAX_SHAREHOLDERS` (loads the simulator inputs)
- `lib/remuneration/schemas.ts`: `MAX_CENTS` (input schema of the simulator; MAX_CENTS is an input bound, the rules are in the modules that call @kledg/law)
- `lib/reports/get-monthly-pnl.service.ts`: `MAX_PNL_MONTHS`, `DEFAULT_PNL_MONTHS` (report window in months)
- `lib/rules-library/catalog/sources.ts` (labels and links of sources)
- `lib/simple/expenses-to-review.service.ts`: `HISTORY_DAYS` (loads the transactions to review; HISTORY_DAYS is how far back the reconciliations are read)
- `lib/vat-deduction/coefficient.ts` (loads the coefficients; the rules are in rules.ts)
- `lib/vat-deduction/load-vat-deduction.service.ts` (loads the coefficients; the rules are in rules.ts and fixed-asset-regularisation.ts)
- `lib/vat-deduction/prepare-fixed-asset-regularisation.service.ts` (drafts the entries fixed-asset-regularisation.ts computes)
- `lib/vat-returns/load-vat-return.service.ts`: `DEADLINE_HORIZON_DAYS` (loads the return; DEADLINE_HORIZON_DAYS is how far ahead the calendar is read)
- `lib/vat-returns/periods.ts` (months and quarters of the periods vatFilingAt (deadline engine) decides)
- `lib/vat-returns/record-vat-filing.service.ts` (records a filing; the rules are in compute.ts and checks.ts)
- `lib/year-end/set-closing-rate.service.ts`: `CLOSING_RATE_INVALID` (stores a closing rate; CLOSING_RATE_INVALID is an error message)
