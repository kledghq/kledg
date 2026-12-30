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
 * Pure: the compiled modules of @kledg/law (ordonnance n° 2025-1247, art. 49,
 * which applies CGI art. 286 quater or CIBS art. L216-42 and L216-43; CGI
 * art. 1788 A).
 */

import * as Cgi_286_quater from '@kledg/law/Cgi_286_quater'
import * as Cibs_l216_42 from '@kledg/law/Cibs_l216_42'
import * as Cibs_l216_43 from '@kledg/law/Cibs_l216_43'
import * as Cgi_1788_a from '@kledg/law/Cgi_1788_a'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import { UNIT, cents, date, money, textInForce } from '@kledg/law/valeurs'
import type { TextSource } from '@/lib/law/text-source'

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
  sources: TextSource[]
}

export interface EuGoodsRegisterFines {
  notKeptCents: number
  perOmissionCents: number
  sources: TextSource[]
}

/** Each movement with what the law says of its register on its day. */
export function euGoodsRegisterEntries(rows: readonly EuGoodsMovementRow[]): EuGoodsRegisterEntry[] {
  return rows.map((row) => ({ ...row, ...euGoodsRegisterOn(row.movedOn, row.situation) }))
}

const S = Cgi_286_quater.Situation
const SITUATION_286_QUATER = { sentForTemporaryUseOrWorks: S.BiensExpediesPourUtilisationTemporaireOuTravaux, callOffStockSent: S.StocksSousContratDeDepotTransferes, callOffStockReceived: S.StocksSousContratDeDepotRecus, processing: S.Faconnier, worksOnGoodsReceived: S.TravauxSurBiensRecusDUnAutreEtat }

/**
 * Whether the register is due on `day` (`Ordonnance_2025_1247_49.registreDesBiensCirculant`:
 * CGI art. 286 quater, then CIBS art. L216-42 and L216-43 from 2027), and the
 * articles: those that ask for it, or every one in force when none does; null
 * when no code holds the register that day.
 */
export function euGoodsRegisterOn(day: string, situation: EuRegisterSituation): { required: boolean | null; sources: TextSource[] } {
  const d = date(day)
  const r = Ordonnance_2025_1247_49.registreDesBiensCirculant({ dateAppreciationIn: d, situationIn: SITUATION_286_QUATER[situation](UNIT) })
  if (r.code.tag === 'AucunCode') return { required: null, sources: [] }
  const articles = [
    { due: r.duArticle286Quater, label: 'CGI, art. 286 quater', text: textInForce(Cgi_286_quater, d) },
    { due: r.duArticleL216_42, label: 'CIBS, art. L216-42', text: textInForce(Cibs_l216_42, d) },
    { due: r.duArticleL216_43, label: 'CIBS, art. L216-43', text: textInForce(Cibs_l216_43, d) },
  ]
  const sourceOf = (a: (typeof articles)[number]): TextSource => ({ label: a.label, url: a.text?.text?.url ?? '' })
  if (r.du) return { required: true, sources: articles.filter((a) => a.due).map(sourceOf) }
  return { required: false, sources: articles.filter((a) => a.text).map(sourceOf) }
}

const M = Cgi_1788_a.Manquement

/** The fine of CGI art. 1788 A for `count` breaches, in cents; null when the version of `day` has none (or before 2022). */
function formalityFineCents(day: string, breach: Cgi_1788_a.Manquement, count = 0): number | null {
  const d = date(day)
  if (!textInForce(Cgi_1788_a, d)) return null
  const r = Cgi_1788_a.amende({ dateAppreciationIn: d, manquementIn: breach, miseEnDemeureSansEffetIn: false, nombreDeManquementsIn: BigInt(count), taxeCalculeeIn: money(0), sommeDeductibleIn: money(0), livraisonASoiMemeIn: false, coutsNonGrevesIn: money(0), baseDImpositionIn: money(0) })
  return r.prevue ? cents(r.amende) : null
}

/** The fines of a register not kept or not shown, and of one omission or error, on `asOf` (CGI art. 1788 A); null when the law gives none. */
export function euGoodsRegisterFines(asOf: string): EuGoodsRegisterFines | null {
  const notKept = formalityFineCents(asOf, M.RegistresNonTenus(UNIT))
  const omission = formalityFineCents(asOf, M.OmissionDansLesRegistres(UNIT), 1)
  if (notKept === null || omission === null) return null
  return { notKeptCents: notKept, perOmissionCents: omission, sources: [{ label: 'CGI, art. 1788 A', url: textInForce(Cgi_1788_a, asOf)?.text?.url ?? '' }] }
}
