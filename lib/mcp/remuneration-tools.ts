/**
 * Read tool of the "Rémunération et dividendes" simulator
 * (lib/remuneration, docs/remuneration-dividendes.md): simulate_remuneration.
 * Same rule as GET /api/companies/[id]/remuneration: the company guard with
 * REMUNERATION_READ (reports:read), then the same service computes the
 * defaults from the books and the four scenarios (all pay, all dividends,
 * mix, optimum). An indicative simulation, never advice: the result says
 * so and the assistant must say it too.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, centsFromEuros, describeTool, eurosInput, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { BASES, loadRemuneration } from '@/lib/remuneration/load-remuneration.service'
import { breakdownRows, DISCLAIMER, householdText, SCENARIO_ORDER } from '@/lib/remuneration/breakdown'
import { DIRECTOR_STATUSES, DIVIDEND_TAXATIONS, FAMILY_SITUATIONS, type RemunerationOverrides } from '@/lib/remuneration/schemas'
import { REMUNERATION_READ } from '@/lib/remuneration/permissions'
import { PRODUCT_DEFAULTS, TNS_TRAINING_KINDS } from '@/lib/remuneration/rules'
import { fromCents } from '@/lib/utils/money'
import { percentInput } from '@/lib/mcp/euros'
import * as Cgi_158 from '@kledg/law/Cgi_158'
import * as Cgi_200_a from '@kledg/law/Cgi_200_a'
import * as Travail_l6331_48 from '@kledg/law/Travail_l6331_48'
import { UNIT, date, money, percentOf, textInForce, type Versioned } from '@kledg/law/valeurs'
import { socialSecurityCeiling } from '@/lib/payroll/social-security-ceiling'
import { selfEmployedDividendThresholdPercent } from '@/lib/remuneration/dividend-share'
import { formatBp, formatEuros, formatPercent, lawToday } from '@/lib/utils/law-format'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import { corporateTaxRatesQuery } from '@/lib/corporate-tax/rules'

/** Two decimals at most: 12,345 % is refused, never rounded to 1 235 basis points. */
const percent = percentInput

/**
 * The figures the descriptions give, read from the parameter functions of @kledg/law on `asOf` (the simulation
 * itself applies those of its fiscal year, and its result gives the rates it applied).
 */
function remunerationFigures(asOf: string) {
  if (textInForce(Cgi_219, asOf) === null) throw new Error(`CGI art. 219: aucune règle de @kledg/law au ${asOf}`)
  const is = Cgi_219.impotSurLesSocietes(corporateTaxRatesQuery(asOf))
  const held = (module: Versioned<string>, rule: string) => {
    if (!textInForce(module, asOf)) throw new Error(`${rule}: aucune règle de @kledg/law au ${asOf}`)
  }
  const day = date(asOf)
  const ceiling = socialSecurityCeiling(asOf)
  if (!ceiling) throw new Error(`PASS: aucune règle de @kledg/law au ${asOf}`)
  if (!textInForce(Travail_l6331_48, asOf)) throw new Error(`C. trav. L6331-48 : aucune règle de @kledg/law au ${asOf}`)
  const training = Travail_l6331_48.contributionFormation({ dateAppreciationIn: day, categorieIn: Travail_l6331_48.Categorie.Artisan(UNIT), conjointCollaborateurIn: false, plafondIn: money(0) })
  held(Cgi_200_a, 'CGI art. 200 A')
  held(Cgi_158, 'CGI art. 158, 3, 2°')
  return {
    reducedRate: formatPercent(percentOf(is.tauxReduit)),
    normalRate: formatPercent(percentOf(is.tauxNormal)),
    tnsThreshold: formatPercent(selfEmployedDividendThresholdPercent(asOf)),
    trainingTrade: formatPercent(percentOf(training.tauxAutres)),
    trainingSpouse: formatPercent(percentOf(training.tauxConjointCollaborateur)),
    trainingCraft: formatPercent(percentOf(training.tauxArtisan)),
    ceilingYear: asOf.slice(0, 4),
    ceiling: formatEuros(ceiling.yearlyCents),
    flatTax: formatPercent(percentOf(Cgi_200_a.impositionForfaitaire({ dateAppreciationIn: day, revenusBrutsIn: money(0) }).taux)),
    abatement: formatPercent(percentOf(Cgi_158.abattementDividendes({ dateAppreciationIn: day, dividendesIn: money(0) }).tauxAbattement)),
  }
}

const LAW = remunerationFigures(lawToday())

const InputSchema = z.object({
  companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.'),
  fiscalYearId: z.string().min(1).max(100).optional().describe('Fiscal year id, from list_fiscal_years; by default the one in progress.'),
  scenarioId: z.string().min(1).max(100).optional().describe('A saved scenario (scenarios of a previous answer): starts from its inputs.'),
  basis: z.enum(BASES).optional().describe('Figure of the books that prefills the result: current (year to date), projection (year to date over twelve months), closed (last closed year).'),
  resultBeforePay: eurosInput.optional().describe('Result of the year before the director’s pay and before the IS, in euros (overrides the books).'),
  status: z.enum(DIRECTOR_STATUSES).optional().describe('assimile (président of SAS, minority gérant) or tns (majority gérant of SARL, EURL); by default from the legal form and the share held.'),
  reducedRate: z.boolean().optional().describe(`Whether the ${LAW.reducedRate} IS rate applies (CGI art. 219, I, b).`),
  sharePercent: percent.optional().describe('Share of the capital held by the director, in percent.'),
  familySituation: z.enum(FAMILY_SITUATIONS).optional().describe('single (célibataire, divorcé or taxed apart), married (married or PACS, taxed jointly) or widowed; with the children it gives the parts of quotient familial (CGI 194). single by default.'),
  children: z.number().int().min(0).max(30).optional().describe('Children in the exclusive or main charge of the household. 0 by default.'),
  alternatingChildren: z.number().int().min(0).max(30).optional().describe('Minor children in alternating residence. 0 by default.'),
  livesAlone: z.boolean().optional().describe('A single or divorced parent living alone (CGI 194, II). false by default.'),
  nonResident: z.boolean().optional().describe('The director is not domiciled in France for tax purposes (CGI 4 B): income tax at least the minimum tax of CGI 197 A, and the withholding of CGI 182 A on the pay set off against it. By default from the président’s payroll record (tax domicile abroad), else false.'),
  otherIncome: eurosInput.min(0).optional().describe('Other net taxable income of the household, in euros.'),
  premiums: eurosInput.min(0).optional().describe('Share premiums held by a TNS director, the spouse or PACS partner and the minor children, in euros.'),
  currentAccount: eurosInput.min(0).optional().describe('Average balance of the current accounts of a TNS director, the spouse or PACS partner and the minor children, in euros.'),
  familySharePercent: percent.optional().describe(`TNS: share of the capital held by the spouse or PACS partner and the minor children, in percent; their capital and dividends count in the ${LAW.tnsThreshold} threshold (CSS L136-3, II, 2°). 0 by default.`),
  tnsTraining: z.enum(TNS_TRAINING_KINDS).optional().describe(`TNS training contribution (Code du travail L6331-48): trade (${LAW.trainingTrade} of the ceiling, default), trade_with_spouse (${LAW.trainingSpouse}, conjoint collaborateur) or craft (${LAW.trainingCraft}).`),
  headcount: z.number().int().min(0).max(1_000_000).optional().describe('Assimilé salarié: annual headcount of the company; the thresholds of the FNAL, forfait social on prévoyance, versement mobilité and training contribution come from @kledg/law. 0 by default.'),
  previousHeadcounts: z.array(z.number().int().min(0).max(1_000_000)).max(5).optional().describe('Assimilé salarié: annual headcounts of the five previous years, most recent first; a threshold applies once reached five consecutive years (CSS L130-1, II). By default the headcount of the year, those five years.'),
  accidentRatePercent: percent.optional().describe(`Assimilé salarié: AT/MP rate notified to the company, in percent. No text sets a common rate; by default Kledg uses ${formatBp(PRODUCT_DEFAULTS.accidentRateBp)}, a product choice and not a legal value.`),
  mobilityRatePercent: z.number().min(0).max(5).multipleOf(0.01).optional().describe('Assimilé salarié: local rate of the versement mobilité, in percent, applied once its headcount threshold applies.'),
  payMonths: z.number().int().min(1).max(24).optional().describe('Assimilé salarié: months of the fiscal year the director is in office and paid (1 to 24); the social security ceiling is that of these months (CSS R242-2). By default the months of the fiscal year.'),
  otherReferenceIncome: eurosInput.min(0).optional().describe('Other amounts of the household’s revenu fiscal de référence (CGI 1417, IV, 1°, a to e: deducted PER contributions, exempt income...), in euros; added to the net taxable income for the contributions on high incomes.'),
  highIncomeSmoothing: z
    .object({
      previousYearReferenceIncome: eurosInput.min(0).describe('Revenu fiscal de référence of the previous year, in euros.'),
      yearBeforeReferenceIncome: eurosInput.min(0).describe('Revenu fiscal de référence of the year before, in euros.'),
      liableBothYears: z.boolean().describe('The household was liable to the income tax both years for more than half of its income.'),
    })
    .optional()
    .describe('Smoothing of an exceptional income of the contribution on high incomes (CGI 223 sexies, II, 1). None by default.'),
  dependents: z.number().int().min(0).max(40).optional().describe('Dependants of the household (CGI 196 to 196 B), each adding to the allowance of the contribution différentielle (CGI 224); the children by default.'),
  ceilingYear: z.number().int().min(2000).max(2100).optional().describe('Year of the social security ceiling and of the SMIC; by default the year the fiscal year ends in. Values from @kledg/law; a year it does not hold is refused.'),
  dividendTaxation: z.enum(DIVIDEND_TAXATIONS).optional().describe(`pfu (flat tax), bareme (progressive scale with the ${LAW.abatement} abatement) or best (the better of the two).`),
  distributionPercent: percent.optional().describe('Share of the distributable profit paid as dividends, in percent (100 by default).'),
  mixPercent: percent.optional().describe('Share of the result spent on the remuneration in the mix scenario, in percent.'),
})

const bp = (value: number | undefined) => (value === undefined ? undefined : Math.round(value * 100))
const euros = (cents: number | null) => (cents === null ? null : fromCents(cents))

export function registerRemunerationReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'simulate_remuneration',
    {
      title: 'Simulation rémunération et dividendes du dirigeant',
      description: describeTool({
        summary:
          `Simulates, for the director-shareholder of a company at the IS, what remains after pay or dividends for a fiscal year: the result before the director’s pay is read from the books (year to date, projected, or last closed year; 644 and 646 added back) and can be overridden; the status comes from the legal form (assimilé salarié for SAS, SASU, SA, minority gérant; TNS for a majority gérant of SARL or EURL). Compares four scenarios side by side: all remuneration, all dividends, a mix, and the optimum that maximises the director’s net income within the distributable profit. Each scenario gives the cost for the company, the IS (${LAW.reducedRate} then ${LAW.normalRate}), the legal reserve (C. com. L232-10), the dividends, the social contributions (approximated rates, with the social security ceiling of the year the fiscal year ends in: ${LAW.ceiling} in ${LAW.ceilingYear}; FNAL, forfait social, versement mobilité and training contribution by headcount), the prélèvements sociaux at the rates of the year (CSG, CRDS and the prélèvement de solidarité, read from @kledg/law on the dividends simulated: the table gives their total rate and the sources their texts) or the TNS contributions on the dividends of the manager, the spouse or PACS partner and the minor children above ${LAW.tnsThreshold} of their capital, premiums and current accounts (CSS L136-3, II, 2°), the income tax (scale of the year, quotient familial, PFU ${LAW.flatTax} or scale with the ${LAW.abatement} abatement, contribution exceptionnelle sur les hauts revenus of CGI 223 sexies with the smoothing of II when the two previous reference incomes are given, contribution différentielle of CGI 224 for the years of income highIncomeDifferentialContribution holds, on the revenu fiscal de référence of CGI 1417, IV) and the net income (of the household when the spouse or minor children of a TNS hold shares: their dividends are in its income). An indicative simulation, never advice: repeat the disclaimer to the user.`,
        access: 'read',
        permission: REMUNERATION_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents; shares and rates in percent.',
        never: 'gives advice, saves a scenario, changes the approval of the accounts, posts an entry or pays anything.',
      }),
      inputSchema: InputSchema,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(InputSchema, raw)
        await guard.require(args.companyId, REMUNERATION_READ)
        const overrides: RemunerationOverrides = {
          ...(args.resultBeforePay !== undefined && { resultBeforePayCents: centsFromEuros(args.resultBeforePay, 'Résultat avant rémunération') }),
          ...(args.status !== undefined && { status: args.status }),
          ...(args.reducedRate !== undefined && { reducedRate: args.reducedRate }),
          ...(args.sharePercent !== undefined && { shareBp: bp(args.sharePercent) }),
          ...(args.familySituation !== undefined && { familySituation: args.familySituation }),
          ...(args.children !== undefined && { children: args.children }),
          ...(args.alternatingChildren !== undefined && { alternatingChildren: args.alternatingChildren }),
          ...(args.livesAlone !== undefined && { livesAlone: args.livesAlone }),
          ...(args.nonResident !== undefined && { nonResident: args.nonResident }),
          ...(args.otherIncome !== undefined && { otherIncomeCents: centsFromEuros(args.otherIncome, 'Autres revenus') }),
          ...(args.premiums !== undefined && { premiumsCents: centsFromEuros(args.premiums, 'Primes d’émission') }),
          ...(args.currentAccount !== undefined && { currentAccountCents: centsFromEuros(args.currentAccount, 'Compte courant') }),
          ...(args.familySharePercent !== undefined && { familyShareBp: bp(args.familySharePercent) }),
          ...(args.tnsTraining !== undefined && { tnsTraining: args.tnsTraining }),
          ...(args.headcount !== undefined && { headcount: args.headcount }),
          ...(args.previousHeadcounts !== undefined && { previousHeadcounts: args.previousHeadcounts }),
          ...(args.accidentRatePercent !== undefined && { accidentRateBp: bp(args.accidentRatePercent) }),
          ...(args.mobilityRatePercent !== undefined && { mobilityRateBp: bp(args.mobilityRatePercent) }),
          ...(args.payMonths !== undefined && { payMonths: args.payMonths }),
          ...(args.otherReferenceIncome !== undefined && { otherReferenceIncomeCents: centsFromEuros(args.otherReferenceIncome, 'Autres montants du revenu fiscal de référence') }),
          ...(args.highIncomeSmoothing !== undefined && {
            highIncomeSmoothing: {
              previousYearCents: centsFromEuros(args.highIncomeSmoothing.previousYearReferenceIncome, 'Revenu fiscal de référence de l’année précédente'),
              yearBeforeCents: centsFromEuros(args.highIncomeSmoothing.yearBeforeReferenceIncome, 'Revenu fiscal de référence de l’avant-dernière année'),
              liableBothYears: args.highIncomeSmoothing.liableBothYears,
            },
          }),
          ...(args.dependents !== undefined && { dependents: args.dependents }),
          ...(args.ceilingYear !== undefined && { ceilingYear: args.ceilingYear }),
          ...(args.dividendTaxation !== undefined && { dividendTaxation: args.dividendTaxation }),
          ...(args.distributionPercent !== undefined && { distributionBp: bp(args.distributionPercent) }),
          ...(args.mixPercent !== undefined && { mixBp: bp(args.mixPercent) }),
        }
        const view = await loadRemuneration(args.companyId, {
          fiscalYearId: args.fiscalYearId,
          scenarioId: args.scenarioId,
          basis: args.basis,
          inputs: Object.keys(overrides).length ? JSON.stringify(overrides) : undefined,
        })
        const sim = view.simulation
        const i = view.inputs
        return json({
          disclaimer: DISCLAIMER,
          status: view.status,
          statusReason: view.statusReason,
          rulesYear: view.rulesYear,
          fiscalYear: view.fiscalYear,
          bases: view.bases.map((b) => ({ basis: b.basis, label: b.label, resultBeforeTax: euros(b.resultBeforeTaxCents), directorPayBooked: euros(b.directorPayBookedCents), resultBeforePay: euros(b.resultBeforePayCents) })),
          basis: view.basis,
          inputs: i
            ? {
                resultBeforePay: euros(i.resultBeforePayCents),
                status: i.status,
                reducedRate: i.reducedRate,
                reducedRateCeiling: euros(i.reducedRateCeilingCents),
                legalReserveRequired: i.legalReserveRequired,
                capital: euros(i.capitalCents),
                legalReserve: euros(i.legalReserveCents),
                priorLosses: euros(i.priorLossesCents),
                sharePercent: i.shareBp / 100,
                premiums: euros(i.premiumsCents),
                currentAccount: euros(i.currentAccountCents),
                familySharePercent: (i.familyShareBp ?? 0) / 100,
                tnsTraining: i.tnsTraining ?? 'trade',
                headcount: i.headcount ?? null,
                previousHeadcounts: i.previousHeadcounts ?? null,
                accidentRatePercent: i.accidentRateBp === undefined ? null : i.accidentRateBp / 100,
                mobilityRatePercent: (i.mobilityRateBp ?? 0) / 100,
                payMonths: i.payMonths ?? 12,
                otherReferenceIncome: euros(i.otherReferenceIncomeCents ?? 0),
                highIncomeSmoothing: i.highIncomeSmoothing
                  ? { previousYearReferenceIncome: euros(i.highIncomeSmoothing.previousYearCents), yearBeforeReferenceIncome: euros(i.highIncomeSmoothing.yearBeforeCents), liableBothYears: i.highIncomeSmoothing.liableBothYears }
                  : null,
                dependents: i.dependents ?? null,
                ceilingYear: i.ceilingYear ?? view.rulesYear,
                socialSecurityCeiling: euros(view.passCents),
                household: householdText(i),
                otherIncome: euros(i.otherIncomeCents),
                dividendTaxation: i.dividendTaxation,
                distributionPercent: i.distributionBp / 100,
                mixPercent: i.mixBp / 100,
              }
            : null,
          scenarios: sim
            ? SCENARIO_ORDER.map((id) => {
                const s = sim.scenarios[id]
                return {
                  id,
                  label: s.label,
                  remunerationPercent: s.remunerationShareBp / 100,
                  company: Object.fromEntries(Object.entries(s.company).map(([k, v]) => [k.replace(/Cents$/, ''), euros(v)])),
                  pay: { gross: euros(s.pay.grossCents), employerContributions: euros(s.pay.employerContributionsCents), employeeContributions: euros(s.pay.employeeContributionsCents), net: euros(s.pay.netCents), taxable: euros(s.pay.taxableCents) },
                  dividends: { received: euros(s.dividends.receivedCents), tnsThreshold: euros(s.dividends.thresholdCents), activityPart: euros(s.dividends.activityPartCents), householdActivityPart: euros(s.dividends.householdActivityPartCents), socialLevies: euros(s.dividends.socialLeviesCents), familyReceived: euros(s.dividends.familyReceivedCents), familySocialLevies: euros(s.dividends.familySocialLeviesCents), tnsContributions: euros(s.dividends.tnsContributionsCents), taxation: s.dividends.taxation },
                  incomeTax: { director: euros(s.incomeTax.directorCents), highIncomeContribution: euros(s.incomeTax.highIncomeContributionCents), highIncomeSmoothed: s.incomeTax.highIncomeSmoothed, differentialContribution: euros(s.incomeTax.differentialContributionCents), referenceIncome: euros(s.incomeTax.referenceIncomeCents), marginalRatePercent: s.incomeTax.marginalRateBp / 100, other: s.incomeTax.other ? { taxation: s.incomeTax.other.taxation, director: euros(s.incomeTax.other.directorCents) } : null },
                  netIncome: euros(s.person.netIncomeCents),
                  levies: euros(s.leviesCents),
                }
              })
            : [],
          table: sim ? breakdownRows(sim).map((r) => ({ label: r.label, ...Object.fromEntries(SCENARIO_ORDER.map((id) => [id, euros(r.values[id])])) })) : [],
          notes: [...view.checks, ...(sim?.notes ?? [])],
          savedScenarios: view.scenarios.map((s) => ({ id: s.id, name: s.name, rulesYear: s.rulesYear, remunerationCost: euros(s.remunerationCostCents), dividends: euros(s.dividendsCents), netIncome: euros(s.netIncomeCents) })),
          approvalProposedDividends: euros(view.approval.proposedDividendsCents),
          sources: view.sources,
          reviewUrl: kledgPageUrl(args.companyId, view.fiscalYear ? `remuneration?exercice=${view.fiscalYear.id}` : 'remuneration'),
        })
      }),
  )
}
