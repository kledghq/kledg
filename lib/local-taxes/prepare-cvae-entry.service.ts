/**
 * Draft entries of the CVAE (docs/impots-locaux.md), never validated: the
 * user checks each draft and validates it like any entry (PCG art. 1031-3).
 *
 * - each relevé 1329-AC (15 June, 15 September, CGI art. 1679 septies): the
 *   CVAE of the relevé (box L, and in 2025 box O of September) to 63511
 *   "Contribution économique territoriale" (Pcg_1214_44.autresImpots), the
 *   taxe additionnelle (box M) to 63513 "Autres impôts locaux"
 *   (Pcg_1214_44.autresImpots), credit of the bank, journal BQ, on
 *   the day the tracker says it was paid, else on the day it is due;
 * - the liquidation 1329-DEF of the year (second working day after 1 May
 *   of the next year): the balances of each tax (boxes I3, J3, L3) paid
 *   through the bank; an excess (line 28), refunded by the SIE within sixty
 *   days, as a receivable on 447 "Autres impôts, taxes et versements
 *   assimilés" credited to the same charge accounts (journal OD).
 * References "CVAE-2026-AC1", "CVAE-2026-AC2", "CVAE-2026-DEF", in the fiscal
 * year that contains the day (it must exist and be open). A relevé
 * dispensed of payment (750 € or less) creates nothing.
 *
 * Idempotent through the draft writer of the corporate tax module: a draft
 * with the same lines is kept, a stale one replaced, a validated entry
 * never touched.
 */

import { z } from 'zod'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { UNIT, date, isoDate, money, textInForce } from '@kledg/law/valeurs'
import * as Pcg_1215_51 from '@kledg/law/Pcg_1215_51'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import { listed } from '@/lib/accounting/pcg-labels'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { resolveCodes, writeDraft, type Planned } from '@/lib/corporate-tax/prepare-corporate-tax-entries.service'
import type { SettlementLine } from '@/lib/vat-returns/settlement'
import { formatCentsFr } from '@/lib/utils/money'
import { loadLocalTaxes, type LocalTaxesView } from './load-local-taxes.service'

export const CVAE_ENTRY_KINDS = ['acompte-1', 'acompte-2', 'liquidation'] as const
export type CvaeEntryKind = (typeof CVAE_ENTRY_KINDS)[number]

export const CvaeEntryBodySchema = z.object({
  year: z.number({ error: 'L’année est requise' }).int('Année invalide').min(2010, 'Année invalide').max(2100, 'Année invalide'),
  kind: z.enum(CVAE_ENTRY_KINDS, { error: 'Indiquez l’écriture à préparer : premier acompte, second acompte ou liquidation' }),
})
export type CvaeEntryBody = z.input<typeof CvaeEntryBodySchema>

export interface CvaeEntryResult {
  status: 'created' | 'replaced' | 'unchanged' | 'validated' | 'nothing'
  reference: string
  entryId: string | null
  entryNumber: string | null
  lines: SettlementLine[]
  message: string
}

// PCG art. 1214-44 and the list of accounts: the CVAE is a part of the CET (63511), the taxe additionnelle of CGI art.
// 1600, III a local tax of its own (63513), both credited to 447 or paid through the bank (512).
const CET_LAW = Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.ContributionEconomiqueTerritoriale(UNIT) })
const CET = { charge: listed(CET_LAW.compteDeCharge), credit: listed(CET_LAW.compteCredite) }
// LAW-MISSING: the account of the taxe additionnelle à la CVAE (CGI art. 1600, III), which the list of accounts of the PCG does not name: 63513 « Autres impôts locaux » (Pcg_1214_44.autresImpots, AutresImpotsLocaux)
const LOCAL = { charge: listed(Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.AutresImpotsLocaux(UNIT) }).compteDeCharge) }
const BANK = listed(Pcg_1215_51.soldesBancaires({ soldesIn: [] }).compte)
const CVAE_ACCOUNT = { code: CET.charge.number, label: CET.charge.label }
const ADDITIONAL_TAX_ACCOUNT = { code: LOCAL.charge.number, label: LOCAL.charge.label }
const RECEIVABLE_ACCOUNT = { code: CET.credit.number, label: CET.credit.label }

/** "CVAE-2026-AC1", "CVAE-2026-AC2", "CVAE-2026-DEF". */
export const cvaeReference = (year: number, kind: CvaeEntryKind) => `CVAE-${year}-${kind === 'acompte-1' ? 'AC1' : kind === 'acompte-2' ? 'AC2' : 'DEF'}`

interface Amounts {
  cvaeCents: number
  additionalTaxCents: number
  /** The excess of the liquidation (line 28), a receivable. */
  refund: { cvaeCents: number; additionalTaxCents: number } | null
  /** The legal day of the relevé or of the declaration (Cgi_1679_septies.acomptesCvae). */
  legalDay: string | null
  deadlineId: string
  label: string
}

/** What a relevé or the liquidation asks, from the view of the local taxes page. */
function amountsOf(view: LocalTaxesView, kind: CvaeEntryKind): Amounts | string {
  const year = view.year
  const yearStart = `${year}-01-01`
  const rules = textInForce(Cgi_1679_septies, yearStart) ? Cgi_1679_septies.acomptesCvae({ dateAppreciationIn: date(yearStart), cotisationAnneePrecedenteIn: money(0), cotisationDeReferenceIn: money(0) }) : null
  const acomptes = view.cvae.acomptes
  if (kind !== 'liquidation') {
    if (acomptes.due === null) return `Kledg ne connaît pas encore la CVAE de ${year - 1} : il ne peut pas dire si les acomptes de ${year} sont dus.`
    if (!acomptes.due) return `Pas d’acompte de CVAE en ${year} : il n’y a rien à comptabiliser.`
    const first = kind === 'acompte-1'
    const releve = first ? { eachCents: acomptes.eachCents, additionalTaxCents: acomptes.additionalTaxCents, dispensed: acomptes.dispensed } : acomptes.second
    if (!releve || releve.eachCents === null) throw new ConflictError(`Kledg ne peut pas calculer le relevé 1329-AC de ${year} : la valeur ajoutée de la dernière déclaration de résultat manque.`)
    if (releve.dispensed) return `Le relevé 1329-AC ne dépasse pas le seuil de dispense : aucun paiement, rien à comptabiliser.`
    // 2025: the single instalment of the contribution complémentaire is paid with the relevé of September (box O)
    const complementary = !first ? Math.max(acomptes.complementaryCents ?? 0, 0) : 0
    return {
      cvaeCents: releve.eachCents + complementary,
      additionalTaxCents: Math.max(releve.additionalTaxCents ?? 0, 0),
      refund: null,
      legalDay: rules ? isoDate(first ? rules.datePremierAcompte : rules.dateSecondAcompte) : null,
      deadlineId: `cvae-acompte:${year}:${first ? 1 : 2}`,
      label: `${first ? 'Premier' : 'Second'} acompte de CVAE ${year} (relevé 1329-AC)`,
    }
  }
  const c = view.cvae.computation
  if (!c || view.cvae.status !== 'in-force') return `Aucune CVAE calculée pour ${year} : il n’y a rien à comptabiliser.`
  const s = c.settlement
  const refund = s.refundCents > 0 ? { cvaeCents: s.cvae.excessCents + s.complementary.excessCents, additionalTaxCents: s.additionalTax?.excessCents ?? 0 } : null
  return {
    cvaeCents: refund ? 0 : s.cvae.balanceCents + s.complementary.balanceCents,
    additionalTaxCents: refund ? 0 : (s.additionalTax?.balanceCents ?? 0),
    refund,
    legalDay: rules ? isoDate(rules.dateLiquidation) : null,
    deadlineId: `cvae-solde:${year}`,
    label: `Liquidation de la CVAE ${year} (1329-DEF)`,
  }
}

export async function prepareCvaeEntry(companyId: string, input: CvaeEntryBody, options: { now?: Date; source?: 'web' | 'mcp' } = {}): Promise<CvaeEntryResult> {
  const body = CvaeEntryBodySchema.parse(input)
  const view = await loadLocalTaxes(companyId, { year: body.year }, { now: options.now })
  const reference = cvaeReference(body.year, body.kind)
  const nothing = (message: string): CvaeEntryResult => ({ status: 'nothing', reference, entryId: null, entryNumber: null, lines: [], message })
  const amounts = amountsOf(view, body.kind)
  if (typeof amounts === 'string') return nothing(amounts)
  const refundCents = amounts.refund ? amounts.refund.cvaeCents + amounts.refund.additionalTaxCents : 0
  const totalCents = amounts.cvaeCents + amounts.additionalTaxCents
  if (totalCents <= 0 && refundCents <= 0) return nothing(body.kind === 'liquidation' ? `La liquidation de la CVAE ${body.year} ne laisse ni solde à payer ni excédent : il n’y a rien à comptabiliser.` : 'Le relevé ne demande aucun paiement : il n’y a rien à comptabiliser.')

  const deadline = view.deadlines.find((d) => d.id === amounts.deadlineId)
  const date = deadline?.status.paidOn ?? deadline?.date ?? amounts.legalDay
  if (!date) throw new ConflictError(`Kledg ne connaît pas la date de cette échéance de CVAE (CGI, art. 1679 septies) : indiquez la date de paiement dans les échéances.`)
  const at = new Date(`${date}T00:00:00.000Z`)
  const fiscalYear = await prisma.fiscalYear.findFirst({ where: { companyId, startDate: { lte: at }, endDate: { gte: at } }, select: { id: true } })
  if (!fiscalYear) throw new NotFoundError(`Aucun exercice ne contient le ${date.split('-').reverse().join('/')} : créez-le pour préparer l’écriture.`)

  const lines: SettlementLine[] = amounts.refund
    ? [
        { ...RECEIVABLE_ACCOUNT, debitCents: refundCents, creditCents: 0 },
        ...(amounts.refund.cvaeCents > 0 ? [{ ...CVAE_ACCOUNT, debitCents: 0, creditCents: amounts.refund.cvaeCents }] : []),
        ...(amounts.refund.additionalTaxCents > 0 ? [{ ...ADDITIONAL_TAX_ACCOUNT, debitCents: 0, creditCents: amounts.refund.additionalTaxCents }] : []),
      ]
    : [
        ...(amounts.cvaeCents > 0 ? [{ ...CVAE_ACCOUNT, debitCents: amounts.cvaeCents, creditCents: 0 }] : []),
        ...(amounts.additionalTaxCents > 0 ? [{ ...ADDITIONAL_TAX_ACCOUNT, debitCents: amounts.additionalTaxCents, creditCents: 0 }] : []),
        { code: BANK.number, label: BANK.label, debitCents: 0, creditCents: totalCents },
      ]
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { defaultBankAccountCode: true } })
  const plan: Planned = {
    fiscalYearId: fiscalYear.id,
    journal: amounts.refund ? { code: 'OD', label: 'Opérations diverses' } : { code: 'BQ', label: 'Banque' },
    date,
    description: amounts.refund ? `Excédent de CVAE ${body.year} à restituer (1329-DEF, ligne 28)` : amounts.label,
    reference,
    lines,
  }
  plan.lines = await resolveCodes(companyId, plan.fiscalYearId, plan.lines, amounts.refund ? null : (company?.defaultBankAccountCode ?? null))
  const result = await writeDraft(companyId, plan, 'cvae-entry')

  if (result.status === 'created' || result.status === 'replaced') {
    await writeAuditLog('info', `CVAE ${body.kind} draft prepared (${reference})`, {
      action: 'PREPARE_CVAE_ENTRY',
      companyId,
      metadata: { year: body.year, kind: body.kind, reference, entryId: result.entryId, status: result.status, source: options.source ?? 'web' },
    })
  }
  const euros = formatCentsFr(amounts.refund ? refundCents : totalCents)
  const messages: Record<typeof result.status, string> = {
    created: `Écriture préparée en brouillon (${result.entryNumber}, ${euros}) : vérifiez-la, puis validez-la.`,
    replaced: `Le brouillon ne correspondait plus au calcul : il est remplacé (${result.entryNumber}, ${euros}).`,
    unchanged: `Le brouillon ${result.entryNumber} correspond déjà au calcul.`,
    validated: `L’écriture ${result.entryNumber} est déjà validée : pour la corriger, contre-passez-la puis préparez-la à nouveau.`,
  }
  return { ...result, lines: plan.lines, message: messages[result.status] }
}
