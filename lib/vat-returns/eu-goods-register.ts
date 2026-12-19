/**
 * The register of the company's own goods moved with another member state
 * without a sale (CGI art. 286 quater until 2026; CIBS art. L216-42 for the
 * goods sent and L216-43 for the goods received from 2027): goods sent for a
 * temporary use or works, call-off stock sent or received, goods received
 * for processing or works. No invoice shows these movements: the user
 * records each one (EuGoodsMovement), and `euGoodsRegister` of @kledg/law
 * says on the day of each whether the register is due; `vatFormalityFine`
 * gives the fine of a register not kept and of each omission (CGI art.
 * 1788 A). The content the decree asks (CGI ann. IV art. 41 bis to 41
 * quinquies; from 2027 a decree under L216-41) is not in @kledg/law: Kledg
 * keeps the day, the member state, the goods, their quantity and value, the
 * counterparty and the day the movement ends.
 *
 * Pure: named imports of @kledg/law.
 */

import { euGoodsRegister, vatFormalityFine, type EuRegisterSituation, type LawSource } from '@kledg/law'

export const EU_REGISTER_SITUATIONS = ['sentForTemporaryUseOrWorks', 'callOffStockSent', 'callOffStockReceived', 'processing', 'worksOnGoodsReceived'] as const satisfies readonly EuRegisterSituation[]

export const EU_REGISTER_LABELS: Record<EuRegisterSituation, string> = {
  sentForTemporaryUseOrWorks: 'Biens expédiés pour une utilisation temporaire ou des travaux',
  callOffStockSent: 'Biens expédiés sous contrat d’appel de stocks',
  callOffStockReceived: 'Biens reçus sous contrat d’appel de stocks',
  processing: 'Biens reçus pour un travail à façon',
  worksOnGoodsReceived: 'Biens reçus pour des travaux ou une expertise',
}

export interface EuGoodsMovementRow {
  id: string
  situation: EuRegisterSituation
  memberState: string
  movedOn: string
  description: string
  quantity: string | null
  valueCents: number | null
  counterparty: string | null
  closedOn: string | null
}

export interface EuGoodsRegisterEntry extends EuGoodsMovementRow {
  /** The register is due for this movement on its day (euGoodsRegister); null on a day the law holds no rule for. */
  required: boolean | null
  sources: LawSource[]
}

export interface EuGoodsRegisterFines {
  notKeptCents: number
  perOmissionCents: number
  sources: LawSource[]
}

/** Each movement with what the law says of its register on its day. */
export function euGoodsRegisterEntries(rows: readonly EuGoodsMovementRow[]): EuGoodsRegisterEntry[] {
  return rows.map((row) => {
    const law = euGoodsRegister({ asOf: row.movedOn, situation: row.situation })
    return law.applicable ? { ...row, required: law.required, sources: law.sources } : { ...row, required: null, sources: [] }
  })
}

/** The fines of a register not kept or not shown, and of one omission or error, on `asOf` (vatFormalityFine, CGI art. 1788 A); null when the law gives none. */
export function euGoodsRegisterFines(asOf: string): EuGoodsRegisterFines | null {
  const notKept = vatFormalityFine({ asOf, breach: 'registersNotKept' })
  const omission = vatFormalityFine({ asOf, breach: 'registerErrors', count: 1 })
  if (!notKept.applicable || !notKept.provided || !omission.applicable || !omission.provided) return null
  return { notKeptCents: notKept.fineCents, perOmissionCents: omission.fineCents, sources: notKept.sources }
}
