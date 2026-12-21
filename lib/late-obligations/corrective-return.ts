/**
 * The corrective return (déclaration rectificative) of a return Kledg
 * prepares, once it was filed and found wrong (docs/obligations-en-retard.md):
 * the CA3 or CA12 of VAT, the 2065 with its liasse and the 2572 of the IS,
 * the 1447-C or 1447-M of the CFE, the DAS2 and the 2777 of the withholding
 * on dividends. From the return as filed and as corrected: the difference of
 * duties, what correcting it now costs and what it saves, and the day to act
 * by.
 *
 * Every rate, amount and day comes from ./law.ts (@kledg/law):
 * - lateInterest on the duties left out, with the 50 % reduction of CGI art.
 *   1727, V for a corrective return filed spontaneously with the payment of
 *   the duties, and the 30 % of LPF art. L62 had the error been regularised
 *   during an audit instead (the comparison);
 * - inaccuracySurcharge by the conduct the user states (CGI art. 1729: none
 *   in good faith, 40 % for a deliberate failure, 80 % for fraud);
 * - rightToError (CRPA art. L123-1): a first error in good faith regularised
 *   spontaneously is not sanctioned;
 * - lateDocumentFine for the omissions of a return without duties (the
 *   1447, CGI art. 1729 B, 2);
 * - undeclaredSumsFine for the sums left out of a DAS2 (CGI art. 1736, I,
 *   1: 50 %, none for a first breach made good before the end of the year
 *   the return was due);
 * - reassessmentLimit: the day the administration can no longer reassess,
 *   until which the corrective return keeps the reduction of 1727, V;
 * - claimDeadline when the correction is in the company's favour (LPF art.
 *   R*196-1, R*196-2 for the CFE): the réclamation is the way to get the
 *   overpaid duties back.
 * A case the library holds no rule for is a notice with its article, never
 * a figure. Kledg drafts, never files. Pure and client-safe.
 */

import type { TaxConduct } from '@kledg/law'
import { formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import { statusOf, statusOfAll, type LawStatus } from './assess'
import { claimDeadline, inaccuracySurcharge, lateDocumentFine, lateInterest, reassessmentLimit, rightToError, undeclaredSumsFine } from './law'
import { IMPOTS_PRO, type Counter } from './regimes'
import { CONDUCT_LABELS, CORRECTABLE_RULES, type CorrectableKind } from './corrective-return-kinds'

export { CONDUCTS, CONDUCT_LABELS, CORRECTABLE_RULES, type CorrectableKind } from './corrective-return-kinds'

/** What Kledg knows of a filed return and of its correction. */
export interface CorrectionFacts {
  deadlineId: string
  ruleId: string
  label: string
  /** The last day to file the return (its extension included). */
  filingDueDate: string
  /** The day its duties were due: the return itself for VAT and the 2777, the relevé de solde for the IS. */
  dueDate: string
  filedOn: string
  /** The day the duties were paid, when known (a claim runs from it). */
  paidOn: string | null
  /**
   * Duties as filed and as corrected, cents (a VAT credit negative); null when
   * not known. For the DAS2, which sets no duties, `correctedCents` is the sum
   * left out of the return as filed and added by the correction.
   */
  filedCents: number | null
  correctedCents: number | null
  /** The end of the period of the return (VAT period, closing of the exercice, year of the 1447 or the DAS2). */
  periodEnd: string
  /** VAT: the closing of the exercice, when not the calendar year (LPF L176). */
  fiscalYearEnd?: string | null
  conduct: TaxConduct
  firstOffence: boolean
  /** Omissions or errors corrected on a return without duties. */
  omissions: number
  /** Day the user filed the corrective return; null while it is a draft. */
  correctionFiledOn: string | null
  /** IS: the taxable profit as filed and corrected, for the exemption of CGI 1727, II, 4. */
  base?: { filedCents: number; correctedCents: number } | null
  /** CFE: the day the roll was put into collection (the réclamation of R*196-2 runs from it). */
  rollCollectionDate?: string | null
}

export interface CorrectionLine {
  code: 'duties' | 'interest' | 'surcharge' | 'fine'
  label: string
  amountCents: number | null
  detail?: string
  law: LawStatus | null
}

export type CorrectionDirection = 'more-duties' | 'less-duties' | 'no-change' | 'no-duties' | 'unknown'

export interface CorrectionAssessment {
  kind: CorrectableKind
  /** What the company files to correct it. */
  forms: string
  counter: Counter
  differenceCents: number | null
  direction: CorrectionDirection
  /** What the correction costs now: the duties left out, the interest, the surcharge or the fine. */
  lines: CorrectionLine[]
  /** Sum of the lines with an amount; complete when every line has one. */
  totalCents: number
  complete: boolean
  /** The interest had the error been regularised during an audit (LPF L62), for comparison. */
  audit: { interestCents: number; reductionPercent: number; law: LawStatus } | null
  rightToError: { applies: boolean; detail: string; law: LawStatus }
  /** The last day the administration can reassess the period: correct before it. */
  correctBy: { date: string | null; law: LawStatus } | null
  /** In the company's favour: the last day of the réclamation that gets the duties back. */
  claimBy: { date: string | null; detail: string; law: LawStatus } | null
  /** What to do, in order. */
  steps: string[]
}

const percent = (n: number) => `${String(n).replace('.', ',')}\u00a0%`

/** The tax of reassessmentLimit for each return; null for the DAS2, which sets no duties. */
const REASSESSED = { vat: 'vat', is: 'is', 'cfe-1447': 'cfe', 'withholding-2777': 'withholding', das2: null } as const

/** The period end reassessmentLimit reads: any day of the CFE year for the 1447 (the year after the one it declares). */
function reassessmentPeriodOf(f: CorrectionFacts, kind: CorrectableKind): string {
  if (kind === 'cfe-1447') return `${Number(f.periodEnd.slice(0, 4)) + 1}-01-01`
  return f.periodEnd
}

export function correctableKindOf(ruleId: string): CorrectableKind | null {
  return CORRECTABLE_RULES[ruleId]?.kind ?? null
}

/** The corrective return of a filed return: what it costs or gives back, and the days to act by. */
export function assessCorrection(f: CorrectionFacts, today: string): CorrectionAssessment {
  const rule = CORRECTABLE_RULES[f.ruleId]
  if (!rule) throw new Error(`Pas de déclaration rectificative pour ${f.ruleId}`)
  const { kind } = rule
  const asOf = f.correctionFiledOn ?? today
  const goodFaith = f.conduct === 'good-faith'
  const difference = rule.duties && f.filedCents !== null && f.correctedCents !== null ? f.correctedCents - f.filedCents : null
  const direction: CorrectionDirection = !rule.duties ? 'no-duties' : difference === null ? 'unknown' : difference > 0 ? 'more-duties' : difference < 0 ? 'less-duties' : 'no-change'

  const tax = REASSESSED[kind]
  const limit = tax
    ? reassessmentLimit({
        asOf,
        tax,
        periodEnd: reassessmentPeriodOf(f, kind),
        ...(kind === 'vat' && f.fiscalYearEnd ? { fiscalYearEnd: f.fiscalYearEnd } : {}),
        // The 2777 declares the prélèvement of CGI 117 quater and the retenue of 119 bis: the same limit of L169 A without a hidden activity
        ...(kind === 'withholding-2777' ? { withholding: 'levy-117-quater-125-a' as const } : {}),
      })
    : null
  const correctBy = limit ? { date: limit.available ? limit.value.lastDay : null, law: statusOf(limit) } : null
  const beforeLimitationEnds = limit?.available ? asOf <= limit.value.lastDay : true

  const error = rightToError({ asOf, firstOffence: f.firstOffence, goodFaith, regularisedSpontaneously: true })
  const rightToErrorView = {
    applies: error.available && error.value.surchargeWaived,
    detail:
      error.available && error.value.surchargeWaived
        ? 'Première erreur de bonne foi régularisée spontanément\u00a0: pas de sanction (droit à l’erreur).'
        : !goodFaith
          ? 'Le droit à l’erreur ne couvre pas un manquement délibéré, un abus de droit ou une fraude.'
          : !f.firstOffence
            ? 'Le droit à l’erreur ne couvre que la première erreur sur cette règle.'
            : 'Kledg ne calcule pas le droit à l’erreur à cette date.',
    law: statusOf(error),
  }

  const lines: CorrectionLine[] = []
  let audit: CorrectionAssessment['audit'] = null
  if (direction === 'more-duties' && difference !== null) {
    lines.push({ code: 'duties', label: 'Droits à payer en plus', amountCents: difference, law: null })
    const ii4 = kind === 'is' && f.base ? { incomeOrCorporateTax: true, shortfallCents: Math.max(f.base.correctedCents - f.base.filedCents, 0), taxBaseCents: f.base.correctedCents } : {}
    const common = { asOf, dueDate: f.dueDate, paidOn: f.correctionFiledOn, baseCents: difference, deliberate: !goodFaith, ...ii4 }
    const interest = lateInterest({ ...common, correction: 'spontaneous-return', beforeLimitationEnds })
    if (interest.available) {
      const v = interest.value
      lines.push({
        code: 'interest',
        label: 'Intérêt de retard',
        amountCents: v.interestCents,
        detail: v.exempt
          ? 'Pas d’intérêt de retard\u00a0: l’insuffisance ne dépasse pas le vingtième de la base.'
          : `${percent(v.monthlyRateBp / 100)} par mois sur ${v.months} mois${v.reductionPercent > 0 ? `, réduit de ${percent(v.reductionPercent)} par la déclaration rectificative déposée avec le paiement des droits (${formatCentsFr(v.interestBeforeReductionCents)} sans elle)` : ''}.`,
        law: statusOf(interest),
      })
    } else lines.push({ code: 'interest', label: 'Intérêt de retard', amountCents: null, law: statusOf(interest) })
    const regularised = lateInterest({
      ...common,
      correction: 'audit-regularisation',
      audit: { frame: 'accounts-audit', beforeAnyProposal: true, returnsFiledOnTime: f.filedOn <= f.filingDueDate, complementaryReturnOn: asOf, paidInFull: true },
    })
    if (regularised.available && regularised.value.auditRegularisationApplies) {
      audit = { interestCents: regularised.value.interestCents, reductionPercent: regularised.value.reductionPercent, law: statusOf(regularised) }
    }
    const surcharge = inaccuracySurcharge({ asOf, conduct: f.conduct, dutiesCents: difference })
    if (surcharge.available) {
      const waived = rightToErrorView.applies
      lines.push({
        code: 'surcharge',
        label: 'Majoration pour insuffisance',
        amountCents: waived ? 0 : surcharge.value.surchargeCents,
        detail: waived ? 'Aucune majoration (droit à l’erreur).' : `${percent(surcharge.value.ratePercent)} (${CONDUCT_LABELS[f.conduct].toLowerCase()}).`,
        law: statusOfAll(waived ? [surcharge, error] : [surcharge]),
      })
    } else lines.push({ code: 'surcharge', label: 'Majoration pour insuffisance', amountCents: null, law: statusOf(surcharge) })
  }
  if (kind === 'cfe-1447') {
    const omissions = Math.max(f.omissions, 1)
    const fine = lateDocumentFine({ asOf, document: 'ordinary', notFiled: false, omissions, firstOffenceRepaired: f.firstOffence && goodFaith })
    lines.push({
      code: 'fine',
      label: 'Amende pour omissions ou inexactitudes',
      amountCents: fine.available ? fine.value.fineCents : null,
      detail: fine.available
        ? fine.value.fineCents === 0
          ? 'Pas d’amende pour une première infraction réparée spontanément.'
          : `${formatCentsFr(fine.value.perOmissionCents)} par omission (${omissions}), avec le minimum et le plafond du texte.`
        : undefined,
      law: statusOf(fine),
    })
  }
  if (kind === 'das2') {
    // Made good before the end of the year the DAS2 was due (CGI 1736, I, 1), the corrective return being spontaneous
    const yearEnd = `${f.filingDueDate.slice(0, 4)}-12-31`
    const omitted = f.correctedCents
    const fine = undeclaredSumsFine({ asOf: f.filingDueDate, undeclaredCents: Math.max(omitted ?? 0, 0), firstBreach: f.firstOffence, madeGoodWithinYear: asOf <= yearEnd })
    lines.push({
      code: 'fine',
      label: 'Amende pour sommes non déclarées',
      amountCents: fine.available && omitted !== null ? fine.value.fineCents : null,
      detail: !fine.available
        ? undefined
        : omitted === null
          ? 'Indiquez les sommes omises sur la DAS2 déposée pour chiffrer l’amende.'
          : fine.value.waived
            ? `Pas d’amende : première infraction réparée avant le ${formatIsoDateFr(yearEnd)}.`
            : `${percent(fine.value.rateBp / 100)} des sommes omises${f.firstOffence ? `, la rectificative étant déposée après le ${formatIsoDateFr(yearEnd)}` : ''}.`,
      law: statusOf(fine),
    })
  }

  let claimBy: CorrectionAssessment['claimBy'] = null
  if (direction === 'less-duties' || (kind === 'cfe-1447' && f.rollCollectionDate)) {
    const claim =
      kind === 'cfe-1447'
        ? f.rollCollectionDate
          ? claimDeadline({ asOf: today, kind: 'assessment', eventDate: f.rollCollectionDate, localDirectTax: true })
          : null
        : claimDeadline({ asOf: today, kind: 'payment', eventDate: f.paidOn ?? f.filedOn })
    if (claim) {
      claimBy = {
        date: claim.available ? claim.value.lastDay : null,
        detail:
          kind === 'cfe-1447'
            ? 'Si la CFE mise en recouvrement est trop élevée, la réclamation au service des impôts permet d’obtenir le dégrèvement.'
            : 'La correction est en faveur de la société\u00a0: une réclamation au service des impôts permet d’obtenir la restitution des droits payés en trop.',
        law: statusOf(claim),
      }
    }
  }

  const amounts = lines.filter((l) => l.amountCents !== null)
  const totalCents = amounts.reduce((s, l) => s + (l.amountCents as number), 0)
  const complete = lines.every((l) => l.amountCents !== null)

  const steps: string[] = []
  if (direction === 'unknown') steps.push('Indiquez le montant des droits après correction pour chiffrer la régularisation.')
  if (direction === 'no-change') steps.push('Les droits ne changent pas\u00a0: une rectification reste utile si un élément déclaré est faux.')
  if (direction === 'more-duties' && difference !== null) {
    steps.push(`Déposez la rectificative sur votre espace professionnel (${rule.forms}) et payez ${formatCentsFr(difference)} de droits avec elle, avant toute demande de l’administration.`)
    if (correctBy?.date) steps.push(`Avant le ${formatIsoDateFr(correctBy.date)}, fin du délai de reprise de l’administration.`)
  }
  if (direction === 'less-duties' && claimBy) {
    steps.push(`Déposez la rectificative (${rule.forms}), puis adressez une réclamation${claimBy.date ? ` au plus tard le ${formatIsoDateFr(claimBy.date)}` : ''} pour obtenir la restitution.`)
  }
  if (direction === 'no-duties') steps.push(`Déposez la rectificative (${rule.forms}) auprès du service des impôts des entreprises dès l’erreur connue.`)
  steps.push('Kledg prépare le brouillon\u00a0: vous déposez vous-même, puis indiquez la date de dépôt.')

  return { kind, forms: rule.forms, counter: IMPOTS_PRO, differenceCents: difference, direction, lines, totalCents, complete, audit, rightToError: rightToErrorView, correctBy, claimBy, steps }
}
