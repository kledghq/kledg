/**
 * Read tools of the closing work (docs/provisions-et-subventions.md):
 * get_year_end_inventory (provisions, impairments and investment grants of
 * a fiscal year with the movements to book), list_doubtful_receivables
 * (customers overdue at the closing, candidates for an impairment) and
 * get_capital_composition (shareholders, shares, percentages, nominal
 * amounts and checks). Same rule as the web UI: the company guard with
 * reports:read, then the services scope everything by company. Amounts in
 * euros. Read only: recording and assessing provisions and preparing the
 * draft entries are draft-level tools (lib/mcp/drafts/year-end.ts);
 * validating the entries stays with a person (or full control).
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { READ_ONLY, describeTool } from '@/lib/mcp/tool-meta'
import { getYearEndInventory } from '@/lib/year-end/get-year-end-inventory.service'
import { getCapitalComposition } from '@/lib/reports/capital-composition/get-capital-composition.service'
import { DoubtfulReceivablesQuerySchema, listDoubtfulReceivables } from '@/lib/provisions/doubtful-receivables.service'
import { parseInput } from '@/lib/api/zod-fields'
import { fromCents } from '@/lib/utils/money'
import * as Cgi_39 from '@kledg/law/Cgi_39'
import { date, money, UNIT, textInForce } from '@kledg/law/valeurs'
import * as Cgi_272 from '@kledg/law/Cgi_272'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg_1212_28 from '@kledg/law/Pcg_1212_28'
import * as Pcg_1221_68 from '@kledg/law/Pcg_1221_68'
import * as Pcg_1222_78 from '@kledg/law/Pcg_1222_78'
import * as Ccom_l233_1 from '@kledg/law/Ccom_l233_1'
import { accountNumberIn, pcgCitation } from '@/lib/accounting/pcg-labels'
import { lawToday } from '@/lib/utils/law-format'

const euros = (cents: number | null) => (cents === null ? null : fromCents(cents))

const LEVELS = ['Exploitation', 'Financiere', 'Exceptionnelle'] as const

/** An account number of the descriptions, checked against the PCG list of @kledg/law. */
function account(number: string): string {
  const day = lawToday()
  const found = Pcg_1121_1.compteDuPlan({ dateAppreciationIn: date(day), numeroIn: accountNumberIn(number) })
  if (!found.applicable) throw new Error(`PCG ${number}: aucune règle de @kledg/law au ${day}`)
  if (!found.dansLaListe) throw new Error(`Compte ${number} absent de la liste du PCG`)
  return number
}

/** Accounts of the closing movements: allowances and reversals by level (PCG art. 1221-68, 1222-78), grant transfer (PCG art. 312-1). */
function yearEndAccounts() {
  const allowances = LEVELS.map((level) => String(Pcg_1221_68.dotation({ elementIn: Pcg_1221_68.Element.Provision(UNIT), rubriqueIn: Pcg_1212_28.Rubrique[level](UNIT) }).compteDebite)).join('/')
  const reversals = LEVELS.map((level) => String(Pcg_1222_78.reprise({ elementIn: Pcg_1221_68.Element.Provision(UNIT), rubriqueIn: Pcg_1212_28.Rubrique[level](UNIT) }).compteCredite)).join('/')
  // The article of the transfer of a grant (Pcg_312_1.repriseDeSubvention)
  const grant = pcgCitation('312-1', 32).label
  return { allowances, reversals, grant }
}

/** Articles of the doubtful receivables: deductible provision (CGI art. 39, 1, 5°) and VAT taken back on an unpaid sale (CGI art. 272, 1, CIBS L214-14 from 2027). */
function doubtfulReceivableSources(asOf: string) {
  // The provisions of CGI art. 39, 1, 5° (Cgi_39.provisionDeductible), in force on the day
  if (Cgi_39.texteApplicable({ dateAppreciationIn: date(asOf) }).texte.tag === 'AucunTexte') throw new Error(`CGI art. 39, 1, 5°: aucune règle de @kledg/law au ${asOf}`)
  const dateAppreciationIn = date(asOf)
  const { code } = Ordonnance_2025_1247_49.recuperationTaxeImpaye({ dateAppreciationIn, evenementIn: Cgi_272.Evenement.CreanceDefinitivementIrrecouvrable(UNIT), factureRectifieeIn: true, accordDesPartiesIn: false, constatDuJugeIn: false, taxeIn: money(0) })
  const vat = code.tag === 'AucunCode' ? null : code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? 'CIBS, art. L214-14' : 'CGI, art. 272, 1'
  if (vat === null) throw new Error(`TVA sur créance irrécouvrable: aucune règle de @kledg/law au ${asOf}`)
  return { provision: 'CGI, art. 39, 1, 5°', vat }
}

/** The article that makes a holder of more than half of the capital the parent company (Ccom_l233_1.filiale of @kledg/law). */
function subsidiarySource(asOf: string): string {
  if (!textInForce(Ccom_l233_1, asOf)) throw new Error(`Code de commerce art. L233-1: aucune règle de @kledg/law au ${asOf}`)
  return 'Code de commerce, art. L233-1'
}

export function registerYearEndReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_year_end_inventory',
    {
      title: 'Travaux de clôture',
      description: describeTool({
        summary:
          `Year-end inventory of a fiscal year: every provision for risks and charges (accounts ${account('151')}, ${account('152')}) and impairment (${account('29')} fixed assets, ${account('39')} inventories, ${account('49')} receivables, ${account('59')} securities) with its balance at the start of the year, the balance required at the closing (null when not assessed yet), the movement already booked by its year-end entry and the movement still to book (positive: dotation to ${yearEndAccounts().allowances}, negative: reprise to ${yearEndAccounts().reversals}), and every investment grant (${account('131')}) with the share to transfer to the result this year (${account('139')} to ${account('747')}, ${yearEndAccounts().grant}) following the depreciation of the financed asset, the inalienability period or tenths. Status per item: not_in_year, to_assess, up_to_date, to_post, draft, validated, to_correct. Totals of what remains to book. accruals: the charges à payer and produits à recevoir of the invoices issued after the closing for deliveries or services on or before it (purchases to ${account('408')} with VAT to ${account('44586')}, credit notes to ${account('4098')}, C. com. L123-20 al. 3; sales to ${account('418')} with VAT to ${account('44587')}, credit notes to ${account('4198')}, C. com. L123-21): one entry per side (references FNP-year and FAE-year, status up_to_date, to_post, draft, validated, to_correct), the invoices taken, those Kledg cannot place (no delivery day, fixed asset, foreign currency) and the accrual entries of the previous closing still to reverse on the first day of the year.`,
        access: 'read',
        permission: { reports: ['read'] },
        amounts: 'euros',
        never: 'prepares, validates or posts an entry (prepare_year_end_entries prepares drafts); changes nothing (read only).',
      }),
      inputSchema: z.object({
        companyId: z.string().describe('Company id, from list_companies.'),
        fiscalYearId: z.string().describe('Fiscal year id, from list_fiscal_years.'),
        includeOutOfYear: z.boolean().default(false).describe('true: also return the items not concerned by this fiscal year (status not_in_year).'),
      }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, { reports: ['read'] })
        const inventory = await getYearEndInventory(args.companyId, args.fiscalYearId)
        const keep = (status: string) => args.includeOutOfYear || status !== 'not_in_year'
        return json({
          fiscalYear: inventory.fiscalYear,
          totals: {
            dotationsToBook: fromCents(inventory.totals.dotationsCents),
            reprisesToBook: fromCents(inventory.totals.reprisesCents),
            grantTransfersToBook: fromCents(inventory.totals.transfersCents),
            itemsToAssess: inventory.totals.toAssess,
            entriesToCorrect: inventory.totals.toCorrect,
          },
          provisions: inventory.provisions
            .filter((p) => keep(p.status))
            .map((p) => ({
              id: p.id,
              category: p.category,
              label: p.label,
              account: p.accountCode,
              nature: p.nature,
              dotationAccount: p.accounts.dotation.code,
              repriseAccount: p.accounts.reprise.code,
              taxDeductible: p.taxDeductible,
              taxNature: p.taxNature,
              reversible: p.reversible,
              fixedAsset: p.fixedAsset ? { id: p.fixedAsset.id, label: p.fixedAsset.label, netBookValue: fromCents(p.fixedAsset.netBookValueCents) } : null,
              customer: p.tiersCode,
              openedOn: p.openedOn,
              closedOn: p.closedOn,
              openingBalance: fromCents(p.openingCents),
              requiredBalance: euros(p.requiredCents),
              booked: fromCents(p.bookedCents),
              toBook: fromCents(p.proposedCents),
              reversalRefused: p.reversalRefused,
              status: p.status,
              entry: p.entry ? { id: p.entry.id, number: p.entry.entryNumber, status: p.entry.status } : null,
            })),
          grants: inventory.grants
            .filter((g) => keep(g.status))
            .map((g) => ({
              id: g.id,
              label: g.label,
              grantor: g.grantor,
              amount: fromCents(g.amountCents),
              grantedOn: g.grantedOn,
              spreading: g.spreading,
              durationYears: g.durationYears,
              fixedAsset: g.fixedAsset ? { id: g.fixedAsset.id, label: g.fixedAsset.label } : null,
              transferredBefore: fromCents(g.transferredBeforeCents),
              booked: fromCents(g.bookedCents),
              toBook: fromCents(g.proposedCents),
              remainingInEquity: fromCents(g.remainingCents),
              status: g.status,
              entry: g.entry ? { id: g.entry.id, number: g.entry.entryNumber, status: g.entry.status } : null,
            })),
          accruals: {
            entries: inventory.accruals.sides.map((a) => ({
              side: a.side,
              reference: a.reference,
              status: a.status,
              total: fromCents(a.totalCents),
              lines: a.lines.map((l) => ({ account: l.code, label: l.label, debit: fromCents(l.debitCents), credit: fromCents(l.creditCents) })),
              entry: a.entry ? { id: a.entry.id, number: a.entry.entryNumber, status: a.entry.status } : null,
            })),
            invoices: inventory.accruals.items.map((i) => ({
              invoiceId: i.invoiceId,
              side: i.side,
              creditNote: i.creditNote,
              number: i.number,
              tiers: i.tiersName,
              issueDate: i.issueDate,
              deliveryDate: i.deliveryDate,
              amountExclTax: fromCents(i.exclTaxCents),
              vat: fromCents(i.vatCents),
            })),
            notTaken: inventory.accruals.skipped,
            toReverse: inventory.accruals.reversalsDue.map((r) => ({ id: r.id, number: r.entryNumber, side: r.side, year: r.year })),
            sources: inventory.accruals.sources.map((s) => s.label),
          },
        })
      }),
  )

  server.registerTool(
    'list_doubtful_receivables',
    {
      title: 'Créances douteuses',
      description: describeTool({
        summary:
          `Customers whose invoices are overdue at the closing of a fiscal year by more than a threshold (30, 60 or 90 days, 90 by default), from the aged balance: candidates for an impairment (491) and a transfer to 416. For each: auxiliary account, accounts, everything still owed including tax, the part overdue beyond the threshold, the oldest due date and the impairment already followed in Kledg. Suggestions only: the user judges each risk (${doubtfulReceivableSources(lawToday()).provision}: a probable loss assessed customer by customer); the impairment base excludes the VAT (${doubtfulReceivableSources(lawToday()).vat}).`,
        access: 'read',
        permission: { reports: ['read'] },
        amounts: 'euros',
        units: 'Dates as yyyy-mm-dd, threshold in days.',
        never: 'creates an impairment or a transfer entry (create_provision records one), or changes anything (read only).',
      }),
      inputSchema: z.object({
        companyId: z.string().describe('Company id, from list_companies.'),
        fiscalYearId: z.string().describe('Fiscal year id, from list_fiscal_years: its last day is the closing.'),
        minDaysOverdue: z.enum(['30', '60', '90']).default('90'),
      }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, { reports: ['read'] })
        const query = parseInput(DoubtfulReceivablesQuerySchema, { fiscalYearId: args.fiscalYearId, minDaysOverdue: args.minDaysOverdue })
        const result = await listDoubtfulReceivables(args.companyId, query)
        return json({
          asOf: result.asOf,
          minDaysOverdue: result.minDaysOverdue,
          customers: result.items.map((i) => ({
            customer: i.tiersCode,
            label: i.label,
            accounts: i.accountCodes,
            openInclTax: fromCents(i.openInclTaxCents),
            overdueInclTax: fromCents(i.overdueInclTaxCents),
            oldestDueDate: i.oldestDueDate,
            impairment: i.provision,
          })),
        })
      }),
  )

  server.registerTool(
    'get_capital_composition',
    {
      title: 'Composition du capital',
      description: describeTool({
        summary:
          `Capital composition of the company: each shareholder (natural or legal person, SIREN of a legal person) with the number of shares, the recorded percentage, the percentage computed from the shares, the nominal amount (shares x nominal value), whether it is listed on forms 2033-F and 2059-F (declared, as form2059FCapital of the millésime lists the holders) and whether it holds more than half of the capital (majority, ${subsidiarySource(lawToday())}); totals by kind; the share capital, number of shares and nominal value of the company; the capital booked in account ${account('101')} at the end of a fiscal year; and the inconsistencies found (capital different from shares x nominal value, shares or percentages not adding up).`,
        access: 'read',
        permission: { reports: ['read'] },
        amounts: 'euros',
        units: 'Percentages in percent.',
        never: 'returns personal data beyond names, or changes anything (read only).',
      }),
      inputSchema: z.object({
        companyId: z.string().describe('Company id, from list_companies.'),
        fiscalYearId: z.string().optional().describe('Fiscal year of the booked capital check; the latest one by default.'),
      }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, { reports: ['read'] })
        const report = await getCapitalComposition(args.companyId, { fiscalYearId: args.fiscalYearId })
        return json({
          company: report.company,
          shareKind: report.shareKind,
          shareCapital: euros(report.capital.shareCapitalCents),
          totalShares: report.capital.totalShares,
          nominalValue: euros(report.capital.nominalCents),
          bookedCapital: report.fiscalYear ? { fiscalYear: report.fiscalYear.year, amount: euros(report.bookedCapitalCents) } : null,
          shareholders: report.rows.map((r) => ({
            name: r.name,
            kind: r.kind,
            siren: r.siren,
            shares: r.shares,
            percent: r.percentHundredths / 100,
            percentFromShares: r.sharesPercentHundredths === null ? null : r.sharesPercentHundredths / 100,
            nominalAmount: euros(r.nominalAmountCents),
            listedOnForm2033F: r.declared,
            majority: r.majority,
          })),
          totals: {
            holders: report.totals.holders,
            naturalPersons: report.totals.physical,
            legalPersons: report.totals.legal,
            shares: report.totals.shares,
            percent: report.totals.percentHundredths / 100,
            nominalAmount: euros(report.totals.nominalAmountCents),
          },
          checks: report.checks,
        })
      }),
  )
}
