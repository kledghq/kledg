/**
 * The documents of the approval pack, written from the pack (pack.ts), the
 * books and what the user entered. Pure. A builder is only called once the
 * pack lists nothing missing for its document (export-approval-document.service.tsx),
 * so every value written here comes from Kledg or from the user.
 *
 * Legal content per document (sources in sources.ts and in the pack):
 * - convocation: agenda, date, time and place; SARL documents sent fifteen
 *   days before and inventory at the head office (R223-18, R223-20); SA
 *   fifteen days (R225-69); SCI fifteen days (décret n° 78-704, art. 40-41);
 *   SAS per statuts (L227-9);
 * - minutes or decision of the associé unique: date, place, holders present
 *   or represented, documents presented, text of the resolutions and the
 *   result of each vote (R223-24 for SARL, R225-106 for SA); for a sole
 *   partner, recorded in the register (L223-31, L227-9). No "quitus"
 *   resolution: no decision of the associés can extinguish a liability
 *   action against the officers (L223-22, L225-253), so it would mislead;
 * - management report: activity, foreseeable evolution, events after the
 *   closing, research and development, debt, branches, main risks and
 *   uncertainties, mécénat from 2027 (5° bis), intangible resources of a
 *   large company (L232-1 II), stakes taken during the year (L233-6),
 *   allocation and the dividends of the three previous years (CGI art.
 *   243 bis);
 * - confidentiality declaration (L232-25, R123-111-1).
 */

import * as Ccom_a123_61_1 from '@kledg/law/Ccom_a123_61_1'
import * as Ccom_l232_10 from '@kledg/law/Ccom_l232_10'
import * as Ccom_l232_13 from '@kledg/law/Ccom_l232_13'
import { documents as sarlMeetingDocuments } from '@kledg/law/Ccom_r223_18'
import { approbation as sumptuaryApproval } from '@kledg/law/Cgi_223_quater'
import { cents, date, date as lawDay, isoDate, money, textInForce, UNIT } from '@kledg/law/valeurs'
import * as Cgi243Bis from '@kledg/law/Cgi_243_bis'
import { bpOf } from '@/lib/law/numbers'
import type { AllocationPlan } from '@/lib/accounting/result-allocation/compute'
import { accountsPreparedBy, type ApprovalRegime } from '../legal-regime'
import { longDate, type ApprovalContext, type ApprovalPack, type DocumentId } from '../pack'
import type { ApprovalDetails, ResolutionId } from '../schemas'
import { majorityRuleText, count } from '../votes'
import { eur, type Block, type GeneratedDocument } from './model'
import type { PaymentDelaysTable } from '@/lib/late-payments/payment-delays'

/** "a, b et c". */
const joinFr = (items: string[]) => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`)

/** "à Lyon", "au siège social", "chez Maître X": the place as the user wrote it, with "à" only when it has no preposition. */
const atPlace = (place: string) => (/^(à|au|aux|chez|en|dans|par)\s/i.test(place) ? place : `à ${place}`)

const lower = (s: string) => `${s.charAt(0).toLowerCase()}${s.slice(1)}`

const ORDINALS = ['Première', 'Deuxième', 'Troisième', 'Quatrième', 'Cinquième', 'Sixième']

interface Input {
  context: ApprovalContext
  details: ApprovalDetails
  pack: ApprovalPack
}

function regimeOf(pack: ApprovalPack): ApprovalRegime {
  if (!pack.regime) throw new Error('No approval regime')
  return pack.regime
}

const fileSafe = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'societe'

function companyHeader({ context, details, pack }: Input): string[] {
  const regime = regimeOf(pack)
  const c = context.company
  return [
    c.name,
    `${regime.formLabel} au capital de ${eur(c.shareCapitalCents ?? 0)}`,
    `Siège social : ${c.address ?? ''}`,
    `${c.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')} RCS ${details.rcsCity ?? ''}`,
  ]
}

const shareWords = (regime: ApprovalRegime, n: number) =>
  regime.form === 'SA' || regime.form === 'SAS' || regime.form === 'SASU' ? (n > 1 ? 'actions' : 'action') : n > 1 ? 'parts sociales' : 'part sociale'

const endLabel = (context: ApprovalContext) => `l'exercice clos le ${longDate(context.fiscalYear.endDate)}`

/** SA: the scrutateurs entered (R225-101). */
const tellersOf = (details: ApprovalDetails) => [details.tellers.first, details.tellers.second].filter((t): t is string => Boolean(t))

/** Members of the bureau of an SA meeting, in signing order: chair, scrutateurs, secretary (R225-101, R225-106). */
function bureauSigners(details: ApprovalDetails, pack: ApprovalPack): Array<{ name: string; role: string }> {
  const tellers = pack.tellers.needed > 0 ? tellersOf(details) : []
  return [
    ...(details.chair?.name ? [{ name: details.chair.name, role: 'président de séance' }] : []),
    ...tellers.map((name) => ({ name, role: 'scrutateur' })),
    ...(details.secretary ? [{ name: details.secretary, role: 'secrétaire' }] : []),
  ]
}

function officerList(details: ApprovalDetails, regime: ApprovalRegime) {
  return details.officers
    .filter((o) => o.name)
    .map((o) => ({ name: o.name as string, role: o.title ?? regime.officerTitle.singular }))
}

/** Who speaks in the resolutions. */
function subjectOf(regime: ApprovalRegime, mode: ApprovalPack['decisionMode']): string {
  if (mode === 'sole') return "L'associé unique"
  if (mode === 'written') return 'Les associés'
  if (regime.form === 'SAS') return 'La collectivité des associés'
  return "L'assemblée générale"
}

/**
 * The allocation of the result: decided (`subject` decides) in the minutes,
 * proposed (`subject` null: "Nous vous proposons") in the management report.
 */
/**
 * CGI art. 243 bis (LEGIARTI000006304154): next to the dividends of each of the three previous exercices, the
 * income eligible to the 40 % allowance of art. 158, 3, 2° and the income that is not. Empty for an exercice
 * without dividends, or whose split was not entered (minutes approved before Kledg asked for it). The rate of
 * the allowance and the part not eligible are Cgi_243_bis.rappelDividendes of @kledg/law on the day of the decision.
 */
function allowanceSplit(d: { amountCents: number; eligibleCents?: number | null }, asOf: string, subjectToCorporateTax = true): string {
  // A company not subject to corporate tax: none of its distributions is eligible (CGI art. 158, 3, 2°)
  const given = d.eligibleCents ?? (subjectToCorporateTax ? null : 0)
  if (d.amountCents <= 0 || given == null) return ''
  const eligible = Math.min(given, d.amountCents)
  if (!textInForce(Cgi243Bis, asOf)) throw new RangeError(`No version of CGI art. 243 bis on ${asOf}`)
  const law = Cgi243Bis.rappelDividendes({ dateAppreciationIn: date(asOf), dividendesDistribuesIn: money(d.amountCents, 'amountCents'), revenusEligiblesIn: money(eligible, 'eligibleCents') })
  const rate = `${(bpOf(law.tauxAbattement) / 100).toLocaleString('fr-FR')}\u00a0%`
  return `, dont ${eur(eligible)} éligibles à l'abattement de ${rate} mentionné au 2° du 3 de l'article 158 du Code général des impôts et ${eur(cents(law.revenusNonEligibles))} non éligibles`
}

/**
 * The same amounts "ventilés par catégorie d'actions ou de parts" (CGI art. 243 bis), when the company has several
 * categories and the split of the exercice was entered; empty otherwise.
 */
function categorySplit(
  d: { amountCents: number; byCategory?: ReadonlyArray<{ category: string; amountCents: number; eligibleCents: number | null }> },
  byCategory: boolean,
  subjectToCorporateTax: boolean,
  asOf: string,
): string {
  if (!byCategory || d.amountCents <= 0 || !d.byCategory || d.byCategory.length === 0) return ''
  const parts = d.byCategory.map((c) => {
    if (c.amountCents <= 0) return `${c.category}\u00a0: aucun dividende`
    const given = c.eligibleCents ?? (subjectToCorporateTax ? null : 0)
    if (given == null) return `${c.category}\u00a0: ${eur(c.amountCents)}`
    // The part not eligible is the law's (Cgi_243_bis.rappelDividendes, CGI art. 243 bis)
    const eligible = Math.min(given, c.amountCents)
    if (!textInForce(Cgi243Bis, asOf)) throw new RangeError(`No version of CGI art. 243 bis on ${asOf}`)
    const law = Cgi243Bis.rappelDividendes({ dateAppreciationIn: date(asOf), dividendesDistribuesIn: money(c.amountCents, 'amountCents'), revenusEligiblesIn: money(eligible, 'eligibleCents') })
    const split = `, dont ${eur(eligible)} éligibles et ${eur(cents(law.revenusNonEligibles))} non éligibles`
    return `${c.category}\u00a0: ${eur(c.amountCents)}${split}`
  })
  return `\u00a0; par catégorie de titres, ${parts.join('\u00a0; ')}`
}

/**
 * What the minutes say of the legal reserve (C. com. L232-10, @kledg/law
 * `Ccom_l232_10.reserveLegale` on the day of the decision): the twentieth of the profit
 * less prior losses, or what brings the reserve to one tenth of the capital
 * when that is less, or the minimum when the allocation decided exceeds it;
 * why none is due otherwise.
 */
function legalReserveText(plan: AllocationPlan, input: Input): string | null {
  const { context, details } = input
  const balances = context.balances
  const asOf = details.meeting.date ?? context.today
  if (!textInForce(Ccom_l232_10, asOf)) throw new RangeError(`No version of Code de commerce art. L232-10 on ${asOf}`)
  const r = Ccom_l232_10.reserveLegale({
    dateAppreciationIn: date(asOf),
    societeSoumiseIn: true,
    beneficeIn: money(plan.resultCents, 'profitCents'),
    pertesAnterieuresIn: money(balances.priorLossesCents, 'priorLossesCents'),
    reserveLegaleIn: money(balances.legalReserveCents, 'legalReserveCents'),
    capitalSocialIn: money(Math.max(balances.capitalCents, 0), 'shareCapitalCents'),
  })
  const law = { mandatory: r.prelevementObligatoire, twentiethCents: cents(r.vingtieme), minimumAllocationCents: cents(r.dotationMinimale), missingToTenthCents: cents(r.complementAuDixieme), baseCents: cents(r.base) }
  if (plan.legalReserveCents > 0) {
    if (law.mandatory && plan.legalReserveCents === law.twentiethCents) {
      return 'La dotation à la réserve légale représente le vingtième du bénéfice diminué, le cas échéant, des pertes antérieures (C. com. art. L. 232-10).'
    }
    if (law.mandatory && plan.legalReserveCents === law.minimumAllocationCents) {
      return 'La dotation à la réserve légale la porte au dixième du capital social (C. com. art. L. 232-10).'
    }
    return law.mandatory
      ? `La dotation à la réserve légale excède le minimum de ${eur(law.minimumAllocationCents)} prévu par la loi (C. com. art. L. 232-10).`
      : null
  }
  if (law.mandatory) return null
  if (balances.capitalCents > 0 && law.missingToTenthCents === 0) return 'La réserve légale ayant atteint le dixième du capital social, aucune dotation n’est requise (C. com. art. L. 232-10).'
  if (law.baseCents === 0) return 'Le bénéfice étant absorbé par les pertes antérieures, aucune dotation à la réserve légale n’est requise (C. com. art. L. 232-10).'
  return null
}

/** Dividends paid within nine months of the closing, unless a court extends it (C. com. L232-13, @kledg/law `Ccom_l232_13.miseEnPaiementDividendes`). */
function dividendPaymentText(context: ApprovalContext): string {
  const closing = context.fiscalYear.endDate
  if (!textInForce(Ccom_l232_13, closing)) throw new RangeError(`No version of Code de commerce art. L232-13 on ${closing}`)
  const deadline = isoDate(Ccom_l232_13.miseEnPaiementDividendes({ dateAppreciationIn: date(closing) }).dateLimite)
  return `Les dividendes sont mis en paiement au plus tard le ${longDate(deadline)}, neuf mois après la clôture de l'exercice, sauf prolongation par décision de justice (C. com. art. L. 232-13).`
}

function allocationParagraphs(plan: AllocationPlan, input: Input, subject: string | null): Block[] {
  const { context, details, pack } = input
  const decides = (rest: string) => (subject ? `${subject} décide ${rest}` : `Nous vous proposons ${rest}`)
  const notes = (rest: string) => (subject ? `${lower(subject)} prend acte ${rest}` : `nous vous rappelons ${rest}`)
  const regime = regimeOf(pack)
  const blocks: Block[] = []
  const balances = context.balances
  const to = regime.sole ? "à l'associé unique" : `aux ${regime.holderWord.plural}`
  if (plan.resultCents > 0) {
    blocks.push({ kind: 'paragraph', text: decides(`d'affecter le bénéfice de l'exercice, qui s'élève à ${eur(plan.resultCents)}, de la manière suivante :`) })
    const items: string[] = []
    if (plan.legalReserveCents > 0) items.push(`à la réserve légale : ${eur(plan.legalReserveCents)}`)
    if (plan.statutoryReservesCents > 0) items.push(`aux réserves statutaires\u00a0: ${eur(plan.statutoryReservesCents)}`)
    if (plan.otherReservesCents > 0) items.push(`aux autres réserves : ${eur(plan.otherReservesCents)}`)
    if (plan.dividendsCents > 0) items.push(`${regime.form === 'SCI' ? to : `${to}, à titre de dividendes`} : ${eur(plan.dividendsCents)}`)
    if (plan.priorLossesClearedCents > 0) items.push(`à l'apurement du report à nouveau débiteur : ${eur(plan.priorLossesClearedCents)}`)
    if (plan.retainedEarningsCents > 0) items.push(`au compte report à nouveau : ${eur(plan.retainedEarningsCents)}`)
    blocks.push({ kind: 'list', items })
    if (plan.retainedEarningsCents < 0) {
      blocks.push({ kind: 'paragraph', text: `Les dividendes sont prélevés, à hauteur de ${eur(-plan.retainedEarningsCents)}, sur le compte report à nouveau antérieur.` })
    }
    if (plan.legalReserveRequired) {
      const text = legalReserveText(plan, input)
      if (text) blocks.push({ kind: 'paragraph', text })
    }
    if (plan.dividendsCents > 0 && regime.form !== 'SCI') blocks.push({ kind: 'paragraph', text: dividendPaymentText(context) })
  } else if (plan.resultCents < 0) {
    const after = balances.retainedEarningsCents - balances.priorLossesCents + plan.resultCents
    blocks.push({
      kind: 'paragraph',
      text: decides(`d'affecter la perte de l'exercice, qui s'élève à ${eur(-plan.resultCents)}, au compte report à nouveau, dont le solde ${after < 0 ? 'débiteur' : 'créditeur'} est ainsi porté à ${eur(Math.abs(after))}.`),
    })
  }
  // L232-11 al. 2: a distribution drawn on reserves names the reserve accounts it is taken from
  if (plan.fromReservesCents > 0 && plan.resultCents !== 0) {
    blocks.push({
      kind: 'paragraph',
      text: decides(
        `${plan.dividendsCents > 0 ? 'en outre ' : ''}de distribuer ${to} une somme de ${eur(plan.fromReservesCents)}, prélevée sur le poste «\u00a0Autres réserves\u00a0» (C. com. art. L. 232-11, al. 2).`,
      ),
    })
    if (plan.dividendsCents === 0 && regime.form !== 'SCI') blocks.push({ kind: 'paragraph', text: dividendPaymentText(context) })
  }
  if (pack.priorDividendsRequired && details.priorDividends) {
    const paid = details.priorDividends.filter((d) => d.amountCents > 0)
    if (paid.length === 0) {
      blocks.push({ kind: 'paragraph', text: `Conformément à l'article 243 bis du Code général des impôts, ${notes("qu'aucun dividende n'a été distribué au titre des trois exercices précédents.")}` })
    } else {
      blocks.push({
        kind: 'paragraph',
        text: `Conformément à l'article 243 bis du Code général des impôts, ${notes('que les dividendes distribués au titre des trois exercices précédents ont été les suivants :')}`,
      })
      blocks.push({
        kind: 'list',
        items: [...details.priorDividends].sort((a, b) => b.year - a.year).map((d) => `exercice ${d.year} : ${d.amountCents > 0 ? eur(d.amountCents) : 'aucun dividende'}${allowanceSplit(d, details.meeting.date ?? context.today, pack.subjectToCorporateTax)}${categorySplit(d, pack.priorDividendsByCategory, pack.subjectToCorporateTax, details.meeting.date ?? context.today)}`),
      })
    }
  }
  return blocks
}

function resolutionBlocks(id: ResolutionId, input: Input, subject: string): Block[] {
  const { context, details, pack } = input
  const regime = regimeOf(pack)
  const result = pack.resultCents
  const documents: string[] = []
  if (pack.managementReport.produced) documents.push(regime.form === 'SCI' ? 'du rapport écrit de la gérance' : 'du rapport de gestion')
  if (details.hasAuditor) documents.push('du rapport du commissaire aux comptes')
  documents.push(`des comptes annuels de ${endLabel(context)}`)
  switch (id) {
    case 'approval': {
      const blocks: Block[] = [
        {
          kind: 'paragraph',
          text: `${subject}, après avoir pris connaissance ${joinFr(documents)}, approuve ces comptes tels qu'ils ont été arrêtés par ${accountsPreparedBy(regime)} et présentés, ainsi que les opérations traduites dans ces comptes${pack.managementReport.produced ? ' ou résumées dans ce rapport' : ''}. Ces comptes font apparaître ${result >= 0 ? 'un bénéfice' : 'une perte'} de ${eur(Math.abs(result))}.`,
        },
      ]
      const nd = details.nonDeductibleExpensesCents
      // The meeting approves the global amount of the expenses of CGI art. 39, 4 (Cgi_223_quater.approbation, CGI art. 223 quater)
      const sumptuary = nd != null ? sumptuaryOf(context.fiscalYear.endDate, pack.subjectToCorporateTax, nd) : null
      if (sumptuary && !sumptuary.applicable) throw new Error(`No version of CGI art. 223 quater held on ${context.fiscalYear.endDate}`)
      if (pack.subjectToCorporateTax && nd != null && sumptuary?.applicable) {
        blocks.push({
          kind: 'paragraph',
          text:
            sumptuary.approbationParLAssemblee
              ? `En application de l'article 223 quater du Code général des impôts, ${lower(subject)} approuve le montant global des dépenses et charges visées à l'article 39, 4 de ce code, soit ${eur(nd)}.`
              : `${subject} prend acte qu'aucune dépense ni charge visée à l'article 39, 4 du Code général des impôts n'a été engagée au cours de l'exercice.`,
        })
      }
      return blocks
    }
    case 'agreements': {
      const article = regime.regulatedAgreements?.article ?? ''
      if (regime.sole) {
        return [
          {
            kind: 'paragraph',
            text: `${subject} prend acte des conventions intervenues au cours de l'exercice, directement ou par personne interposée, entre la société et son ${regime.officerTitle.singular}, qui sont mentionnées au registre des décisions (C. com. art. ${article}).`,
          },
        ]
      }
      if (details.regulatedAgreements === 'none') {
        return [
          {
            kind: 'paragraph',
            text: `${subject}, après avoir pris connaissance du rapport sur les conventions visées à l'article ${article} du Code de commerce, prend acte qu'aucune convention de cette nature n'a été conclue au cours de l'exercice.`,
          },
        ]
      }
      const excluded = regime.form === 'SARL' || regime.form === 'SA'
      return [
        {
          kind: 'paragraph',
          text: `${subject}, après avoir pris connaissance du rapport sur les conventions visées à l'article ${article} du Code de commerce, approuve chacune des conventions qui y sont mentionnées.${excluded ? ` Les ${regime.holderWord.plural} intéressés n'ont pas pris part au vote et leurs voix n'ont pas été prises en compte pour le calcul de la majorité.` : ''}`,
        },
      ]
    }
    case 'allocation':
      return allocationParagraphs(pack.plan, input, subject)
    case 'continuation': {
      const alert = pack.equityAlert
      const article = regime.form === 'SARL' || regime.form === 'EURL' ? 'L. 223-42' : 'L. 225-248'
      const restore = alert ? longDate(alert.restoreBy) : null
      return [
        {
          kind: 'paragraph',
          text: `${subject}, ${regime.sole ? '' : 'statuant aux conditions de quorum et de majorité requises pour la modification des statuts, '}constate que les comptes de ${endLabel(context)} font apparaître des capitaux propres de ${alert ? eur(alert.equityCents) : '[montant]'}, inférieurs à la moitié du capital social. En application de l'article ${article} du Code de commerce, ${lower(subject)} décide qu'il n'y a pas lieu à dissolution anticipée de la société.`,
        },
        {
          kind: 'paragraph',
          text: `${subject} prend acte que la société est tenue, au plus tard à la clôture du deuxième exercice suivant celui au cours duquel les pertes ont été constatées${restore ? `, soit le ${restore} pour des exercices de douze mois` : ''}, de reconstituer ses capitaux propres à concurrence d'une valeur au moins égale à la moitié du capital social, ou de réduire son capital dans les conditions prévues par la loi.`,
        },
      ]
    }
    case 'powers':
      return [
        {
          kind: 'paragraph',
          text: `${subject} confère tous pouvoirs au porteur d'un original, d'une copie ou d'un extrait ${regime.sole ? 'de la présente décision' : 'du présent procès-verbal'} pour accomplir les formalités de dépôt et de publicité prévues par la loi.`,
        },
      ]
  }
}

function resolutionsSection(input: Input, withOutcome: boolean): Block[] {
  const { pack } = input
  const regime = regimeOf(pack)
  const subject = subjectOf(regime, pack.decisionMode)
  const word = regime.sole ? 'décision' : 'résolution'
  const blocks: Block[] = []
  pack.resolutions.forEach((r, i) => {
    blocks.push({ kind: 'heading', text: `${ORDINALS[i] ?? `${i + 1}e`} ${word} : ${r.title.toLowerCase()}` })
    blocks.push(...resolutionBlocks(r.id, input, subject))
    if (withOutcome && r.outcome.wording && !regime.sole) blocks.push({ kind: 'paragraph', text: r.outcome.wording })
  })
  return blocks
}

const agenda = (pack: ApprovalPack, details: ApprovalDetails): string[] => {
  const items: string[] = []
  if (pack.managementReport.produced) items.push(pack.regime?.form === 'SCI' ? 'Lecture du rapport écrit de la gérance' : 'Lecture du rapport de gestion')
  if (details.hasAuditor) items.push('Lecture du rapport du commissaire aux comptes sur les comptes annuels')
  return [...items, ...pack.resolutions.map((r) => r.title)]
}

function holdersTable(input: Input, withSignature: boolean): Block {
  const { pack } = input
  const regime = regimeOf(pack)
  const status = (s: string | null, proxy: string | null) =>
    s === 'present' ? 'Présent' : s === 'represented' ? `Représenté${proxy ? ` par ${proxy}` : ''}` : s === 'remote' ? 'À distance' : 'Absent'
  const rows = pack.holders.map((h) => [h.name, count(h.votes), status(h.status, h.proxy), ...(withSignature ? [''] : [])])
  rows.push(['Total présents ou représentés', count(pack.presentVotes), `sur ${count(pack.totalVotes)}`, ...(withSignature ? [''] : [])])
  return {
    kind: 'table',
    columns: [regime.holderWord.singular.replace(/^./, (c) => c.toUpperCase()), regime.form === 'SA' ? 'Actions' : regime.form === 'SAS' ? 'Actions' : 'Parts', 'Présence', ...(withSignature ? ['Signature'] : [])],
    rows,
    numeric: [1],
  }
}

function decisionDocument(input: Input): GeneratedDocument {
  const { context, details, pack } = input
  const regime = regimeOf(pack)
  const date = details.meeting.date as string
  const officers = officerList(details, regime)
  const blocks: Block[] = []

  if (pack.decisionMode === 'sole') {
    const holder = pack.holders[0]
    const name = holder.kind === 'LEGAL' ? `${holder.name}, représentée par ${holder.proxy}` : holder.name
    const docs: string[] = []
    if (pack.managementReport.produced) docs.push('du rapport de gestion')
    if (details.hasAuditor) docs.push('du rapport du commissaire aux comptes')
    docs.push(`des comptes annuels de ${endLabel(context)} arrêtés par ${accountsPreparedBy(regime)}`)
    blocks.push({
      kind: 'paragraph',
      text: `Le ${longDate(date)}, ${name}, associé unique de la société, détenant la totalité des ${count(pack.totalVotes)} ${shareWords(regime, pack.totalVotes)} composant le capital social, après avoir pris connaissance ${joinFr(docs)}, a pris les décisions suivantes.`,
    })
    blocks.push(...resolutionsSection(input, false))
    blocks.push({
      kind: 'paragraph',
      text: `De tout ce qui précède, il a été dressé la présente décision, consignée au registre des décisions de l'associé unique.`,
    })
    blocks.push({ kind: 'signatures', place: details.signatureCity, date: longDate(date), signers: [{ name: holder.kind === 'LEGAL' ? `${holder.name}, représentée par ${holder.proxy}` : holder.name, role: 'associé unique' }] })
    return {
      header: companyHeader(input),
      title: `Décision de l'associé unique du ${longDate(date)}`,
      subtitle: `Approbation des comptes de ${endLabel(context)}`,
      blocks,
      footer: `${context.company.name}, décision de l'associé unique du ${longDate(date)}`,
      fileName: `Decision_associe_unique_${fileSafe(context.company.name)}_${context.fiscalYear.year}`,
    }
  }

  const present = pack.holders.filter((h) => h.status && h.status !== 'absent')
  const holderPlural = regime.holderWord.plural
  if (pack.decisionMode === 'written') {
    blocks.push({
      kind: 'paragraph',
      text: `Le ${longDate(date)}, date limite de réponse, ${officers.map((o) => `${o.name}, ${o.role}`).join(' et ')} ${officers.length > 1 ? 'ont' : 'a'} constaté le résultat de la consultation écrite des ${holderPlural} adressée le ${details.meeting.convocationDate ? longDate(details.meeting.convocationDate) : ''}, prévue par les statuts.`,
    })
    blocks.push({ kind: 'paragraph', text: `${count(present.length)} ${present.length > 1 ? holderPlural : regime.holderWord.singular} détenant ${count(pack.presentVotes)} ${shareWords(regime, pack.presentVotes)} sur ${count(pack.totalVotes)} ont répondu.` })
    // R223-24 al. 2: the minutes of a written consultation of a SARL have the answer of each associé annexed
    if (regime.form === 'SARL') blocks.push({ kind: 'paragraph', text: 'La réponse de chaque associé est annexée au présent procès-verbal.' })
  } else {
    const convocation = details.meeting.convocationDate ? ` adressée le ${longDate(details.meeting.convocationDate)}` : ''
    blocks.push({
      kind: 'paragraph',
      text: `Le ${longDate(date)}${details.meeting.time ? `, à ${details.meeting.time}` : ''}, les ${holderPlural} de la société se sont réunis en assemblée ${regime.form === 'SAS' ? 'des associés' : 'générale ordinaire annuelle'}, ${atPlace(details.meeting.place as string)}, sur convocation ${accountsPreparedBy(regime).replace(/^le /, 'du ').replace(/^la /, 'de la ')}${convocation}.`,
    })
    if (regime.attendanceSheet !== 'none') {
      blocks.push({ kind: 'paragraph', text: `Il a été établi une feuille de présence, émargée par les ${holderPlural} présents et les mandataires des ${holderPlural} représentés.` })
    }
    const tellers = pack.tellers.needed > 0 ? tellersOf(details) : []
    if (tellers.length > 0) {
      // SA: the bureau is the chair and the scrutateurs, who appoint the secretary (R225-101); the minutes give its composition (R225-106).
      const who = tellers.length > 1 ? `${joinFr(tellers)}, les deux actionnaires présents disposant du plus grand nombre de voix et acceptant cette fonction, sont appelés comme scrutateurs` : `${tellers[0]}, actionnaire présent disposant du plus grand nombre de voix et acceptant cette fonction, est appelé comme scrutateur`
      blocks.push({
        kind: 'paragraph',
        text: `L'assemblée est présidée par ${details.chair?.name}${details.chair?.title ? `, ${details.chair.title}` : ''}. ${who}. Le bureau désigne ${details.secretary} comme secrétaire.`,
      })
      blocks.push({
        kind: 'paragraph',
        text: `Le bureau de l'assemblée est ainsi composé : ${details.chair?.name}, président de séance ; ${joinFr(tellers)}, ${tellers.length > 1 ? 'scrutateurs' : 'scrutateur'} ; ${details.secretary}, secrétaire.`,
      })
    } else {
      blocks.push({
        kind: 'paragraph',
        text: `L'assemblée est présidée par ${details.chair?.name}${details.chair?.title ? `, ${details.chair.title}` : ''}.${details.secretary ? ` ${details.secretary} est désigné comme secrétaire.` : ''}`,
      })
    }
  }
  blocks.push(holdersTable(input, false))
  blocks.push({ kind: 'paragraph', text: majorityRuleText(regime, {
      secondCall: details.meeting.secondCall,
      statutoryRule: details.statutoryRule ?? null,
      decisionDay: details.meeting.date ?? null,
      statutesExcludeSecondConsultation: details.statutesExcludeSecondConsultation,
      saStatutoryQuorumPercent: details.saStatutoryQuorumPercent,
      saListed: details.saListed,
    }) })
  const quorum = pack.resolutions[0]?.outcome.quorumMet
  if (regime.form === 'SA' && quorum !== null && quorum !== undefined) {
    blocks.push({
      kind: 'paragraph',
      text: quorum
        ? `Les actionnaires présents ou représentés possèdent ${count(pack.presentVotes)} actions sur les ${count(pack.totalVotes)} actions ayant le droit de vote : le quorum est atteint et l'assemblée peut valablement délibérer.`
        : `Les actionnaires présents ou représentés ne possèdent que ${count(pack.presentVotes)} actions sur les ${count(pack.totalVotes)} actions ayant le droit de vote : le quorum n'est pas atteint.`,
    })
  }
  if (pack.decisionMode === 'meeting') {
    blocks.push({ kind: 'paragraph', text: "Le président de séance rappelle l'ordre du jour :" })
    blocks.push({ kind: 'list', items: agenda(pack, details) })
    const docs = ['les comptes annuels']
    if (pack.managementReport.produced) docs.push(regime.form === 'SCI' ? 'le rapport écrit de la gérance' : 'le rapport de gestion')
    if (details.hasAuditor) docs.push('le rapport du commissaire aux comptes')
    docs.push('le texte des projets de résolutions')
    blocks.push({
      kind: 'paragraph',
      text: `Le président de séance met à la disposition de l'assemblée ${joinFr(docs)}. Il rappelle que ces documents ont été adressés aux ${holderPlural} et tenus à leur disposition dans les conditions prévues par la loi et les statuts. Puis la discussion est ouverte ; personne ne demandant plus la parole, il met successivement aux voix les résolutions suivantes.`,
    })
  }
  blocks.push(...resolutionsSection(input, true))
  blocks.push({
    kind: 'paragraph',
    text:
      pack.decisionMode === 'meeting'
        ? "L'ordre du jour étant épuisé, la séance est levée. De tout ce qui précède, il a été dressé le présent procès-verbal, signé après lecture."
        : 'De tout ce qui précède, il a été dressé le présent procès-verbal.',
  })
  const bureau = bureauSigners(details, pack)
  const signers =
    pack.decisionMode === 'meeting'
      ? [...bureau, ...officers.filter((o) => !bureau.some((b) => b.name === o.name))]
      : officers
  blocks.push({ kind: 'signatures', place: details.signatureCity, date: longDate(date), signers })
  return {
    header: companyHeader(input),
    title: pack.decisionTitle ?? '',
    subtitle: `Du ${longDate(date)}, approbation des comptes de ${endLabel(context)}`,
    blocks,
    footer: `${context.company.name}, ${(pack.decisionTitle ?? '').toLowerCase()} du ${longDate(date)}`,
    fileName: `Proces_verbal_${fileSafe(context.company.name)}_${context.fiscalYear.year}`,
  }
}

function convocationDocument(input: Input): GeneratedDocument {
  const { context, details, pack } = input
  const regime = regimeOf(pack)
  const date = details.meeting.date as string
  const officers = officerList(details, regime)
  const blocks: Block[] = []
  blocks.push({ kind: 'paragraph', text: `Destinataires : ${pack.holders.map((h) => h.name).join(', ')}.` })
  blocks.push({ kind: 'paragraph', text: 'Madame, Monsieur,' })
  const enclosed = [`les comptes annuels de ${endLabel(context)}`]
  if (pack.managementReport.produced) enclosed.push(regime.form === 'SCI' ? 'le rapport écrit de la gérance' : 'le rapport de gestion')
  if (details.hasAuditor) enclosed.push('le rapport du commissaire aux comptes')
  enclosed.push('le texte des projets de résolutions')
  if (pack.decisionMode === 'written') {
    blocks.push({
      kind: 'paragraph',
      text: `Conformément aux statuts, nous vous consultons par écrit sur les résolutions dont le texte figure ci-après. Nous vous remercions de nous adresser votre vote, en indiquant pour chaque résolution « pour », « contre » ou « abstention », au plus tard le ${longDate(date)}.`,
    })
  } else {
    blocks.push({
      kind: 'paragraph',
      text: `Nous avons l'honneur de vous convoquer à l'assemblée ${regime.form === 'SAS' ? 'des associés' : 'générale ordinaire annuelle'} de la société, qui se tiendra le ${longDate(date)} à ${details.meeting.time}, ${atPlace(details.meeting.place as string)}, à l'effet de délibérer sur l'ordre du jour suivant :`,
    })
    blocks.push({ kind: 'list', items: agenda(pack, details) })
  }
  blocks.push({ kind: 'paragraph', text: `Vous trouverez joints à la présente ${joinFr(enclosed)}.` })
  if (regime.form === 'SARL') {
    // The inventory is kept at the head office from the day R223-18 gives (Ccom_r223_18.documents)
    const docs = sarlMeetingDocuments({ dateAppreciationIn: lawDay(date), rapportDurabiliteIn: false })
    blocks.push({
      kind: 'paragraph',
      text: docs.applicable
        ? `L'inventaire est tenu à votre disposition au siège social à compter du ${longDate(isoDate(docs.inventaireAuSiegeDes))} jusqu'à l'assemblée (C. com. art. R. 223-18).`
        : "L'inventaire est tenu à votre disposition au siège social avant l'assemblée (C. com. art. R. 223-18).",
    })
  }
  if (pack.decisionMode !== 'written') {
    blocks.push({ kind: 'paragraph', text: "Si vous ne pouvez assister à l'assemblée, vous pouvez vous y faire représenter dans les conditions prévues par la loi et les statuts." })
  }
  blocks.push({ kind: 'paragraph', text: 'Nous vous prions d’agréer, Madame, Monsieur, l’expression de nos salutations distinguées.' })
  blocks.push({ kind: 'signatures', place: details.signatureCity, date: details.meeting.convocationDate ? longDate(details.meeting.convocationDate) : null, signers: officers })
  blocks.push({ kind: 'heading', text: 'Projets de résolutions' })
  blocks.push(...resolutionsSection(input, false))
  blocks.push({ kind: 'note', text: `Envoi : ${regime.convocation?.how ?? ''}` })
  return {
    header: companyHeader(input),
    title: pack.decisionMode === 'written' ? 'Consultation écrite des associés' : "Convocation à l'assemblée générale ordinaire annuelle",
    subtitle: `Approbation des comptes de ${endLabel(context)}`,
    blocks,
    footer: `${context.company.name}, convocation du ${details.meeting.convocationDate ? longDate(details.meeting.convocationDate) : ''}`,
    fileName: `Convocation_${fileSafe(context.company.name)}_${context.fiscalYear.year}`,
  }
}

function attendanceDocument(input: Input): GeneratedDocument {
  const { context, details } = input
  const date = details.meeting.date as string
  const blocks: Block[] = [
    { kind: 'paragraph', text: `Assemblée générale ordinaire annuelle du ${longDate(date)}${details.meeting.time ? `, à ${details.meeting.time}` : ''}, ${atPlace(details.meeting.place as string)}.` },
    holdersTable(input, true),
    // R225-95: "certifiée exacte par le bureau de l'assemblée", whose members sign (chair, scrutateurs, secretary in an SA).
    { kind: 'paragraph', text: 'Certifiée exacte par le bureau de l’assemblée.' },
    { kind: 'signatures', place: null, date: null, signers: bureauSigners(details, input.pack) },
  ]
  return {
    header: companyHeader(input),
    title: 'Feuille de présence',
    subtitle: `Approbation des comptes de ${endLabel(context)}`,
    blocks,
    footer: `${context.company.name}, feuille de présence du ${longDate(date)}`,
    fileName: `Feuille_de_presence_${fileSafe(context.company.name)}_${context.fiscalYear.year}`,
  }
}

/** "12,34 %" from basis points; "" when the total of the exercice is 0. */
const percentBp = (bp: number | null) => (bp === null ? '' : `${(bp / 100).toFixed(2).replace('.', ',')}\u00a0%`)

/**
 * One table of C. com. D441-6, I in the shape of the model of the arrêté
 * (A441-2, annexes 4-1 and 4-2): the bands of delay in columns, the number
 * of invoices, their amount and its share of the purchases or turnover.
 */
function paymentDelaysBlock(table: PaymentDelaysTable): Block {
  const share = table.direction === 'received' ? "Pourcentage du montant total des achats de l'exercice (TTC)" : "Pourcentage du chiffre d'affaires de l'exercice (TTC)"
  return {
    kind: 'table',
    columns: ['', ...table.cells.map((c) => c.label)],
    rows: [
      ['Nombre de factures concernées', ...table.cells.map((c) => String(c.count))],
      ['Montant total des factures concernées (TTC)', ...table.cells.map((c) => eur(c.amountCents))],
      [share, ...table.cells.map((c) => percentBp(c.shareBp))],
    ],
    numeric: table.cells.map((_, i) => i + 1),
  }
}

function managementReportDocument(input: Input): GeneratedDocument {
  const { context, details, pack } = input
  const regime = regimeOf(pack)
  const officers = officerList(details, regime)
  const report = details.managementReport
  const by = regime.form === 'SA' ? "du conseil d'administration" : regime.form === 'SAS' || regime.form === 'SASU' ? 'du président' : 'de la gérance'
  const blocks: Block[] = [
    {
      kind: 'paragraph',
      text: regime.sole
        ? `Nous vous présentons le rapport sur l'activité de la société pendant ${endLabel(context)} et les comptes annuels soumis à votre approbation.`
        : `Nous vous avons réunis pour vous rendre compte de l'activité de la société pendant ${endLabel(context)} et soumettre à votre approbation les comptes annuels de cet exercice.`,
    },
    { kind: 'heading', text: 'Activité et situation de la société' },
    { kind: 'paragraph', text: report.activity ?? '' },
    { kind: 'heading', text: "Résultats de l'exercice" },
    {
      kind: 'paragraph',
      text: `Le chiffre d'affaires de l'exercice s'élève à ${eur(context.figures.revenueCents)}. L'exercice se solde par ${pack.resultCents >= 0 ? 'un bénéfice' : 'une perte'} de ${eur(Math.abs(pack.resultCents))}.`,
    },
  ]
  if (regime.form !== 'SCI') {
    blocks.push({ kind: 'heading', text: 'Événements importants survenus depuis la clôture' }, { kind: 'paragraph', text: report.postClosingEvents ?? '' })
    blocks.push({ kind: 'heading', text: 'Activités en matière de recherche et de développement' }, { kind: 'paragraph', text: report.research ?? '' })
  } else if (report.postClosingEvents) {
    blocks.push({ kind: 'heading', text: 'Événements importants survenus depuis la clôture' }, { kind: 'paragraph', text: report.postClosingEvents })
  }
  // The other items of L232-1 II and L233-6, required when the law requires the report (pack.ts), printed when given.
  const items: Array<[string, string | null]> = [
    ['Situation d’endettement', report.debt],
    ['Succursales existantes', report.branches],
    ['Indicateurs clés de performance', report.keyIndicators],
    ['Principaux risques et incertitudes', report.risks],
    ['Mécénat', report.patronage],
    ['Instruments financiers et exposition aux risques', report.financialInstruments],
    ['Ressources incorporelles essentielles', report.intangibleResources],
  ]
  if (regime.form !== 'SCI') {
    for (const [title, text] of items) if (text) blocks.push({ kind: 'heading', text: title }, { kind: 'paragraph', text })
    // C. com. L233-6: each stake that crossed a fraction of the capital of a French company, or whose control was
    // taken, from the percentages entered; then the text of the user, unless it says "Aucune" against those stakes
    const mentions = pack.managementReport.stakes.map((s) => s.mention).filter((m): m is string => m !== null)
    const text = mentions.length > 0 && report.participations && /^\s*aucun/i.test(report.participations) ? null : report.participations
    if (mentions.length > 0 || text) {
      blocks.push({ kind: 'heading', text: 'Prises de participation et de contrôle' })
      if (mentions.length > 0) blocks.push({ kind: 'paragraph', text: "En application de l'article L. 233-6 du Code de commerce, les prises de participation et de contrôle de l'exercice sont les suivantes\u00a0:" }, { kind: 'list', items: mentions })
      if (text) blocks.push({ kind: 'paragraph', text })
    }
    // C. com. L233-13: the holders of the capital or of the voting rights above its fractions (Ccom_l233_15.tableau, Ccom_l233_13.detenteur, Ccom_l233_6.priseDeParticipation of @kledg/law)
    const holders = pack.managementReport.disclosure?.holdersToMention ?? []
    if (holders.length > 0) {
      blocks.push(
        { kind: 'heading', text: 'Répartition du capital' },
        { kind: 'paragraph', text: "En application de l'article L. 233-13 du Code de commerce, nous vous indiquons l'identité des personnes détenant plus des fractions du capital social ou des droits de vote que fixe cet article :" },
        { kind: 'list', items: holders.map((h) => h.mention) },
      )
    }
  }
  // C. com. L441-14 and D441-6, I: the invoices received and issued unpaid at the closing, from the invoices Kledg holds
  const delays = pack.managementReport.paymentDelays
  if (delays) {
    blocks.push({ kind: 'heading', text: 'Délais de paiement des fournisseurs et des clients' })
    blocks.push({
      kind: 'paragraph',
      text: `En application des articles L. 441-14 et D. 441-6 du Code de commerce, nous vous indiquons ci-après les factures reçues et émises non réglées à la date de clôture de l'exercice dont le terme est échu, ventilées par tranche de retard. Les délais de paiement de référence sont ${delays.delaysReference === 'contractual' ? 'les délais contractuels' : "les délais légaux de l'article L. 441-10 du Code de commerce"}.`,
    })
    blocks.push({ kind: 'paragraph', text: "Factures reçues non réglées à la date de clôture de l'exercice dont le terme est échu (tableau prévu au I de l'article D. 441-6)\u00a0:" }, paymentDelaysBlock(delays.received))
    blocks.push({ kind: 'paragraph', text: "Factures émises non réglées à la date de clôture de l'exercice dont le terme est échu (tableau prévu au I de l'article D. 441-6)\u00a0:" }, paymentDelaysBlock(delays.issued))
    const excluded = [delays.received, delays.issued].filter((t) => t.excluded.count > 0)
    blocks.push({
      kind: 'paragraph',
      text:
        excluded.length === 0
          ? 'Aucune facture n’est exclue des tableaux.'
          : `Factures exclues des tableaux, dont la date de paiement n'est pas connue\u00a0: ${excluded.map((t) => `${t.direction === 'received' ? 'reçues' : 'émises'}, ${t.excluded.count} pour ${eur(t.excluded.amountCents)}`).join('\u00a0; ')}.`,
    })
    if (delays.auditorAttestation) blocks.push({ kind: 'note', text: 'Ces informations font l’objet d’une attestation du commissaire aux comptes (C. com. art. L. 441-14).' })
  }
  blocks.push({ kind: 'heading', text: 'Évolution prévisible et perspectives' }, { kind: 'paragraph', text: report.outlook ?? '' })
  blocks.push({ kind: 'heading', text: "Proposition d'affectation du résultat" })
  blocks.push(...allocationParagraphs(pack.plan, input, null))
  const nd = details.nonDeductibleExpensesCents
  const sumptuary = nd != null ? sumptuaryOf(context.fiscalYear.endDate, pack.subjectToCorporateTax, nd) : null
  if (nd != null && sumptuary?.applicable && sumptuary.approbationParLAssemblee) {
    blocks.push({ kind: 'heading', text: 'Dépenses non déductibles fiscalement' })
    blocks.push({ kind: 'paragraph', text: `Les dépenses et charges visées à l'article 39, 4 du Code général des impôts s'élèvent à ${eur(nd)} (CGI art. 223 quater).` })
  }
  blocks.push({ kind: 'paragraph', text: 'Nous vous invitons à approuver les comptes et à adopter les résolutions qui vous sont soumises.' })
  const signDate = details.meeting.convocationDate ?? details.meeting.date
  blocks.push({ kind: 'signatures', place: details.signatureCity, date: signDate ? longDate(signDate) : null, signers: officers })
  return {
    header: companyHeader(input),
    title: regime.form === 'SCI' ? 'Rapport écrit de la gérance' : `Rapport de gestion ${by}`,
    subtitle: `Exercice clos le ${longDate(context.fiscalYear.endDate)}`,
    blocks,
    footer: `${context.company.name}, rapport de gestion de ${endLabel(context)}`,
    fileName: `Rapport_de_gestion_${fileSafe(context.company.name)}_${context.fiscalYear.year}`,
  }
}

/**
 * The confidentiality or simplified publication declaration (C. com. L232-25,
 * R123-111-1): its object and what the legal representative attests follow
 * the model of the arrêté (Ccom_a123_61_1.modeleDeDeclaration of @kledg/law,
 * A123-61-1 and annexes 1-5, 1-5-1, 1-5-2) on the day it is signed.
 */
function confidentialityDocument(input: Input): GeneratedDocument {
  const { context, details, pack } = input
  const regime = regimeOf(pack)
  const officer = officerList(details, regime)[0]
  const option = details.confidentiality
  const signDate = details.filedOn ?? context.today
  if (!textInForce(Ccom_a123_61_1, signDate)) throw new Error(`No model of the confidentiality declaration (C. com. A123-61-1) held on ${signDate}`)
  const categorie = option === 'full' ? Ccom_a123_61_1.CategorieDEntreprise.MicroEntreprise(UNIT) : option === 'income_statement' ? Ccom_a123_61_1.CategorieDEntreprise.PetiteEntreprise(UNIT) : Ccom_a123_61_1.CategorieDEntreprise.MoyenneEntreprise(UNIT)
  const declaration = Ccom_a123_61_1.modeleDeDeclaration({ dateAppreciationIn: date(signDate), categorieIn: categorie })
  if (declaration.modele.tag === 'AucunModele') throw new Error(`No model of the confidentiality declaration (C. com. A123-61-1) held on ${signDate}`)
  const model = {
    accountsNotPublic: declaration.comptesAnnuelsNonPublies,
    incomeStatementNotPublic: declaration.compteDeResultatNonPublie,
    attestsOutsideL123_16_2: declaration.attesteHorsArticleL123_16_2,
    attestsOutsideGroup: declaration.attesteHorsGroupeL233_16,
    attestsNotHoldingActivity: declaration.attesteActiviteAutreQueGestionDeTitres,
    simplifiedBalanceSheetAndNotes: declaration.bilanEtAnnexeSimplifies,
  }
  const definition =
    option === 'full'
      ? "de micro-entreprise au sens de l'article L. 123-16-1 du Code de commerce"
      : option === 'income_statement'
        ? "de petite entreprise au sens de l'article L. 123-16 du Code de commerce"
        : "de moyenne entreprise au sens de l'article L. 123-16 du Code de commerce"
  const exclusions: string[] = []
  if (model.attestsOutsideL123_16_2) exclusions.push("qu'elle n'est pas une entité mentionnée à l'article L. 123-16-2 du Code de commerce")
  if (model.attestsNotHoldingActivity) exclusions.push("que son activité ne consiste pas à gérer des titres de participations ou des valeurs mobilières")
  if (model.attestsOutsideGroup) exclusions.push("qu'elle n'appartient pas à un groupe au sens de l'article L. 233-16 du Code de commerce")
  const request = model.accountsNotPublic
    ? 'que les comptes annuels déposés ne soient pas rendus publics'
    : model.incomeStatementNotPublic
      ? 'que le compte de résultat déposé ne soit pas rendu public'
      : 'que le bilan et l’annexe déposés soient rendus publics sous une forme simplifiée'
  const blocks: Block[] = [
    {
      kind: 'paragraph',
      text: `Je soussigné(e) ${officer.name}, ${officer.role} de la société ${context.company.name}, déclare que la société répond, pour ${endLabel(context)}, à la définition ${definition}, ${exclusions.join(' et ')}.`,
    },
    { kind: 'paragraph', text: `En conséquence, conformément à l'article L. 232-25 du Code de commerce, je demande ${request}.` },
    {
      kind: 'note',
      text: `Les comptes restent communiqués aux autorités judiciaires, aux autorités administratives et à la Banque de France. Le guichet unique propose le modèle de déclaration fixé par arrêté (C. com. art. R. 123-111-1, art. A123-61-1 et ses annexes)\u00a0: ce document en reprend les éléments.`,
    },
    { kind: 'signatures', place: details.signatureCity, date: longDate(signDate), signers: [officer] },
  ]
  return {
    header: companyHeader(input),
    title: model.simplifiedBalanceSheetAndNotes ? 'Déclaration de publication simplifiée des comptes annuels' : 'Déclaration de confidentialité des comptes annuels',
    subtitle: `Exercice clos le ${longDate(context.fiscalYear.endDate)}`,
    blocks,
    footer: `${context.company.name}, déclaration de confidentialité`,
    fileName: `Declaration_confidentialite_${fileSafe(context.company.name)}_${context.fiscalYear.year}`,
  }
}

function filingChecklistDocument(input: Input): GeneratedDocument {
  const { context, pack } = input
  const blocks: Block[] = []
  if (pack.deadlines.filing) {
    blocks.push({
      kind: 'paragraph',
      text: `Date limite de dépôt : ${longDate(pack.deadlines.filing)}${pack.deadlines.filingBasis === 'deadline' ? ", comptée depuis la date limite d'approbation tant que la date d'approbation n'est pas enregistrée" : ''}.`,
    })
  }
  blocks.push({ kind: 'heading', text: 'Pièces à déposer' }, { kind: 'checklist', items: pack.publication.items.map((i) => `${i.text} (${i.sources.map((s) => s.label).join(', ')})`) })
  blocks.push({ kind: 'heading', text: 'À savoir' }, { kind: 'list', items: pack.publication.notes })
  return {
    header: companyHeader(input),
    title: 'Dépôt des comptes annuels au greffe',
    subtitle: `Exercice clos le ${longDate(context.fiscalYear.endDate)}`,
    blocks,
    footer: `${context.company.name}, dépôt des comptes`,
    fileName: `Depot_des_comptes_${fileSafe(context.company.name)}_${context.fiscalYear.year}`,
  }
}

/**
 * The legal notice of the decision taken when the equity fell below half the
 * capital (C. com. L225-248 by L227-1 for an SAS, L223-42 for a SARL): the
 * decision is published in a support of legal notices, filed at the greffe
 * and inscribed at the RCS (Ccom_r223_36.publicite, Ccom_r225_166.publicite of @kledg/law, R225-166,
 * R223-36). Only the continuation is written: a dissolution is not the
 * simple case.
 */
function equityNoticeDocument(input: Input): GeneratedDocument {
  const { context, details, pack } = input
  const regime = regimeOf(pack)
  const c = context.company
  const article = regime.form === 'SARL' || regime.form === 'EURL' ? 'L. 223-42' : 'L. 225-248'
  const who = pack.decisionMode === 'sole' ? "l'associé unique" : pack.decisionMode === 'written' ? 'des associés' : "l'assemblée générale"
  const text =
    `${c.name}, ${regime.formLabel.toLowerCase()} au capital de ${eur(c.shareCapitalCents ?? 0)}, siège social : ${c.address ?? ''}, ` +
    `${c.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')} RCS ${details.rcsCity ?? ''}. ` +
    `Aux termes d'une décision ${pack.decisionMode === 'sole' ? 'de ' : ''}${who} du ${longDate(details.approvedOn as string)}, statuant en application de l'article ${article} du Code de commerce, ` +
    `il a été décidé de ne pas prononcer la dissolution anticipée de la société, bien que ses capitaux propres soient devenus inférieurs à la moitié du capital social au vu des comptes de ${endLabel(context)}. ` +
    `Mention en sera faite au registre du commerce et des sociétés de ${details.rcsCity ?? ''}.`
  return {
    header: companyHeader(input),
    title: 'Avis de continuation malgré la perte de la moitié du capital',
    subtitle: 'Texte de l’annonce légale',
    blocks: [
      { kind: 'paragraph', text },
      { kind: 'heading', text: 'Formalités' },
      {
        kind: 'checklist',
        items: [
          'Publier l’avis dans un support habilité à recevoir les annonces légales du département du siège.',
          'Déposer la décision au greffe et demander l’inscription modificative au registre du commerce et des sociétés, avec l’attestation de parution, sur le guichet unique.',
        ],
      },
      {
        kind: 'note',
        text: `Sans dissolution, les capitaux propres doivent être reconstitués à hauteur de la moitié au moins du capital social, ou le capital réduit, au plus tard le ${pack.equityAlert ? longDate(pack.equityAlert.restoreBy) : '[date]'}. Kledg prépare ce texte : la publication et le dépôt restent à faire par la société.`,
      },
    ],
    footer: `${c.name}, avis de continuation`,
    fileName: `Avis_continuation_${fileSafe(c.name)}_${context.fiscalYear.year}`,
  }
}

/**
 * The filing pack (C. com. L232-22, L232-23, L232-25): the checklist and the
 * deadline, then the decision approving the accounts and allocating the
 * result, then the declaration of confidentiality when one is chosen, in one
 * file. The accounts themselves (and the annexe) are their own PDF.
 */
function filingPackDocument(input: Input): GeneratedDocument {
  const { context, details } = input
  const checklist = filingChecklistDocument(input)
  const decision = decisionDocument(input)
  const confidentiality = details.confidentiality !== 'none' ? confidentialityDocument(input) : null
  const blocks: Block[] = [
    ...checklist.blocks,
    { kind: 'heading', text: decision.title },
    ...decision.blocks,
    ...(confidentiality ? [{ kind: 'heading' as const, text: confidentiality.title }, ...confidentiality.blocks] : []),
  ]
  return {
    header: companyHeader(input),
    title: 'Dossier de dépôt des comptes annuels',
    subtitle: `Exercice clos le ${longDate(context.fiscalYear.endDate)}`,
    blocks,
    footer: `${context.company.name}, dossier de dépôt des comptes`,
    fileName: `Dossier_depot_comptes_${fileSafe(context.company.name)}_${context.fiscalYear.year}`,
  }
}

/** The document `id` of the pack. Call only when the pack lists nothing missing for it. */
export function buildDocument(id: DocumentId, input: Input): GeneratedDocument {
  switch (id) {
    case 'decision':
      return decisionDocument(input)
    case 'convocation':
      return convocationDocument(input)
    case 'attendance':
      return attendanceDocument(input)
    case 'management-report':
      return managementReportDocument(input)
    case 'confidentiality':
      return confidentialityDocument(input)
    case 'filing-checklist':
      return filingChecklistDocument(input)
    case 'equity-notice':
      return equityNoticeDocument(input)
    case 'filing-pack':
      return filingPackDocument(input)
    case 'annexe':
      // Built from the books by lib/annexe (export-approval-document.service.tsx routes it there)
      throw new Error('The annexe is built by lib/annexe')
  }
}

/** CGI art. 223 quater on the closing day: whether the meeting approves the expenses of art. 39, 4 (`applicable` false before the text). */
function sumptuaryOf(closing: string, liableToCorporateTax: boolean, expensesCents: number) {
  return sumptuaryApproval({ dateAppreciationIn: date(closing), passibleIsHors206_5In: liableToCorporateTax, depensesArticle39_4In: money(expensesCents) })
}
