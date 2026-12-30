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
import { shareTransferRegistration } from '@/lib/registration-duties/rules'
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
  if (m.kind === 'transfer') {
    // The duty, its bearer, the 2759 and its deadline (Cgi_726.droitDeCession, Cgi_635.enregistrement, Cgi_639.declarationDeCession and Cgi_1705.paiement of @kledg/law, CGI art. 726, 639, 1705, 1712)
    const registration = shareTransferRegistration({ date: m.orderDate ?? m.date, priceCents: m.amountCents, legalType: view.company.legalType, shares: m.shares, totalShares: view.accounts.reduce((s, a) => s + a.shares, 0), registration: m.registration })
    blocks.push({ kind: 'note', text: registration.message })
  }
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

const toComplete = 'à compléter'

/** The modalities of control of one owner, as the declaration asks them: capital, votes, other means, legal representative. */
function modalitiesOf(owner: OwnerPeriodView['owners'][number]): string[][] {
  const capital = owner.criteria.find((c) => c.kind === 'capital')
  const votes = owner.criteria.find((c) => c.kind === 'votes')
  const others = owner.criteria.filter((c) => c.kind === 'control')
  const representative = owner.criteria.find((c) => c.kind === 'legal-representative')
  const split = (c: { bp: number | null; directBp: number | null; indirectBp: number | null } | undefined) =>
    c ? `${c.bp !== null ? pct(c.bp) : ''}${c.directBp !== null || c.indirectBp !== null ? ` (directe : ${pct(c.directBp ?? 0)}, indirecte : ${pct(c.indirectBp ?? 0)})` : ''}` : 'Non'
  return [
    ['Détention du capital', split(capital)],
    ['Détention des droits de vote', votes ? `${split(votes)}${votes.controlsCompany === 'majority' ? ', majorité des droits de vote (contrôle au sens de l’article L. 233-16, II, 1° du Code de commerce)' : ''}` : 'Non'],
    ['Contrôle par d’autres moyens', others.length > 0 ? others.map((c) => c.text).join(' ; ') : 'Non'],
    ['Représentant légal (à défaut d’autre bénéficiaire effectif)', representative ? representative.text : 'Non'],
  ]
}

/**
 * The declaration of the beneficial owners laid out as the guichet unique
 * asks it (CMF R561-56): the company declaring, then for each beneficial
 * owner its identity (2°, a), the modalities of its control (2°, b) and the
 * day it became a beneficial owner (2°, c), then the signature of the legal
 * representative. The fields and their order are those of the version in
 * force (Monetaire_et_financier_r561_56.declaration of @kledg/law: the pseudonym
 * since 2026-04-26). Kledg prepares it; the company files it.
 */
export function beneficialOwnersDocument(view: RegistersView): GeneratedDocument {
  const bo = view.beneficialOwners
  const c = view.company
  const current = bo.current
  const blocks: Block[] = [
    { kind: 'note', text: 'Document préparé par Kledg pour la déclaration des bénéficiaires effectifs. La déclaration (initiale ou modificative) est déposée par la société sur le guichet unique des formalités des entreprises : Kledg ne dépose rien.' },
    { kind: 'paragraph', text: `Type de déclaration : ${!current || current.initial ? 'déclaration initiale' : `déclaration modificative à la suite du changement du ${formatIsoDateFr(current.effectiveOn)}`}.` },
    { kind: 'heading', text: '1. Société déclarante' },
    {
      kind: 'table',
      columns: ['Rubrique', 'Information'],
      rows: bo.contents.company.map((f) => {
        const siren = c.siren ? c.siren.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : toComplete
        const value = { name: c.name, legalForm: legalForm(c.legalType), seat: c.address ?? toComplete, registration: `${siren} RCS ${c.rcsCity ?? toComplete}` }[f.id]
        return [f.label, value]
      }),
    },
  ]
  if (!current) blocks.push({ kind: 'paragraph', text: 'Aucun bénéficiaire effectif identifié : ouvrez le registre des mouvements de titres ou inscrivez la nomination du président.' })
  else {
    current.owners.forEach((o, i) => {
      const id = o.personId ? bo.identities[o.personId] : undefined
      blocks.push({ kind: 'heading', text: `${i + 2}. Bénéficiaire effectif n° ${i + 1}` })
      blocks.push({
        kind: 'table',
        columns: ['Rubrique', 'Information'],
        rows: bo.contents.owner.flatMap((f): string[][] => {
          switch (f.id) {
            case 'surname':
              return [[f.label, id?.lastName ?? o.name]]
            case 'usageName':
              return [[f.label, id?.usualName ?? '']]
            case 'pseudonym':
              // Kledg does not keep a pseudonym: the line stays for the person who uses one
              return [[f.label, '']]
            case 'firstNames':
              return [[f.label, id?.firstNames ?? toComplete]]
            case 'birth':
              return [[f.label, `${id?.birthDate ? formatIsoDateFr(id.birthDate) : toComplete}, ${id?.birthPlace ?? toComplete}`]]
            case 'nationality':
              return [[f.label, o.nationality ?? toComplete]]
            case 'address':
              return [[f.label, id?.address ?? toComplete]]
            case 'control':
              return [[f.label, ''], ...modalitiesOf(o)]
            case 'since':
              return [[f.label, formatIsoDateFr(o.since)]]
          }
        }),
      })
    })
    if (current.fallback) blocks.push({ kind: 'paragraph', text: `Aucune personne physique ne détient plus de ${pct(bo.thresholdBp)} du capital ou des droits de vote ni ne contrôle la société par d’autres moyens : le représentant légal est déclaré comme bénéficiaire effectif.` })
    if (current.gaps.length > 0) blocks.push({ kind: 'heading', text: 'À compléter avant le dépôt' }, { kind: 'list', items: current.gaps })
    if (current.dueDate) blocks.push({ kind: 'paragraph', text: `Déclaration modificative à déposer au plus tard le ${formatIsoDateFr(current.dueDate)} (${bo.delayDays} jours après le changement)${current.declaredOn ? ` ; déposée le ${formatIsoDateFr(current.declaredOn)}` : ''}.` })
  }
  if (bo.controls.length > 0) {
    blocks.push({ kind: 'heading', text: 'Éléments indiqués par la société' })
    blocks.push({
      kind: 'table',
      columns: ['Personne', 'Critère', 'Précision', 'Période'],
      rows: bo.controls.map((ctl) => [ctl.person.name, CONTROL_LABELS[ctl.criterion], ctl.percentBp !== null ? pct(ctl.percentBp) : (ctl.description ?? ctl.nationality ?? ''), `du ${formatIsoDateFr(ctl.startedOn)}${ctl.endedOn ? ` au ${formatIsoDateFr(ctl.endedOn)}` : ''}`]),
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
  const representative = current?.owners.find((o) => o.criteria.some((cr) => cr.kind === 'legal-representative'))
  blocks.push({
    kind: 'paragraph',
    text: 'Le représentant légal soussigné certifie l’exactitude des informations ci-dessus, recueillies conformément à l’article R. 561-56 du Code monétaire et financier.',
  })
  blocks.push({ kind: 'signatures', place: null, date: formatIsoDateFr(view.today), signers: [{ name: representative?.name ?? '', role: 'Représentant légal' }] })
  return {
    header: headerOf(view),
    title: 'Déclaration des bénéficiaires effectifs',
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
  const electronic = [view.register.electronicRequiresAdvancedSignature ? 'une signature électronique avancée' : null, view.register.electronicRequiresTimestamp ? 'un horodatage électronique' : null].filter(Boolean).join(' et ')
  blocks.push({
    kind: 'note',
    text: `Tenu sur papier, ce document est imprimé et chaque décision signée par son auteur.${electronic ? ` Si les statuts prévoient un registre tenu sous forme électronique sans en fixer les modalités, chaque procès-verbal porte ${electronic} (C. com., art. R227-1-1) : Kledg ne les appose pas.` : ''}`,
  })
  return {
    header: headerOf(view),
    title: view.soleAssociate ? 'Registre des décisions de l’associé unique' : 'Registre des décisions des associés',
    subtitle: `Décisions n° 1 à ${view.decisions.length}, établi le ${formatIsoDateFr(view.today)}`,
    blocks,
    footer: `${view.company.name}, registre des décisions`,
    fileName: `Registre_decisions_${fileSafe(view.company.name)}`,
  }
}
