/**
 * Drafts of the letters a président sends about a late obligation: a
 * request for a payment plan (demande de délai de paiement) and a request
 * for the gracious remission of penalties (demande de remise gracieuse,
 * LPF art. L247; for contributions, CSS art. R243-20), worded from what
 * @kledg/law says the request can obtain (penaltyRemission,
 * socialSurchargeRemission, through assess.ts). Kledg never sends
 * them: the page offers them as text files the user completes, signs and
 * sends. What Kledg does not know is left as "[à compléter]".
 *
 * Pure and client-safe.
 */

import { formatCentsFr } from '@/lib/utils/money'
import { formatIsoDateFr } from '@/lib/utils/date'
import type { RegimeOf } from './regimes'

export interface CompanyLetterhead {
  name: string
  siren: string | null
  address: string | null
}

export interface Letter {
  kind: 'payment-plan' | 'remission'
  title: string
  fileName: string
  body: string
}

/** What a letter needs of the late obligation. */
export interface LetterSubject {
  deadlineId: string
  label: string
  form: string
  dueDate: string
  amountCents: number | null
  regime: RegimeOf['regime']
  actions: ReadonlyArray<{ letter: Letter['kind'] | null }>
  risk: { lines: ReadonlyArray<{ label: string; amountCents: number | null; ceiling?: boolean; noAmount?: boolean }> }
  /** What the law says the request can obtain; null when it gives no rule for the day. */
  remission: {
    social: boolean
    graciousRemissionPossible: boolean
    transactionPossible: boolean
    complementaryRemissionPossible: boolean
    fullRemission: boolean
  } | null
}

const TODO = '[à compléter]'

const ADDRESSEE: Record<NonNullable<RegimeOf['addressee']>, string> = {
  sie: 'Service des impôts des entreprises de [à compléter]\nÀ l’attention du comptable public',
  urssaf: 'URSSAF de [à compléter]',
  greffe: 'Greffe du tribunal de commerce de [à compléter]',
}

const slug = (id: string) => id.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()

function header(company: CompanyLetterhead, addressee: string, today: string): string {
  return [
    company.name,
    company.siren ? `SIREN ${company.siren}` : `SIREN ${TODO}`,
    company.address ?? TODO,
    '',
    addressee,
    '',
    `Le ${formatIsoDateFr(today)}`,
    '',
  ].join('\n')
}

const signature = (company: CompanyLetterhead) =>
  ['', 'Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.', '', `${TODO} (nom du président)`, `Président de ${company.name}`].join('\n')

const amount = (cents: number | null) => (cents === null ? TODO : formatCentsFr(cents))

function paymentPlan(item: LetterSubject, company: CompanyLetterhead, addressee: string, today: string): Letter {
  const social = item.regime === 'social'
  const body = [
    header(company, addressee, today),
    `Objet : demande de délai de paiement, ${item.label}`,
    `Référence : ${item.form || TODO}, échéance du ${formatIsoDateFr(item.dueDate)}, avis ou référence ${TODO}`,
    '',
    'Madame, Monsieur,',
    '',
    `La société ${company.name} n’a pas pu régler à l’échéance du ${formatIsoDateFr(item.dueDate)} la somme de ${amount(item.amountCents)} due au titre de : ${item.label}.`,
    '',
    `Ce retard s’explique par ${TODO} (difficulté de trésorerie passagère, retard de paiement d’un client, événement exceptionnel...).`,
    '',
    `Afin de régulariser cette situation, je vous propose de régler cette somme selon l’échéancier suivant : ${TODO} (par exemple, trois mensualités de ${TODO} le ${TODO} de chaque mois), à compter du ${TODO}.`,
    '',
    social
      ? 'La société s’engage à respecter cet échéancier et à payer à leur échéance les cotisations courantes.'
      : 'La société s’engage à respecter cet échéancier ainsi que ses obligations déclaratives et de paiement courantes.',
    'Je joins à ce courrier les éléments justifiant la situation de trésorerie de la société (relevés bancaires, prévision de trésorerie).',
    signature(company),
  ].join('\n')
  return { kind: 'payment-plan', title: 'Demande de délai de paiement', fileName: `demande-delai-paiement-${slug(item.deadlineId)}.txt`, body }
}

/** The request, as the law says it can be granted. */
function requestOf(item: LetterSubject): string[] {
  const basis = item.remission
  if (item.regime === 'social') {
    const lines = ['Je sollicite donc la remise des majorations de retard, conformément à l’article R243-20 du code de la sécurité sociale.']
    if (basis?.complementaryRemissionPossible) lines.push('Les cotisations ayant été payées dans le délai prévu par cet article, je sollicite également la remise de la majoration complémentaire.')
    if (basis && !basis.graciousRemissionPossible) lines.push(`Les cotisations ont été payées le ${TODO} (ou un échéancier a été signé le ${TODO}) : la demande est recevable à compter de ce jour.`)
    return lines
  }
  if (basis?.transactionPossible && basis.graciousRemissionPossible) {
    return [
      'Si ces pénalités sont définitives, je sollicite leur remise gracieuse, conformément à l’article L247 du livre des procédures fiscales ; dans le cas contraire, je sollicite une transaction en vue de leur atténuation, prévue par le même article.',
    ]
  }
  if (basis?.transactionPossible) return ['Je sollicite donc une transaction en vue de l’atténuation de ces pénalités, conformément à l’article L247 du livre des procédures fiscales.']
  return ['Je sollicite donc la remise gracieuse de ces pénalités, conformément à l’article L247 du livre des procédures fiscales.']
}

function remission(item: LetterSubject, company: CompanyLetterhead, addressee: string, today: string): Letter {
  const social = item.regime === 'social'
  const penalties = item.risk.lines.filter((l) => !l.ceiling && !l.noAmount && l.label)
  const listed = penalties.length
    ? penalties.map((l) => `- ${l.label} : ${amount(l.amountCents)}`).join('\n')
    : `- ${TODO} (majorations ou amendes figurant sur l’avis)`
  const body = [
    header(company, addressee, today),
    `Objet : demande de remise gracieuse des pénalités, ${item.label}`,
    `Référence : ${item.form || TODO}, échéance du ${formatIsoDateFr(item.dueDate)}, avis ou référence ${TODO}`,
    '',
    'Madame, Monsieur,',
    '',
    `La société ${company.name} a ${TODO} (déposé la déclaration le ..., payé les droits le ...) au titre de : ${item.label}, dont l’échéance était le ${formatIsoDateFr(item.dueDate)}.`,
    '',
    'Les pénalités suivantes ont été appliquées :',
    listed,
    '',
    `Ce retard est dû à ${TODO} (circonstances : maladie, événement exceptionnel, erreur de bonne foi...). La société a toujours respecté ses obligations ${social ? 'sociales' : 'fiscales'} jusqu’ici et a régularisé sa situation dès qu’elle a constaté le retard.`,
    '',
    ...requestOf(item),
    signature(company),
  ].join('\n')
  return { kind: 'remission', title: 'Demande de remise gracieuse des pénalités', fileName: `demande-remise-gracieuse-${slug(item.deadlineId)}.txt`, body }
}

/** The drafts offered for a late obligation: one per action that names a letter. */
export function lettersFor(item: LetterSubject, regime: RegimeOf, company: CompanyLetterhead, today: string): Letter[] {
  const addressee = ADDRESSEE[regime.addressee ?? 'sie']
  const kinds = new Set(item.actions.map((a) => a.letter).filter((k): k is Letter['kind'] => k !== null))
  const letters: Letter[] = []
  if (kinds.has('payment-plan')) letters.push(paymentPlan(item, company, addressee, today))
  if (kinds.has('remission')) letters.push(remission(item, company, addressee, today))
  return letters
}
