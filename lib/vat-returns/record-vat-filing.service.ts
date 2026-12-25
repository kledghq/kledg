/**
 * What the user says about a VAT return filed on impots.gouv.fr: the day
 * and the amounts declared (vat_return_filings). Kledg never files; the
 * record drives the checks of the next period (load-vat-return.service.ts:
 * the payment booked on 4455, the credit carried on 44567). One record per
 * period, replaced when saved again.
 *
 * Refund of a CA3 credit (#173): the amount requested on form 3519 is CA3
 * line 26, and line 27 carries the rest (line 25 - line 26, notice
 * 3310-NOT-CA3-SD n° 50449#29). So the refund is in whole euros, as every
 * line of the form, it comes only with a credit, never with an amount due,
 * and never exceeds the credit of the period (line 25). The settlement
 * entry then books it on 44583 instead of 44567 (settlement.ts). On the
 * CA12 the request is made on the return itself (cadre VII): the refund is
 * line 50 (box d), at most the surplus of line 35, and line 51 carries the
 * rest.
 *
 * The minimum amounts of a request (CGI ann. II art. 242-0 C,
 * LEGIARTI000030066036: 760 € on a monthly or quarterly return, II; 150 €
 * for the annual request, December or the fourth quarter, I, 1, and with
 * the annual return of the régime simplifié, I, 2; notice 3310-NOT-CA3-SD,
 * line 26) are shown, not enforced: the administration rules on the
 * request. A refund under the minimum is recorded as declared and comes
 * back with a warning (`warnings`), which the worksheet repeats in its
 * checks (checks.ts, refundMinimumWarning).
 */

import { z } from 'zod'
import { ca12BoxCodes, ca3BoxCodes, type VatReturnLines } from '@kledg/law'
import * as Cgian22420E from '@kledg/law/Cgian2_242_0_e'
import { cents, date, money, textInForce } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { calendarDay, centsField } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { centsToDecimal, formatCentsFr, parseCents } from '@/lib/utils/money'
import { buildVatReturn } from './load-vat-return.service'
import { parseDeadlineSettings } from '@/lib/deadlines/settings'
import { lockOpenYearsThrough, type AutoLockResult } from '@/lib/accounting/period-lock/auto-lock.service'
import { PERIOD_KEY_PATTERN, periodOfKey, type VatPeriod } from './periods'
import { refundUnderMinimum, type VatReturnComputation } from './compute'
import { VAT_FORMS_MILLESIME } from './forms'
import { refundMinimumWarning } from './checks'

const periodField = z.string({ error: 'La période est requise' }).regex(PERIOD_KEY_PATTERN, 'Période invalide : aaaa-mm, aaaa-Tn ou aaaa.')

export const VatFilingBodySchema = z.object({
  period: periodField,
  filedOn: calendarDay('Date de dépôt invalide'),
  /** Amount paid with the return (CA3 line 28, CA12 line 33), in cents. */
  amountDueCents: centsField({ min: 0, negative: 'Le montant à payer ne peut pas être négatif' }),
  /** Credit carried forward (CA3 line 27, CA12 line 51: line 35 less the refund), in cents. */
  creditCents: centsField({ min: 0, negative: 'Le crédit ne peut pas être négatif' }),
  /** Refund of the credit requested, in cents of whole euros; 0 when none: CA3 line 26 (form 3519), CA12 line 50 (cadre VII). */
  refundCents: centsField({ min: 0, negative: 'Le remboursement demandé ne peut pas être négatif' }).default(0),
})
export type VatFilingBody = z.infer<typeof VatFilingBodySchema>
/** What the service takes: the parsed body, the refund optional (0 when none). */
export type VatFilingInput = Omit<VatFilingBody, 'refundCents'> & { refundCents?: number }

export const VatFilingQuerySchema = z.object({ period: periodField })

export interface VatFilingSaved {
  period: string
  filedOn: string
  amountDueCents: number
  creditCents: number
  refundCents: number
  /** What the user should know about the amounts recorded: a refund under the minimum of a request (CGI ann. II art. 242-0 C). Never blocks. */
  warnings: string[]
  /** Periods closed with the filing (automatic period closing "after_vat_filing"), null when off. */
  periodLock: AutoLockResult | null
}

const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

export async function recordVatFiling(companyId: string, input: VatFilingInput, options: { userId?: string; now?: Date } = {}): Promise<VatFilingSaved> {
  const body: VatFilingBody = { ...input, refundCents: input.refundCents ?? 0 }
  // The period must be one of the company's returns (regime and settings), as the worksheet lists them.
  const { view } = await buildVatReturn(companyId, body.period, options.now)
  const period = view.period ?? periodOfKey(body.period)
  if (view.status !== 'ready' || !period) throw new ValidationError('Aucune déclaration de TVA sur cette période.')
  if (body.amountDueCents > 0 && (body.creditCents > 0 || body.refundCents > 0)) {
    throw new ValidationError('Une déclaration fait apparaître soit un montant à payer, soit un crédit : laissez l’un des deux à zéro.')
  }
  const warnings = body.refundCents > 0 ? refundRule(period, body.refundCents, view.computation) : []
  if (body.filedOn < period.start) {
    throw new ValidationError('La date de dépôt précède la période déclarée.')
  }
  const today = calendarDayOf(todayUtc(options.now)) as string
  if (body.filedOn > today) throw new ValidationError('La date de dépôt ne peut pas être dans le futur.')

  const data = {
    form: period.form,
    periodStart: utc(period.start),
    periodEnd: utc(period.end),
    filedOn: utc(body.filedOn),
    amountDue: centsToDecimal(body.amountDueCents),
    creditAmount: centsToDecimal(body.creditCents),
    refundAmount: centsToDecimal(body.refundCents),
    // The CA12 of a calendar exercice keeps its line 57: the base of the next year's instalments (instalments.ts)
    instalmentBase: period.form === 'CA12' && /^\d{4}$/.test(period.id) && view.computation?.acomptes ? centsToDecimal(view.computation.acomptes.nextBaseEuros * 100) : null,
    createdById: options.userId ?? null,
  }
  const saved = await prisma.vatReturnFiling.upsert({
    where: { companyId_periodKey: { companyId, periodKey: period.id } },
    create: { companyId, periodKey: period.id, ...data },
    update: data,
    select: { periodKey: true, filedOn: true, amountDue: true, creditAmount: true, refundAmount: true },
  })
  await writeAuditLog('info', `VAT return ${period.form} ${period.id} recorded as filed`, {
    action: 'RECORD_VAT_FILING',
    companyId,
    metadata: { period: period.id, form: period.form, filedOn: body.filedOn, amountDueCents: body.amountDueCents, creditCents: body.creditCents, refundCents: body.refundCents },
  })
  // Automatic period closing after a VAT filing (lib/deadlines/settings.ts, PCG art. 1031-4)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { deadlineSettings: true } })
  const periodLock =
    parseDeadlineSettings(company?.deadlineSettings).periodAutoLock === 'after_vat_filing'
      ? await lockOpenYearsThrough(companyId, period.end, options.userId, { beforeKledgTaxDrafts: true })
      : null
  return {
    periodLock,
    warnings,
    period: saved.periodKey,
    filedOn: calendarDayOf(saved.filedOn) as string,
    amountDueCents: parseCents(saved.amountDue) ?? 0,
    creditCents: parseCents(saved.creditAmount) ?? 0,
    refundCents: parseCents(saved.refundAmount) ?? 0,
  }
}

/**
 * Where the return of `form` puts the refund request, for the millésime of
 * the forms (ca3BoxCodes and ca12BoxCodes of @kledg/law, `refund`): CA3 line
 * 26 on form 3519, CA12 line 50 in cadre VII; the credit it may not exceed
 * (CA3 25, CA12 35), the line that carries the rest (CA3 27, CA12 51) and
 * the unit of the amounts (the euro).
 */
function refundLinesOf(form: VatPeriod['form']): VatReturnLines['refund'] {
  const law = form === 'CA3' ? ca3BoxCodes(VAT_FORMS_MILLESIME) : ca12BoxCodes(VAT_FORMS_MILLESIME)
  if (!law.available) throw new Error(`Kledg ne connaît pas les lignes du formulaire ${form} (millésime ${law.millesime}).`)
  return law.refund
}

/**
 * A refund requested with the return: CA3 line 26 (form 3519), CA12 line 50
 * (cadre VII, d). Whole euros, at most the credit of the period (CA3 line
 * 25, CA12 line 35), the rest carried on CA3 line 27 or CA12 line 51
 * (notices 3310-NOT-CA3-SD n° 50449#29 and 3517-S-NOT-SD; BOI-TVA-DED-50-20-10),
 * the lines and the unit read from @kledg/law (refundLinesOf).
 * Returns the warning of a request under the minimum of CGI ann. II art.
 * 242-0 C: shown, not enforced.
 */
function refundRule(period: Pick<VatPeriod, 'form' | 'end'>, refundCents: number, computation: Pick<VatReturnComputation, 'result'> | null): string[] {
  const { form } = period
  const lines = refundLinesOf(form)
  if (lines.unit === 'euro' && refundCents % 100 !== 0) {
    throw new ValidationError(`Le remboursement demandé se déclare en euros entiers, comme la ligne ${lines.line} de la ${form}.`)
  }
  const creditEuros = computation ? computation.result.refundableEuros : 0
  const creditLine = `ligne ${lines.statementLine}`
  // The part requested is capped at the credit, the rest carried (CGI ann. II art. 242-0 E, Cgian2_242_0_e.creditApresDemande): Kledg refuses a request above it
  if (!textInForce(Cgian22420E, period.end)) throw new ValidationError('Kledg ne connaît pas la règle du remboursement des crédits de TVA à cette date (CGI, annexe II, art. 242-0 E).')
  const law = Cgian22420E.creditApresDemande({ dateAppreciationIn: date(period.end), creditIn: money(creditEuros * 100), remboursementDemandeIn: money(refundCents) })
  if (refundCents > cents(law.remboursementRetenu)) {
    throw new ValidationError(
      creditEuros > 0
        ? `Le remboursement demandé (${formatCentsFr(refundCents)}) dépasse le crédit de TVA de la période (${creditLine} : ${formatCentsFr(creditEuros * 100)}). Le crédit non remboursé se reporte ligne ${lines.carriedLine}.`
        : `La déclaration de cette période ne fait pas apparaître de crédit de TVA (${creditLine}) : il n’y a rien à rembourser.`,
    )
  }
  const refundEuros = refundCents / 100
  const underMinimum = computation ? refundUnderMinimum(form, period.end, computation.result, refundEuros) : false
  const warning = refundMinimumWarning({ form, refundEuros, minimumEuros: computation?.result.refundMinimumEuros ?? null, underMinimum })
  return warning ? [warning] : []
}

export async function deleteVatFiling(companyId: string, periodKey: string): Promise<{ period: string }> {
  const deleted = await prisma.vatReturnFiling.deleteMany({ where: { companyId, periodKey } })
  if (deleted.count === 0) throw new NotFoundError('Aucun dépôt enregistré pour cette période.')
  await writeAuditLog('info', `VAT return ${periodKey} filing record removed`, { action: 'DELETE_VAT_FILING', companyId, metadata: { period: periodKey } })
  return { period: periodKey }
}
