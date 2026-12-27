/**
 * Draft-level tool of the approval of the accounts
 * (docs/approbation-des-comptes.md): update_year_end_formalities fills what
 * the user tells Kledg about the approval of a fiscal year (dates, size
 * category, decision mode, meeting, votes, allocation choices, filing
 * options), merged into what is already saved, validated by the same
 * schema as the page (ApprovalDetailsSchema) and saved by the same service
 * as PUT /api/companies/[id]/fiscal-years/[fiscalYearId]/approval, with its
 * right (closing:execute).
 *
 * It never generates a document (minutes, report, filing pack), never
 * books the allocation of the result (allocate_result, full control) and
 * never files anything: the user reviews the pack and generates the
 * documents in Kledg.
 */

import { ValidationError } from '@/lib/accounting/errors'
import { z } from 'zod'
import { parseInput } from '@/lib/api/zod-fields'
import { getApproval } from '@/lib/approval/get-approval.service'
import { saveApproval } from '@/lib/approval/save-approval.service'
import { ApprovalDetailsSchema, CONFIDENTIALITY_OPTIONS, DECISION_MODES, RESOLUTION_IDS, type ApprovalDetails } from '@/lib/approval/schemas'
import { centsFromEuros, eurosInput, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { draftTool, type RegisterDraftTool } from './define'
import * as Ccom_l223_29 from '@kledg/law/Ccom_l223_29'
import * as Ccom_l223_30 from '@kledg/law/Ccom_l223_30'
import * as Ccom_l223_42 from '@kledg/law/Ccom_l223_42'
import * as Ccom_l225_96 from '@kledg/law/Ccom_l225_96'
import * as Ccom_l225_98 from '@kledg/law/Ccom_l225_98'
import * as Ccom_l225_248 from '@kledg/law/Ccom_l225_248'
import { saMeetingIn, saMeetingVote } from '@/lib/approval/meeting-law'
import { formatBp, formatPercent, lawToday } from '@/lib/utils/law-format'
import * as Cgi_243_bis from '@kledg/law/Cgi_243_bis'
import { date, int, money, textInForce, type Versioned } from '@kledg/law/valeurs'
import { bpOf } from '@/lib/law/numbers'

/** Figures of the descriptions, from @kledg/law on the day the server starts. */
const LAW_DAY = lawToday()
/** The version of `module` in force on LAW_DAY, or an error naming the rule (copy never falls back to an old figure). */
const held = <Tag extends string>(module: Versioned<Tag>, rule: string) => {
  const t = textInForce(module, LAW_DAY)
  if (!t) throw new Error(`${rule}: aucune règle de @kledg/law au ${LAW_DAY}`)
  return t.version
}
const meeting = (secondCall: boolean) => saMeetingIn({ asOf: LAW_DAY, voting: 100, present: 100, for: 1, against: 0, secondCall, listed: false })
held(Ccom_l225_98, 'C. com. L225-98')
held(Ccom_l225_96, 'C. com. L225-96')
const SA_ORDINARY_QUORUM = formatPercent(saMeetingVote(Ccom_l225_98.assembleeOrdinaire(meeting(false))).legalQuorumPercent)
const SA_EXTRAORDINARY_QUORUM_FIRST = formatPercent(saMeetingVote(Ccom_l225_96.assembleeExtraordinaire(meeting(false))).legalQuorumPercent)
const SA_EXTRAORDINARY_QUORUM_SECOND = formatPercent(saMeetingVote(Ccom_l225_96.assembleeExtraordinaire(meeting(true))).legalQuorumPercent)
if (!textInForce(Cgi_243_bis, LAW_DAY)) throw new Error(`CGI art. 243 bis: aucune règle de @kledg/law au ${LAW_DAY}`)
const PRIOR_DIVIDENDS = Cgi_243_bis.rappelDividendes({ dateAppreciationIn: date(LAW_DAY), dividendesDistribuesIn: money(0), revenusEligiblesIn: money(0) })
const DIVIDEND_ALLOWANCE = formatBp(bpOf(PRIOR_DIVIDENDS.tauxAbattement))
const PRIOR_DIVIDEND_YEARS = int(PRIOR_DIVIDENDS.exercicesARappeler)
/** The articles @kledg/law applies to the votes and to equity below half the capital. */
held(Ccom_l223_29, 'C. com. L223-29')
const SARL_ORDINARY_VOTE = 'C. com. L223-29'
// The 2023 wordings of L223-42 and L225-248 send the capital threshold to R223-37 and R225-166-1 (no module of their own)
const EQUITY_BELOW_HALF = [
  held(Ccom_l223_42, 'C. com. L223-42') === 'Ccoml22342_2023_03_11' ? 'C. com. L223-42, C. com. R223-37' : 'C. com. L223-42',
  held(Ccom_l225_248, 'C. com. L225-248') === 'Ccoml225248_2023_03_11' ? 'C. com. L225-248, C. com. R225-166-1' : 'C. com. L225-248',
].join('; ')
// Whether sauvegarde or redressement sets the equity articles aside (last alinéa, `capitauxPropres`): an equity below half
// the capital the articles apply to without it, and not with it; the copy of safeguardProceedings states it only then
const setAsideBySafeguard = (capitauxPropres: typeof Ccom_l223_42.capitauxPropres | typeof Ccom_l225_248.capitauxPropres) => {
  const read = (safeguard: boolean) =>
    capitauxPropres({ dateAppreciationIn: date(LAW_DAY), capitauxPropresIn: money(1), capitalSocialIn: money(1_000_000), clotureExerciceConstatationIn: date(LAW_DAY), enSauvegardeOuRedressementIn: safeguard })
  return read(false).articleApplicable && !read(true).articleApplicable
}
if (!setAsideBySafeguard(Ccom_l223_42.capitauxPropres) || !setAsideBySafeguard(Ccom_l225_248.capitauxPropres)) throw new Error(`C. com. L223-42, L225-248\u00a0: la sauvegarde n'écarte plus les règles des capitaux propres au ${LAW_DAY}`)
held(Ccom_l223_30, 'C. com. L223-30')
const SARL_AMENDMENT = 'C. com. L223-30'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ')
const text = (max: number) => z.string().max(max).nullable().optional()
const votes = z.number().int().min(0).max(1e12)

const input = {
  fiscalYearId: z.string().min(1, "L'exercice est requis").max(64).describe('Fiscal year whose accounts are approved, from list_fiscal_years.'),
  decisionMode: z.enum(DECISION_MODES).nullable().optional().describe('meeting (assemblée), written (consultation écrite) or sole (associé unique).'),
  rcsCity: text(80).describe('City of the RCS the company is registered with.'),
  meeting: z
    .object({
      date: day.nullable().optional(),
      time: text(20),
      place: text(200),
      convocationDate: day.nullable().optional(),
      secondCall: z.boolean().optional(),
    })
    .optional()
    .describe('Meeting or decision: only the fields given change.'),
  chair: z.object({ name: text(120), title: text(120) }).optional(),
  secretary: text(120),
  tellers: z
    .object({ first: text(120), second: text(120), declined: z.array(z.string().max(120)).max(50).optional().describe('Names of the shareholders present who refused the office: left out of the suggested tellers.') })
    .optional()
    .describe('SA meeting: the two scrutateurs, the shareholders present with the most votes who accept (C. com. R225-101); members of the bureau with the chair and the secretary.'),
  statutesAllowWrittenConsultation: z.boolean().optional().describe('The statuts provide that decisions may be taken by written consultation: required for that decision mode (SARL: C. com. L223-27, which covers the approval of the accounts only in its versions that allow it, applied by date; société civile: C. civ. 1853; SAS: C. com. L227-9).'),
  statutesExcludeSecondConsultation: z.boolean().optional().describe(`SARL: the statuts set aside the rule of the second consultation (${SARL_ORDINARY_VOTE}): the decision is then counted as on the first consultation (Ccom_l223_29.majoriteOrdinaire).`),
  saStatutoryQuorumPercent: z.number().min(0).max(100).nullable().optional().describe(`SA: quorum of the statuts for the ordinary meeting on first call, in percent of the voting shares, when higher than the legal quorum (${SA_ORDINARY_QUORUM} today, C. com. L225-98); null: the legal quorum. A figure below the legal quorum is refused.`),
  saListed: z.boolean().optional().describe('SA whose shares are admitted to trading on a regulated market: under the former versions of C. com. L225-96 and L225-98 its statuts could not raise the quorums (applied by the date of the meeting).'),
  safeguardProceedings: z.boolean().optional().describe(`The company is in sauvegarde or redressement judiciaire, or under such a plan: the equity rules (Ccom_l223_42, Ccom_l225_248) take it into account (${EQUITY_BELOW_HALF}).`),
  sarlBefore2005: z.boolean().optional().describe(`SARL formed before the rule of al. 3 of ${SARL_AMENDMENT} came in force that never opted, unanimously, for it: the decision not to dissolve early is counted under the rule Ccom_l223_30.modificationStatuts gives that company.`),
  extraordinaryStatutoryQuorum: z
    .object({ firstCallPercent: z.number().min(0).max(100).nullable().optional(), secondCallPercent: z.number().min(0).max(100).nullable().optional() })
    .optional()
    .describe(`SA, and SARL under the 2005 rule: quorums of the statuts for the extraordinary decisions (the early dissolution when equity is below half the capital), in percent of the voting shares or parts, when higher than the legal quorum (today ${SA_EXTRAORDINARY_QUORUM_FIRST} on first call and ${SA_EXTRAORDINARY_QUORUM_SECOND} on second call, C. com. L225-96 al. 2, L223-30 al. 3); null: the legal quorum. Only the fields given change.`),
  stakesTaken: z
    .array(
      z.object({
        company: z.string().max(160).describe('Name of the company held.'),
        seatInFrance: z.boolean().optional().describe('Its registered office is in France (default true): the mention only concerns such companies.'),
        openingPercent: z.number().min(0).max(100).describe('Share of its capital held at the opening of the fiscal year, in percent (0 when none).'),
        closingPercent: z.number().min(0).max(100).describe('Share of its capital held at the closing of the fiscal year, in percent.'),
        controlTaken: z.boolean().optional().describe('Control of the company was taken during the year (C. com. L233-3); default false.'),
      }),
    )
    .max(50)
    .optional()
    .describe('Stakes in other companies that changed during the year (the list given replaces the saved one). Kledg computes the fractions of the capital of C. com. L233-6 crossed and writes the mention in the management report.'),
  hasAuditor: z.boolean().nullable().optional(),
  auditorName: text(120),
  regulatedAgreements: z.enum(['none', 'some']).nullable().optional().describe('Conventions réglementées of the year.'),
  size: z
    .object({
      category: z.enum(['micro', 'small', 'medium', 'large']).nullable().optional(),
      employees: z.number().int().min(0).max(10_000_000).nullable().optional(),
    })
    .optional()
    .describe('Size category (C. com. L123-16) and headcount.'),
  groupMember: z.boolean().nullable().optional().describe('Controls another company or is controlled by one: a group within C. com. L233-16 (consolidated or not), which excludes the confidentiality options of small and medium companies (L232-25).'),
  votes: z
    .partialRecord(z.enum(RESOLUTION_IDS), z.object({ unanimous: z.boolean().default(false), for: votes.default(0), against: votes.default(0), abstain: votes.default(0) }))
    .optional()
    .describe('Votes per resolution (approval, agreements, allocation, powers); a resolution given replaces its votes.'),
  allocation: z
    .object({
      dividends: eurosInput.min(0).optional(),
      otherReserves: eurosInput.min(0).optional(),
      statutoryReserves: eurosInput.min(0).optional().describe('Sums the statuts send to reserves (réserves statutaires, 1063), taken before the distributable profit (C. com. L232-11 al. 1).'),
      fromReserves: eurosInput.min(0).optional().describe('Distribution drawn on the autres réserves (1068), on top of the dividends taken on the distributable profit (C. com. L232-11 al. 2).'),
    })
    .optional()
    .describe('Allocation proposed to the decision, in euros (Kledg computes the legal reserve and the retained earnings).'),
  priorDividends: z
    .array(
      z.object({
        year: z.number().int().min(1900).max(2200),
        amount: eurosInput.min(0),
        eligible: eurosInput.min(0).nullable().optional().describe(`Part of the dividend eligible to the ${DIVIDEND_ALLOWANCE} allowance of CGI art. 158, 3, 2° (the rest is not eligible); at most the amount.`),
        byCategory: z
          .array(
            z.object({
              category: z.string().min(1).max(80).describe('One of shareCategories.'),
              amount: eurosInput.min(0),
              eligible: eurosInput.min(0).nullable().optional(),
            }),
          )
          .max(8)
          .optional()
          .describe('The same amounts per category of shares or parts, for a company with several (shareCategories): the amount and the eligible part of the year are then their sums.'),
      }),
    )
    .max(PRIOR_DIVIDEND_YEARS)
    .nullable()
    .optional()
    .describe(`Dividends of the ${PRIOR_DIVIDEND_YEARS} previous fiscal years and, for each, the part eligible to the ${DIVIDEND_ALLOWANCE} allowance (CGI art. 243 bis), in euros. Recalled by every company whose associés decide on the result; the eligible part is asked of the companies subject to corporate tax.`),
  shareCategories: z
    .array(z.string().min(1).max(80))
    .max(8)
    .optional()
    .describe('Categories of shares or parts of the company when it has several (actions ordinaires, actions de préférence...): the recall of the prior dividends is then split by category (CGI art. 243 bis). Empty list: one category.'),
  nonDeductibleExpenses: eurosInput.min(0).nullable().optional().describe('Expenses not deductible (CGI art. 39, 4), in euros.'),
  confidentiality: z.enum(CONFIDENTIALITY_OPTIONS).optional(),
  filedOnline: z.boolean().nullable().optional(),
  approvedOn: day.nullable().optional().describe('Refused: the user records the approval day in Kledg (Approbation des comptes).'),
  filedOn: day.nullable().optional().describe('Refused: the user records the filing day in Kledg (Approbation des comptes).'),
  signatureCity: text(80),
}

type Input = z.infer<z.ZodObject<typeof input>>

// The approval and filing days are the user's to record in Kledg (#134): they settle the approval and filing
// deadlines, a fact an assistant at draft level does not assert.
const SCALARS = ['shareCategories', 'decisionMode', 'rcsCity', 'secretary', 'statutesAllowWrittenConsultation', 'statutesExcludeSecondConsultation', 'saStatutoryQuorumPercent', 'saListed', 'safeguardProceedings', 'sarlBefore2005', 'hasAuditor', 'auditorName', 'regulatedAgreements', 'groupMember', 'confidentiality', 'filedOnline', 'signatureCity'] as const

/** What is saved, with the fields given replacing theirs (objects merged one level down). */
function merged(current: ApprovalDetails, args: Input): { details: Record<string, unknown>; fields: string[] } {
  const details: Record<string, unknown> = { ...current }
  const fields: string[] = []
  for (const key of SCALARS) {
    if (args[key] !== undefined) {
      details[key] = args[key]
      fields.push(key)
    }
  }
  if (args.meeting) {
    details.meeting = { ...current.meeting, ...args.meeting }
    fields.push(...Object.keys(args.meeting).map((k) => `meeting.${k}`))
  }
  if (args.chair) {
    details.chair = { ...current.chair, ...args.chair }
    fields.push('chair')
  }
  if (args.tellers) {
    details.tellers = { ...current.tellers, ...args.tellers }
    fields.push('tellers')
  }
  if (args.extraordinaryStatutoryQuorum) {
    details.extraordinaryStatutoryQuorum = { ...current.extraordinaryStatutoryQuorum, ...args.extraordinaryStatutoryQuorum }
    fields.push(...Object.keys(args.extraordinaryStatutoryQuorum).map((k) => `extraordinaryStatutoryQuorum.${k}`))
  }
  if (args.stakesTaken !== undefined) {
    details.stakesTaken = args.stakesTaken
    fields.push('stakesTaken')
  }
  if (args.size) {
    details.size = { ...current.size, ...args.size }
    fields.push(...Object.keys(args.size).map((k) => `size.${k}`))
  }
  if (args.votes) {
    details.votes = { ...current.votes, ...args.votes }
    fields.push(...Object.keys(args.votes).map((k) => `votes.${k}`))
  }
  if (args.allocation) {
    details.allocation = {
      ...current.allocation,
      ...(args.allocation.dividends !== undefined && { dividendsCents: centsFromEuros(args.allocation.dividends, 'Dividendes') }),
      ...(args.allocation.otherReserves !== undefined && { otherReservesCents: centsFromEuros(args.allocation.otherReserves, 'Autres réserves') }),
      ...(args.allocation.statutoryReserves !== undefined && { statutoryReservesCents: centsFromEuros(args.allocation.statutoryReserves, 'Réserves statutaires') }),
      ...(args.allocation.fromReserves !== undefined && { fromReservesCents: centsFromEuros(args.allocation.fromReserves, 'Prélèvement sur les réserves') }),
    }
    fields.push(...Object.keys(args.allocation).map((k) => `allocation.${k}`))
  }
  if (args.priorDividends !== undefined) {
    details.priorDividends =
      args.priorDividends?.map((d) => ({
        year: d.year,
        amountCents: centsFromEuros(d.amount, `Dividendes ${d.year}`),
        eligibleCents: d.eligible == null ? null : centsFromEuros(d.eligible, `Dividendes ${d.year} éligibles à l'abattement`),
        byCategory: (d.byCategory ?? []).map((c) => ({
          category: c.category,
          amountCents: centsFromEuros(c.amount, `Dividendes ${d.year}, ${c.category}`),
          eligibleCents: c.eligible == null ? null : centsFromEuros(c.eligible, `Dividendes ${d.year} éligibles à l'abattement, ${c.category}`),
        })),
      })) ?? null
    fields.push('priorDividends')
  }
  if (args.nonDeductibleExpenses !== undefined) {
    details.nonDeductibleExpensesCents = args.nonDeductibleExpenses === null ? null : centsFromEuros(args.nonDeductibleExpenses, 'Dépenses non déductibles')
    fields.push('nonDeductibleExpenses')
  }
  return { details, fields }
}

const updateApprovalTool = draftTool({
  name: 'update_year_end_formalities',
  title: 'Renseigner l’approbation des comptes',
  summary:
    'Fills the data of the approval of the accounts of a fiscal year in Kledg: decision mode, meeting date, place and convocation, chair, secretary and scrutateurs (SA), auditor, regulated agreements, size category and headcount, group membership, votes per resolution, allocation proposed (dividends, other reserves), dividends of the previous years recalled (by category of shares when the company has several), non-deductible expenses, quorum of the statuts for extraordinary decisions, stakes in other companies that changed during the year, confidentiality at filing. Only the fields given change; the others keep what was saved. Kledg checks the dates against the closing (decision after it, convocation before the meeting). Answers the fields changed and what each document still misses (as get_year_end_formalities).',
  never: 'records the approval or filing day (the user does, on the Approbation des comptes page), generates or signs a document, files the accounts, approves anything for the shareholders, changes approved minutes or books the allocation of the result (allocate_result does, in full control).',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd, votes as numbers of votes.',
  input,
  permission: { closing: ['execute'] },
  destructive: true,
  idempotent: true,
  async execute({ companyId, fiscalYearId, ...args }, ctx) {
    if (args.approvedOn !== undefined || args.filedOn !== undefined) {
      throw new ValidationError(
        "La date d'approbation et la date de dépôt au greffe s'enregistrent dans Kledg, page Approbation des comptes\u00a0: elles constatent la décision des associés et le dépôt, et soldent leurs échéances. Les autres informations peuvent être renseignées ici.",
      )
    }
    const current = await getApproval(companyId, fiscalYearId)
    const { details, fields } = merged(current.details, { fiscalYearId, ...args })
    await saveApproval(companyId, fiscalYearId, parseInput(ApprovalDetailsSchema, details), ctx.access.user.id)
    const after = await getApproval(companyId, fiscalYearId)
    return {
      changes: { fields },
      missing: after.pack.documents.filter((d) => d.missing.length > 0).map((d) => ({ document: d.title, required: d.required, missing: d.missing })),
      warnings: after.pack.warnings,
      reviewUrl: kledgPageUrl(companyId, 'approval'),
      message: 'Informations enregistrées : vérifiez le dossier d’approbation dans Kledg, qui génère les documents.',
    }
  },
  audit: (args, result) => ({ fiscalYearId: args.fiscalYearId, fields: result.changes.fields }),
})

export function registerApprovalDraftTools(register: RegisterDraftTool) {
  register(updateApprovalTool)
}
