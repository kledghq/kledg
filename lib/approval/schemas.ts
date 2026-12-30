/**
 * What the user tells Kledg about the approval of a fiscal year's accounts,
 * beyond what the books and the company record hold: the meeting, the
 * officers, attendance and votes, the choices on the result, the size
 * category, the management report texts and the filing. Stored as JSON
 * (accounts_approvals.details) and validated by this schema on every write.
 *
 * Pure (zod and @kledg/law, named imports): the form in the browser
 * validates with the same schema. The legal quorums a quorum of the statuts
 * may not go below are those @kledg/law reads on the day of the decision
 * (today when not given).
 * Every field is optional: what a document needs and is missing is listed
 * (requirements.ts), never filled with a default value.
 */

import * as Ccom_l225_96 from '@kledg/law/Ccom_l225_96'
import * as Ccom_l225_98 from '@kledg/law/Ccom_l225_98'
import { optional, textInForce } from '@kledg/law/valeurs'
import { percentOf4 } from '@/lib/law/numbers'
import { saMeetingIn, sarlStatutesAmendment } from './meeting-law'
import { z } from 'zod'

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ')
  // A calendar day: 2026-02-30 is refused (Date.parse would read it as 2 March)
  .refine((value) => {
    const time = Date.parse(`${value}T00:00:00Z`)
    return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
  }, 'Date invalide')
const optionalDay = z.union([z.literal('').transform(() => null), day]).nullable().optional()
const text = (max: number) =>
  z
    .string()
    .max(max, `${max} caractères au maximum`)
    .nullable()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : null))
const cents = z.number().int('Montant en centimes entier').min(0, 'Montant positif attendu').max(1e15)
const votes = z.number().int('Nombre de voix entier').min(0, 'Nombre de voix positif').max(1e12)

/** Most categories of shares or parts the recall of CGI art. 243 bis is split by. */
export const MAX_SHARE_CATEGORIES = 8

/**
 * Dividend of a year from its split by category: the sum of the categories,
 * and the eligible part when every category that received a dividend gives
 * its own (null otherwise: still to answer).
 */
export function categoryTotals(byCategory: ReadonlyArray<{ amountCents: number; eligibleCents: number | null }>): { amountCents: number; eligibleCents: number | null } {
  const paid = byCategory.filter((c) => c.amountCents > 0)
  return {
    amountCents: byCategory.reduce((sum, c) => sum + c.amountCents, 0),
    eligibleCents: paid.some((c) => c.eligibleCents === null) ? null : paid.reduce((sum, c) => sum + (c.eligibleCents ?? 0), 0),
  }
}

export const RESOLUTION_IDS = ['approval', 'agreements', 'allocation', 'continuation', 'powers'] as const
export type ResolutionId = (typeof RESOLUTION_IDS)[number]

export const DECISION_MODES = ['meeting', 'written', 'sole'] as const
const ATTENDANCE_STATUSES = ['present', 'represented', 'remote', 'absent'] as const
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number]
export const CONFIDENTIALITY_OPTIONS = ['none', 'full', 'income_statement', 'simplified'] as const
export type ConfidentialityOption = (typeof CONFIDENTIALITY_OPTIONS)[number]

const Person = z.object({ name: text(120), title: text(120) })

const Vote = z.object({
  /** Every holder present or represented voted for. */
  unanimous: z.boolean().default(false),
  for: votes.default(0),
  against: votes.default(0),
  abstain: votes.default(0),
})
export type VoteInput = z.infer<typeof Vote>

export const ApprovalDetailsSchema = z.object({
  decisionMode: z.enum(DECISION_MODES).nullable().optional(),
  /** City of the RCS (registre du commerce et des sociétés) the company is registered with, required on its documents. */
  rcsCity: text(80),
  meeting: z
    .object({
      date: optionalDay,
      time: text(20),
      place: text(200),
      convocationDate: optionalDay,
      /** Second consultation (SARL) or second call (SA): other majority or quorum. */
      secondCall: z.boolean().default(false),
    })
    .prefault({}),
  chair: Person.optional(),
  secretary: text(120),
  /**
   * SA: the two scrutateurs, members of the bureau with the chair (the two
   * shareholders holding the most votes who accept, C. com. R225-101);
   * `declined`: the names of the shareholders present who refused the office.
   */
  tellers: z.object({ first: text(120), second: text(120), declined: z.array(z.string().max(120)).max(50).default([]) }).prefault({}),
  officers: z.array(Person).max(10, '10 dirigeants au maximum').default([]),
  /** Presence of each holder (shareholder id of the company). */
  attendance: z
    .array(
      z.object({
        shareholderId: z.string().max(64),
        status: z.enum(ATTENDANCE_STATUSES),
        proxy: text(120),
      }),
    )
    .max(500)
    .default([]),
  /**
   * The statuts provide that decisions may be taken by written consultation:
   * required for that mode (SARL: C. com. L223-27 al. 1; société civile:
   * C. civ. 1853; SAS: the statuts set the forms, C. com. L227-9).
   */
  statutesAllowWrittenConsultation: z.boolean().default(false),
  /** SARL: the statuts set aside the second consultation rule, the majority of the votes cast (C. com. L223-29 al. 2). */
  statutesExcludeSecondConsultation: z.boolean().default(false),
  /**
   * SA: quorum of the statuts for the ordinary meeting on first call, in
   * percent of the voting shares, not below the legal one (C. com. L225-98
   * al. 2, checked below). @kledg/law keeps the legal fifth when the statuts
   * could not set it (listed SA until 2020).
   */
  saStatutoryQuorumPercent: z.number().min(0).max(100).nullable().default(null),
  /** SA whose shares are admitted to trading on a regulated market: until 31 December 2020 its statuts could not raise the quorums (C. com. L225-96 al. 2, L225-98 al. 2). */
  saListed: z.boolean().default(false),
  /**
   * SA, and SARL under the 2005 rule: quorums of the statuts for the
   * extraordinary decisions (here the early dissolution), in percent of the
   * voting shares or of the parts, when higher than the legal quarter on
   * first call and fifth on second call (C. com. L225-96 al. 2: "Les statuts
   * peuvent prévoir des quorums plus élevés"; L223-30 al. 3: "des quorums ou
   * une majorité plus élevés"); null: the legal quorum. Not below the legal
   * quorum of the call (checked below).
   */
  extraordinaryStatutoryQuorum: z
    .object({
      firstCallPercent: z.number().min(0).max(100).nullable().default(null),
      secondCallPercent: z.number().min(0).max(100).nullable().default(null),
    })
    .prefault({}),
  /**
   * SARL formed on or before 3 August 2005 (publication of loi n° 2005-882)
   * that has not opted, unanimously, for the 2005 rule: amendments of the
   * statuts need three quarters of all the parts, without quorum
   * (C. com. L223-30 al. 2 and 4).
   */
  sarlBefore2005: z.boolean().default(false),
  /** SAS and SCI: rule of the statuts. */
  statutoryRule: z
    .object({
      kind: z.enum(['unanimity', 'majority']),
      /** Votes counted: cast (for and against), present or represented, or all the votes of the company. */
      base: z.enum(['cast', 'present', 'all']).default('cast'),
      /** Adopted with strictly more than this share of the base, in percent (50: simple majority). */
      percent: z.number().min(0).max(100).default(50),
      /** Minimum share of the votes present or represented, in percent; null: none. */
      quorumPercent: z.number().min(0).max(100).nullable().default(null),
      /** Article of the statuts, quoted in the minutes. */
      article: text(40),
    })
    .nullable()
    .optional(),
  /**
   * The company is in sauvegarde or redressement judiciaire, or under such a
   * plan: the rules on equity below half the capital do not apply
   * (C. com. L223-42 and L225-248, last alinéa).
   */
  safeguardProceedings: z.boolean().default(false),
  votes: z.partialRecord(z.enum(RESOLUTION_IDS), Vote).default({}),
  allocation: z
    .object({
      /** Dividends taken on the distributable profit of the year. */
      dividendsCents: cents.default(0),
      otherReservesCents: cents.default(0),
      /** Sums the statuts send to reserves (réserves statutaires, 1063), before the distributable profit (C. com. L232-11 al. 1). */
      statutoryReservesCents: cents.default(0),
      /** Distribution drawn on the autres réserves (1068), named in the decision (C. com. L232-11 al. 2). */
      fromReservesCents: cents.default(0),
    })
    .prefault({}),
  /**
   * Categories of shares or parts of the company (actions ordinaires,
   * actions de préférence...) when it has several: the recall of CGI art.
   * 243 bis is then split by category. Empty: one category.
   */
  shareCategories: z
    .array(z.string().trim().min(1, 'Nom de la catégorie attendu').max(80, '80 caractères au maximum'))
    .max(MAX_SHARE_CATEGORIES, `${MAX_SHARE_CATEGORIES} catégories au maximum`)
    .refine((names) => new Set(names.map((n) => n.toLowerCase())).size === names.length, 'Une catégorie figure deux fois.')
    .default([]),
  /**
   * Dividends of the three previous fiscal years (CGI art. 243 bis); null
   * until answered. `eligibleCents`: the part eligible to the 40 % allowance
   * of CGI art. 158, 3, 2°, the rest being not eligible; null until answered.
   * `byCategory`: the same amounts per category of shares or parts
   * ("ventilés par catégorie d'actions ou de parts"), given when the company
   * has several; the amounts of the year are then their sums.
   */
  priorDividends: z
    .array(
      z
        .object({
          year: z.number().int().min(1900).max(2200),
          amountCents: cents,
          eligibleCents: cents.nullable().default(null),
          byCategory: z
            .array(
              z
                .object({ category: z.string().trim().min(1).max(80), amountCents: cents, eligibleCents: cents.nullable().default(null) })
                .refine((c) => c.eligibleCents === null || c.eligibleCents <= c.amountCents, {
                  message: 'La part éligible à l’abattement ne peut pas dépasser le dividende de la catégorie.',
                  path: ['eligibleCents'],
                }),
            )
            .max(MAX_SHARE_CATEGORIES)
            .default([]),
        })
        .transform((d) => (d.byCategory.length > 0 ? { ...d, ...categoryTotals(d.byCategory) } : d))
        .refine((d) => d.eligibleCents === null || d.eligibleCents <= d.amountCents, {
          message: 'La part éligible à l’abattement ne peut pas dépasser le dividende de l’exercice.',
          path: ['eligibleCents'],
        }),
    )
    .max(3)
    .nullable()
    .optional(),
  /** Expenses not deductible from taxable profit (CGI art. 39, 4) the decision approves; null until answered. */
  nonDeductibleExpensesCents: cents.nullable().optional(),
  regulatedAgreements: z.enum(['none', 'some']).nullable().optional(),
  hasAuditor: z.boolean().nullable().optional(),
  auditorName: text(120),
  /**
   * What only the user knows for the commissaire aux comptes (auditor.ts, C. com. L227-9-1, L821-43): the cumulated
   * figures of the company and the companies it controls, whether the company that controls it must itself appoint
   * one as head of a small group, and the request of associés holding a third of the capital.
   */
  auditorFacts: z
    .object({
      groupFigures: z
        .object({
          balanceSheetTotalCents: cents,
          turnoverCents: cents,
          averageHeadcount: z.number().min(0).max(10_000_000),
        })
        .nullable()
        .default(null),
      groupHeadRequired: z.boolean().nullable().default(null),
      associatesRequest: z.boolean().default(false),
    })
    .prefault({}),
  size: z
    .object({
      category: z.enum(['micro', 'small', 'medium', 'large']).nullable().default(null),
      employees: z.number().int().min(0).max(10_000_000).nullable().default(null),
    })
    .prefault({}),
  /** Controls another company or is controlled by one: a group "au sens de l'article L. 233-16" (C. com. L232-25), consolidated or not. */
  groupMember: z.boolean().nullable().optional(),
  /** Credit institution, insurer, listed company or body raising funds from the public (L123-16-2). */
  excludedEntity: z.boolean().default(false),
  managementReport: z
    .object({
      /** Produce the report even when the company is exempt. */
      produce: z.boolean().default(false),
      activity: text(6000),
      outlook: text(4000),
      postClosingEvents: text(4000),
      research: text(4000),
      /** Debt position, part of the analysis of the situation (C. com. L232-1 II 1°). */
      debt: text(4000),
      /** Existing branches, "Aucune" when none (L232-1 II 3°). */
      branches: text(2000),
      /** Key financial and, where needed, non-financial performance indicators (L232-1 II 4°). */
      keyIndicators: text(4000),
      /** Main risks and uncertainties (L232-1 II 5°). */
      risks: text(4000),
      /** Mécénat: gifts eligible to CGI art. 238 bis, beneficiaries, actions, effects, counterparts (L232-1 II 5° bis, from 2027-01-01). */
      patronage: text(4000),
      /** Use of financial instruments: risk management objectives and policy, exposure to price, credit, liquidity and cash-flow risks (L232-1 II 6°). */
      financialInstruments: text(4000),
      /** Large companies: essential intangible resources and the business model (L232-1 II 7°). */
      intangibleResources: text(4000),
      /** Stakes and control taken during the year in companies with their seat in France, "Aucune" when none (L233-6). */
      participations: text(4000),
    })
    .prefault({}),
  /**
   * Stakes held in other companies that changed during the year: the share
   * of the capital held at the opening and at the closing, in percent (two
   * decimals). Kledg computes the fractions of C. com. L233-6 crossed and
   * writes the mention in the report (stakes.ts).
   */
  stakesTaken: z
    .array(
      z.object({
        company: text(160),
        /** Registered office in France: the mention only concerns such companies. */
        seatInFrance: z.boolean().default(true),
        openingPercent: z.number().min(0, 'Pourcentage entre 0 et 100').max(100, 'Pourcentage entre 0 et 100').default(0),
        closingPercent: z.number().min(0, 'Pourcentage entre 0 et 100').max(100, 'Pourcentage entre 0 et 100').default(0),
        /** Control taken during the year (C. com. L233-3). */
        controlTaken: z.boolean().default(false),
      }),
    )
    .max(50, '50 participations au maximum')
    .default([]),
  confidentiality: z.enum(CONFIDENTIALITY_OPTIONS).default('none'),
  filedOnline: z.boolean().nullable().optional(),
  /** Day the accounts were approved (the decision, or the filing worth approval). */
  approvedOn: optionalDay,
  /** Day the accounts were filed with the greffe. */
  filedOn: optionalDay,
  /** City written next to the signatures. */
  signatureCity: text(80),
}).superRefine((details, ctx) => {
  // A malformed day already has its issue: the legal quorums are then read today
  const asOf = day.safeParse(details.meeting.date).success ? (details.meeting.date as string) : new Date().toISOString().slice(0, 10)
  for (const [path, percent, legal] of statutoryQuorumChecks(details, asOf)) {
    if (percent !== null && legal !== null && percent < legal) {
      ctx.addIssue({ code: 'custom', path, message: `Le quorum des statuts ne peut être inférieur ${legalQuorumWords(legal)}` })
    }
  }
})

/** "au cinquième", "au quart", or the percent. */
const legalQuorumWords = (percent: number) => (percent === 20 ? 'au cinquième' : percent === 25 ? 'au quart' : `à ${String(percent).replace('.', ',')}\u00a0%`)

/**
 * The quorums of the statuts and the legal quorum of their call, read by
 * @kledg/law on the day of the decision (L225-98 al. 2, L225-96 al. 2 for
 * the SA; L223-30 al. 3 for the SARL under the 2005 rule); null before the
 * first version it holds. The form is not known here: the extraordinary
 * quorum is checked against the higher of the SA and SARL quorums.
 */
function statutoryQuorumChecks(
  details: { saStatutoryQuorumPercent: number | null; extraordinaryStatutoryQuorum: { firstCallPercent: number | null; secondCallPercent: number | null }; sarlBefore2005: boolean },
  asOf: string,
): Array<[path: string[], percent: number | null, legal: number | null]> {
  // One voting share, none present: only the legal quorums are read
  const meeting = (secondCall: boolean) => saMeetingIn({ asOf, voting: 1, present: 0, for: 0, against: 0, secondCall, listed: false })
  const ordinary = textInForce(Ccom_l225_98, asOf) ? percentOf4(Ccom_l225_98.assembleeOrdinaire(meeting(false)).quorumLegal) : null
  const extraordinary = (secondCall: boolean) => {
    const sa = textInForce(Ccom_l225_96, asOf) ? percentOf4(Ccom_l225_96.assembleeExtraordinaire(meeting(secondCall)).quorumLegal) : null
    // A SARL formed on the day of the decision: the 2005 rule of al. 3 applies
    const sarlQuorum = details.sarlBefore2005 ? null : sarlStatutesAmendment({ asOf, formedOn: asOf, totalParts: 1, presentParts: 0, votesFor: 0, secondCall })
    const legal = sarlQuorum === null ? null : optional(sarlQuorum.quorumLegal)
    const sarl = legal === null ? null : percentOf4(legal)
    const floors = [sa, sarl].filter((p): p is number => p !== null)
    return floors.length ? Math.max(...floors) : null
  }
  return [
    [['saStatutoryQuorumPercent'], details.saStatutoryQuorumPercent, ordinary],
    [['extraordinaryStatutoryQuorum', 'firstCallPercent'], details.extraordinaryStatutoryQuorum.firstCallPercent, extraordinary(false)],
    [['extraordinaryStatutoryQuorum', 'secondCallPercent'], details.extraordinaryStatutoryQuorum.secondCallPercent, extraordinary(true)],
  ]
}

export type ApprovalDetails = z.infer<typeof ApprovalDetailsSchema>
export type ApprovalDetailsInput = z.input<typeof ApprovalDetailsSchema>

/** The empty answer, before the user filled anything. */
export function emptyDetails(): ApprovalDetails {
  return ApprovalDetailsSchema.parse({})
}

/** Document formats: PDF to sign, Markdown to edit. */
export const DOCUMENT_FORMATS = ['pdf', 'md'] as const
export type DocumentFormat = (typeof DOCUMENT_FORMATS)[number]
