/**
 * The text of a decision Kledg writes into the register of decisions
 * (lib/registers): its title and blocks (lib/approval/documents/model.ts),
 * frozen when inscribed. For a SASU the associé unique decides alone and
 * the decision is "répertoriée dans un registre" (C. com. L227-9, al. 3);
 * an agreement with the dirigeant or the associé unique is only mentioned
 * there (L227-10, al. 4). For a SAS with several associés, the collective
 * decision of the statuts. Pure.
 */

import * as Ccom_l227_1 from '@kledg/law/Ccom_l227_1'
import { date, textInForce, UNIT } from '@kledg/law/valeurs'
import { eur, type Block } from '@/lib/approval/documents/model'
import { addIsoDays, formatIsoDateFr } from '@/lib/utils/date'
import { DECISION_LABELS, type WrittenDecision } from './schemas'

export interface DecisionContext {
  /** The company has one associé (Ccom_l223_1.associeUnique, Ccom_l227_1.associeUnique of @kledg/law). */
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

/**
 * The président transfers the seat by the powers the statuts give: the
 * transfer by the board ratified by the next ordinary meeting (C. com.
 * L225-36) does not reach an SAS (L227-1, al. 3, Ccom_l227_1.regleDesSocietesAnonymes of
 * @kledg/law), so a ratification comes from the statuts alone.
 */
function presidentSeatTransferMention(decidedOn: string): string {
  if (!textInForce(Ccom_l227_1, decidedOn)) throw new Error(`Transfert du siège par le président (C. com., art. L227-1): aucune règle de @kledg/law au ${decidedOn}`)
  // The law asks for a ratification only through L225-36, when it reaches the company
  const ratificationRequiredByLaw = Ccom_l227_1.regleDesSocietesAnonymes({ dateAppreciationIn: date(decidedOn), dispositionIn: Ccom_l227_1.RegleSocieteAnonyme.ArticleL225_36(UNIT) }).applicable
  return ratificationRequiredByLaw
    ? 'Cette décision, prise en vertu des statuts, sera soumise à la ratification de la prochaine décision des associés.'
    : 'Cette décision est prise en vertu des pouvoirs que les statuts confèrent au président ; elle est soumise à la ratification des associés lorsque les statuts le prévoient.'
}

function bodyOf(d: WrittenDecision, ctx: DecisionContext): Block[] {
  switch (d.kind) {
    case 'capital-increase': {
      const raise = d.newShares * d.nominalCents
      const after = ctx.capitalCents !== null ? ctx.capitalCents + raise : null
      return [
        { kind: 'paragraph', text: `Le capital social est augmenté de ${eur(raise)} ${MEANS[d.means]}, par l’émission de ${d.newShares} action(s) nouvelle(s) de ${eur(d.nominalCents)} de valeur nominale chacune${d.premiumCents > 0 ? `, assortie(s) d’une prime d’émission de ${eur(d.premiumCents)} par action` : ''}.` },
        ...(d.means === 'cash' && d.paidPerShareCents !== null && d.paidPerShareCents < d.nominalCents
          ? [
              {
                kind: 'paragraph' as const,
                text: `Les actions nouvelles sont libérées, lors de la souscription, de ${eur(d.paidPerShareCents)} par action${d.premiumCents > 0 ? ' et de la totalité de la prime d’émission' : ''} ; le solde, soit ${eur((d.nominalCents - d.paidPerShareCents) * d.newShares)}, sera libéré en une ou plusieurs fois sur appel du président, dans le délai de cinq ans à compter du jour où l’augmentation du capital sera devenue définitive.`,
              },
            ]
          : d.means === 'cash'
            ? [{ kind: 'paragraph' as const, text: 'Les actions nouvelles sont intégralement libérées lors de la souscription.' }]
            : []),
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
    case 'capital-call':
      return [
        {
          kind: 'paragraph',
          text: `Il est procédé à l’appel de ${eur(d.amountCents)} sur le capital souscrit et non libéré${ctx.capitalCents !== null ? ` (capital social de ${eur(ctx.capitalCents)})` : ''}. Les associés concernés sont invités à verser les sommes appelées, au prorata des actions qu’ils détiennent, au plus tard le ${formatIsoDateFr(d.payBy)}.`,
        },
      ]
    case 'president-appointment':
      return [
        ...(d.replaces ? [{ kind: 'paragraph' as const, text: `Les fonctions de président de ${d.replaces} prennent fin le ${formatIsoDateFr(addIsoDays(d.startsOn, -1))}.` }] : []),
        { kind: 'paragraph', text: `${d.name}${d.legalPerson ? ' (personne morale)' : ''} est nommé(e) président de la société à compter du ${formatIsoDateFr(d.startsOn)}${d.replaces ? `, en remplacement de ${d.replaces}` : ''}${d.term ? `, pour une durée de ${d.term}` : ', pour une durée indéterminée'}.` },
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
      return [
        { kind: 'paragraph', text: `Le siège social est transféré${d.previousAddress ? ` du ${d.previousAddress}` : ''} au ${d.newAddress}, à compter du ${formatIsoDateFr(d.effectiveOn)}. Les statuts sont modifiés en conséquence.` },
        ...(d.decider === 'president' ? [{ kind: 'paragraph' as const, text: presidentSeatTransferMention(d.decidedOn) }] : []),
      ]
    case 'name-change':
      return [{ kind: 'paragraph', text: `La dénomination sociale « ${d.previousName} » est remplacée par « ${d.newName} » à compter du ${formatIsoDateFr(d.effectiveOn)}. Les statuts sont modifiés en conséquence.` }]
    case 'purpose-change':
      return [
        { kind: 'paragraph', text: `L’objet social est modifié à compter du ${formatIsoDateFr(d.effectiveOn)}. La société a désormais pour objet :` },
        ...d.newPurpose.split(/\n{2,}/).map((text) => ({ kind: 'paragraph' as const, text: text.trim() })),
        { kind: 'paragraph', text: 'Les statuts sont modifiés en conséquence.' },
      ]
    case 'statutes-amendment':
      return [
        { kind: 'paragraph', text: `Les statuts sont modifiés à compter du ${formatIsoDateFr(d.effectiveOn)} (${d.articles}) :` },
        ...d.description.split(/\n{2,}/).map((text) => ({ kind: 'paragraph' as const, text: text.trim() })),
      ]
    case 'share-transfer-approval':
      return [{ kind: 'paragraph', text: `La cession de ${d.shares} action(s) de la société par ${d.transferor} à ${d.transferee} est agréée.` }]
    case 'other':
      return d.text.split(/\n{2,}/).map((text) => ({ kind: 'paragraph' as const, text: text.trim() }))
  }
}

/** Title and blocks of a decision written from the user's entry. */
export function writtenDecision(d: WrittenDecision, ctx: DecisionContext): { title: string; blocks: Block[] } {
  const title = d.kind === 'other' ? d.title : DECISION_LABELS[d.kind]
  // The calls of capital, and a transfer of the seat when the statuts allow it, are decided by the président (L227-1, al. 3)
  const president = d.kind === 'capital-call' ? d.presidentName : d.kind === 'seat-transfer' && d.decider === 'president' ? (d.presidentName ?? '') : null
  const decider =
    president !== null
      ? `le président${president ? `, ${president},` : ''} décide`
      : ctx.soleAssociate
        ? `l’associé unique${ctx.associates[0] ? `, ${ctx.associates[0]},` : ''} décide`
        : 'les associés décident collectivement, dans les formes et conditions prévues par les statuts'
  const extra = d.kind !== 'other' && d.text ? d.text.split(/\n{2,}/).map((text) => ({ kind: 'paragraph' as const, text: text.trim() })) : []
  const signers = president !== null ? [{ name: president, role: 'Président' }] : ctx.soleAssociate ? [{ name: ctx.associates[0] ?? '', role: 'Associé unique' }] : ctx.associates.map((name) => ({ name, role: 'Associé' }))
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
