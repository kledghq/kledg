/**
 * Read tools of the local taxes and of the declarations tracker
 * (docs/impots-locaux.md, docs/echeances.md):
 * - get_local_taxes: the CFE (from the avis entered) and the CVAE (from
 *   the books) of a year, as GET /api/companies/[id]/local-taxes;
 * - list_declarations_status: every deadline of a fiscal year with its
 *   status (à faire, déposée, payée, en retard, non due), as the Échéances
 *   page, GET /api/deadlines.
 * - get_ifer: the IFER of a year from the installations held on 1 January,
 *   as GET /api/companies/[id]/local-taxes/ifer.
 * Each checks the company guard with reports:read first. Kledg never files
 * nor pays: the user does on impots.gouv.fr.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { loadDeadlinesView } from '@/lib/deadlines/load-deadlines.service'
import { DEADLINE_CATEGORIES } from '@/lib/deadlines/types'
import { DECLARATIONS_READ } from '@/lib/declarations/permissions'
import { DECLARATION_STATUS_CODES, type TrackedDeadline } from '@/lib/declarations/status'
import { electronicMeansOf } from '@/lib/declarations/electronic-means'
import { loadLocalTaxes } from '@/lib/local-taxes/load-local-taxes.service'
import { loadIfer } from '@/lib/local-taxes/ifer.service'
import { forAssistant } from '@/lib/mcp/euros'
import { cvaeStatusText } from '@/lib/local-taxes/export-local-taxes.service'
import { LOCAL_TAXES_READ } from '@/lib/local-taxes/permissions'
import { cvaeFormNotHeldNotice } from '@/lib/local-taxes/cvae'
import { fromCents } from '@/lib/utils/money'
import * as Cgi_1478 from '@kledg/law/Cgi_1478'
import * as Cgi_1586_quater from '@kledg/law/Cgi_1586_quater'
import * as Cgi_1586_sexies from '@kledg/law/Cgi_1586_sexies'
import * as Cgi_1586_ter from '@kledg/law/Cgi_1586_ter'
import * as Cgi_1600 from '@kledg/law/Cgi_1600'
import * as Cgi_1647_d from '@kledg/law/Cgi_1647_d'
import * as Cgi_1679_quinquies from '@kledg/law/Cgi_1679_quinquies'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import { cents, date, decimalOf, integer, isoDate, money, percentOf } from '@kledg/law/valeurs'
import { heldScope } from '@/lib/law/held'
import { formatEuros, formatPercent, lawToday } from '@/lib/utils/law-format'

const euros = (cents: number | null | undefined) => (cents === null || cents === undefined ? null : fromCents(cents))

/**
 * get_local_taxes: what the tool returns, with the figures of the year in
 * force read from @kledg/law (the output carries those of the year asked).
 */
function localTaxesSummary(asOf: string): string {
  const year = Number(asOf.slice(0, 4))
  const yearStart = `${year}-01-01`
  const nextYearStart = `${year + 1}-01-01`
  const d = date(yearStart)
  const firstTaxed = heldScope(Cgi_1478, 'CGI art. 1478', nextYearStart, () => ({
    reductionPercent: percentOf(Cgi_1478.situationAnnee({ dateAppreciationIn: date(nextYearStart), anneeCreationIn: integer(year, 'creationYear') }).reductionPremiereAnnee),
  }))
  const instalmentRules = heldScope(Cgi_1679_quinquies, 'CGI art. 1679 quinquies', yearStart, () => {
    const r = Cgi_1679_quinquies.acompteCfe({ dateAppreciationIn: d, cotisationAnneePrecedenteIn: money(0) })
    return { sharePercent: percentOf(r.fractionAcompte), thresholdCents: cents(r.seuil), instalmentDueOn: r.dateLimiteConnue ? isoDate(r.dateLimiteAcompte) : null, balancePayableFrom: isoDate(r.dateExigibiliteSolde) }
  })
  const minimum = heldScope(Cgi_1647_d, 'CGI art. 1647 D', asOf, () => {
    const r = Cgi_1647_d.baseMinimum({ dateAppreciationIn: date(asOf), chiffreAffairesIn: money(0), dureeMoisIn: integer(12) })
    return { exemptUpToCents: r.exonerationPrevue ? cents(r.seuilExoneration) : null }
  })
  const maxRatePercent = heldScope(Cgi_1586_quater, 'CGI art. 1586 quater', yearStart, () => decimalOf(Cgi_1586_quater.tauxCvae({ dateAppreciationIn: d, chiffreAffairesIn: money(0) }).tauxE))
  const liability = heldScope(Cgi_1586_ter, 'CGI art. 1586 ter', yearStart, () => ({ liableAboveTurnoverCents: cents(Cgi_1586_ter.assujettissement({ dateAppreciationIn: d, chiffreAffairesIn: money(0) }).seuil) }))
  const cap = heldScope(Cgi_1586_sexies, 'CGI art. 1586 sexies', yearStart, () => {
    const r = Cgi_1586_sexies.plafondValeurAjoutee({ dateAppreciationIn: d, chiffreAffairesIn: money(0), valeurAjouteeIn: money(0) })
    return { thresholdCents: cents(r.seuilChiffreAffaires), upToPercent: percentOf(r.pourcentageJusquAuSeuil), abovePercent: percentOf(r.pourcentageAuDelaDuSeuil) }
  })
  const chamber = heldScope(Cgi_1600, 'CGI art. 1600', yearStart, () => {
    const r = Cgi_1600.taxeAdditionnelleCvae({ dateAppreciationIn: d, cotisationIn: money(0) })
    if (!r.taxeExiste) throw new Error(`CGI art. 1600: aucune règle de @kledg/law au ${yearStart}`)
    return { ratePercent: r.tauxFixe ? decimalOf(r.taux) : null }
  })
  const cvaeAcomptes = heldScope(Cgi_1679_septies, 'CGI art. 1679 septies', yearStart, () => ({
    thresholdCents: cents(Cgi_1679_septies.acomptesCvae({ dateAppreciationIn: d, cotisationAnneePrecedenteIn: money(0), cotisationDeReferenceIn: money(0) }).seuil),
  }))
  const chamberText = chamber.ratePercent === null ? `no rate held for ${year}` : `${formatPercent(chamber.ratePercent)} of the CVAE of ${year}`
  return `The local taxes of a calendar year. CFE: the avis d’imposition the user entered (Kledg cannot compute the rental value of CGI art. 1467 nor the commune rate), the situation (creation year: no CFE; the year after: base at ${formatPercent(100 - firstTaxed.reductionPercent)}, CGI art. 1478), the acompte (${formatPercent(instalmentRules.sharePercent)} of last year’s CFE when it reached ${formatEuros(instalmentRules.thresholdCents)}, due ${instalmentRules.instalmentDueOn ?? 'on the day of the avis'} in ${year}, CGI art. 1679 quinquies) and the balance (payable from ${instalmentRules.balancePayableFrom}), the expected charge by month with its account, the cotisation minimum (art. 1647 D, I, 1: turnover of year N-2 brought to twelve months, ${minimum.exemptUpToCents !== null ? `turnovers up to ${formatEuros(minimum.exemptUpToCents)} exempt, ` : ''}else the band of the table and the limits between which the commune sets the minimum base), the CFE drafts, the establishments on 1 January from the premises of get_premises (by commune; minimumBaseOnly for a domiciliation), the expectation (basis: none the year of creation, exempt, minimum-base, rental-value or unknown; the range of the base; an amount range from the rate of last year's avis, its total over the base the user entered; checks of the avis entered, level ok, info or warning), the declarations 1447-C-SD (creation, new establishment in another commune: before 1 January of the next year) and 1447-M-SD (premises taken or left within a commune: in May of the next year) with their worksheet from export_report cfe_declaration, the payment days (acompte and balance by 15 December, moved to the next working day, CGI ann. IV art. 199-0). CVAE: obligation (what the company files and why: nothing up to the threshold of the 1330, the CVAE frame of the 2033-E or 2059-E for a single establishment without employees, else the 1330), status of the year (computed for the years @kledg/law holds, earlier years not covered, abolished by loi n° 2025-127 art. 62; up to 2023 the CVAE is raised to the cotisation minimum of art. 1586 septies of the year, given in the output, unless box G exempts the whole of it), maximum rate (${formatPercent(maxRatePercent)} in ${year}), turnover and value added of the fiscal years closed in the year from the SIG plus 74, 75, 791 minus 65 and manual adjustments, capped at ${formatPercent(cap.upToPercent)} of turnover up to ${formatEuros(cap.thresholdCents)}, ${formatPercent(cap.abovePercent)} above, declaration 1330 when the turnover requires it, CVAE above ${formatEuros(liability.liableAboveTurnoverCents)} of turnover, effective rate rounded to the hundredth, dégrèvement of art. 1586 quater, franchise of art. 1586 septies, contribution complémentaire of 2025, taxe additionnelle for the chambers of commerce (CGI art. 1600, III: ${chamberText}, the rate of the year asked in the output; nil when the user ticked the exemption, box M0 / J0), boxes the user entered with save_local_taxes (boxes: D0 no cap of the value added, G exemptions, H réduction supplémentaire, for the 1329-DEF and for each relevé 1329-AC), amounts in whole euros as on the 1329-DEF, acomptes 1329-AC when last year’s CVAE exceeded ${formatEuros(cvaeAcomptes.thresholdCents)} (each with its taxe additionnelle; no payment when a relevé is under the dispense printed on the forms Kledg holds, dispenseNotChecked for another year; in 2025 the single instalment of the contribution complémentaire). Each relevé takes the value added of the last declaration of results required on the day it is paid (references.june and references.september: current, the fiscal years closed in the year, when their declaration was due by then, else previous); acomptes.second is the relevé of September: when a newer declaration was required between the two, it is computed on it (dueOnNewerDeclaration, box I) and adjusts the first instalment (increase, box J; decrease, box K; each = I + J - K, box L). settlement: the 1329-DEF through the instalments paid (box M), the balance of each tax (I3, J3, L3) or its excess (I4, J4, L4), toPay (line 27) or refund (line 28, refunded within sixty days, CGI art. 1679 septies); fromForm true when @kledg/law fills the 1329-DEF of the year, else composed from the articles (every box rounded as the form). prepare_cvae_entry prepares the payment of each relevé and of the liquidation as a draft. The deadlines of the 1330, the instalments and the 1329-DEF come from the books when they settle them, else from the settings. instalmentsPaid: the instalments of the year paid, from the bank payments booked to 63511 or 447 that name the CVAE (from books) else from the amounts recorded as paid on the instalment deadlines (from deadlines), split between CVAE, taxe additionnelle and contribution complémentaire as the relevés ask; null when none is found. forms: the boxes of the forms @kledg/law fills, whole euros: declaration1330 (1330-CVAE-SD: boxA3, boxA2, declarationRequired, employeeSplitRequired, the millésime used, requestedMillesime the year's, and published false when they differ: the form of the year is not published yet and Kledg filled the nearest one held), liquidation1329Def (1329-DEF 2024 and 2025: lines 01 to 26, 04 in percent, box K0; lines 12, 16 and 21, boxes I2, J2 and L2, are the instalments paid of instalmentsPaid), instalment1329Ac (relevé 1329-AC of June 2025 and 2026: lines 01 to 18, box N0); null for the other years, never filled on another millésime as their rates change every year (notHeld says so when the CVAE or its acomptes are due). Plafonnement estimate (art. 1647 B sexies; floored by the cotisation minimum of the commune when the user entered it, floorIgnored otherwise). Deadlines of both taxes with their status. Sources.`
}

/** A deadline with its status, as the tools return it (amounts in euros). */
export function deadlineStatusJson(d: TrackedDeadline) {
  return {
    deadlineId: d.id,
    date: d.date,
    lateAfter: d.status.lateAfter,
    label: d.label,
    form: d.form,
    category: d.category,
    rule: d.ruleId,
    kind: d.status.kind,
    status: d.status.status,
    statusLabel: d.status.label,
    settled: d.status.settled,
    filedOn: d.status.filedOn,
    paidOn: d.status.paidOn,
    amount: euros(d.status.amountCents),
    filedFrom: d.status.filedFrom,
    paidFrom: d.status.paidFrom,
    lockedFields: d.status.locked,
    recordedOn: d.status.sourcePage ? { page: d.status.sourcePage.label } : null,
    note: d.status.record?.note ?? null,
    attachment: d.status.record?.attachmentId ? { id: d.status.record.attachmentId, fileName: d.status.record.attachmentName } : null,
    attachmentReference: d.status.record?.attachmentReference ?? null,
    filingMethod: d.status.record?.filingMethod ?? null,
    paymentMethod: d.status.record?.paymentMethod ?? null,
    formalNoticeReceivedOn: d.status.record?.formalNoticeReceivedOn ?? null,
    /** The return is due online and/or the tax by télérèglement (CGI 1649 quater B quater, 1681 septies, 1695 quater), and the surcharge of CGI 1738 when recorded otherwise. */
    electronicMeans: (() => {
      const means = electronicMeansOf(d, d.status.record)
      return means.onlineFiling || means.onlinePayment
        ? { onlineFiling: means.onlineFiling, onlinePayment: means.onlinePayment, surcharge: means.surcharge ? euros(means.surcharge.surchargeCents) : null, message: means.message }
        : null
    })(),
    condition: d.condition ?? null,
    /** What the calendar says about the deadline itself (an acompte whose reference IS Kledg does not hold, an online extension). */
    calendarNote: d.note ?? null,
    estimated: d.estimated,
  }
}

const LocalTaxesInput = z.object({
  companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.'),
  year: z.number().int().min(2010).max(2100).optional().describe('Calendar year of imposition; the current year by default.'),
})

const StatusInput = z.object({
  companyId: z.string().min(1, 'La société est requise').describe('Company id, from list_companies.'),
  fiscalYearId: z.string().max(64).optional().describe('Fiscal year id, from list_fiscal_years. Defaults to the current fiscal year.'),
  category: z.enum(DEADLINE_CATEGORIES).optional().describe('tva, is, liasse, cfe, cvae, salaires (taxe sur les salaires), formation (bilan pédagogique et financier), juridique, dividendes, facturation or comptabilite (closing of the periods); all by default.'),
  status: z.enum(DECLARATION_STATUS_CODES).optional().describe('todo, filed, paid, overdue or not-due; all by default.'),
  unsettledOnly: z.boolean().default(false).describe('true: only the deadlines with something left to do.'),
})

export function registerLocalTaxReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_local_taxes',
    {
      title: 'Impôts locaux (CFE, CVAE)',
      description: describeTool({
        summary:
          localTaxesSummary(lawToday()),
        access: 'read',
        permission: LOCAL_TAXES_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd. Rates as French percentages.',
        never: 'files a declaration, pays a tax, posts an entry or changes the books.',
      }),
      inputSchema: LocalTaxesInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(LocalTaxesInput, raw)
        await guard.require(args.companyId, LOCAL_TAXES_READ)
        const view = await loadLocalTaxes(args.companyId, { year: args.year })
        const c = view.cvae.computation
        return json({
          today: view.today,
          year: view.year,
          foundationYear: view.foundationYear,
          cfe: {
            situation: view.cfe.situation,
            avis: view.cfe.avis ? { total: euros(view.cfe.avis.totalCents), acompte: euros(view.cfe.avis.acompteCents), base: euros(view.cfe.avis.baseCents), noticeOn: view.cfe.avis.noticeOn, note: view.cfe.avis.note } : null,
            previousYear: view.cfe.previous ? { year: view.cfe.previous.year, total: euros(view.cfe.previous.totalCents) } : null,
            acompte: euros(view.cfe.schedule.acompteCents),
            acompteFrom: view.cfe.schedule.acompteFrom,
            balance: euros(view.cfe.schedule.balanceCents),
            expectedCharge: { amount: euros(view.cfe.expected.cents), source: view.cfe.expected.source, account: view.cfe.expected.account.code, months: view.cfe.expected.months.map((m) => ({ month: m.month, amount: euros(m.cents) })) },
            cotisationMinimum: {
              referenceYear: view.cfe.minimum.referenceYear,
              turnover: euros(view.cfe.minimum.turnoverCents),
              turnoverTwelveMonths: euros(view.cfe.minimum.turnoverTwelveMonthsCents),
              exempt: view.cfe.minimum.exempt,
              band: view.cfe.minimum.band,
              baseFloor: euros(view.cfe.minimum.baseFloorCents),
              baseCeiling: euros(view.cfe.minimum.baseCeilingCents),
              cotisation: euros(view.cfe.minimum.cotisationCents),
            },
            drafts: view.cfe.drafts,
            establishments: view.cfe.establishments.map((e) => ({ commune: e.label, minimumBaseOnly: e.minimumBaseOnly, premises: e.premises.map((p) => ({ id: p.id, label: p.label, occupancy: p.occupancy, surfaceM2: p.surfaceM2, localId: p.localId, startOn: p.startOn })) })),
            premisesRecorded: view.cfe.premisesRecorded,
            expectation: {
              basis: view.cfe.check.basis,
              baseRange: view.cfe.check.baseRange ? { floor: euros(view.cfe.check.baseRange.floorCents), ceiling: euros(view.cfe.check.baseRange.ceilingCents) } : null,
              previousRatePercent: view.cfe.check.previousRatePercent,
              amountRange: view.cfe.check.amountRange ? { low: euros(view.cfe.check.amountRange.lowCents), high: euros(view.cfe.check.amountRange.highCents) } : null,
              ratePercent: view.cfe.check.ratePercent,
              checks: view.cfe.check.checks,
            },
            declarations: view.cfe.declarations.map((d) => ({ form: d.form === 'C' ? '1447-C-SD' : '1447-M-SD', year: d.year, kind: d.kind, dueOn: d.dueOn, establishment: d.establishment, reason: d.reason })),
            payment: view.cfe.payment ? { instalment: view.cfe.payment.instalment, balance: view.cfe.payment.balance } : null,
          },
          cvae: {
            status: view.cvae.status,
            summary: cvaeStatusText(view),
            maxRate: view.cvae.maxRate,
            period: view.cvae.period,
            turnover: euros(view.cvae.books?.turnoverCents),
            turnoverAnnualized: euros(view.cvae.turnoverAnnualCents),
            valueAdded: view.cvae.books
              ? {
                  sig: euros(view.cvae.books.sigValueAddedCents),
                  subsidies: euros(view.cvae.books.subsidiesCents),
                  otherProducts: euros(view.cvae.books.otherProductsCents),
                  chargeTransfers: euros(view.cvae.books.chargeTransfersCents),
                  otherCharges: euros(view.cvae.books.otherChargesCents),
                  adjustments: view.cvae.adjustments.map((a) => ({ label: a.label, amount: euros(a.amountCents) })),
                  retained: euros(c?.valueAdded.cents),
                  capped: c?.valueAdded.capped ?? false,
                }
              : null,
            declarationRequired: c?.declarationRequired ?? false,
            taxable: c?.taxable ?? false,
            rate: c?.rateLabel ?? null,
            gross: euros(c?.grossCents),
            degrevement: euros(c?.degrevementCents),
            boxes: {
              additionalTaxExempt: view.cvae.boxes.additionalTaxExempt,
              noValueAddedCap: view.cvae.boxes.noValueAddedCap,
              exemptions: euros(view.cvae.boxes.exemptionsCents),
              reduction: euros(view.cvae.boxes.reductionCents),
              acompteExemptions: euros(view.cvae.boxes.acompteExemptionsCents),
              acompteReduction: euros(view.cvae.boxes.acompteReductionCents),
            },
            franchise: c?.franchise ?? false,
            cvae: euros(c?.cvaeCents),
            complementary: euros(c?.complementaryCents),
            total: euros(c?.totalCents),
            additionalTax: euros(c?.additionalTaxCents),
            additionalTaxRate: c?.additionalTaxRateLabel ?? null,
            totalWithAdditionalTax: euros(c?.totalWithAdditionalTaxCents),
            minimumApplied: c?.minimumApplied ?? false,
            previousYear: view.cvae.previous ? { year: view.cvae.previous.year, cvae: euros(view.cvae.previous.cvaeCents) } : null,
            acomptes: {
              due: view.cvae.acomptes.due,
              each: euros(view.cvae.acomptes.eachCents),
              additionalTax: euros(view.cvae.acomptes.additionalTaxCents),
              total: euros(view.cvae.acomptes.totalCents),
              dispensed: view.cvae.acomptes.dispensed,
              dispenseNotChecked: view.cvae.acomptes.dispenseNotChecked,
              complementaryInstalment: euros(view.cvae.acomptes.complementaryCents),
              complementaryInstalmentDueOn: view.cvae.acomptes.complementaryDueOn,
              second: view.cvae.acomptes.second
                ? {
                    adjusted: view.cvae.acomptes.second.adjusted,
                    dueOnNewerDeclaration: euros(view.cvae.acomptes.second.dueCents),
                    increase: euros(view.cvae.acomptes.second.increaseCents),
                    decrease: euros(view.cvae.acomptes.second.decreaseCents),
                    each: euros(view.cvae.acomptes.second.eachCents),
                    additionalTax: euros(view.cvae.acomptes.second.additionalTaxCents),
                    total: euros(view.cvae.acomptes.second.totalCents),
                    dispensed: view.cvae.acomptes.second.dispensed,
                    dispenseNotChecked: view.cvae.acomptes.second.dispenseNotChecked,
                  }
                : null,
              references: view.cvae.instalmentReferences,
            },
            settlement: c
              ? {
                  instalmentsPaid: euros(c.settlement.instalmentsPaidCents),
                  cvaeBalance: euros(c.settlement.cvae.balanceCents),
                  cvaeExcess: euros(c.settlement.cvae.excessCents),
                  additionalTaxBalance: euros(c.settlement.additionalTax?.balanceCents ?? null),
                  additionalTaxExcess: euros(c.settlement.additionalTax?.excessCents ?? null),
                  complementaryBalance: euros(c.settlement.complementary.balanceCents),
                  complementaryExcess: euros(c.settlement.complementary.excessCents),
                  toPay: euros(c.settlement.toPayCents),
                  refund: euros(c.settlement.refundCents),
                  fromForm: c.settlement.fromForm,
                }
              : null,
            instalmentsPaid: view.cvae.instalmentsPaid
              ? {
                  total: euros(view.cvae.instalmentsPaid.totalCents),
                  from: view.cvae.instalmentsPaid.from,
                  cvae: euros(view.cvae.instalmentsPaid.cvaeCents),
                  additionalTax: euros(view.cvae.instalmentsPaid.additionalTaxCents),
                  complementary: euros(view.cvae.instalmentsPaid.complementaryCents),
                }
              : null,
            hints: view.cvae.hints,
            obligation: view.cvae.obligation,
            forms: {
              declaration1330: view.cvae.declaration1330,
              liquidation1329Def: c?.form1329Def ?? null,
              instalment1329Ac: view.cvae.acomptes.form1329Ac,
              instalment1329AcSeptember: view.cvae.acomptes.second?.form1329Ac ?? null,
              // A 1329 of a year @kledg/law does not hold is not filled on another one (its rates change every year): said, not left out silently
              notHeld: [
                ...(c && view.cvae.status === 'in-force' && !c.form1329Def && c.cvaeCents > 0 ? [cvaeFormNotHeldNotice('1329-DEF', view.year)] : []),
                ...(view.cvae.acomptes.due && !view.cvae.acomptes.form1329Ac ? [cvaeFormNotHeldNotice('1329-AC', view.year)] : []),
              ],
            },
          },
          plafonnement: view.plafonnement ? { rate: `${(view.plafonnement.rate / 1000).toFixed(3).replace('.', ',')} %`, ceiling: euros(view.plafonnement.ceilingCents), possibleRelief: euros(view.plafonnement.excessCents), minimumCfe: euros(view.plafonnement.minimumCfeCents), floorIgnored: view.plafonnement.minimumCfeCents === null } : null,
          deadlines: view.deadlines.map(deadlineStatusJson),
          sources: view.sources,
          reviewUrl: kledgPageUrl(args.companyId, `impots-locaux?annee=${view.year}`),
        })
      }),
  )

  server.registerTool(
    'list_declarations_status',
    {
      title: 'Suivi des déclarations et paiements',
      description: describeTool({
        summary:
          'Lists the tax and legal deadlines of a fiscal year (the current one by default) with their status: todo (à faire), filed (déposée), paid (payée), overdue (en retard: nothing recorded after the day, or after the online filing extension), not-due (non due). kind says what the deadline asks (file, pay, file-and-pay). The status comes from what the user marked in the tracker and from the records of other modules, never entered twice: VAT filings (a CA3 or CA12 is paid with the return), corporate tax filings and acomptes paid, approval and filing of the accounts, a CFE avis of zero. lockedFields are recorded on another page (recordedOn). settled: nothing left to do.',
        access: 'read',
        permission: DECLARATIONS_READ,
        amounts: 'euros',
        units: 'Dates as yyyy-mm-dd; amounts in euros with cents.',
        never: 'files a return, pays a tax or marks a deadline (mark_declaration does, with kledg:write).',
      }),
      inputSchema: StatusInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(StatusInput, raw)
        await guard.require(args.companyId, DECLARATIONS_READ)
        const view = await loadDeadlinesView(args.companyId, { fiscalYearId: args.fiscalYearId })
        const deadlines = view.deadlines
          .filter((d) => !args.category || d.category === args.category)
          .filter((d) => !args.status || d.status.status === args.status)
          .filter((d) => !args.unsettledOnly || !d.status.settled)
        const counts = Object.fromEntries(DECLARATION_STATUS_CODES.map((code) => [code, view.deadlines.filter((d) => d.status.status === code).length]))
        return json({
          today: view.today,
          fiscalYear: view.fiscalYear,
          counts,
          deadlines: deadlines.map(deadlineStatusJson),
          reviewUrl: kledgPageUrl(args.companyId, 'echeances'),
        })
      }),
  )

  server.registerTool(
    'get_ifer',
    {
      title: 'IFER (imposition forfaitaire sur les entreprises de réseaux)',
      description: describeTool({
        summary:
          'The IFER of a calendar year (CGI art. 1519 D to 1519 H, tariffs revalued by art. 1635-0 quinquies, @kledg/law Cgi_1519_d to Cgi_1519_h) for the installations the company held on 1 January, as recorded with save_ifer_installations: installations (kind wind, thermal, photovoltaic, hydraulic, transformer, radio-station, with power in kW or MW, commissioning day, voltage, category of station), computed (null when none is recorded or the law holds no tariff for the year: lines with subject, tariffYear, tariff per kW or MW or per unit, reducedTariff, amount; total to the cent; due, the total rounded to the euro of CGI art. 1724; declarationDueOn, the day of the 1447-M-SD; subject), cfeAvis (the IFER part of the CFE avis entered with save_local_taxes: total of the avis, ifer, other: the IFER is paid with the CFE, on the same avis), previousYear (installations of the year before, to start from), notices and sources. Not covered: IFER on gas, rail and telephone equipment.',
        access: 'read',
        permission: LOCAL_TAXES_READ,
        amounts: 'euros',
        units: 'Amounts and tariffs in euros with cents. Power in kW (MW for thermal plants), voltage in kV. Dates as yyyy-mm-dd.',
        never: 'files the 1447-M, pays a tax, posts an entry or changes the books.',
      }),
      inputSchema: LocalTaxesInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(LocalTaxesInput, raw)
        await guard.require(args.companyId, LOCAL_TAXES_READ)
        const view = await loadIfer(args.companyId, { year: args.year })
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'impots-locaux') })
      }),
  )
}
