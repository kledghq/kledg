/**
 * Inputs of the registers page (lib/registers, docs/registres.md): a share
 * movement, the opening of the register from the capital table, a decision
 * of the associés, the controls of the beneficial owners, the record of a
 * declaration filed, the exports. Server side (zod-fields maps errors);
 * the page reads the kinds from decision-kinds.ts.
 */

import { z } from 'zod'
import { ShareRegistrationFactsSchema } from '@/lib/registration-duties/schemas'
import { calendarDay, centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { CONTROL_CRITERIA } from './beneficial-owners'
import { MOVEMENT_KINDS } from './share-ledger'

const id = (message: string) => z.string({ error: message }).trim().min(1, message).max(64, message)
const optionalId = z.string().trim().min(1).max(64).nullable().optional().transform((v) => v ?? null)
const name = (message: string) => z.string({ error: message }).trim().min(1, message).max(200, 'Nom trop long (200 caractères au plus)')
const shareCount = (message: string) => z.number({ error: message }).int(message).min(1, message).max(1_000_000_000_000, message)
const shareNumber = z.number().int('Numéro d’action entier').min(1, 'Numéro d’action invalide').nullable().optional().transform((v) => v ?? null)

export const MovementBodySchema = z
  .object({
    kind: z.enum(MOVEMENT_KINDS, { error: 'Nature du mouvement inconnue' }),
    date: calendarDay('Date du mouvement invalide : utilisez le format AAAA-MM-JJ'),
    fromShareholderId: optionalId,
    toShareholderId: optionalId,
    shares: shareCount('Le nombre d’actions doit être un entier positif'),
    shareCategory: z.string().trim().min(1).max(80).default('ordinaires'),
    firstShareNumber: shareNumber,
    lastShareNumber: shareNumber,
    amountCents: centsField({ min: 0, negative: 'Le montant ne peut pas être négatif' }).nullable().default(null),
    orderDate: optionalCalendarDay('Date de l’ordre de mouvement invalide').transform((v) => v ?? null),
    pledgee: optionalText(200).transform((v) => v ?? null),
    releasesId: optionalId,
    decisionId: optionalId,
    /** For a transfer: the case of CGI art. 726, II and a real-estate company (shareTransferDuty); null: a taxable transfer. */
    registration: ShareRegistrationFactsSchema.nullable().default(null),
    note: optionalText(2_000).transform((v) => v ?? null),
  })
  .refine((b) => (b.firstShareNumber === null) === (b.lastShareNumber === null), { message: 'Indiquez le premier et le dernier numéro des actions, ou aucun', path: ['lastShareNumber'] })
  .refine((b) => b.firstShareNumber === null || (b.lastShareNumber as number) - b.firstShareNumber + 1 === b.shares, { message: 'Les numéros des actions ne correspondent pas au nombre d’actions', path: ['lastShareNumber'] })
  .refine((b) => b.kind !== 'pledge' || b.pledgee !== null, { message: 'Indiquez le créancier nanti', path: ['pledgee'] })
  .refine((b) => b.orderDate === null || b.orderDate <= b.date, { message: 'L’ordre de mouvement précède son inscription au registre', path: ['orderDate'] })
  .refine((b) => b.kind === 'transfer' || b.registration === null, { message: 'Le cas d’enregistrement ne concerne qu’une cession', path: ['registration'] })
export type MovementBody = z.infer<typeof MovementBodySchema>

/** The registration facts of an inscribed transfer (CGI art. 726, II case, real-estate company of art. 726, I, 2°); null: a taxable transfer. */
export const TransferRegistrationBodySchema = z.object({
  registration: ShareRegistrationFactsSchema.nullable(),
})
export type TransferRegistrationBody = z.infer<typeof TransferRegistrationBodySchema>

export const OpenRegisterBodySchema = z.object({
  date: calendarDay('Date d’ouverture invalide : utilisez le format AAAA-MM-JJ'),
  note: optionalText(2_000).transform((v) => v ?? null),
})
export type OpenRegisterBody = z.infer<typeof OpenRegisterBodySchema>

export { DECISION_KINDS, DECISION_LABELS, type DecisionKind } from './decision-kinds'

const decidedOn = calendarDay('Date de la décision invalide : utilisez le format AAAA-MM-JJ')
const extraText = optionalText(10_000).transform((v) => v ?? null)
const person = { personId: optionalId, name: name('Indiquez le nom du président'), legalPerson: z.boolean().default(false) }

export const DecisionBodySchema = z.discriminatedUnion(
  'kind',
  [
    z.object({ kind: z.literal('accounts-approval'), fiscalYearId: id('L’exercice est requis') }),
    z.object({ kind: z.literal('dividend-distribution'), distributionId: id('La distribution est requise') }),
    z.object({
      kind: z.literal('capital-increase'),
      decidedOn,
      newShares: shareCount('Indiquez le nombre d’actions nouvelles'),
      nominalCents: centsField({ min: 1, negative: 'Indiquez la valeur nominale' }),
      premiumCents: centsField({ min: 0, negative: 'La prime ne peut pas être négative' }).default(0),
      means: z.enum(['cash', 'in-kind', 'reserves', 'debt']).default('cash'),
      /** Part of the nominal of each new share paid up at the subscription (cash only); null: fully paid up. */
      paidPerShareCents: centsField({ min: 0, negative: 'Le montant libéré ne peut pas être négatif' }).nullable().default(null),
      text: extraText,
    }),
    z.object({
      kind: z.literal('capital-reduction'),
      decidedOn,
      cancelledShares: shareCount('Indiquez le nombre d’actions annulées'),
      nominalCents: centsField({ min: 1, negative: 'Indiquez la valeur nominale' }),
      reason: z.enum(['losses', 'repayment']).default('losses'),
      text: extraText,
    }),
    z.object({
      kind: z.literal('capital-call'),
      decidedOn,
      /** The président who calls the funds (C. com. L225-3 and L225-144 by L227-1, al. 3). */
      presidentName: name('Indiquez le nom du président'),
      amountCents: centsField({ min: 1, negative: 'Indiquez le montant appelé' }),
      payBy: calendarDay('Date limite de versement invalide'),
      text: extraText,
    }),
    z.object({
      kind: z.literal('president-appointment'),
      decidedOn,
      ...person,
      startsOn: calendarDay('Date de prise de fonctions invalide'),
      term: optionalText(200).transform((v) => v ?? null),
      remuneration: optionalText(1_000).transform((v) => v ?? null),
      /** The président whose functions end with this appointment (a SAS has one président, C. com. L227-6). */
      replaces: optionalText(200).transform((v) => v ?? null),
      text: extraText,
    }),
    z.object({ kind: z.literal('president-revocation'), decidedOn, ...person, endsOn: calendarDay('Date de fin de fonctions invalide'), reason: z.enum(['revocation', 'resignation', 'end-of-term', 'death']).default('resignation'), text: extraText }),
    z.object({
      kind: z.literal('regulated-agreement'),
      decidedOn,
      counterparty: name('Indiquez avec qui la convention est conclue'),
      relation: z.enum(['president', 'sole-associate', 'controlling-company', 'other-officer']).default('president'),
      description: z.string({ error: 'Décrivez la convention' }).trim().min(1, 'Décrivez la convention').max(2_000),
      agreementDate: optionalCalendarDay('Date de la convention invalide').transform((v) => v ?? null),
      amountCents: centsField({ min: 0 }).nullable().default(null),
      text: extraText,
    }),
    z.object({
      kind: z.literal('seat-transfer'),
      decidedOn,
      newAddress: z.string({ error: 'Indiquez la nouvelle adresse' }).trim().min(1, 'Indiquez la nouvelle adresse').max(400),
      effectiveOn: calendarDay('Date du transfert invalide'),
      previousAddress: optionalText(400).transform((v) => v ?? null),
      /** The président transfers the seat when the statuts give the power, ratified only when they say so (L225-36 does not reach an SAS, L227-1, al. 3). */
      decider: z.enum(['associates', 'president']).default('associates'),
      presidentName: optionalText(200).transform((v) => v ?? null),
      text: extraText,
    }),
    z.object({ kind: z.literal('name-change'), decidedOn, previousName: name('Indiquez l’ancienne dénomination'), newName: name('Indiquez la nouvelle dénomination'), effectiveOn: calendarDay('Date d’effet invalide'), text: extraText }),
    z.object({
      kind: z.literal('purpose-change'),
      decidedOn,
      newPurpose: z.string({ error: 'Indiquez le nouvel objet social' }).trim().min(1, 'Indiquez le nouvel objet social').max(4_000),
      effectiveOn: calendarDay('Date d’effet invalide'),
      text: extraText,
    }),
    z.object({
      kind: z.literal('statutes-amendment'),
      decidedOn,
      articles: z.string({ error: 'Indiquez les articles modifiés' }).trim().min(1, 'Indiquez les articles modifiés').max(200),
      description: z.string({ error: 'Décrivez la modification' }).trim().min(1, 'Décrivez la modification').max(4_000),
      effectiveOn: calendarDay('Date d’effet invalide'),
      text: extraText,
    }),
    z.object({ kind: z.literal('share-transfer-approval'), decidedOn, transferor: name('Indiquez le cédant'), transferee: name('Indiquez le cessionnaire'), shares: shareCount('Indiquez le nombre d’actions'), text: extraText }),
    z.object({ kind: z.literal('other'), decidedOn, title: z.string({ error: 'Indiquez l’objet de la décision' }).trim().min(1, 'Indiquez l’objet de la décision').max(200), text: z.string({ error: 'Rédigez la décision' }).trim().min(1, 'Rédigez la décision').max(10_000) }),
  ],
  { error: 'Nature de décision inconnue' },
)
export type DecisionBody = z.infer<typeof DecisionBodySchema>
/** A decision Kledg writes from what the user enters (not from another page). */
export type WrittenDecision = Exclude<DecisionBody, { kind: 'accounts-approval' | 'dividend-distribution' }>

export const ControlSchema = z
  .object({
    personId: optionalId,
    name: name('Indiquez le nom de la personne'),
    criterion: z.enum(CONTROL_CRITERIA, { error: 'Critère inconnu' }),
    percentBp: z.number().int('Pourcentage en points de base entiers').min(0, 'Pourcentage invalide').max(10_000, 'Pourcentage invalide').nullable().default(null),
    description: optionalText(1_000).transform((v) => v ?? null),
    nationality: optionalText(80).transform((v) => v ?? null),
    startedOn: calendarDay('Date de début invalide'),
    endedOn: optionalCalendarDay('Date de fin invalide').transform((v) => v ?? null),
  })
  .refine((c) => c.endedOn === null || c.endedOn >= c.startedOn, { message: 'La fin précède le début', path: ['endedOn'] })
  .refine((c) => !['votes', 'indirect-capital'].includes(c.criterion) || c.percentBp !== null, { message: 'Indiquez le pourcentage détenu', path: ['percentBp'] })
export type ControlInput = z.infer<typeof ControlSchema>

export const ControlsBodySchema = z.object({ controls: z.array(ControlSchema).max(100, '100 lignes au plus') })
export type ControlsBody = z.infer<typeof ControlsBodySchema>

export const DeclarationBodySchema = z.object({
  effectiveOn: calendarDay('Date du changement invalide'),
  /** null removes the record of the declaration. */
  declaredOn: z.union([z.null(), calendarDay('Date de dépôt invalide')]),
  note: optionalText(1_000).transform((v) => v ?? null),
})
export type DeclarationBody = z.infer<typeof DeclarationBodySchema>

export const REGISTER_DOCUMENTS = ['movements', 'accounts', 'transfer-order', 'beneficial-owners', 'decisions'] as const
export type RegisterDocument = (typeof REGISTER_DOCUMENTS)[number]

export const RegistersExportQuerySchema = z
  .object({
    document: z.enum(REGISTER_DOCUMENTS, { error: 'Document inconnu : movements, accounts, transfer-order, beneficial-owners ou decisions' }),
    movementId: z.string().trim().min(1).max(64).optional(),
  })
  .refine((q) => q.document !== 'transfer-order' || q.movementId, { message: 'Indiquez le mouvement (movementId)', path: ['movementId'] })
export type RegistersExportQuery = z.infer<typeof RegistersExportQuerySchema>

const conditionList = z
  .string()
  .max(500)
  .optional()
  .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []))

/** GET .../registers/movements/[movementId]/sme-statement?yes=A1a,C7&no=A1b,...: the answer to every condition of the état individuel IR-PME. */
export const SmeStatementQuerySchema = z.object({ yes: conditionList, no: conditionList })
export type SmeStatementQuery = z.infer<typeof SmeStatementQuerySchema>
