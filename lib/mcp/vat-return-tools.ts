/**
 * Read tool of the VAT return worksheet (lib/vat-returns,
 * docs/declarations-tva.md): get_vat_return. Same rule as
 * GET /api/companies/[id]/vat-returns: the company guard with
 * VAT_RETURN_READ (reports:read), then the service computes the CA3 or the
 * CA12 of a period from the validated entries, with the form line numbers,
 * the checks and what stays to fill by hand. Kledg prepares; the user
 * files the return on impots.gouv.fr.
 *
 * get_oss_return: the OSS return of a quarter (GET .../vat-returns/oss,
 * oss-return.service.ts, #190), same right.
 *
 * get_eu_statements: the états récapitulatifs of a month (GET
 * .../vat-returns/eu-statements, eu-statements.service.ts), same right.
 *
 * get_eu_vat_refund: the refund claim of the VAT paid in another member
 * state for a year (GET .../vat-returns/eu-vat-refund,
 * eu-vat-refund.service.ts), same right.
 *
 * get_eu_goods_register: the register of goods moved with another member
 * state without a sale (GET .../vat-returns/eu-goods-register,
 * eu-goods-register.service.ts), same right.
 *
 * get_vat_stock_regularisations: the events on stock and services whose
 * VAT was deducted (GET .../vat-returns/stock-regularisations,
 * stock-regularisations.service.ts), same right.
 *
 * get_vat_instalments: the July and December instalments of the réel
 * simplifié of a year (GET .../vat-returns/instalments,
 * instalments.service.ts), same right.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { loadVatReturn } from '@/lib/vat-returns/load-vat-return.service'
import { loadOssReturn } from '@/lib/vat-returns/oss-return.service'
import { loadEuStatements } from '@/lib/vat-returns/eu-statements.service'
import { loadEuGoodsRegister } from '@/lib/vat-returns/eu-goods-register.service'
import { loadStockRegularisations } from '@/lib/vat-returns/stock-regularisations.service'
import type { StockRegularisationResult } from '@/lib/vat-returns/stock-regularisations'
import { loadEuVatRefund } from '@/lib/vat-returns/eu-vat-refund.service'
import { loadVatInstalments } from '@/lib/vat-returns/instalments.service'
import { PERIOD_KEY_PATTERN } from '@/lib/vat-returns/periods'
import { CA12_LINES, CA3_LINES } from '@/lib/vat-returns/forms'
import { VAT_RETURN_READ } from '@/lib/vat-returns/permissions'
import { fromCents } from '@/lib/utils/money'
import { lawToday } from '@/lib/utils/law-format'
import * as Cgi_298_sexdecies_g from '@kledg/law/Cgi_298_sexdecies_g'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'

const euros = (cents: number | null) => (cents === null ? null : fromCents(cents))

/** Years after its due date an OSS quarter can be corrected (CGI art. 298 sexdecies G, VI, modificationDeclaration of @kledg/law). */
function ossCorrectionYears(asOf: string): number {
  const initialDueDate = `${asOf.slice(0, 4)}-01-31`
  if (!textInForce(Cgi_298_sexdecies_g, asOf)) throw new Error(`CGI art. 298 sexdecies G: aucune règle de @kledg/law au ${asOf}`)
  const deadline = Cgi_298_sexdecies_g.modificationDeclaration({ dateAppreciationIn: date(asOf), dateLimiteInitialeIn: date(initialDueDate) })
  return Number(isoDate(deadline.dateLimiteModification).slice(0, 4)) - Number(initialDueDate.slice(0, 4))
}

/** The account of the VAT to pay (PCG art. 1214-44, Pcg_1214_44.liquidation). */
const VAT_TO_PAY = String(Pcg_1214_44.liquidation({}).compteDeLaTaxeAVerser)


/** An event on stock or services as the tools return it (stockRegularisationOf of compute.ts, Cibs_l211_45.consommationFinale, Cibs_l221_17.disparition, Cibs_l224_8.complementOuMinoration of @kledg/law). */
export const stockRegularisationOut = (e: StockRegularisationResult) => ({
  id: e.id,
  eventOn: e.eventOn,
  kind: e.kind,
  cause: e.cause,
  proven: e.proven,
  proof: e.proof,
  description: e.description,
  deductedVat: fromCents(e.vatCents),
  lawHeld: e.held,
  regime: e.regime,
  due: e.due,
  exempt: e.exempt,
  repayment: fromCents(e.repaymentCents),
  additionalDeduction: fromCents(e.additionalDeductionCents),
  deemedSupply: e.deemedSupply,
  deadline: e.deadline,
  chargeableOn: e.chargeableOn,
  ca3Line: e.ca3Line,
  ca12Line: e.ca12Line,
  explanation: e.explanation,
  entry: e.entry,
  sources: e.sources.map((s) => s.label),
})

const InputSchema = z.object({
  companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.'),
  period: z.string().regex(PERIOD_KEY_PATTERN, 'Période invalide : aaaa-mm, aaaa-Tn ou aaaa.').optional().describe('yyyy-mm, yyyy-Tn or yyyy; the return due next by default. A CA12 of an exercice that does not end on 31 December, or of a start or end period of the régime simplifié, has the key listed by get_vat_return (exercice-yyyy-mm-dd, periode-yyyy-mm-dd-yyyy-mm-dd).'),
})

const OssInputSchema = z.object({
  companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.'),
  quarter: z.string().regex(/^\d{4}-T[1-4]$/, 'Trimestre invalide\u00a0: aaaa-Tn').optional().describe('yyyy-Tn; the last quarter ended by default.'),
})

const EuStatementsInputSchema = z.object({
  companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.'),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois invalide\u00a0: aaaa-mm').optional().describe('yyyy-mm; the month before today by default.'),
})

export function registerVatReturnReadTools(server: McpServer, guard: CompanyGuard) {
  const EuVatRefundInputSchema = z.object({
    companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.'),
    year: z.number().int().min(2018).max(2100).optional().describe('Calendar year of the purchases; the previous year by default (its claim is due by 30 September).'),
  })
  server.registerTool(
    'get_eu_vat_refund',
    {
      title: 'Remboursement de la TVA payée dans un autre État membre',
      description: describeTool({
        summary:
          'Prepares the refund claim of the VAT paid in another member state (directive 2008/9/CE, CGI art. 242-0 M to 242-0 R of annexe II, CGI art. 289 D with the modules of @kledg/law) for a calendar year: the validated purchase invoices flagged with that state\'s VAT (booked to the receivable account returned, not deducted in France), per member state with the VAT, the minimum of the claim, whether it is reached and, per invoice, whether its copy goes with the claim; the last day to claim (30 September of the next year) and whether the company claims through the French portal. Kledg never files: the user files on impots.gouv.fr.',
        access: 'read',
        permission: VAT_RETURN_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'files or submits a claim, posts an entry or changes the books.',
      }),
      inputSchema: EuVatRefundInputSchema,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(EuVatRefundInputSchema, raw)
        await guard.require(args.companyId, VAT_RETURN_READ)
        const view = await loadEuVatRefund(args.companyId, { year: args.year })
        return json({
          year: view.year,
          hasForeignVat: view.hasForeignVat,
          account: view.account,
          claim: view.claim
            ? {
                canClaim: view.claim.canClaim,
                lastDay: view.claim.lastDay,
                vat: fromCents(view.claim.vatCents),
                countries: view.claim.countries.map((c) => ({
                  country: c.country,
                  vat: fromCents(c.vatCents),
                  minimum: fromCents(c.minimumCents),
                  minimumReached: c.minimumReached,
                  invoices: c.invoices.map((i) => ({ number: i.number, supplier: i.supplier, day: i.day, base: fromCents(i.baseCents), vat: fromCents(i.vatCents), creditNote: i.creditNote, copyRequired: i.copyRequired })),
                })),
                sources: view.claim.sources.map((s) => s.label),
              }
            : null,
          reviewUrl: kledgPageUrl(args.companyId, 'declarations-tva'),
        })
      }),
  )

  server.registerTool(
    'get_eu_goods_register',
    {
      title: 'Registre des biens déplacés entre États membres',
      description: describeTool({
        summary:
          'Lists the register of the company\'s own goods moved with another member state without a sale (CGI art. 286 quater until 2026; CIBS art. L216-42 and L216-43 from 2027): each movement the user recorded (situation, member state, day, goods, quantity, value, counterparty, day it ends) with whether the register is due on its day (@kledg/law, null on a day the law holds no rule for), and the fines of a register not kept and of each omission (CGI art. 1788 A). Record movements with manage_eu_goods_register.',
        access: 'read',
        permission: VAT_RETURN_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'files or submits a return or a statement, posts an entry or changes the books.',
      }),
      inputSchema: z.object({ companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.') }),
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(z.object({ companyId: z.string().min(1, 'La société est requise') }), raw)
        await guard.require(args.companyId, VAT_RETURN_READ)
        const view = await loadEuGoodsRegister(args.companyId)
        return json({
          movements: view.entries.map((e) => ({
            id: e.id,
            situation: e.situation,
            memberState: e.memberState,
            movedOn: e.movedOn,
            description: e.description,
            quantity: e.quantity,
            value: euros(e.valueCents),
            counterparty: e.counterparty,
            closedOn: e.closedOn,
            registerRequired: e.required,
            sources: e.sources.map((s) => s.label),
          })),
          fines: view.fines ? { registerNotKept: fromCents(view.fines.notKeptCents), perOmission: fromCents(view.fines.perOmissionCents), sources: view.fines.sources.map((s) => s.label) } : null,
          reviewUrl: kledgPageUrl(args.companyId, 'declarations-tva'),
        })
      }),
  )

  server.registerTool(
    'get_vat_stock_regularisations',
    {
      title: 'Régularisations de TVA sur stocks et services',
      description: describeTool({
        summary:
          'Lists the events on goods other than fixed assets (stock, overheads) and on services whose VAT was deducted, as the user recorded them (disappearance with its cause and proof, use for an operation not taxed, goods in stock coming to serve taxed operations, goods held on cessation), each with what vatRegularisationNonFixedAssets of @kledg/law says (CGI ann. II art. 207, IV, 2 and VI until 2026; CIBS art. L221-17, L224-8 and L211-45 from 2027): VAT to pay back or to deduct, exemption of a proven destruction or theft, deadline (until 2026) or day it becomes chargeable (from 2027), line of the CA3 (15 or 21) and of the CA12 (18 or 25), a deemed supply on cessation from 2027 (its tax not computed: declare it as a taxed supply), and the draft or validated entry that books it. Record, delete or book an event with manage_vat_stock_regularisations.',
        access: 'read',
        permission: VAT_RETURN_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'files or submits a return, posts an entry or changes the books.',
      }),
      inputSchema: z.object({ companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.') }),
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(z.object({ companyId: z.string().min(1, 'La société est requise') }), raw)
        await guard.require(args.companyId, VAT_RETURN_READ)
        const view = await loadStockRegularisations(args.companyId)
        return json({ events: view.events.map(stockRegularisationOut), reviewUrl: kledgPageUrl(args.companyId, 'declarations-tva') })
      }),
  )

  server.registerTool(
    'get_eu_statements',
    {
      title: 'États récapitulatifs (DEB fiscale, DES)',
      description: describeTool({
        summary:
          'Lists the états récapitulatifs of a month (CGI art. 289 B): the statement of exempt intra-EU supplies of goods and the déclaration européenne de services (services whose customer owes the VAT in another member state), from the validated sales invoices at 0 % to a customer of another member state, not taxed through the one-stop shop. Per statement: the month declared (the month the VAT became chargeable in the other state, a credit note in the month it was issued), each customer with its VAT number and amount (negative for credit notes), the invoices, the due date (tenth working day of the next month), whether paper filing is allowed and, for goods, until when the documents are kept. Also: invoice lines Kledg cannot place (goods at 0 % to a customer without VAT number), invoices of the month not counted yet (not posted or draft entry), and the fines of a late or wrong statement (CGI art. 1788 A). Kledg never files: the user files on the customs online service.',
        access: 'read',
        permission: VAT_RETURN_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd, months as yyyy-mm.',
        never: 'files or submits a statement, posts an entry or changes the books.',
      }),
      inputSchema: EuStatementsInputSchema,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(EuStatementsInputSchema, raw)
        await guard.require(args.companyId, VAT_RETURN_READ)
        const view = await loadEuStatements(args.companyId, { month: args.month })
        return json({
          month: view.month,
          statements: view.statements.map((s) => ({
            statement: s.statement,
            month: s.month,
            dueDate: s.dueDate,
            paperAllowed: s.paperAllowed,
            keepDocumentsUntil: s.keepDocumentsUntil,
            customers: s.customers.map((c) => ({ vatNumber: c.vatNumber, name: c.name, amount: fromCents(c.amountCents), invoices: c.invoices })),
            total: fromCents(s.totalCents),
            sources: s.sources.map((source) => source.label),
          })),
          issues: view.issues,
          waiting: view.waiting,
          fines: view.fines ? { late: fromCents(view.fines.lateCents), lateAfterFormalNotice: fromCents(view.fines.lateAfterNoticeCents), perOmission: fromCents(view.fines.perOmissionCents), omissionsCap: fromCents(view.fines.omissionsCapCents) } : null,
          reviewUrl: kledgPageUrl(args.companyId, 'declarations-tva'),
        })
      }),
  )

  server.registerTool(
    'get_oss_return',
    {
      title: 'Déclaration OSS (guichet unique)',
      description: describeTool({
        summary:
          `Prepares the OSS return (guichet unique, CGI art. 298 sexdecies G) of a calendar quarter: the sales taxed in another EU member state (distance sales of goods and services to consumers) from the validated sales invoices with that state's VAT and the Stripe payments without invoice booked with it (stripePayments), by member state, rate and goods or services, with the taxable amount and the VAT (supplies of the quarter, never negative: a credit note or refund of a supply of the same quarter comes off it); corrections of earlier quarters (a credit note or refund of a supply of an earlier quarter, per member state and quarter corrected, VAT amount, period null when the supply is unknown, with the last day that quarter may be corrected, ${ossCorrectionYears(lawToday())} years after its due date, CGI art. 298 sexdecies G, VI, and whether this return is in time), to enter in the correction part of this return, never as negative supplies (byAmendmentOfThatReturn: a quarter up to the second of 2021 is corrected by amending its own return, Implementing Regulation 282/2011 art. 61, left out of the totals; a credit note issued before the corrected return was filed, as recorded in the deadline tracker, goes in that return's figures instead); totals per member state with the balance (supplies plus corrections), the amount due (positive balances) and the amount refunded by states whose balance is negative (never set off against the others); invoices of the quarter still waiting (not posted or draft entry); the net credit of account 44579 in the quarter to check against the total; the filing deadline (dueDate) and the last day of payment (paymentDueDate). That VAT is not on the CA3 or CA12 (see get_vat_return, lines E3 and E2). Kledg never files: the user files and pays on impots.gouv.fr.`,
        access: 'read',
        permission: VAT_RETURN_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents, rates in percent. Dates as yyyy-mm-dd.',
        never: 'files or submits a return, pays a tax, posts an entry or changes the books.',
      }),
      inputSchema: OssInputSchema,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(OssInputSchema, raw)
        await guard.require(args.companyId, VAT_RETURN_READ)
        const oss = await loadOssReturn(args.companyId, { quarter: args.quarter })
        return json({
          quarter: oss.period,
          start: oss.start,
          end: oss.end,
          dueDate: oss.dueDate,
          paymentDueDate: oss.paymentDueDate,
          rows: oss.rows.map((r) => ({ country: r.country, ratePercent: r.rateBp / 100, nature: r.nature, base: fromCents(r.baseCents), vat: fromCents(r.vatCents) })),
          corrections: oss.corrections.map((c) => ({ country: c.country, periodCorrected: c.period, base: fromCents(c.baseCents), vat: fromCents(c.vatCents), correctableUntil: c.lastDay, inTime: c.inTime, byAmendmentOfThatReturn: c.byAmendment })),
          countries: oss.countries.map((c) => ({
            country: c.country,
            base: fromCents(c.baseCents),
            vat: fromCents(c.vatCents),
            correctionVat: fromCents(c.correctionVatCents),
            balanceVat: fromCents(c.balanceVatCents),
          })),
          totalBase: fromCents(oss.totalBaseCents),
          totalVat: fromCents(oss.totalVatCents),
          totalCorrectionVat: fromCents(oss.totalCorrectionVatCents),
          amountDue: fromCents(oss.amountDueCents),
          refundedByMemberStates: fromCents(oss.refundedCents),
          invoices: oss.invoices,
          stripePayments: oss.payments,
          waiting: oss.waiting,
          ledgerVat44579: fromCents(oss.ledgerVatCents),
          vatDeclaredInAnotherReturn: fromCents(oss.elsewhereVatCents),
          matchesLedger: oss.ledgerVatCents === oss.totalVatCents + oss.totalCorrectionVatCents + oss.elsewhereVatCents,
          reviewUrl: kledgPageUrl(args.companyId, 'declarations-tva'),
        })
      }),
  )

  server.registerTool(
    'get_vat_return',
    {
      title: 'Préparation de la déclaration de TVA',
      description: describeTool({
        summary:
          `Prepares the VAT return of a period from the validated entries: the CA3 (3310-CA3-SD, réel normal, monthly or quarterly) or the CA12 (3517-S-SD, réel simplifié, annual; the acomptes of the next year, computed by simplifiedRegimeInstalments on the base of line ${CA12_LINES.L57.code}, in its computation). Returns each line with its form code (A1, 08, 16, 20, 28...) and box code, the amounts of the books and the whole euros to type, which lines Kledg computed (source computed or total), which the user typed for the period (source entered, with adjustments: energy excise, taxes assimilées, payment group, bases of the lines the books cannot tell; set_vat_return_adjustments saves them) and which stay to fill by hand (source manual), the amount due or the credit, the documents that go with the return (annex: the annex 3310-A of the CA3 of December or of the fourth quarter, filed in January, or lines 70B and 70C of the CA12, with the vehicle taxes of the register on lines 117 and 118 and its total on line ${CA3_LINES.L29.code}; refund3519: the refund request 3519 of a CA3 with a credit, box R, minimum, credit carried; acomptes.notices3514: the avis d'acompte 3514 of each instalment the CA12 announces), the deadline, the consistency checks (draft entries, unreconciled bank lines, VAT rates not identified, VAT accounts not settled, ${VAT_TO_PAY} against the previous return), whether the figures are reliable, the settlement draft prepared if any and the official sources. status exempt: franchise en base, no return to file. period: yyyy-mm (monthly CA3), yyyy-Tn (quarterly CA3) or yyyy (CA12); the CA12 of an exercice that does not end on 31 December and the start and end periods of the régime simplifié (CIBS art. D162-2) are listed in periods with their own key and days; by default the return due next. result: due is the VAT net of the excise credit (CA3 line ${CA3_LINES.L28.code}, CA12 line ${CA12_LINES.L54.code}), totalToPay adds the taxes assimilées and the excise due (CA3 line ${CA3_LINES.L32.code}, CA12 line ${CA12_LINES.L56.code}), transferredToGroup is the credit of a group member (CA3 line ${CA3_LINES.AA.code}). Kledg never files a return: the user files it on impots.gouv.fr.`,
        access: 'read',
        permission: VAT_RETURN_READ,
        amounts: 'euros',
        units: 'Form amounts (base, amount, due, credit) are whole euros as the form wants them; books amounts are euros with cents. Dates as yyyy-mm-dd.',
        never: 'files or submits a return, pays a tax, posts an entry or changes the books.',
      }),
      inputSchema: InputSchema,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(InputSchema, raw)
        await guard.require(args.companyId, VAT_RETURN_READ)
        const view = await loadVatReturn(args.companyId, { period: args.period })
        const c = view.computation
        return json({
          status: view.status,
          today: view.today,
          period: view.period,
          form: view.formTitle,
          deadline: view.deadline,
          reliable: view.reliable,
          result: c
            ? { kind: c.result.kind, due: c.result.dueEuros, credit: c.result.creditEuros, refund: c.result.refundEuros, totalToPay: c.result.totalToPayEuros, transferredToGroup: c.result.transferredEuros, booksNet: euros(c.result.booksNetCents) }
            : null,
          lines: (c?.lines ?? []).map((l) => ({
            code: l.code,
            box: l.box,
            label: l.label,
            base: l.base,
            amount: l.amount,
            booksBase: euros(l.baseCents),
            booksAmount: euros(l.amountCents),
            source: l.status,
            hint: l.hint,
          })),
          acomptes: c?.acomptes
            ? {
                paid: euros(c.acomptes.paidCents),
                nextBase: c.acomptes.nextBaseEuros,
                nextDue: c.acomptes.nextDue,
                regimeEnds: c.acomptes.regimeEnds,
                nextJuly: c.acomptes.nextJulyEuros,
                nextDecember: c.acomptes.nextDecemberEuros,
                notices3514: c.acomptes.notices3514.map((n) => ({ month: n.month, percent: n.percent, due: n.dueEuros, reduced: n.reducedEuros, line01: n.line01, line02: n.line02, line03: n.line03, latePenalty: n.latePenalty, reductionSurcharge: n.reductionSurchargeEuros })),
              }
            : null,
          annex: c?.annex
            ? { form: c.annex.form, year: c.annex.year, printedAdvertisingYear: c.annex.printedAdvertisingYear, subject: c.annex.subject, carriedTo: c.annex.carriedTo, total: c.annex.totalEuros, lines: c.annex.lines.map((l) => ({ line: l.line, box: l.box, label: l.label, amount: l.amount, books: euros(l.amountCents), source: l.status })), notComputed: c.annex.notComputed }
            : null,
          stockRegularisations: (c?.stockRegularisations ?? []).map(stockRegularisationOut),
          refund3519: c?.refund3519
            ? { credit: c.refund3519.creditEuros, requested: c.refund3519.requestedEuros, simulated: c.refund3519.simulated, boxR: c.refund3519.boxR, threshold: c.refund3519.thresholdEuros, admissible: c.refund3519.admissible, carriedForward: c.refund3519.carriedForwardEuros, notarisedMandateRequired: c.refund3519.notarisedMandateRequired, timing: c.refund3519.timing }
            : null,
          checks: view.checks.map((check) => ({ id: check.id, severity: check.severity, title: check.title, detail: check.detail, items: check.items ?? [] })),
          settlement: view.settlement,
          filing: view.filing ? { filedOn: view.filing.filedOn, amountDue: euros(view.filing.amountDueCents), credit: euros(view.filing.creditCents) } : null,
          adjustments: view.adjustments
            ? {
                exciseCredit: euros(view.adjustments.exciseCreditCents),
                exciseDue: euros(view.adjustments.exciseDueCents),
                assimilatedTaxes: euros(view.adjustments.assimilatedTaxesCents),
                groupMember: view.adjustments.groupMember,
                baseLines: Object.fromEntries(Object.entries(view.adjustments.baseLines).map(([code, value]) => [code, fromCents(value)])),
              }
            : null,
          toFillByHand: view.notFromTheBooks,
          periods: view.periods.map((p) => ({ period: p.id, label: p.label, form: p.form, start: p.start, end: p.end, filed: p.filed })),
          sources: view.sources,
          reviewUrl: kledgPageUrl(args.companyId, view.period ? `declarations-tva?periode=${view.period.id}` : 'declarations-tva'),
        })
      }),
  )

  const InstalmentsInput = z.object({
    companyId: z.string().min(1).max(64).describe('Company id, from list_companies.'),
    year: z.number().int().min(2000).max(2100).describe('Calendar year of the instalments (July and December), e.g. 2026; none from 2027.'),
  })
  server.registerTool(
    'get_vat_instalments',
    {
      title: 'Acomptes de TVA du régime simplifié',
      description: describeTool({
        summary: `The July and December VAT instalments of the réel simplifié of a calendar year (CGI art. 287, 3; simplifiedRegimeInstalments and vatInstalment3514 of @kledg/law): previousVat is line ${CA12_LINES.L57.code} of the previous CA12, source filed (kept when that CA12 was recorded as filed in Kledg) or entered (typed); null when Kledg does not know it: ask the user and save it with set_vat_instalments. exempt: no instalment at all (line ${CA12_LINES.L57.code} under the threshold). notices: the 3514 of each instalment, line 01 the instalment declared (due, or reduced), line 02 the credit of line ${CA12_LINES.L52.code} of the CA12 and the surplus of the previous instalment, line 03 to pay; reduced and reductionSurcharge for a reduction typed, with warnings; suspension (line 04, notice point D) when the company gave its estimate of the year's VAT: the instalments already paid (paidFrom books, 44581, or notices), what is left to pay of the estimate and whether the box is ticked. Kledg never files a 3514.`,
        access: 'read',
        permission: VAT_RETURN_READ,
        amounts: 'euros',
        units: 'Whole euros as the 3514 wants them.',
        never: 'files a 3514, sends a reduction declaration, pays a tax or changes the books.',
      }),
      inputSchema: InstalmentsInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(InstalmentsInput, raw)
        await guard.require(args.companyId, VAT_RETURN_READ)
        const view = await loadVatInstalments(args.companyId, args.year)
        return json({
          year: view.year,
          provided: view.provided,
          previousVat: view.previousVatEuros,
          source: view.source,
          exempt: view.exempt,
          threshold: view.thresholdEuros,
          credit: view.creditEuros,
          notices: view.notices.map((n) => ({ month: n.month, percent: n.percent, due: n.dueEuros, reduced: n.reducedEuros, line01: n.line01, line02: n.line02, line03: n.line03, latePenalty: n.latePenalty, reductionSurcharge: n.reductionSurchargeEuros, suspension: n.suspension })),
          entered: { previousVat: euros(view.entered.previousVatCents), credit: euros(view.entered.creditCents), july: euros(view.entered.julyCents), december: euros(view.entered.decemberCents), estimatedYearVat: euros(view.entered.estimatedYearVatCents) },
          warnings: view.warnings,
          sources: view.sources,
          reviewUrl: kledgPageUrl(args.companyId, `declarations-tva?periode=${view.year - 1}`),
        })
      }),
  )
}
