/**
 * Inputs of the page Modifications de la société (lib/company-changes,
 * docs/modifications-societe.md): a change of the company, the record of
 * its legal notice and of its filing, the cash capital not fully paid up,
 * a call of the président and its payment, the dossier export. Server side
 * (zod-fields maps errors); the page reads the kinds from kinds.ts.
 */

import { z } from 'zod'
import { CreateAddressSchema } from '@/lib/addresses/manage-addresses.service'
import { Article809Schema, REGISTRABLE_ACTS } from '@/lib/registration-duties/schemas'
import { calendarDay, centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { PRESIDENT_SITUATIONS, SEAT_PREMISES } from './kinds'

const id = (message: string) => z.string({ error: message }).trim().min(1, message).max(64, message)
const optionalId = z.string().trim().min(1).max(64).nullable().optional().transform((v) => v ?? null)
const nullableText = (max: number) => optionalText(max).transform((v) => v ?? null)
const shareCount = (message: string) => z.number({ error: message }).int(message).min(1, message).max(1_000_000_000_000, message)
const longText = (message: string) => z.string({ error: message }).trim().min(1, message).max(4_000, '4 000 caractères au plus')

const common = {
  decidedOn: calendarDay('Date de la décision invalide : utilisez le format AAAA-MM-JJ'),
  /** Day the change takes effect; the day of the decision when absent. */
  effectiveOn: optionalCalendarDay('Date d’effet invalide : utilisez le format AAAA-MM-JJ').transform((v) => v ?? null),
  /** City of the greffe of the RCS, for the legal notice (the approval page's, when absent). */
  rcsCity: nullableText(80),
  /** Added after the text Kledg writes in the decision. */
  text: nullableText(10_000),
  note: nullableText(2_000),
  /** The acts were filed at the greffe before the declaration of the change: the receipt of that filing joins the pieces (annexe 1-1, annexe IV, 1.1). */
  actsFiledBefore: z.boolean().default(false),
}

/** The holders of an increase or a reduction; empty: the associé unique takes them all. */
const allocation = z
  .array(z.object({ shareholderId: id('Indiquez l’associé'), shares: shareCount('Le nombre d’actions doit être un entier positif') }))
  .max(50, '50 associés au plus')
  .default([])

export const ChangeBodySchema = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('president'),
      ...common,
      /** A person of the company record, else the names of a new one (created with the change). */
      personId: optionalId,
      firstName: nullableText(100),
      name: z.string({ error: 'Indiquez le nom du nouveau président' }).trim().min(1, 'Indiquez le nom du nouveau président').max(200),
      legalPerson: z.boolean().default(false),
      /** A natural person: the case of annexe 1-1, annexe III, 1.2.1 that sets the pieces of identity. */
      situation: z.enum(PRESIDENT_SITUATIONS, { error: 'Situation du président inconnue' }).default('french-eu'),
      /** The président whose functions end (the one in the register of decisions when absent). */
      previousPresident: nullableText(200),
      term: nullableText(200),
      remuneration: nullableText(1_000),
    }),
    z.object({
      kind: z.literal('seat'),
      ...common,
      address: CreateAddressSchema,
      /** The président decides when the statuts give him that power (C. com. L225-36 by L227-1). */
      decider: z.enum(['associates', 'president']).default('associates'),
      /** The new seat is in the area of another greffe (C. com. R123-72). */
      otherGreffe: z.boolean().default(false),
      /**
       * Seat moved to another greffe: the extract of the previous seat passes from one greffe to the other (C. com. A123-46, al. 2: both greffes are kept
       * under L741-1 and following), so it is not filed (annexe 1-1, annexe V, 1.1).
       * PRODUCT: true by default, Kledg's choice: most greffes are run by the greffiers of the tribunaux de commerce; records saved before the field read true.
       */
      extractTransmitted: z.boolean().default(true),
      /** The premises of the new seat (annexe 1-1, annexe IV, 2.1.1). */
      premises: z.enum(SEAT_PREMISES, { error: 'Locaux du siège inconnus' }).default('company'),
      /** Domiciliation: the extract of the domiciliataire is not due (registered at the same greffe, or a French legal person of public law or an association of such persons). */
      domiciliationExtractNotDue: z.boolean().default(false),
    }),
    z.object({
      kind: z.literal('capital-increase'),
      ...common,
      newShares: shareCount('Indiquez le nombre d’actions nouvelles'),
      premiumCents: centsField({ min: 0, negative: 'La prime ne peut pas être négative' }).default(0),
      /** Paid up per share at the subscription; null: fully paid up. */
      paidPerShareCents: centsField({ min: 0, negative: 'Le montant libéré ne peut pas être négatif' }).nullable().default(null),
      subscribers: allocation,
    }),
    z.object({
      kind: z.literal('capital-reduction'),
      ...common,
      cancelledShares: shareCount('Indiquez le nombre d’actions annulées'),
      reason: z.enum(['losses', 'repayment']).default('losses'),
      holders: allocation,
    }),
    z.object({ kind: z.literal('name'), ...common, newName: z.string({ error: 'Indiquez la nouvelle dénomination' }).trim().min(1, 'Indiquez la nouvelle dénomination').max(200) }),
    z.object({ kind: z.literal('purpose'), ...common, newPurpose: longText('Indiquez le nouvel objet social'), previousPurpose: nullableText(4_000) }),
    z.object({
      kind: z.literal('statutes'),
      ...common,
      articles: z.string({ error: 'Indiquez les articles modifiés' }).trim().min(1, 'Indiquez les articles modifiés').max(200),
      description: longText('Décrivez la modification'),
      /** The act of corporateActRegistration the modification is (transformation, increase in kind or by reserves); null: none to register. */
      registrableAct: z.enum(REGISTRABLE_ACTS, { error: 'Acte inconnu' }).nullable().default(null),
      /** For an increase in kind: a contribution of CGI art. 809 among the contributions; null: none. */
      article809: Article809Schema.nullable().default(null),
    }),
  ],
  { error: 'Nature de modification inconnue' },
)
export type ChangeBody = z.infer<typeof ChangeBodySchema>

/** PATCH of a change: the legal notice and the filing, as the user records them (null removes the record). */
export const FormalitiesBodySchema = z.object({
  noticePublishedOn: z.union([z.null(), calendarDay('Date de parution invalide')]).optional(),
  noticeMedium: optionalText(200)
    .transform((v) => v ?? null)
    .optional(),
  filedOn: z.union([z.null(), calendarDay('Date de dépôt invalide')]).optional(),
})
export type FormalitiesBody = z.infer<typeof FormalitiesBodySchema>

/** The cash capital of the incorporation not fully paid up. */
export const SubscriptionBodySchema = z.object({
  /** Day of the registration of the company (start of the five years). */
  startsOn: calendarDay('Date d’immatriculation invalide : utilisez le format AAAA-MM-JJ'),
  nominalCents: centsField({ min: 1, negative: 'Indiquez le capital souscrit en numéraire' }),
  paidAtSubscriptionCents: centsField({ min: 0, negative: 'Le montant libéré ne peut pas être négatif' }),
  note: nullableText(1_000),
})
export type SubscriptionBody = z.infer<typeof SubscriptionBodySchema>

export const CallBodySchema = z.object({
  subscriptionId: id('Indiquez le capital à appeler'),
  decidedOn: calendarDay('Date de la décision invalide : utilisez le format AAAA-MM-JJ'),
  amountCents: centsField({ min: 1, negative: 'Indiquez le montant appelé' }),
  payBy: calendarDay('Date limite de versement invalide'),
  presidentName: nullableText(200),
  text: nullableText(4_000),
})
export type CallBody = z.infer<typeof CallBodySchema>

export const CallPaymentBodySchema = z.object({
  /** null removes the record of the payment (its draft entry goes with it). */
  paidOn: z.union([z.null(), calendarDay('Date du versement invalide')]),
})
export type CallPaymentBody = z.infer<typeof CallPaymentBodySchema>
