/**
 * The 10 000 EUR threshold of the sales to consumers of other member
 * states (GAPS 44): Kledg takes the member state and the rate the seller's
 * tool applied (oss.ts), and checks here that taxing these sales abroad
 * agrees with the threshold.
 *
 * The rule, for a seller established in France only: its electronically
 * supplied services (and telecommunication and broadcasting services) to
 * consumers of other member states, and its intra-Community distance sales
 * of goods, stay taxed in France while their total, excluding tax, has
 * exceeded 10 000 EUR neither in the previous calendar year nor in the
 * current one; from the sale that exceeds it they are taxed in the member
 * state of the consumer. Below the threshold the seller may opt for that
 * taxation, for two calendar years.
 *
 * Sources, until 2026-12-31: CGI art. 259 D, II, 1 (threshold) and II, 2
 * (option) for the services
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048835152; its
 * I, 2 is the same threshold for a seller of another member state selling
 * to France), CGI art. 258 A for the goods
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042886596).
 * From 2027-01-01: CIBS art. L232-16
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054524622) and
 * L232-18 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054524616).
 * The threshold is CGI art. 259 D (CIBS art. L232-16 from 2027) in @kledg/law,
 * the place of the sale CGI art. 258 A (goods; CIBS art. L232-18) and 259 D
 * (services), see judgeOssThreshold.
 *
 * What Kledg counts: the sales it booked as taxed in another member state,
 * the revenue (class 7) of the entries holding a line on 44579 (posted
 * invoices with a vatCountry, Stripe payments booked with another member
 * state's tax). Sales to consumers of other member states taxed in France
 * count towards the threshold too and are not marked in Kledg: the total
 * here is a floor. So Kledg never says the threshold is respected; it
 * warns when, on what it knows, the sales taxed abroad are below it, which
 * is right only with the option or with other such sales taxed in France.
 */

import type { Prisma } from '@prisma/client'
import * as Cgi258A from '@kledg/law/Cgi_258_a'
import * as Cgi259D from '@kledg/law/Cgi_259_d'
import * as CibsL23216 from '@kledg/law/Cibs_l232_16'
import * as CibsL23218 from '@kledg/law/Cibs_l232_18'
import { UNIT, cents, date, money, textInForce } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { isoDateToUtc } from '@/lib/utils/date'
import { formatCentsFr, parseCents } from '@/lib/utils/money'
import { OSS_VAT_ACCOUNT } from './oss'

type Db = Prisma.TransactionClient | typeof prisma

export interface OssThreshold {
  /** Sales taxed in another member state booked in the previous calendar year, excluding tax. */
  previousYearCents: number
  /** The same from 1 January of the year of `asOf` to `asOf`, the sale examined included. */
  currentYearCents: number
  thresholdCents: number
  /** The threshold is exceeded by what Kledg booked alone: these sales are taxed in the consumer's member state. */
  exceeded: boolean
  /** French warning when it is not; null when exceeded or when the law has no threshold on that day. */
  warning: string | null
}

/** Article to cite on a day (French). */
export function ossThresholdSource(asOf: string): string {
  return asOf >= '2027-01-01' ? 'CIBS art. L232-16 et L232-18' : 'CGI art. 258 A et 259 D, II, 1 et 2'
}

/**
 * The threshold judged on amounts already summed (pure). The place of the
 * sale examined comes from @kledg/law: an intra-Community distance sale of
 * goods by CGI art. 258 A (CIBS art. L232-18 from 2027), a service by CGI
 * art. 259 D (`lieuServiceNumerique`: Kledg reads a
 * service to a consumer taxed in another member state as a
 * telecommunication, broadcasting or electronic service, the services the
 * one-stop shop carries most; until 2026, the law holding no CIBS art.
 * L211-146), else by the threshold (CGI art. 259 D; CIBS art. L232-16). The sale is taxed in the consumer's member
 * state when none of these places it in France.
 */
export function judgeOssThreshold(input: { asOf: string; previousYearCents: number; currentYearCents: number; nature?: { goods: boolean; services: boolean } }): OssThreshold | null {
  const { asOf, previousYearCents, currentYearCents } = input
  const day = date(asOf)
  const previous = money(previousYearCents, 'previousYearCents')
  const current = money(currentYearCents, 'currentYearCents')
  const cibs = { dateAppreciationIn: day, etabliDansUnSeulEtatMembreIn: true, contrevaleursAnneePrecedenteIn: previous, contrevaleursAnneeEnCoursIn: current, renonciationIn: false }
  // LAW-IN-KLEDG: the 10 000 EUR threshold and the place of the sale, CGI art. 259 D and 258 A until 2026, CIBS art. L232-16 and L232-18 from 2027.
  let rule: { thresholdCents: number; exceeded: boolean } | null = null
  if (textInForce(CibsL23216, day)) {
    const r = CibsL23216.petitVendeurADistance(cibs)
    rule = { thresholdCents: cents(r.plafond), exceeded: r.plafondDepasse }
  } else if (textInForce(Cgi259D, day)) {
    const r = Cgi259D.seuil({ dateAppreciationIn: day, valeurAnneePrecedenteIn: previous, valeurAnneeEnCoursIn: current })
    if (r.prevu) rule = { thresholdCents: cents(r.seuil), exceeded: r.depasse }
  }
  if (!rule) return null
  const nature = input.nature ?? { goods: false, services: true }
  const places: boolean[] = []
  if (nature.goods) {
    let inFrance: boolean | null = null
    if (textInForce(CibsL23218, day)) inFrance = CibsL23218.lieuOperation(cibs).situeeDansLEtatDuVendeur
    else if (textInForce(Cgi258A, day)) {
      const r = Cgi258A.lieuVenteADistance({ dateAppreciationIn: day, sensIn: Cgi258A.Sens.DepuisLaFrance(UNIT), valeurAnneePrecedenteIn: previous, valeurAnneeEnCoursIn: current, seuilEtatDArriveeIn: money(0), optionIn: false, etabliDansUnSeulEtatMembreIn: true, exclueIn: false })
      inFrance = r.regleApplicable ? r.situeEnFrance : null
    }
    places.push(inFrance ?? !rule.exceeded)
  }
  if (nature.services || !nature.goods) {
    const inFrance = textInForce(Cgi259D, day)
      ? Cgi259D.lieuServiceNumerique({ dateAppreciationIn: day, prestataireIn: Cgi259D.Prestataire.UniquementEnFrance(UNIT), preneurIn: Cgi259D.Preneur.DansUnAutreEtatMembre(UNIT), valeurAnneePrecedenteIn: previous, valeurAnneeEnCoursIn: current, optionIn: false }).situeEnFrance
      : !rule.exceeded
    places.push(inFrance)
  }
  const exceeded = !places.some((inFrance) => inFrance)
  const warning = exceeded
    ? null
    : `D’après les ventes taxées dans un autre État membre enregistrées dans Kledg (${formatCentsFr(previousYearCents)} hors taxe l’année précédente, ${formatCentsFr(currentYearCents)} cette année), le seuil de ${formatCentsFr(rule.thresholdCents)} des ventes à des particuliers d’autres États de l’Union n’est pas dépassé : ces ventes restent taxées en France, sauf si la société a opté pour la taxation dans l’État du client, ou si d’autres ventes à des particuliers d’autres États membres, taxées en France, portent le total au-delà du seuil (${ossThresholdSource(input.asOf)}).`
  return { previousYearCents, currentYearCents, thresholdCents: rule.thresholdCents, exceeded, warning }
}

/** Revenue (class 7, credit minus debit) of the company's entries holding a line on 44579, between two days included. */
async function ossRevenueCents(db: Db, companyId: string, from: string, to: string): Promise<number> {
  const sums = await db.entryLine.aggregate({
    where: {
      account: { code: { startsWith: '7' } },
      accountingEntry: { companyId, date: { gte: isoDateToUtc(from), lte: isoDateToUtc(to) }, lines: { some: { account: { code: { startsWith: OSS_VAT_ACCOUNT } } } } },
    },
    _sum: { debit: true, credit: true },
  })
  return (parseCents(sums._sum.credit ?? 0) ?? 0) - (parseCents(sums._sum.debit ?? 0) ?? 0)
}

/**
 * The threshold on the day of a sale taxed in another member state.
 * `unpostedCents`: the base of the sale examined when it is not in the
 * books yet (a draft invoice).
 */
export async function ossThresholdOn(companyId: string, asOf: string, options: { db?: Db; unpostedCents?: number; nature?: { goods: boolean; services: boolean } } = {}): Promise<OssThreshold | null> {
  const db = options.db ?? prisma
  const year = Number(asOf.slice(0, 4))
  const [previousYearCents, bookedCents] = await Promise.all([
    ossRevenueCents(db, companyId, `${year - 1}-01-01`, `${year - 1}-12-31`),
    ossRevenueCents(db, companyId, `${year}-01-01`, asOf),
  ])
  // A year of credit notes above the sales counts for nothing
  return judgeOssThreshold({ asOf, previousYearCents: Math.max(previousYearCents, 0), currentYearCents: Math.max(bookedCents + (options.unpostedCents ?? 0), 0), nature: options.nature })
}
