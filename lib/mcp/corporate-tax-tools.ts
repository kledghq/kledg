/**
 * Read tool of the impôt sur les sociétés worksheet (lib/corporate-tax,
 * docs/impot-societes.md): get_corporate_tax. Same rule as
 * GET /api/companies/[id]/corporate-tax: the company guard with
 * CORPORATE_TAX_READ (reports:read), then the service computes the tax
 * result, the IS, the acomptes of the next year and the balance from the
 * validated entries. Subsidiaries are read through the same guard (the
 * connection's grant and the user's role in each). Kledg prepares; the
 * user files the return and pays on impots.gouv.fr.
 *
 * list_company_vehicles reads the register of passenger vehicles and the
 * annual taxes on CO2 and pollutant emissions of the last calendar years,
 * like GET /api/companies/[id]/corporate-tax/vehicles; get_vehicle_allocation_statement
 * reads the statement of the passenger cars of an exercice (CGI art. 54 bis),
 * like GET /api/companies/[id]/corporate-tax/vehicles/allocation-statement.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard, McpAccess } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import type { GroupAccess } from '@/lib/management-fees/access'
import { loadCorporateTax } from '@/lib/corporate-tax/load-corporate-tax.service'
import { CORPORATE_TAX_DEADLINE_PATTERN } from '@/lib/corporate-tax/deadline-links'
import { CORPORATE_TAX_READ } from '@/lib/corporate-tax/permissions'
import { ACOMPTE_LINES } from '@/lib/corporate-tax/acomptes'
import { loadVehicleRegister } from '@/lib/corporate-tax/vehicle-register.service'
import { loadVehicleAllocationStatementView } from '@/lib/corporate-tax/export-vehicle-allocation-statement.service'
import { forAssistant } from '@/lib/mcp/euros'
import { fromCents } from '@/lib/utils/money'
import * as Cgi_209 from '@kledg/law/Cgi_209'
import * as Cgi_216 from '@kledg/law/Cgi_216'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_235_ter_zc from '@kledg/law/Cgi_235_ter_zc'
import { cents, date, decimalOf, integer, money, percentOf, textInForce, UNIT, type Versioned } from '@kledg/law/valeurs'
import { formatBp, formatEuros, formatFraction, lawToday } from '@/lib/utils/law-format'

const euros = (cents: number | null) => (cents === null ? null : fromCents(cents))

/**
 * Rates and limits the description quotes, read from @kledg/law on the day
 * the server starts (CGI art. 209, I; 219, I; 235 ter ZC; 216; 219, I, a
 * quinquies): large example bases make each rate exact to the basis point.
 */
function corporateTaxFigures(asOf: string) {
  const bp = (part: number, base: number) => formatBp(Math.round((part * 10_000) / base))
  const big = 1_000_000_000_00
  const held = <Tag extends string>(module: Versioned<Tag>, rule: string) => {
    if (textInForce(module, asOf) === null) throw new Error(`${rule}: aucune règle de @kledg/law au ${asOf}`)
  }
  const d = date(asOf)
  const twelveMonths = Cgi_219.DureeExercice.MoisEntiers(integer(12))
  held(Cgi_219, 'CGI art. 219')
  const is = Cgi_219.impotSurLesSocietes({ dateAppreciationIn: d, beneficeImposableIn: money(big), chiffreAffairesIn: money(0), dureeExerciceIn: twelveMonths, capitalEntierementLibereIn: true, detentionPersonnesPhysiquesIn: true })
  held(Cgi_235_ter_zc, 'CGI art. 235 ter ZC')
  const cs = Cgi_235_ter_zc.contributionSociale({ dateAppreciationIn: d, impotSurLesSocietesIn: money(big), chiffreAffairesIn: money(big), dureeExerciceIn: twelveMonths, capitalEntierementLibereIn: false, detentionPersonnesPhysiquesIn: false })
  held(Cgi_209, 'CGI art. 209, I')
  const deficitsOf = (taxResultCents: number, openingDeficitsCents: number) =>
    Cgi_209.imputationDeficits({ dateAppreciationIn: d, resultatFiscalIn: money(taxResultCents), deficitsAnterieursIn: money(openingDeficitsCents), abandonsProcedureIn: money(0), abandonsArticle39In: money(0) })
  const limit = cents(deficitsOf(0, 0).limite)
  const above = 1_000_000_00
  const deficits = deficitsOf(limit + above, big)
  held(Cgi_216, 'CGI art. 216')
  const costShare = Cgi_216.quotePartFraisEtCharges({ dateAppreciationIn: d, produitsDesParticipationsIn: money(0), societesDuMemeGroupeIn: false, membresDepuisPlusDUnExerciceIn: false, filialeEuropeenneEligibleIn: false })
  const participations = Cgi_219.tauxPlusValueLongTerme({ dateAppreciationIn: d, natureIn: Cgi_219.NatureGain.TitresDeParticipation(UNIT) })
  return {
    reducedRate: bp(cents(is.impotTauxReduit), cents(is.baseTauxReduit)),
    reducedCeiling: formatEuros(cents(is.plafondTauxReduit)),
    normalRate: bp(cents(is.impotTauxNormal), cents(is.baseTauxNormal)),
    socialRate: bp(cents(cs.contribution), cents(cs.base)),
    socialAllowance: formatEuros(cents(cs.abattement)),
    deficitLimit: formatEuros(limit),
    deficitShare: bp(cents(deficits.deficitImpute) - limit, above),
    costShare: formatFraction(decimalOf(costShare.taux)),
    participationRate: formatBp(Math.round(percentOf(participations.taux) * 100)),
    participationCostShare: formatBp(Math.round(percentOf(participations.tauxQuotePart) * 100)),
  }
}

const IS = corporateTaxFigures(lawToday())

const InputSchema = z.object({
  companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.'),
  fiscalYearId: z.string().min(1).max(100).optional().describe('Fiscal year id, from list_fiscal_years; by default the exercice whose balance is due next, else the one in progress.'),
  deadline: z.string().regex(CORPORATE_TAX_DEADLINE_PATTERN, 'Échéance inconnue').optional().describe('A deadline id from list_tax_deadlines (is-acompte, is-solde, liasse): opens the worksheet that computes it.'),
})

const VehiclesInputSchema = z.object({ companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.') })
const AllocationInputSchema = VehiclesInputSchema.extend({ fiscalYearId: z.string().min(1).max(64).optional().describe('Fiscal year id, from list_fiscal_years; the last one closed by today by default.') })

/** The group access of a connection: its company guard (grant, membership, role) for each subsidiary. */
export function mcpGroupAccess(access: McpAccess, guard: CompanyGuard): GroupAccess {
  return { userId: access.user.id, require: (id, permission) => guard.require(id, permission), companyIds: () => guard.companyIds() }
}

export function registerCorporateTaxReadTools(server: McpServer, access: McpAccess, guard: CompanyGuard) {
  server.registerTool(
    'get_corporate_tax',
    {
      title: 'Préparation de l’impôt sur les sociétés',
      description: describeTool({
        summary:
          `Prepares the impôt sur les sociétés of a fiscal year from the validated entries: the tax result worksheet (accounting result, reintegrations read with certainty from the accounts: the IS, the taxes on vehicles, fines; deductions: the carry-back credit, dividends of subsidiaries under the parent-subsidiary regime (CGI art. 145) with the ${IS.costShare} quote-part; manual lines, among them gains and losses on titres de participation at ${IS.participationRate} with the ${IS.participationCostShare} quote-part, mécénat gifts and their reduction, a carry-back of the deficit, debt waivers and transferred deficits), with the line of the 2033-B-SD (régime simplifié) or 2058-A-SD (régime normal); the deficits carried forward and their history (${IS.deficitLimit} plus ${IS.deficitShare} cap, CGI art. 209); the IS at ${IS.reducedRate} up to ${IS.reducedCeiling} (prorated) when eligible and ${IS.normalRate} above (CGI art. 219), with the eligibility answers; the contribution sociale (${IS.socialRate} above ${IS.socialAllowance}); credits, with the 2069-RCI-SD of the reductions and credits held (form2069Rci, whole euros: mécénat, research, family credit computed with familyTaxCredit from the expenses typed (familyCredit), overseas credit of CGI art. 244 quater W from the base typed on the overseas investment); the contribution exceptionnelle of large companies when the exercice is one it concerns; the taxe sur les actifs non professionnels (CGI art. 235 ter C) on the facts typed (nonProfessionalAssets); the profit taxable under CGI art. 209 B added back on its line (2058-A L7); the 2069-A-SD of the research and innovation expenses typed (form2069A, whole euros, form2069ALines); the facts typed with save_corporate_tax_inputs (facts: researchSize for the EU size of the innovation credit, activityOperation for CGI art. 221, 5, foreignExpenses paid abroad under CGI art. 238 A, exceptionalEstimate of the contribution exceptionnelle) and the expenses paid abroad as art. 238 A and 54 quater read them (foreignExpenses: deductible, on the relevé); the balance of the relevé 2572-SD and its date; the 2572-SD line by line; the acomptes 2571-SD of the next exercice (dates, amounts as lines ${ACOMPTE_LINES.a01}, ${ACOMPTE_LINES.a02} and ${ACOMPTE_LINES.a04}, exemption when the reference IS is small, CGI art. 1668; versements of the contribution sociale, art. 1668 D; each acompte with its relevé 2571-SD line by line, A01 to A18, B01 to B05 and the total to pay; lines B07 and B08 of the contribution exceptionnelle on the relevé of the last acompte of the exercice it concerns, in the exceptional-contribution check); paidOnline on the balance and the acomptes (paid by télérèglement, CGI art. 1681 septies, 4); the acomptes paid of the 2572-SD as recorded or, when none is recorded, as the 444 account shows them (acomptesPaidFrom); the claims of the 2573-SD (excess of acomptes, carry-back claim, refundClaims); the expenses of CGI art. 39, 4 the associés approve (sumptuary); the partner interest limit with the average sums left read from the 455 accounts day by day unless typed; checks; what stays manual; sources. Each form gives its millesime and requestedMillesime (the one of the year): when they differ, @kledg/law does not hold the form of the year yet and Kledg filled the nearest one it holds, which the user checks against the form of the year (a check says so). status not-subject: the company is at the impôt sur le revenu, nothing to compute. Kledg never files: the user files on impots.gouv.fr.`,
        access: 'read',
        permission: CORPORATE_TAX_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents; form amounts (formEuros) in whole euros. Dates as yyyy-mm-dd.',
        never: 'files or submits a return, pays a tax, posts an entry or changes the books.',
      }),
      inputSchema: InputSchema,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(InputSchema, raw)
        await guard.require(args.companyId, CORPORATE_TAX_READ)
        const view = await loadCorporateTax(args.companyId, { fiscalYearId: args.fiscalYearId, deadline: args.deadline }, { access: mcpGroupAccess(access, guard) })
        const c = view.computation
        return json({
          status: view.status,
          today: view.today,
          fiscalYear: view.fiscalYear,
          regime: view.regime,
          forms: view.formTitle,
          reliable: view.reliable,
          worksheet: (c?.lines ?? []).map((l) => ({ formLine: l.formLine, label: l.label, kind: l.kind, origin: l.origin, amount: euros(l.amountCents), formEuros: l.euros, hint: l.hint, memo: l.memo ?? null })),
          tax: c
            ? {
                taxableProfit: euros(c.taxableProfitCents),
                reducedRate: { applied: c.reducedRate.applied, eligible: c.eligibility.eligible, base: euros(c.reducedRate.baseCents), ceiling: euros(c.reducedRate.ceilingCents), tax: euros(c.reducedRate.taxCents) },
                normalRate: { base: euros(c.normalRate.baseCents), tax: euros(c.normalRate.taxCents) },
                corporateTax: euros(c.corporateTaxCents),
                ifEligible: euros(c.ifEligibleCents),
                socialContribution: { exempt: c.socialContribution.exempt, amount: euros(c.socialContribution.cents) },
                credits: euros(c.creditsCents),
                creditsNotSetOff: euros(c.creditsLostCents),
                carryBack: c.carryBack
                  ? {
                      requested: euros(c.carryBack.requestedCents),
                      previousReturnKnown: c.carryBack.previousKnown,
                      deficit: euros(c.carryBack.deficitCents),
                      previousProfit: euros(c.carryBack.previousProfitCents),
                      distributed: euros(c.carryBack.distributedCents),
                      excluded: euros(c.carryBack.excludedCents),
                      carriedBack: euros(c.carryBack.carriedBackCents),
                      receivable: euros(c.carryBack.receivableCents),
                      form2039: view.carryBackForm,
                    }
                  : null,
                exceptionalContribution: c.exceptionalContribution ? { liable: c.exceptionalContribution.liable, turnover: euros(c.exceptionalContribution.turnoverCents), previousTurnover: euros(c.exceptionalContribution.previousTurnoverCents), base: euros(c.exceptionalContribution.baseCents), ratePercent: c.exceptionalContribution.ratePercent, amount: euros(c.exceptionalContribution.contributionCents) } : null,
                total: euros(c.totalCents),
                turnoverAnnualized: euros(c.eligibility.turnoverAnnualCents),
              }
            : null,
          answers: view.answers,
          deficits: c ? { ...Object.fromEntries(Object.entries(c.deficits).map(([k, v]) => [k, typeof v === 'number' ? euros(v) : v])), history: view.deficits.history.map((h) => ({ year: h.year, opening: euros(h.openingCents), imputed: euros(h.imputedCents), created: euros(h.createdCents), closing: euros(h.closingCents), basis: h.basis })) } : null,
          balance: view.balance ? { deadline: view.balance.deadline?.date ?? null, acomptesPaid: euros(view.balance.paidCents), acomptesPaidFrom: view.balance.paidFrom, balance: euros(view.balance.balanceCents), acomptesBooked: euros(view.balance.acomptesBookedCents), form2572: view.balance.form, contributionsPaid: { socialContribution: euros(view.balance.contributionsPaid.socialCents), rentalContribution: euros(view.balance.contributionsPaid.rentalCents), from: view.balance.contributionsPaid.from }, paidOnline: view.balance.paidOnline } : null,
          rentalIncome: view.rentalIncome ? { from: view.rentalIncome.from, subjectRents: euros(view.rentalIncome.cents), premises: view.rentalIncome.premises?.lines.map((l) => ({ label: l.label, rent: l.rentCents === null ? null : euros(l.rentCents), rentFrom: l.from, liable: l.scope?.liable ?? null, exemption: l.scope?.exemption ?? null })) ?? null } : null,
          acomptes: view.acomptes
            ? {
                exercice: view.acomptes.exercice,
                referenceTax: euros(view.acomptes.referenceTaxCents),
                exempt: view.acomptes.exempt,
                paidOnline: view.acomptes.paidOnline,
                form2571: { a01: euros(view.acomptes.form.a01Cents), a02: euros(view.acomptes.form.a02Cents), a04: euros(view.acomptes.form.a04Cents) },
                socialContributionInstalment: view.acomptes.socialContribution.exempt ? null : euros(view.acomptes.socialContribution.instalmentCents),
                lastAcompteFloorPercent: view.acomptes.lastAcompteFloorPercent,
                items: view.acomptes.items.map((i) => ({ number: i.number, date: i.date, amount: euros(i.amountCents), credits: i.credits.map((credit) => ({ line: credit.line, amount: euros(credit.cents) })), payable: euros(i.payableCents), reference: i.reference, exempt: i.exempt, note: i.note, deadlineId: i.deadlineId, form2571: i.releve ? forAssistant(i.releve) : null })),
                rentalContribution: view.acomptes.rentalContribution ? { rents: euros(view.acomptes.rentalContribution.rentsCents), gross: euros(view.acomptes.rentalContribution.grossCents), payable: euros(view.acomptes.rentalContribution.payableCents), withAcompte: view.acomptes.rentalContribution.number } : null,
                creditsLeft: euros(view.acomptes.creditsLeftCents),
              }
            : null,
          liasse: view.liasse,
          chargeEntry: view.charge,
          filing: view.filing,
          vehicles: forAssistant(view.vehicles),
          partnerInterest: view.partnerInterest ? forAssistant({ interestPaidCents: view.partnerInterest.interestPaidCents, averageLoansCents: view.partnerInterest.averageLoansCents, averageFrom: view.partnerInterest.averageFrom, rateBp: view.partnerInterest.rateBp, result: view.partnerInterest.result }) : null,
          // CGI art. 212, I and 212 bis (interestDeductionLimits): the loans of related or associée enterprises of the register and the part not deductible
          interestLimits: view.partnerInterest?.limits
            ? forAssistant({
                nothingDisallowed: view.partnerInterest.limits.nothingDisallowed,
                netChargesCents: view.partnerInterest.limits.netChargesCents,
                capCents: view.partnerInterest.limits.capCents,
                addBackCents: view.partnerInterest.limits.addBackCents,
                relatedLoans: view.partnerInterest.limits.relatedLoans.map((l) => ({ lenderName: l.lenderName, lender: l.lender, covered: l.covered, averageSumsCents: l.averageSumsCents, interestPaidCents: l.interestPaidCents, appliedRatePercent: l.appliedRateBp / 100, deductibleCents: l.deductibleCents, nonDeductibleCents: l.nonDeductibleCents })),
                relatedNonDeductibleCents: view.partnerInterest.limits.relatedNonDeductibleCents,
                relatedLine: view.partnerInterest.adjustments.find((a) => a.id === 'related-interest')?.form ?? null,
                thinlyCapitalised: view.partnerInterest.limits.thinlyCapitalised,
                unansweredLenders: view.partnerInterest.limits.unansweredLenders.map((l) => l.lenderName),
              })
            : null,
          article39Waivers: forAssistant(view.article39Waivers),
          sumptuary: euros(view.sumptuaryCents),
          form2069Rci: view.form2069Rci,
          overseasCredits: view.overseasCredits.map((credit) => ({ label: credit.label, base: euros(credit.baseCents), ratePercent: credit.ratePercent, credit: euros(credit.creditCents) })),
          nonProfessionalAssets: { facts: forAssistant(view.nonProfessionalAssets.facts), tax: forAssistant(view.nonProfessionalAssets.tax) },
          form2069A: view.form2069A,
          familyCredit: forAssistant(view.familyCredit),
          facts: forAssistant(view.facts),
          foreignExpenses: forAssistant({ rows: view.foreignExpenses.rows, statement: view.foreignExpenses.statement }),
          refundClaims: view.refundClaims.map((claim) => ({ id: claim.id, label: claim.label, closing: claim.closing, claim: euros(claim.claimCents), refundableNow: euros(claim.refundableCents), refundBy: claim.refundBy, refundableAfter: claim.refundableAfter, note: claim.note, form2573: claim.form ? { millesime: claim.form.millesime, requestedMillesime: claim.form.requestedMillesime, case: claim.form.case, refundable: claim.form.refundable, refundEuros: claim.form.refund, legalInterestEuros: claim.form.legalInterest } : null })),
          checks: view.checks.map((check) => ({ id: check.id, severity: check.severity, title: check.title, detail: check.detail, items: check.items ?? [] })),
          toFillByHand: view.notFromTheBooks,
          sources: view.sources,
          reviewUrl: kledgPageUrl(args.companyId, view.fiscalYear ? `impot-societes?exercice=${view.fiscalYear.id}` : 'impot-societes'),
        })
      }),
  )
  server.registerTool(
    'list_company_vehicles',
    {
      title: 'Registre des véhicules de tourisme',
      description: describeTool({
        summary:
          'Lists the passenger vehicles the company uses for its business (registration, first registration, CO2 scale WLTP, NEDC or fiscal horsepower, E85, pollutant category, exemption, period of use, price, owned, leased or reimbursed by mileage allowances, linked fixed asset, the person reimbursed and the kilometres typed) and, for each of the last calendar years, the annual taxes on CO2 and pollutant emissions per vehicle (CIBS art. L. 421-94 and following; for a reimbursed car, reimbursed gives the kilometres of its user, their source and the share of art. L. 421-110), the minoration of art. L. 421-111 on the reimbursed cars (reimbursed of the year), the whole euros to declare and where and when they are declared. export_report (report vehicles) gives the yearly statement (état récapitulatif, CIBS art. L. 421-164) as PDF or CSV. Also lists what Kledg does not compute (notCovered). The register feeds the depreciation cap of get_corporate_tax.',
        access: 'read',
        permission: CORPORATE_TAX_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents; co2Euros and pollutantsEuros in whole euros. Dates as yyyy-mm-dd.',
        never: 'files a declaration, pays a tax or changes the register.',
      }),
      inputSchema: VehiclesInputSchema,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(VehiclesInputSchema, raw)
        await guard.require(args.companyId, CORPORATE_TAX_READ)
        const view = await loadVehicleRegister(args.companyId)
        return json({ ...(forAssistant(view) as object), reviewUrl: kledgPageUrl(args.companyId, 'impot-societes/vehicules') })
      }),
  )
  server.registerTool(
    'get_vehicle_allocation_statement',
    {
      title: 'État des véhicules de tourisme (CGI, art. 54 bis)',
      description: describeTool({
        summary:
          'Statement of the passenger cars of an exercice to attach to the return of results (CGI art. 54 bis, applied to the impôt sur les sociétés by art. 223, 3): one row per vehicle of the register on the assets or whose costs the company bore during the exercice (owned, leased, reimbursed by mileage allowances), with its affectation (allocation), its days of use within the exercice, its cost, the depreciation of the exercice and the part above the cap of CGI art. 39, 4 (the same figures as get_corporate_tax), the rents of a leased car; required (due when a car is listed), omissions (affectation or rent missing: 15 € each, 150 € for a statement not filed, CGI art. 1729 B, in fine), totals and sources. Set the affectation and the rents with save_company_vehicle; export_report (report vehicle_allocation_statement) gives the PDF or CSV.',
        access: 'read',
        permission: CORPORATE_TAX_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'files the statement or the return, or changes the register.',
      }),
      inputSchema: AllocationInputSchema,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(AllocationInputSchema, raw)
        await guard.require(args.companyId, CORPORATE_TAX_READ)
        const view = await loadVehicleAllocationStatementView(args.companyId, { fiscalYearId: args.fiscalYearId })
        return json({ ...(forAssistant(view) as object), reviewUrl: kledgPageUrl(args.companyId, 'impot-societes/vehicules') })
      }),
  )
}
