/**
 * The text of a decision Kledg writes into the register of decisions
 * (lib/registers): its title and blocks (lib/approval/documents/model.ts),
 * frozen when inscribed. For a SASU the associé unique decides alone and
 * the decision is "répertoriée dans un registre" (C. com. L227-9, al. 3);
 * an agreement with the dirigeant or the associé unique is only mentioned
 * there (L227-10, al. 4). For a SAS with several associés, the collective
 * decision of the statuts. Pure.
 */

import { eur, type Block } from '@/lib/approval/documents/model'
import { formatIsoDateFr } from '@/lib/utils/date'
import { DECISION_LABELS, type WrittenDecision } from './schemas'

export interface DecisionContext {
  /** The company has one associé (soleAssociate of @kledg/law). */
  soleAssociate: boolean
  /** Names of the associés on the day (the associé unique first). */
  associates: string[]
  /** Capital before the decision, cents; null when unknown. */
  capitalCents: number | null
  /** Shares before the decision. */
  shares: number | null
}

const REASONS = { revocation: 'révocation', resignation: 'démission', 'end-of-term': 'arrivée du terme du mandat', death: 'décès' } as const
const RELATIONS = { president: 'son président', 'sole-associate': 'son associé unique', 'controlling-company': 'la société qui la contrôle au sens de l’article L. 233-3 du code de commerce', 'other-officer': 'l’un de ses dirigeants' } as const
const MEANS = { cash: 'par apport en numéraire', 'in-kind': 'par apport en nature', reserves: 'par incorporation de réserves', debt: 'par compensation avec des créances' } as const

function bodyOf(d: WrittenDecision, ctx: DecisionContext): Block[] {
  switch (d.kind) {
    case 'capital-increase': {
      const raise = d.newShares * d.nominalCents
      const after = ctx.capitalCents !== null ? ctx.capitalCents + raise : null
      return [
        { kind: 'paragraph', text: `Le capital social est augmenté de ${eur(raise)} ${MEANS[d.means]}, par l’émission de ${d.newShares} action(s) nouvelle(s) de ${eur(d.nominalCents)} de valeur nominale chacune${d.premiumCents > 0 ? `, assortie(s) d’une prime d’émission de ${eur(d.premiumCents)} par action` : ''}.` },
        { kind: 'paragraph', text: after !== null ? `Le capital social est porté de ${eur(ctx.capitalCents as number)} à ${eur(after)}${ctx.shares !== null ? `, divisé en ${ctx.shares + d.newShares} actions` : ''}. Les statuts sont modifiés en conséquence.` : 'Les statuts sont modifiés en conséquence.' },
      ]
    }
    case 'capital-reduction': {
      const cut = d.cancelledShares * d.nominalCents
      const after = ctx.capitalCents !== null ? ctx.capitalCents - cut : null
      return [
        { kind: 'paragraph', text: `Le capital social est réduit de ${eur(cut)} ${d.reason === 'losses' ? 'pour cause de pertes' : 'par remboursement aux associés'}, par l’annulation de ${d.cancelledShares} action(s) de ${eur(d.nominalCents)} de valeur nominale chacune.` },
        { kind: 'paragraph', text: after !== null ? `Le capital social est ramené de ${eur(ctx.capitalCents as number)} à ${eur(after)}${ctx.shares !== null ? `, divisé en ${ctx.shares - d.cancelledShares} actions` : ''}. Les statuts sont modifiés en conséquence.` : 'Les statuts sont modifiés en conséquence.' },
      ]
    }
    case 'president-appointment':
      return [
        { kind: 'paragraph', text: `${d.name}${d.legalPerson ? ' (personne morale)' : ''} est nommé(e) président de la société à compter du ${formatIsoDateFr(d.startsOn)}${d.term ? `, pour une durée de ${d.term}` : ', pour une durée indéterminée'}.` },
        ...(d.remuneration ? [{ kind: 'paragraph' as const, text: `Rémunération : ${d.remuneration}` }] : []),
        { kind: 'paragraph', text: `${d.name} a déclaré accepter ces fonctions et n’être frappé(e) d’aucune mesure ou incapacité susceptible de lui en interdire l’exercice.` },
      ]
    case 'president-revocation':
      return [{ kind: 'paragraph', text: `Il est pris acte de la fin des fonctions de président de ${d.name} le ${formatIsoDateFr(d.endsOn)}, par ${REASONS[d.reason]}.` }]
    case 'regulated-agreement':
      return [
        {
          kind: 'paragraph',
          text: `Mention est faite au registre de la convention intervenue${d.agreementDate ? ` le ${formatIsoDateFr(d.agreementDate)}` : ''}, directement ou par personne interposée, entre la société et ${RELATIONS[d.relation]}, ${d.counterparty} : ${d.description}${d.amountCents !== null ? ` (montant : ${eur(d.amountCents)})` : ''}.`,
        },
      ]
    case 'seat-transfer':
      return [{ kind: 'paragraph', text: `Le siège social est transféré au ${d.newAddress}, à compter du ${formatIsoDateFr(d.effectiveOn)}. Les statuts sont modifiés en conséquence.` }]
    case 'share-transfer-approval':
      return [{ kind: 'paragraph', text: `La cession de ${d.shares} action(s) de la société par ${d.transferor} à ${d.transferee} est agréée.` }]
    case 'other':
      return d.text.split(/\n{2,}/).map((text) => ({ kind: 'paragraph' as const, text: text.trim() }))
  }
}

/** Title and blocks of a decision written from the user's entry. */
export function writtenDecision(d: WrittenDecision, ctx: DecisionContext): { title: string; blocks: Block[] } {
  const title = d.kind === 'other' ? d.title : DECISION_LABELS[d.kind]
  const decider = ctx.soleAssociate ? `l’associé unique${ctx.associates[0] ? `, ${ctx.associates[0]},` : ''} décide` : 'les associés décident collectivement, dans les formes et conditions prévues par les statuts'
  const extra = d.kind !== 'other' && d.text ? d.text.split(/\n{2,}/).map((text) => ({ kind: 'paragraph' as const, text: text.trim() })) : []
  const signers = ctx.soleAssociate ? [{ name: ctx.associates[0] ?? '', role: 'Associé unique' }] : ctx.associates.map((name) => ({ name, role: 'Associé' }))
  return {
    title,
    blocks: [
      { kind: 'paragraph', text: `Le ${formatIsoDateFr(d.decidedOn)}, ${decider} :` },
      ...bodyOf(d, ctx),
      ...extra,
      { kind: 'signatures', place: null, date: formatIsoDateFr(d.decidedOn), signers },
    ],
  }
}
