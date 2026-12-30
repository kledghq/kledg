/**
 * The rents subject to the contribution sur les revenus locatifs of an
 * exercice, read from the premises the company lets and from the books
 * (CGI art. 234 nonies to 234 quindecies). Pure.
 *
 * - each premises let (lib/premises/schemas.ts LettingSchema) gives the day
 *   its building was completed, whether its rent is subject to VAT and the
 *   income account its rent is booked to;
 * - its rent of the exercice is the yearly rent typed with the premises,
 *   else the balance of its income account over the exercice (credit less
 *   debit); an account several premises share cannot tell their rents
 *   apart: the rent is then unknown until it is typed;
 * - whether the rent is liable is `Cgi_234_nonies.location` of @kledg/law (CGI
 *   art. 234 nonies, I and II): a building completed fifteen years at least
 *   before 1 January of the year, a rent above 1 830 € a year for the
 *   premises, outside VAT, no other exemption of II;
 * - the base is the sum of the liable rents (the recettes nettes of cadre E
 *   of the 2065-SD and of line IV-A01 of the 2572-SD).
 * The rent of the books is that of the exercice (accrual), which Kledg takes
 * for the net income of CGI art. 29 the text names.
 */

import * as Cgi_234_nonies from '@kledg/law/Cgi_234_nonies'
import { cents, date, money, UNIT } from '@kledg/law/valeurs'
import type { AccountTotals } from '@/lib/reports/statements/allocation'
import type { RentalIncomeExemption } from '@/lib/premises/real-estate-kinds'
import type { Letting } from '@/lib/premises/schemas'
import { LawNotHeldError } from '@/lib/law/held'

/** Whether the rent of one premises is liable to the contribution (CGI art. 234 nonies, I and II). */
export interface RentalIncomeScope {
  /** Completed for fifteen years at least on 1 January of the year (I). */
  buildingOfFifteenYears: boolean
  /** 1 830 € per premises (II, 1°). */
  thresholdPerPremisesCents: number
  /** The ground that exempts the rental, or null. */
  exemption: 'rent-at-most-threshold' | 'subject-to-vat' | RentalIncomeExemption | null
  /** The income is liable to the contribution. */
  liable: boolean
}

const OTHER_EXEMPTIONS: Record<RentalIncomeExemption, Cgi_234_nonies.AutreExoneration> = {
  'lease-to-state': Cgi_234_nonies.AutreExoneration.LocationALEtat(UNIT),
  'social-aid': Cgi_234_nonies.AutreExoneration.AideSociale(UNIT),
  'life-or-unlimited-lease': Cgi_234_nonies.AutreExoneration.AVieOuDureeIllimitee(UNIT),
  'public-or-hlm-building': Cgi_234_nonies.AutreExoneration.ImmeublePublicOuHlm(UNIT),
  'agricultural-or-buyback': Cgi_234_nonies.AutreExoneration.ExploitationAgricoleOuRachat(UNIT),
  'mixed-economy-or-mines': Cgi_234_nonies.AutreExoneration.SocieteEconomieMixteOuHouilleres(UNIT),
  'holiday-village': Cgi_234_nonies.AutreExoneration.VillageDeVacances(UNIT),
  'non-profit': Cgi_234_nonies.AutreExoneration.OrganismeSansButLucratif(UNIT),
  'anah-rehabilitation': Cgi_234_nonies.AutreExoneration.RehabilitationAnah(UNIT),
  'vacancy-and-agreement': Cgi_234_nonies.AutreExoneration.VacanceEtConvention(UNIT),
}

/** Cgi_234_nonies.location on the closing day, or LawNotHeldError before the text. */
function scopeOf(closingDate: string, letting: Letting, rentCents: number): RentalIncomeScope {
  const r = Cgi_234_nonies.location({
    dateAppreciationIn: date(closingDate),
    achevementImmeubleIn: date(letting.buildingCompletedOn),
    loyerAnnuelDuLocalIn: money(rentCents, 'yearlyRentCents'),
    soumiseALaTvaIn: letting.subjectToVat,
    autreExonerationIn: letting.exemption ? OTHER_EXEMPTIONS[letting.exemption] : Cgi_234_nonies.AutreExoneration.Aucune(UNIT),
  })
  if (!r.applicable) throw new LawNotHeldError('le champ de la contribution sur les revenus locatifs (CGI, art. 234 nonies)', closingDate)
  const e = r.exoneration
  const exemption = e.tag === 'PasExoneree' ? null : e.tag === 'LoyerAuPlusSeuil' ? 'rent-at-most-threshold' : e.tag === 'SoumiseALaTva' ? 'subject-to-vat' : (letting.exemption ?? null)
  return { buildingOfFifteenYears: r.immeubleDeQuinzeAns, thresholdPerPremisesCents: cents(r.seuilParLocal), exemption, liable: r.dansLeChamp }
}

export interface LetPremises {
  id: string
  label: string
  /** First and last day of the letting (null: still let). */
  startOn: string
  endOn: string | null
  letting: Letting
}

export interface RentalIncomeLine {
  premisesId: string
  label: string
  /** Rent of the exercice; null when it cannot be read (no account, or an account other premises share). */
  rentCents: number | null
  from: 'typed' | 'books' | null
  /** Null when the rent is unknown. */
  scope: RentalIncomeScope | null
}

export interface RentalIncome {
  lines: RentalIncomeLine[]
  /** Sum of the liable rents. */
  baseCents: number
  /** Premises whose rent could not be read: the base leaves them out. */
  unknown: number
}

/** The rents of the premises let during the exercice from `startDate` to `closingDate` and whether each is liable (`Cgi_234_nonies.location`); null when no premises is let. */
export function rentalIncomeOfPremises(premises: readonly LetPremises[], accounts: readonly AccountTotals[], startDate: string, closingDate: string): RentalIncome | null {
  const let_ = premises.filter((p) => p.startOn <= closingDate && (p.endOn === null || p.endOn >= startDate))
  if (let_.length === 0) return null
  const sharers = new Map<string, number>()
  for (const p of let_) if (p.letting.incomeAccountCode && p.letting.annualRentCents == null) sharers.set(p.letting.incomeAccountCode, (sharers.get(p.letting.incomeAccountCode) ?? 0) + 1)
  const lines = let_.map((p): RentalIncomeLine => {
    const code = p.letting.incomeAccountCode
    const typed = p.letting.annualRentCents ?? null
    const fromBooks = typed === null && code && sharers.get(code) === 1
      ? Math.max(accounts.filter((a) => a.code.startsWith(code)).reduce((s, a) => s + a.creditCents - a.debitCents, 0), 0)
      : null
    const rentCents = typed ?? fromBooks
    if (rentCents === null) return { premisesId: p.id, label: p.label, rentCents: null, from: null, scope: null }
    const scope = scopeOf(closingDate, p.letting, rentCents)
    return { premisesId: p.id, label: p.label, rentCents, from: typed !== null ? 'typed' : 'books', scope }
  })
  return {
    lines,
    baseCents: lines.reduce((s, l) => s + (l.scope?.liable && l.rentCents ? l.rentCents : 0), 0),
    unknown: lines.filter((l) => l.rentCents === null).length,
  }
}
