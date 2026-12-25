/**
 * Read tools of training organisations and of the taxes that follow from
 * an exempt activity (docs/organisme-de-formation.md):
 * - get_vat_deduction_coefficient: the coefficient de déduction of a year,
 *   as GET /api/companies/[id]/vat-deduction;
 * - get_training_report: the bilan pédagogique et financier of a fiscal
 *   year, as GET /api/companies/[id]/training-report;
 * - get_payroll_tax: the taxe sur les salaires of a year, as
 *   GET /api/companies/[id]/payroll-tax.
 * Each checks the company guard with reports:read first. Kledg never files
 * nor pays: the user does on impots.gouv.fr and Mon Activité Formation.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { fromCents } from '@/lib/utils/money'
import { loadVatDeduction } from '@/lib/vat-deduction/load-vat-deduction.service'
import { VAT_DEDUCTION_READ } from '@/lib/vat-deduction/permissions'
import { regularisationLine } from '@/lib/vat-deduction/rules'
import { loadTrainingReport } from '@/lib/training-report/load-training-report.service'
import { bpfMillesime, frameDAccounts } from '@/lib/training-report/compute'
import { TRAINING_REPORT_READ } from '@/lib/training-report/permissions'
import { loadPayrollTax } from '@/lib/payroll-tax/load-payroll-tax.service'
import { PAYROLL_TAX_READ } from '@/lib/payroll-tax/permissions'
import { deductibleVat, deductionCoefficient, payrollTaxPaymentFrequency, trainingReportFrameC, trainingReportFrameD } from '@kledg/law'
import { formatEuros, formatLawDay, inForce, lawToday } from '@/lib/utils/law-format'
import * as Cgi_1679 from '@kledg/law/Cgi_1679'
import * as Cgi_1679_a from '@kledg/law/Cgi_1679_a'
import * as Cgi_231 from '@kledg/law/Cgi_231'
import * as Cgi_231_a from '@kledg/law/Cgi_231_a'
import * as Travail_r6352_23 from '@kledg/law/Travail_r6352_23'
import { date, integer, isoDate, money, textInForce, type Versioned } from '@kledg/law/valeurs'

const euros = (cents: number | null | undefined) => (cents === null || cents === undefined ? null : fromCents(cents))

/** The last full calendar year before `asOf`, whose rules the descriptions quote. */
const lastYear = (asOf: string) => Number(asOf.slice(0, 4)) - 1

/** Coefficient de déduction: its articles and the day the regularisation is due, from @kledg/law. */
function coefficientFigures(asOf: string) {
  const year = lastYear(asOf)
  const coefficient = inForce(deductionCoefficient({ asOf: `${year}-12-31`, use: 'mixed', deductibleTurnoverCents: 1, taxableTurnoverCents: 3 }), 'CGI ann. II art. 206')
  const deductible = inForce(deductibleVat({ asOf: `${year}-12-31`, vatCents: 100, deductionPercent: 50 }), 'CGI ann. II art. 205')
  return { year, coefficientSource: coefficient.sources.map((s) => s.label).join(', '), deductibleSource: deductible.sources.map((s) => s.label).join(', '), settleBy: formatLawDay(coefficient.settleBy) }
}

/**
 * Taxe sur les salaires of a year, from @kledg/law: the articles of the
 * liability, of the VAT group exemption, of the franchise and décote and of
 * the abattement as the law cites them, and the thresholds of the relevés
 * 2501 (CGI ann. III art. 369, 1). The rates and limits of each year are in
 * the result of the tool, from Cgi_231.taxeIndividuelle and Cgi_231.seuils.
 */
function payrollTaxFigures(asOf: string) {
  const year = lastYear(asOf)
  /** The label of an article the tool cites, when a version of it is in force on `day`. */
  const cited = (texteApplicable: Versioned<string>['texteApplicable'], label: string, rule: string, day = asOf) => {
    if (texteApplicable({ dateAppreciationIn: date(day) }).texte.tag === 'AucunTexte') throw new Error(`${rule}: aucune règle de @kledg/law au ${day}`)
    return label
  }
  if (!Cgi_1679_a.abattement({ millesimeIn: integer(year, 'year'), taxeIn: money(0) }).montantConnu) throw new Error(`CGI art. 1679 A: aucune règle de @kledg/law au ${year}-12-31`)
  const frequency = inForce(payrollTaxPaymentFrequency({ asOf, previousYearTaxCents: 0 }), 'CGI ann. III art. 369')
  return {
    year,
    liability: cited(Cgi_231.texteApplicable, 'CGI, art. 231, 1', 'CGI art. 231, 1'),
    vatGroup: cited(Cgi_231_a.texteApplicable, 'CGI, art. 231 A', 'CGI art. 231 A'),
    relief: cited(Cgi_1679.texteApplicable, 'CGI, art. 1679', 'CGI art. 1679'),
    abatement: cited(Cgi_1679_a.texteApplicable, 'CGI, art. 1679 A', 'CGI art. 1679 A', `${year}-12-31`),
    monthlyAbove: formatEuros(frequency.monthlyAboveCents),
    quarterlyFrom: formatEuros(frequency.quarterlyFromCents),
  }
}

/** Next day before which the bilan pédagogique et financier is sent (C. trav. R6352-23). */
function trainingReportBefore(asOf: string): string {
  const year = Number(asOf.slice(0, 4))
  if (!textInForce(Travail_r6352_23, asOf)) throw new Error(`C. trav. R6352-23: aucune règle de @kledg/law au ${asOf}`)
  const deadline = (filingYear: number) => Travail_r6352_23.echeanceBilan({ dateAppreciationIn: date(asOf), anneeDepotIn: integer(filingYear, 'filingYear') })
  const thisYear = deadline(year)
  const next = isoDate(thisYear.dernierJour) >= asOf ? thisYear : deadline(year + 1)
  return formatLawDay(isoDate(next.avantLe))
}
/**
 * The form and the lines of frames C and D of the BPF Kledg fills, from @kledg/law (`trainingReportFrameC`,
 * `trainingReportFrameD`, millésime of lib/training-report): the cerfa as their first source names it, the lines of
 * frame C in the order of the form (numbered lines, then the detail of line 2 by letter).
 */
/** The millésime of the BPF filed this year (`bpfMillesime`: that year's form, else the nearest @kledg/law holds). */
const bpfOfThisYear = () => bpfMillesime(Number(lawToday().slice(0, 4))).millesime

function trainingReportForm(): { cerfa: string; frameCLines: string } {
  const millesime = bpfOfThisYear()
  const frameC = trainingReportFrameC({ millesime, linesCents: {}, turnoverCents: 0 })
  const frameD = trainingReportFrameD({ millesime, trainingChargesCents: 0, trainerSalaries6411Cents: 0, trainingPurchases604Cents: 0, trainingFees6226Cents: 0 })
  if (!frameC.available || !frameD.available) throw new Error(`No frame C or D of the BPF held for the millésime ${millesime}`)
  const cerfa = /cerfa n° [\d*]+/.exec(frameC.sources[0]?.label ?? '')?.[0]
  if (!cerfa) throw new Error('trainingReportFrameC names no cerfa')
  const keys = Object.keys(frameC.lines)
  const numbers = keys.filter((k) => /^\d+$/.test(k)).map(Number).sort((a, b) => a - b)
  const letters = keys.filter((k) => /^[a-z]$/.test(k)).sort()
  return { cerfa, frameCLines: `${numbers[0]} to ${numbers[numbers.length - 1]}, line 2 detailed in ${letters[0]} to ${letters[letters.length - 1]}` }
}

const companyId = z.string().min(1, 'La société est requise').describe('Company id, from list_companies.')

const YearInput = z.object({ companyId, year: z.number().int().min(2000).max(2100).optional().describe('Calendar year; see each tool for the default.') })
const FiscalYearInput = z.object({ companyId, fiscalYearId: z.string().max(64).optional().describe('Fiscal year id, from list_fiscal_years; the last closed one by default.') })

export function registerTrainingReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_vat_deduction_coefficient',
    {
      title: 'Coefficient de déduction de TVA',
      description: describeTool({
        summary:
          `The coefficient de déduction of a company with taxed and exempt operations (training exempt under CGI art. 261, 4, 4° a) for a calendar year (the year before until 24 April, else the current year): mode (full deduction, franchise, coefficient), revenue by class 7 account split into taxable (opens a right to deduct: collected VAT, exports marked taxable), exempt (sales invoice lines marked exempt), to classify (no VAT and no exemption, counted as exempt) and excluded (accounts 71 to 79 by default), the coefficient de taxation rounded up to the whole percent (${coefficientFigures(lawToday()).coefficientSource}, V, 2), the provisional coefficient (from the year before, else the estimate, else the books to date), the definitive one, and the regularisation due with the return of the following year (by ${coefficientFigures(lawToday()).settleBy} for ${coefficientFigures(lawToday()).year}; definitive coefficient x VAT borne - VAT actually deducted in the year, ${coefficientFigures(lawToday()).deductibleSource} and CGI ann. II art. 207, I; the VAT borne must be entered when the coefficient applied changed during the year) with its return line (CA3 ${regularisationLine('CA3', 1).code} or ${regularisationLine('CA3', -1).code}, CA12 ${regularisationLine('CA12', 1).code} or ${regularisationLine('CA12', -1).code}) and the state of its draft.`,
        access: 'read',
        permission: VAT_DEDUCTION_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents; coefficients in whole percents.',
        never: 'changes a setting, posts an entry or files a return.',
      }),
      inputSchema: YearInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(YearInput, raw)
        await guard.require(args.companyId, VAT_DEDUCTION_READ)
        const view = await loadVatDeduction(args.companyId, { year: args.year })
        const r = view.regularisation
        return json({
          year: view.year,
          mode: view.mode,
          partialVatDeduction: view.partialVatDeduction,
          trainingOrganisation: view.trainingOrganisation,
          yearClosed: view.yearClosed,
          revenue: {
            taxable: euros(view.revenue.taxableCents),
            exempt: euros(view.revenue.exemptCents),
            toClassify: euros(view.revenue.toClassifyCents),
            excluded: euros(view.revenue.excludedCents),
            accounts: view.revenue.accounts.map((a) => ({
              account: a.code,
              label: a.label,
              total: euros(a.totalCents),
              taxable: euros(a.taxableCents),
              exempt: euros(a.exemptCents),
              toClassify: euros(a.toClassifyCents),
              excluded: euros(a.excludedCents),
              source: a.source,
              setting: a.setting,
            })),
          },
          taxationPercent: view.taxationPercent,
          provisional: view.provisional,
          definitiveDeductionPercent: view.definitiveDeductionPercent,
          coefficientLine: view.coefficientLine,
          regularisation: {
            deducted: euros(r.deductedCents),
            incurred: euros(r.incurredCents),
            incurredSource: r.incurredSource,
            amount: euros(r.amountCents),
            form: r.form,
            line: r.line,
            deadline: r.deadline,
            entryDate: r.entryDate,
            draft: r.draft,
          },
          settings: { ...view.settings, incurredVat: euros(view.settings.incurredVatCents), incurredVatCents: undefined },
          hints: view.hints,
          sources: view.sources,
          reviewUrl: kledgPageUrl(args.companyId, `coefficient-tva?annee=${view.year}`),
        })
      }),
  )

  server.registerTool(
    'get_training_report',
    {
      title: 'Bilan pédagogique et financier',
      description: describeTool({
        summary:
          `The bilan pédagogique et financier (${trainingReportForm().cerfa}) of a closed fiscal year of a training organisation (Code du travail L6352-11, R6352-22; next due before ${trainingReportBefore(lawToday())}, R6352-23, which allows sending it online on Mon Activité Formation): frame C (origin of the products excluding tax, lines ${trainingReportForm().frameCLines}, total and share of turnover, rounded to the euro) from the revenue accounts (70, 74) and the origin assigned to each customer or account, the revenue left to assign, frame D (charges, of which trainers’ salaries ${frameDAccounts(bpfOfThisYear()).trainerSalaries.join(', ')} and training purchases ${[...frameDAccounts(bpfOfThisYear()).trainingPurchases, ...frameDAccounts(bpfOfThisYear()).trainingFees].join(' and ')}, accounts named by trainingReportFrameDAccounts) from the books unless entered, the frames entered by hand (frames: B distance learning, E trainers, F-1 to F-4 trainees, objectives, one row per speciality code, G entrusted) and the same frames as the form prints them (formFrames, from trainingReportFrameE, trainingReportFrameF and trainingReportFrameG of @kledg/law: hours rounded to the hour, totals (1), (3) and (4), the five main specialities ranked by hours then trainees then code and « Autres spécialités », whether the totals agree and the levels stay within line a, line (5)), proposals for those frames from the books (counts only, never hours, never saved on their own: externalTrainers, the suppliers billed on the training purchases and fees of frame D, for frame E outside; individualTrainees, the customers whose revenue goes to line 9, for frame F-1 d; entrustedProducts, the products of line 10 that frame G matches, whose trainees the books do not hold), the form filled (millesime of the filing year, the year after the closing, else the nearest held, requestedMillesime; a check says when they differ), the consistency checks of the notice, the deadline and the sources.`,
        access: 'read',
        permission: TRAINING_REPORT_READ,
        amounts: 'euros',
        units: 'Frame C and D in whole euros; other amounts in euros with cents; hours rounded to the hour.',
        never: 'files the BPF or changes the books.',
      }),
      inputSchema: FiscalYearInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(FiscalYearInput, raw)
        await guard.require(args.companyId, TRAINING_REPORT_READ)
        const view = await loadTrainingReport(args.companyId, { fiscalYearId: args.fiscalYearId })
        return json({
          trainingOrganisation: view.trainingOrganisation,
          establishments: view.establishments,
          fiscalYear: view.fiscalYear,
          deadline: view.deadline,
          frameC: view.frameC
            ? { lines: view.frameC.lines.map((l) => ({ line: l.line, code: l.code, label: l.label, euros: l.euros })), line2: view.frameC.opcoTotalEuros, total: view.frameC.totalEuros, sharePercent: view.frameC.sharePercent, outsideTraining: view.frameC.outsideEuros, unassigned: euros(view.frameC.unassignedCents) }
            : null,
          frameD: view.frameD,
          revenue: view.revenue.map((r) => ({ account: r.code, customer: r.tiers, amount: euros(r.cents), origin: r.origin, source: r.source })),
          customers: view.customers.map((c) => ({ id: c.id, name: c.name, auxiliaryAccount: c.auxiliaryAccountNumber, origin: c.trainingOrigin, revenue: euros(c.cents) })),
          accountOrigins: view.accountOrigins,
          frames: view.data,
          formFrames: view.frames,
          totals: view.totals,
          checks: view.checks,
          form: view.form,
          proposals: view.proposals
            ? { externalTrainers: view.proposals.externalTrainers, individualTrainees: view.proposals.individualTrainees, entrustedProducts: view.proposals.entrustedProductsEuros }
            : null,
          sources: view.sources,
          reviewUrl: kledgPageUrl(args.companyId, view.fiscalYear ? `bilan-pedagogique-financier?exercice=${view.fiscalYear.id}` : 'bilan-pedagogique-financier'),
        })
      }),
  )

  server.registerTool(
    'get_payroll_tax',
    {
      title: 'Taxe sur les salaires',
      description: describeTool({
        summary:
          `The taxe sur les salaires of a calendar year (current by default): liability on the revenue of the year before (${payrollTaxFigures(lawToday()).liability}; franchise en base not liable), the rapport d’assujettissement from the revenue of the year before (whole percent and smoothing table of BOI-TPS-TS-20-30) or entered, the computation of the 2502 from the annual base of each employee (employeeBases: the payslips of Kledg, CGI art. 231, 1 base kept on each payslip, plus the months outside Kledg entered, less the exempt pay the employer qualified, CGI art. 231 bis; releves: the tax each relevé 2501 pays from the payslips of its month or quarter, limits brought to a twelfth or a quarter, BOI-TPS-TS-30 § 140) entered (bases by bracket at the limits and rates of the year, then the rapport, the franchise and décote of ${payrollTaxFigures(lawToday()).relief} and the association abattement of ${payrollTaxFigures(lawToday()).abatement}; the 2502 of the millésimes held line by line, with its balance: line 18 the relevés 2501 of the year paid, from the bank payments booked to 6311 or 447 that name the tax (from books) else the amounts recorded as paid on the relevé deadlines (from deadlines), plus the surplus the year before carried forward; line 20 to pay, line 21 surplus, lines 22, 22 bis and 23 its use as saved with save_payroll_tax surplus), the single rate overseas, the exemption of a member of a VAT group (${payrollTaxFigures(lawToday()).vatGroup}), the salaries of the books (641, 644) as a check, the frequency of the relevés 2501 from the tax of the year before (monthly above ${payrollTaxFigures(lawToday()).monthlyAbove}, quarterly from ${payrollTaxFigures(lawToday()).quarterlyFrom}), the schedule, the draft and the sources, with the rates and limits of the year.`,
        access: 'read',
        permission: PAYROLL_TAX_READ,
        amounts: 'euros',
        units: 'Amounts in euros; rates in percents.',
        never: 'files a relevé or a declaration, pays, or posts an entry.',
      }),
      inputSchema: YearInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(YearInput, raw)
        await guard.require(args.companyId, PAYROLL_TAX_READ)
        const view = await loadPayrollTax(args.companyId, { year: args.year })
        const c = view.computation
        return json({
          year: view.year,
          covered: view.covered,
          liability: view.liability,
          reference: { year: view.reference.year, withoutDeduction: euros(view.reference.nonDeductibleCents), total: euros(view.reference.totalCents), toClassify: euros(view.reference.toClassifyCents) },
          ratio: view.ratio,
          employees: view.data.employees.map((e) => ({ id: e.id, label: e.label, base: euros(e.baseCents), employeeId: e.employeeId, exemptions: (e.exemptions ?? []).map((x) => ({ kind: x.kind, pay: euros(x.payCents), month: x.month })), sectorId: e.sectorId })),
          sectors: view.sectors
            ? {
                applied: view.sectors.applied,
                commonPay: euros(view.sectors.commonPayCents),
                rows: view.sectors.rows.map((r) => ({ id: r.id, label: r.label, pay: euros(r.payCents), exactRatioPercent: r.exactRatioPercent, ratioPercent: r.ratioPercent, base: r.baseCents === null ? null : euros(r.baseCents) })),
                entered: view.data.sectors.map((x) => ({ id: x.id, label: x.label, totalReceipts: euros(x.totalReceiptsCents), nonDeductibleReceipts: euros(x.nonDeductibleReceiptsCents) })),
              }
            : null,
          employeeBases: view.employeeBases.map((e) => ({ id: e.id, label: e.label, employeeId: e.employeeId, payslips: euros(e.payslipsCents), entered: euros(e.enteredCents), exempt: euros(e.exemptCents), total: euros(e.totalCents) })),
          releves: view.releves.map((r) => ({ period: r.period, dueDate: r.date, base: euros(r.baseCents), tax: euros(r.taxCents) })),
          association: view.data.association,
          territory: view.data.territory,
          vatGroup: view.vatGroup,
          event: view.data.event,
          computation: c
            ? {
                baseA: euros(c.baseCents),
                baseA1: euros(c.firstBracketCents),
                baseA2: euros(c.secondBracketCents),
                taxD0: euros(c.taxBaseCents),
                taxD1: euros(c.taxFirstCents),
                taxD2: euros(c.taxSecondCents),
                gross: euros(c.grossCents),
                ratioPercent: c.ratioPercent,
                afterRatio: euros(c.afterRatioCents),
                franchise: c.franchise,
                decote: euros(c.decoteCents),
                abatement: euros(c.abatementCents),
                due: euros(c.dueCents),
                // Annual regularisation of the higher rates (CGI ann. II art. 143), before the rapport, to the cent
                regularisation: c.regularisation ? { months: c.regularisation.months, increase: euros(c.regularisation.increaseCents) } : null,
                // The columns of the 2502 with distinct sectors: line 13 of each, at its rapport (line H)
                columns: c.columns ? c.columns.map((col) => ({ sectorId: col.sectorId, label: col.label, baseA: euros(col.baseCents), baseA1: euros(col.firstBracketCents), baseA2: euros(col.secondBracketCents), gross: euros(col.grossCents), ratioPercent: col.ratioPercent, afterRatio: euros(col.afterRatioCents) })) : null,
                // Lines 18 to 23 of the 2502 (millésimes held): null for another year
                balance: c.balance
                  ? {
                      line18InstalmentsPaid: euros(c.balance.instalmentsPaidCents),
                      line20ToPay: euros(c.balance.toPayCents),
                      line21Surplus: euros(c.balance.surplusCents),
                      surplusUse: c.balance.surplusUse
                        ? { line22Refund: euros(c.balance.surplusUse.refundCents), line22bisImputation: euros(c.balance.surplusUse.imputationCents), line23CarriedForward: euros(c.balance.surplusUse.carryForwardCents), fullyAllocated: c.balance.surplusUse.fullyAllocated }
                        : null,
                    }
                  : null,
              }
            : null,
          instalmentsPaid: { relevesPaid: euros(view.instalmentsPaid.paidCents), from: view.instalmentsPaid.from, carriedFromLastYear: euros(view.instalmentsPaid.carriedCents) },
          surplus: view.data.surplus ? { refund: euros(view.data.surplus.refundCents), imputation: euros(view.data.surplus.imputationCents), carryForward: euros(view.data.surplus.carryForwardCents) } : null,
          booksSalaries: euros(view.booksSalariesCents),
          enteredBases: euros(view.enteredBasesCents),
          previousYearTax: { amount: euros(view.previous.taxCents), source: view.previous.source },
          frequency: view.frequency,
          schedule: view.schedule,
          draft: view.draft,
          hints: view.hints,
          sources: view.sources,
          reviewUrl: kledgPageUrl(args.companyId, `taxe-sur-les-salaires?annee=${view.year}`),
        })
      }),
  )
}
