/**
 * Read tools of three small obligations of a company:
 * - get_loans as GET /api/companies/[id]/loans: the loans register and
 *   the declaration of loan contracts 2062 of a year (docs/emprunts-2062.md);
 * - get_premises as GET /api/companies/[id]/premises: the premises and the
 *   declaration of rents DECLOYER of a year of filing (docs/locaux-decloyer.md);
 * - get_vigilance as GET /api/companies/[id]/vigilance: the suppliers of the
 *   obligation of vigilance and their documents (docs/vigilance.md);
 * - get_other_taxes as GET /api/companies/[id]/other-taxes: the other taxes
 *   of a calendar year (docs/taxes-diverses.md);
 * - get_tgap as GET /api/companies/[id]/other-taxes/tgap: the TGAP and the
 *   taxes on waste of a calendar year.
 * The company guard first; Kledg never files any of them.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { loadLoans } from '@/lib/loans/load-loans.service'
import { LOANS_READ } from '@/lib/loans/permissions'
import { LoansQuerySchema } from '@/lib/loans/schemas'
import { loadPremises } from '@/lib/premises/load-premises.service'
import { PREMISES_READ } from '@/lib/premises/permissions'
import { PremisesQuerySchema } from '@/lib/premises/schemas'
import { loadOtherTaxes } from '@/lib/other-taxes/load-other-taxes.service'
import { OTHER_TAXES_READ } from '@/lib/other-taxes/permissions'
import { OtherTaxesQuerySchema } from '@/lib/other-taxes/schemas'
import { loadTgap } from '@/lib/other-taxes/tgap.service'
import { loadVigilance } from '@/lib/vigilance/load-vigilance.service'
import { VIGILANCE_READ } from '@/lib/vigilance/permissions'

const companyId = z.string().min(1).max(64).describe('Company id, from list_companies.')
const LoansInput = z.object({ companyId, year: z.number().int().min(2000).max(2100).optional().describe('Calendar year the contracts were concluded; the previous year by default.') })
const PremisesInput = z.object({ companyId, year: z.number().int().min(2000).max(2100).optional().describe('Year of filing (premises rented on 1 January of it); the year of the next return of results by default.') })
const VigilanceInput = z.object({ companyId })
const OtherTaxesInput = z.object({ companyId, year: z.number().int().min(2000).max(2100).optional().describe('Calendar year; the current one by default.') })

export function registerSmallReturnsReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_loans',
    {
      title: 'Emprunts et déclaration 2062',
      description: describeTool({
        summary:
          'The loans register of the company and the declaration of loan contracts (2062, CGI art. 242 ter, 3 and ann. III art. 49 B) of a calendar year: each loan recorded (lender, kind: bank, associate current account, associate loan, other; date, principal, rate, duration, repayment, yearly schedule of principal and interest), whether the contracts of the year are to declare, under the threshold, exempt (bank) or declared by an intermediary, what the 2062 needs and the register lacks, the sums received on the loan accounts (164, 168, 455) and whether a recorded loan covers them, the status (required, to-check, not-required), the due day (with the return of results) and warnings. Record a loan with save_loan; export the PDF worksheet with export_report (report loans_return).',
        access: 'read',
        permission: LOANS_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Rates in basis points (rateBp: 350 is 3,50 %). Dates as yyyy-mm-dd.',
        never: 'files the 2062, posts an entry or changes the books.',
      }),
      inputSchema: LoansInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(LoansInput, raw)
        await guard.require(args.companyId, LOANS_READ)
        const query = LoansQuerySchema.parse({ year: args.year })
        const view = await loadLoans(args.companyId, { year: query.year })
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'emprunts') })
      }),
  )

  server.registerTool(
    'get_premises',
    {
      title: 'Locaux et déclaration DECLOYER',
      description: describeTool({
        summary:
          'The premises the company occupies (address, surface, occupancy: lease, sublease, domiciliation, owned, free; lessor, local identifier, dates, annual rent) and the declaration of rents of professional premises (DECLOYER, CGI art. 1498 bis) of a year of filing: the premises rented on 1 January with the rent to declare (entered, or the rent booked the year before on 6132, to confirm), what is missing, whether nothing changed since last year (it is still filed every year), the status, the due day (with the first return of results of the year, 15 days more online) and warnings; and realEstate, the real-estate taxes of the year from @kledg/law: taxe foncière of owned premises with its accounts and the last day to pay the avis (10 % surcharge, CGI art. 1730), TASCOM of retail premises (3350-SD before 15 June, loi n° 72-657; turnover entered or the 707 of the year before), tax on commercial wastelands of owned premises without activity (CGI art. 1530), taxe d’aménagement of works under permit (base, value per m², the tax of each part and its total from developmentTaxAmount, 1 % for the commune where the tax applies by right without a deliberation, the bounds of the rates and ratesWithinBounds, archaeology tax, declaration deadline; CGI art. 1635 quater A to P), taxe d’habitation of a furnished dwelling nobody has as main residence, tax on vacant dwellings (2023 to 2026), declaration of the occupation of dwellings by 30 June, works declared within ninety days, tax on offices in Île-de-France (6705-B), taxe de 3 % and its 2746, the fines that apply (penalties) and what is not computed for the year (notices). Record a premises with save_premises; export the PDF worksheet with export_report (report decloyer).',
        access: 'read',
        permission: PREMISES_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'files the DECLOYER, posts an entry or changes the books.',
      }),
      inputSchema: PremisesInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(PremisesInput, raw)
        await guard.require(args.companyId, PREMISES_READ)
        const query = PremisesQuerySchema.parse({ year: args.year })
        const view = await loadPremises(args.companyId, { year: query.year })
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'locaux') })
      }),
  )

  server.registerTool(
    'get_other_taxes',
    {
      title: 'Taxes diverses',
      description: describeTool({
        summary:
          'The other taxes of a calendar year, each from its @kledg/law function and shown only when its condition is met (items: title, form, dueDate, dueLabel, amount, detail, toConfirm, sources): C3S (CSS art. L137-30, c3sLiableForm reads the legal form: SAS, SARL, SCS and SCA, SNC are liable, SCI and EI are not; turnover of the accounts 70 of the year before above the allowance, 15 May), tax on printed advertising (CIBS art. L454-36, expenses of 6236 of the year before, with line 47 of the annex 3310-A or of the CA12; printedAdvertisingReturn gives the return that carries it and its dueDate by the VAT regime), insurance premium tax paid by the insured (CGI art. 1000, 1001, premiums of 616 with a supplier established abroad, 2787 by the 15th of the next month), incentive tax of fleets of 100 light vehicles or more (CIBS art. L421-132-2, fleetIncentiveTax, from the vehicle register and the vans recorded, with low carbon footprints and short leases; a car of the register is low-emission as lowEmissionVehicle reads C. env. art. L224-6-2: electric or hydrogen, or WLTP CO2 under the ceiling with its pollutants within the limit), and the 3916-bis of crypto-asset accounts abroad with the return of results (CGI art. 1649 bis C, fine of art. 1736, X when late). Also cryptoQuestions (the exercices whose return falls in the year, with the answer recorded or null), foreignInsurers (suppliers established abroad booked on 616, and those whose country is unknown with country null, with what was recorded), fleet (the light vehicles of the fleet tax of fleet.year with their qualification), facts (stored answers), notices (what is not computed) and sources. Record the answers with save_other_tax_facts. TASCOM, tax on commercial wastelands and taxe d’aménagement are in get_premises (realEstate).',
        access: 'read',
        permission: OTHER_TAXES_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'files a return, pays a tax, posts an entry or changes the books.',
      }),
      inputSchema: OtherTaxesInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(OtherTaxesInput, raw)
        await guard.require(args.companyId, OTHER_TAXES_READ)
        const query = OtherTaxesQuerySchema.parse({ year: args.year })
        const view = await loadOtherTaxes(args.companyId, { year: query.year })
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'taxes-diverses') })
      }),
  )

  server.registerTool(
    'get_tgap',
    {
      title: 'TGAP et taxes sur les déchets',
      description: describeTool({
        summary:
          'The TGAP and the taxes on waste of a calendar year from the activity recorded with save_tgap_facts (active false and nothing computed when none): components (waste-reception, waste-transfer, radioactive-metallic-waste, emissions, lubricants, washing-products, extraction-materials) with liable from @kledg/law tgapLiability (C. douanes art. 266 sexies, CGI art. 299) and providedAtYearEnd; lines, one per operation and day of taxable event, from tgap (C. douanes art. 266 nonies, CGI art. 299 quater): provided, rateGiven (false: the rate is indexed each year and the text gives only its base, shown as rate; the amount comes from indexedRate when the user typed it, else null), rate per unit, unit (tonne or kilogram), amount, amountFrom (law, indexed or missing), baseAmount; waste, the operations of the taxes on storage and thermal treatment of waste from 1 March 2026 (CIBS art. L433-45 to L433-90, wasteTax): taxed, rate, surcharge of an irregular operation, amount; total of the known amounts and complete; minimumPerInstallation (450 euros per waste installation until 1 March 2026); calendar from tgapCalendar by the VAT regime of the company (return: annual-tgap-return, vat-return-april, vat-return-q1-or-april, vat-annual-return or collection-office; dueOn, from the law or the day of the VAT return Kledg dates, estimated; instalmentsDueOn, maxInstalments, instalmentsByRegulation); instalment, from 2020 the single instalment of tgapInstalment (décret n° 2020-442, art. 5 to 7): the amount of each component of the year before (its operations put in their component by tgapOperationComponents) raised by instalmentIndexationPercent, the indexation rate of the year the user types with save_tgap_facts (indexed false: not typed, the amounts of the year before as they are), partial when an amount of the year before is missing, dueOn (the VAT return filed in October at the normal regime, 24 or 25 October otherwise), estimated; computed from the year before even when nothing is recorded for the year; count (0 on a cessation before its day), withoutReduction (the instalment without the reductions declared with save_tgap_facts instalmentReductions), lines with reducedTo, paid, final (the amount of the component in the year as recorded, null until every amount of the year is known), reductionAdmitted (art. 6, III: the final amount not above the reduced value by more than 20 %; null until known) and penaltyBase; reduction: gap (instalment without reduction less the one paid), finalKnown, admitted, penaltyBase (the one of the law once known, else the whole gap), balanceDueOn and the late interest (lateInterest, CGI art. 1727, monthlyInterestRateBp) and surcharge (latePaymentSurcharge, CGI art. 1731, surchargeRatePercent) on that base counted to the day the balance is paid; cessation, from save_tgap_facts cessationOn (décret n° 2020-442, art. 5): beforeInstalment (no instalment, the tax of the year established at once), how (vat-cessation-return: with the VAT return of the cessation, vatCessation of CGI art. 287, 4; within-days: without VAT, within days of the cessation), dueOn, which replaces the usual return in the deadlines; wasteCalendar, by kind and period of the common return of the taxes on goods and services, the day the taxes on waste are declared (calendrier of Cibs_l433_70 and Cibs_l433_103, CIBS art. D161-27, A161-28); notices; sources. The deadlines appear in list_declarations_status (rules tgap, tgap-acompte, and taxes-dechets for each wasteCalendar entry with a dueOn).',
        access: 'read',
        permission: OTHER_TAXES_READ,
        amounts: 'euros',
        units: 'Amounts and rates in euros with cents. Quantities in tonnes, or kilograms for metals, benzene and PAH. Dates as yyyy-mm-dd.',
        never: 'files a return, pays a tax, posts an entry or changes the books.',
      }),
      inputSchema: OtherTaxesInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(OtherTaxesInput, raw)
        await guard.require(args.companyId, OTHER_TAXES_READ)
        const view = await loadTgap(args.companyId, { year: args.year })
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'taxes-diverses') })
      }),
  )

  server.registerTool(
    'get_vigilance',
    {
      title: 'Vigilance fournisseurs',
      description: describeTool({
        summary:
          'The obligation of vigilance (C. trav. L8222-1, R8222-1, D8222-5): the suppliers billed, excluding VAT, at least the threshold over the last twelve months (from their 401 account, class 6 and 2 lines), each with its documents (URSSAF attestation, Kbis or proof of registration) and their state (missing, expired, expiring, valid; six months from the day of issue), the supplier state (missing, expired, expiring, ok, ended, not-concerned, under-threshold), the day the next document is due, and the history of the documents stored. Add a document with save_vigilance_document; mark a supplier not concerned with save_supplier_vigilance.',
        access: 'read',
        permission: VIGILANCE_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents, excluding VAT. Dates as yyyy-mm-dd.',
        never: 'asks a supplier for anything, checks an attestation with the URSSAF, or changes the books.',
      }),
      inputSchema: VigilanceInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(VigilanceInput, raw)
        await guard.require(args.companyId, VIGILANCE_READ)
        const view = await loadVigilance(args.companyId)
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'vigilance') })
      }),
  )
}
