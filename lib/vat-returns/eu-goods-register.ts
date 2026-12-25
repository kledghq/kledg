/**
 * The register of the company's own goods moved with another member state
 * without a sale (CGI art. 286 quater until 2026; CIBS art. L216-42 for the
 * goods sent and L216-43 for the goods received from 2027): goods sent for a
 * temporary use or works, call-off stock sent or received, goods received
 * for processing or works. No invoice shows these movements: the user
 * records each one (EuGoodsMovement), and the modules of @kledg/law say
 * on the day of each whether the register is due, and the fine of a register
 * not kept and of each omission (CGI art. 1788 A). The content the decree asks (CGI ann. IV art. 41 bis to 41
 * quinquies; from 2027 a decree under L216-41) is not in @kledg/law: Kledg
 * keeps the day, the member state, the goods, their quantity and value, the
 * counterparty and the day the movement ends.
 *
 * Pure: the compiled modules of @kledg/law (CGI art. 286 quater, CIBS art.
 * L216-42 and L216-43, CGI art. 1788 A).
 */

import * as Cgi286Quater from '@kledg/law/Cgi_286_quater'
import * as CibsL21642 from '@kledg/law/Cibs_l216_42'
import * as CibsL21643 from '@kledg/law/Cibs_l216_43'
import * as Cgi1788A from '@kledg/law/Cgi_1788_a'
import { UNIT, cents, date, money, textInForce } from '@kledg/law/valeurs'

/** An article and its page on Légifrance. */
export interface LawSource {
  label: string
  url: string
}

/** A movement of goods that may call for a register (CGI art. 286 quater; CIBS art. L216-42 and L216-43). */
export type EuRegisterSituation = 'sentForTemporaryUseOrWorks' | 'callOffStockSent' | 'callOffStockReceived' | 'processing' | 'worksOnGoodsReceived'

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
  /** The register is due for this movement on its day (euGoodsRegisterOn); null on a day the law holds no rule for. */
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
  return rows.map((row) => ({ ...row, ...euGoodsRegisterOn(row.movedOn, row.situation) }))
}

const S = Cgi286Quater.Situation
const SITUATION_286_QUATER = { sentForTemporaryUseOrWorks: S.BiensExpediesPourUtilisationTemporaireOuTravaux, callOffStockSent: S.StocksSousContratDeDepotTransferes, callOffStockReceived: S.StocksSousContratDeDepotRecus, processing: S.Faconnier, worksOnGoodsReceived: S.TravauxSurBiensRecusDUnAutreEtat }
const SENT_L216_42 = { sentForTemporaryUseOrWorks: CibsL21642.Transport.PresenceTemporaire, callOffStockSent: CibsL21642.Transport.StocksSousContratDeDepot }
const RECEIVED_L216_43 = { callOffStockReceived: CibsL21643.BiensRecus.StocksSousContratDeDepot, processing: CibsL21643.BiensRecus.TravailAFacon, worksOnGoodsReceived: CibsL21643.BiensRecus.PerfectionnementIntraEuropeen }

/**
 * Whether the register is due on `day`, and the articles: those that ask for
 * it, or every one in force when none does; null before the first of them.
 */
export function euGoodsRegisterOn(day: string, situation: EuRegisterSituation): { required: boolean | null; sources: LawSource[] } {
  // LAW-IN-KLEDG: the register of a movement of goods, CGI art. 286 quater (its II maintained after 2027 by ordonnance 2025-1247, art. 15) with CIBS art. L216-42 (goods sent) and L216-43 (goods received) from 2027.
  const d = date(day)
  const t286 = textInForce(Cgi286Quater, d)
  const t42 = textInForce(CibsL21642, d)
  const t43 = textInForce(CibsL21643, d)
  if (!t286 && !t42 && !t43) return { required: null, sources: [] }
  const inForce: LawSource[] = []
  const asking: LawSource[] = []
  if (t286) {
    const source = { label: 'CGI, art. 286 quater', url: t286.text?.url ?? '' }
    inForce.push(source)
    if (Cgi286Quater.registre({ dateAppreciationIn: d, situationIn: SITUATION_286_QUATER[situation](UNIT) }).du) asking.push(source)
  }
  if (t42) {
    const source = { label: 'CIBS, art. L216-42', url: t42.text?.url ?? '' }
    inForce.push(source)
    const sent = situation === 'sentForTemporaryUseOrWorks' || situation === 'callOffStockSent' ? SENT_L216_42[situation] : null
    if (sent && CibsL21642.registre({ dateAppreciationIn: d, transportIn: sent(UNIT) }).du) asking.push(source)
  }
  if (t43) {
    const source = { label: 'CIBS, art. L216-43', url: t43.text?.url ?? '' }
    inForce.push(source)
    const received = situation !== 'sentForTemporaryUseOrWorks' && situation !== 'callOffStockSent' ? RECEIVED_L216_43[situation] : null
    if (received && CibsL21643.registre({ dateAppreciationIn: d, biensIn: received(UNIT) }).du) asking.push(source)
  }
  return asking.length > 0 ? { required: true, sources: asking } : { required: false, sources: inForce }
}

const M = Cgi1788A.Manquement

/** The fine of CGI art. 1788 A for `count` breaches, in cents; null when the version of `day` has none (or before 2022). */
function formalityFineCents(day: string, breach: Cgi1788A.Manquement, count = 0): number | null {
  const d = date(day)
  if (!textInForce(Cgi1788A, d)) return null
  const r = Cgi1788A.amende({ dateAppreciationIn: d, manquementIn: breach, miseEnDemeureSansEffetIn: false, nombreDeManquementsIn: BigInt(count), taxeCalculeeIn: money(0), sommeDeductibleIn: money(0), livraisonASoiMemeIn: false, coutsNonGrevesIn: money(0), baseDImpositionIn: money(0) })
  return r.prevue ? cents(r.amende) : null
}

/** The fines of a register not kept or not shown, and of one omission or error, on `asOf` (CGI art. 1788 A); null when the law gives none. */
export function euGoodsRegisterFines(asOf: string): EuGoodsRegisterFines | null {
  const notKept = formalityFineCents(asOf, M.RegistresNonTenus(UNIT))
  const omission = formalityFineCents(asOf, M.OmissionDansLesRegistres(UNIT), 1)
  if (notKept === null || omission === null) return null
  return { notKeptCents: notKept, perOmissionCents: omission, sources: [{ label: 'CGI, art. 1788 A', url: textInForce(Cgi1788A, asOf)?.text?.url ?? '' }] }
}
