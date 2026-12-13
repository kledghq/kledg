/**
 * The registers as documents (lib/approval/documents/model.ts), rendered as
 * PDF with a page number "n / N" on every page: the register of the
 * movements of registered shares in the order of inscription (C. com.
 * R228-8), the account of each holder (CMF R211-3), the ordre de mouvement
 * of a transfer, the information document for the declaration of the
 * beneficial owners (CMF R561-56: Kledg never files it), the register of
 * decisions (C. com. L227-9) with every entry numbered. Pure.
 */

import { eur, type Block, type GeneratedDocument } from '@/lib/approval/documents/model'
import { formatIsoDateFr } from '@/lib/utils/date'
import { CONTROL_LABELS } from './beneficial-owners'
import type { RegistersView, MovementView, OwnerPeriodView } from './load-registers.service'
import { ORDER_KINDS } from './share-ledger'

const legalForm = (t: string | null) => t ?? 'Société'
const fileSafe = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')
const pct = (bp: number) => `${(bp / 100).toFixed(2).replace('.', ',')} %`

function headerOf(view: RegistersView): string[] {
  const c = view.company
  return [
    c.name,
    `${legalForm(c.legalType)}${c.shareCapitalCents !== null ? ` au capital de ${eur(c.shareCapitalCents)}` : ''}`,
    ...(c.address ? [`Siège social : ${c.address}`] : []),
    ...(c.siren ? [`SIREN ${c.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')}`] : []),
  ]
}

const sharesText = (m: MovementView) => `${m.shares}${m.firstShareNumber !== null ? ` (n° ${m.firstShareNumber} à ${m.lastShareNumber})` : ''}`

function movementRow(m: MovementView): string[] {
  const detail = [m.shareCategory !== 'ordinaires' ? `actions ${m.shareCategory}` : null, m.pledgee ? `créancier : ${m.pledgee}` : null, m.amountCents !== null ? `prix ou apport : ${eur(m.amountCents)}` : null, m.orderDate ? `ordre du ${formatIsoDateFr(m.orderDate)}` : null, m.note]
    .filter(Boolean)
    .join(' ; ')
  return [String(m.number), formatIsoDateFr(m.date), m.label, m.fromName ?? '', m.toName ?? '', sharesText(m), detail]
}

export function movementsRegister(view: RegistersView): GeneratedDocument {
  const blocks: Block[] = [
    { kind: 'paragraph', text: 'Registre des mouvements de titres nominatifs tenu par la société émettrice, dans l’ordre chronologique des inscriptions. Chaque inscription vaut transfert de propriété des actions à la date indiquée.' },
  ]
  if (view.movements.length === 0) blocks.push({ kind: 'note', text: 'Aucun mouvement inscrit.' })
  else blocks.push({ kind: 'table', columns: ['N°', 'Date', 'Nature', 'Titulaire cédant', 'Bénéficiaire', 'Actions', 'Précisions'], rows: view.movements.map(movementRow), numeric: [0, 5] })
  blocks.push({ kind: 'note', text: `Situation au ${formatIsoDateFr(view.today)} : ${view.accounts.reduce((s, a) => s + a.shares, 0)} actions inscrites en compte.` })
  return {
    header: headerOf(view),
    title: 'Registre des mouvements de titres',
    subtitle: `Établi le ${formatIsoDateFr(view.today)}`,
    blocks,
    footer: `${view.company.name}, registre des mouvements de titres`,
    fileName: `Registre_mouvements_titres_${fileSafe(view.company.name)}`,
  }
}

export function holderAccounts(view: RegistersView): GeneratedDocument {
  const blocks: Block[] = []
  for (const a of view.accounts) {
    blocks.push({ kind: 'heading', text: `Compte de ${a.name}` })
    if (a.identity.length > 0) blocks.push({ kind: 'list', items: a.identity })
    blocks.push({
      kind: 'table',
      columns: ['N°', 'Date', 'Opération', 'Contrepartie', 'Mouvement', 'Solde'],
      rows: a.lines.map((l) => [String(l.number), formatIsoDateFr(l.date), l.label, l.counterparty ?? '', l.delta === 0 ? '' : l.delta > 0 ? `+${l.delta}` : String(l.delta), String(l.balance)]),
      numeric: [0, 4, 5],
    })
    blocks.push({ kind: 'paragraph', text: `Solde : ${a.shares} action(s), soit ${pct(a.percentHundredths)} du capital${a.pledged > 0 ? ` ; dont ${a.pledged} nantie(s)` : ''}.` })
  }
  if (blocks.length === 0) blocks.push({ kind: 'note', text: 'Aucun compte : le registre n’est pas ouvert.' })
  return {
    header: headerOf(view),
    title: 'Comptes individuels d’associés',
    subtitle: `Situation au ${formatIsoDateFr(view.today)}`,
    blocks,
    footer: `${view.company.name}, comptes d’associés`,
    fileName: `Comptes_associes_${fileSafe(view.company.name)}`,
  }
}

/** The ordre de mouvement signed by the transferor (CMF R211-4: transfer by inscription in the buyer's account on the order). */
export function transferOrder(view: RegistersView, movementId: string): GeneratedDocument | null {
  const m = view.movements.find((x) => x.id === movementId)
  if (!m || !ORDER_KINDS.has(m.kind)) return null
  const nature = m.kind === 'transfer' ? 'cession' : m.kind === 'gift' ? 'donation' : 'transmission par succession'
  const blocks: Block[] = [
    { kind: 'paragraph', text: `Le soussigné, ${m.fromName ?? ''}, titulaire d’actions de la société ${view.company.name}, donne l’ordre à la société de transférer par débit de son compte et crédit du compte de ${m.toName ?? ''} :` },
    {
      kind: 'table',
      columns: ['Nature', 'Catégorie', 'Nombre d’actions', 'Numéros'],
      rows: [[nature, m.shareCategory, String(m.shares), m.firstShareNumber !== null ? `${m.firstShareNumber} à ${m.lastShareNumber}` : '']],
      numeric: [2],
    },
  ]
  if (m.amountCents !== null) blocks.push({ kind: 'paragraph', text: `${m.kind === 'transfer' ? 'Prix de cession' : 'Valeur déclarée'} : ${eur(m.amountCents)}.` })
  blocks.push({ kind: 'paragraph', text: `Ordre inscrit au registre des mouvements de titres sous le n° ${m.number}, le ${formatIsoDateFr(m.date)}.` })
  if (m.kind === 'transfer') blocks.push({ kind: 'note', text: 'La cession d’actions est soumise à l’enregistrement (déclaration 2759 dans le mois de la cession quand elle n’est pas constatée par un acte).' })
  blocks.push({ kind: 'signatures', place: null, date: formatIsoDateFr(m.orderDate ?? m.date), signers: [{ name: m.fromName ?? '', role: 'Le titulaire cédant' }, { name: m.toName ?? '', role: 'Le bénéficiaire (acceptation)' }] })
  return {
    header: headerOf(view),
    title: 'Ordre de mouvement de titres',
    subtitle: `Mouvement n° ${m.number}`,
    blocks,
    footer: `${view.company.name}, ordre de mouvement n° ${m.number}`,
    fileName: `Ordre_de_mouvement_${m.number}_${fileSafe(view.company.name)}`,
  }
}

function ownersTable(p: OwnerPeriodView): Block {
  return {
    kind: 'table',
    columns: ['Bénéficiaire effectif', 'Nature et étendue du contrôle', 'Depuis le', 'Nationalité'],
    rows: p.owners.map((o) => [o.name, o.criteria.map((c) => c.text).join(' ; '), formatIsoDateFr(o.since), o.nationality ?? 'à compléter']),
  }
}

/** What the declaration states, for the user to file through the guichet unique (R561-56). */
export function beneficialOwnersDocument(view: RegistersView): GeneratedDocument {
  const bo = view.beneficialOwners
  const blocks: Block[] = [
    { kind: 'note', text: 'Document d’information préparé par Kledg. La déclaration (initiale ou modificative) est déposée par la société sur le guichet unique des formalités des entreprises : Kledg ne dépose rien.' },
  ]
  const current = bo.current
  if (!current) blocks.push({ kind: 'paragraph', text: 'Aucun bénéficiaire effectif identifié : ouvrez le registre des mouvements de titres ou inscrivez la nomination du président.' })
  else {
    blocks.push({ kind: 'heading', text: `Bénéficiaires effectifs depuis le ${formatIsoDateFr(current.effectiveOn)}` })
    blocks.push(ownersTable(current))
    if (current.fallback) blocks.push({ kind: 'paragraph', text: `Aucune personne physique ne détient plus de ${pct(bo.thresholdBp)} du capital ou des droits de vote ni ne contrôle la société par d’autres moyens : le représentant légal est déclaré comme bénéficiaire effectif.` })
    if (current.gaps.length > 0) blocks.push({ kind: 'heading', text: 'À compléter avant le dépôt' }, { kind: 'list', items: current.gaps })
    if (current.dueDate) blocks.push({ kind: 'paragraph', text: `Déclaration modificative à déposer au plus tard le ${formatIsoDateFr(current.dueDate)} (${bo.delayDays} jours après le changement)${current.declaredOn ? ` ; déposée le ${formatIsoDateFr(current.declaredOn)}` : ''}.` })
  }
  blocks.push({ kind: 'heading', text: 'Informations à déclarer sur la société' }, { kind: 'list', items: bo.contents.company })
  blocks.push({ kind: 'heading', text: 'Informations à déclarer sur chaque bénéficiaire effectif' }, { kind: 'list', items: bo.contents.owner })
  if (bo.controls.length > 0) {
    blocks.push({ kind: 'heading', text: 'Éléments indiqués par la société' })
    blocks.push({
      kind: 'table',
      columns: ['Personne', 'Critère', 'Précision', 'Période'],
      rows: bo.controls.map((c) => [c.person.name, CONTROL_LABELS[c.criterion], c.percentBp !== null ? pct(c.percentBp) : (c.description ?? c.nationality ?? ''), `du ${formatIsoDateFr(c.startedOn)}${c.endedOn ? ` au ${formatIsoDateFr(c.endedOn)}` : ''}`]),
    })
  }
  if (bo.history.length > 1) {
    blocks.push({ kind: 'heading', text: 'Historique' })
    blocks.push({
      kind: 'table',
      columns: ['Changement', 'Bénéficiaires', 'Échéance', 'Déposée le'],
      rows: bo.history.map((p) => [formatIsoDateFr(p.effectiveOn), p.owners.map((o) => o.name).join(', '), p.dueDate ? formatIsoDateFr(p.dueDate) : 'déclaration initiale', p.declaredOn ? formatIsoDateFr(p.declaredOn) : '']),
    })
  }
  return {
    header: headerOf(view),
    title: 'Bénéficiaires effectifs',
    subtitle: `Situation au ${formatIsoDateFr(view.today)}`,
    blocks,
    footer: `${view.company.name}, bénéficiaires effectifs`,
    fileName: `Beneficiaires_effectifs_${fileSafe(view.company.name)}`,
  }
}

export function decisionsRegister(view: RegistersView): GeneratedDocument {
  const blocks: Block[] = [
    {
      kind: 'paragraph',
      text: view.soleAssociate
        ? 'Registre des décisions de l’associé unique, répertoriées dans l’ordre de leur inscription. Les conventions intervenues entre la société et son dirigeant ou son associé unique y sont mentionnées.'
        : 'Registre des décisions collectives des associés, dans l’ordre de leur inscription.',
    },
  ]
  if (view.decisions.length === 0) blocks.push({ kind: 'note', text: 'Aucune décision inscrite.' })
  for (const d of view.decisions) {
    blocks.push({ kind: 'heading', text: `Décision n° ${d.number} du ${formatIsoDateFr(d.decidedOn)} : ${d.title}` }, ...d.blocks)
  }
  if (view.register.electronicRequiresAdvancedSignature) {
    blocks.push({ kind: 'note', text: 'Tenu sous forme électronique, le registre porte une signature électronique avancée de chaque décision et un horodatage ; tenu sur papier, ce document est imprimé, chaque décision signée par son auteur.' })
  }
  return {
    header: headerOf(view),
    title: view.soleAssociate ? 'Registre des décisions de l’associé unique' : 'Registre des décisions des associés',
    subtitle: `Décisions n° 1 à ${view.decisions.length}, établi le ${formatIsoDateFr(view.today)}`,
    blocks,
    footer: `${view.company.name}, registre des décisions`,
    fileName: `Registre_decisions_${fileSafe(view.company.name)}`,
  }
}
