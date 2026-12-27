/**
 * Figures of the CFE and CVAE rules shown in copy, read from the compiled
 * modules of @kledg/law in the version in force on 1 January of the year of
 * imposition. Null when the law
 * holds no rule (or no form) for that year.
 */

import * as Cgi_1477 from '@kledg/law/Cgi_1477'
import * as Cgi_1478 from '@kledg/law/Cgi_1478'
import * as Cgi_1586_septies from '@kledg/law/Cgi_1586_septies'
import * as Cgi_1586_sexies from '@kledg/law/Cgi_1586_sexies'
import * as Cgi_1586_ter from '@kledg/law/Cgi_1586_ter'
import * as Cgi_1647_d from '@kledg/law/Cgi_1647_d'
import * as Cgi_1679_quinquies from '@kledg/law/Cgi_1679_quinquies'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import * as Cvae1329ac_releve from '@kledg/law/Cvae1329ac_releve'
import { cents, date, int, integer, isoDate, money, optional, percentOf, textInForce } from '@kledg/law/valeurs'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { bpRound } from '@/lib/law/numbers'

const yearStart = (year: number) => `${year}-01-01`

function memo<T>(compute: (year: number) => T): (year: number) => T {
  const cache = new Map<number, T>()
  return (year) => {
    if (!cache.has(year)) cache.set(year, compute(year))
    return cache.get(year) as T
  }
}

/** CFE instalment (CGI art. 1679 quinquies, `Cgi_1679_quinquies.acompteCfe`): threshold and share of last year's CFE, due day and day the balance is payable from. */
export const cfeInstalmentFigures = memo((year: number) => {
  if (!textInForce(Cgi_1679_quinquies, yearStart(year))) return null
  const rules = Cgi_1679_quinquies.acompteCfe({ dateAppreciationIn: date(yearStart(year)), cotisationAnneePrecedenteIn: money(0) })
  return {
    thresholdCents: cents(rules.seuil),
    shareBp: bpRound(rules.fractionAcompte),
    dueOn: rules.dateLimiteConnue ? isoDate(rules.dateLimiteAcompte) : null,
    balancePayableFrom: isoDate(rules.dateExigibiliteSolde),
  }
})

/** CFE of the creation years (CGI art. 1478, II) and the day the 1447-C is due (art. 1477). */
export const cfeCreationFigures = memo((year: number) => {
  // The first year taxed is the year after the creation: art. 1478 in its version of 1 January of that year
  if (!textInForce(Cgi_1478, yearStart(year + 1)) || !textInForce(Cgi_1477, yearStart(year))) return null
  const first = Cgi_1478.situationAnnee({ dateAppreciationIn: date(yearStart(year + 1)), anneeCreationIn: integer(year, 'creationYear') })
  const due = Cgi_1477.declarationsCfe({ dateAppreciationIn: date(yearStart(year)) })
  return { firstYearReductionBp: bpRound(first.reductionPremiereAnnee), creationDueOn: isoDate(due.dateLimiteDeclarationProvisoire) }
})

/** Turnover up to which no cotisation minimum of CFE is due (CGI art. 1647 D, `Cgi_1647_d.baseMinimum`), in the version in force on `asOf`. */
export function cfeMinimumExemptUpTo(asOf: string): number | null {
  if (!textInForce(Cgi_1647_d, asOf)) return null
  const table = Cgi_1647_d.baseMinimum({ dateAppreciationIn: date(asOf), chiffreAffairesIn: money(0), dureeMoisIn: integer(12) })
  return table.exonerationPrevue ? cents(table.seuilExoneration) : null
}

/** CVAE of a year: threshold of liability, cap of the value added, franchise or minimum, the first year without CVAE. */
export const cvaeFigures = memo((year: number) => {
  const asOf = yearStart(year)
  if (!textInForce(Cgi_1586_ter, asOf) || !textInForce(Cgi_1586_sexies, asOf) || !textInForce(Cgi_1586_septies, asOf)) return null
  const d = date(asOf)
  const liability = Cgi_1586_ter.assujettissement({ dateAppreciationIn: d, chiffreAffairesIn: money(0) })
  const cap = Cgi_1586_sexies.plafondValeurAjoutee({ dateAppreciationIn: d, chiffreAffairesIn: money(0), valeurAjouteeIn: money(0) })
  const minimum = Cgi_1586_septies.cotisationDue({ dateAppreciationIn: d, chiffreAffairesIn: money(0), cotisationIn: money(0), valeurAjouteeIntegralementExonereeIn: false })
  const minimumCents = cents(minimum.minimumPrevu)
  return {
    liabilityThresholdCents: cents(liability.seuil),
    lowCapPercent: percentOf(cap.pourcentageJusquAuSeuil),
    highCapPercent: percentOf(cap.pourcentageAuDelaDuSeuil),
    lowCapUpToCents: cents(cap.seuilChiffreAffaires),
    franchiseUpToCents: minimum.franchisePrevue ? cents(minimum.seuilFranchise) : null,
    minimumCents,
    minimumAboveCents: minimumCents > 0 ? cents(minimum.seuilChiffreAffairesMinimum) : null,
    // The first year without CVAE (CGI art. 1586 ter, loi n° 2025-127, art. 62)
    abolishedFrom: int(liability.derniereAnnee) + 1,
  }
})

/** No CVAE in `year`, after years that had one (abolished, loi n° 2025-127, art. 62). */
export const cvaeAbolishedIn = memo((year: number) => {
  if (textInForce(Cgi_1586_ter, yearStart(year))) return false
  for (let y = year - 1; y >= year - 30; y--) {
    if (textInForce(Cgi_1586_ter, yearStart(y))) return year > int(Cgi_1586_ter.assujettissement({ dateAppreciationIn: date(yearStart(y)), chiffreAffairesIn: money(0) }).derniereAnnee)
  }
  return false
})

/** CVAE instalments of a year (CGI art. 1679 septies) and the 1329-AC form of that millésime: days, threshold, dispense, complementary contribution of 2025. */
export const cvaeInstalmentFigures = memo((year: number) => {
  if (!textInForce(Cgi_1679_septies, yearStart(year))) return null
  const r = Cgi_1679_septies.acomptesCvae({ dateAppreciationIn: date(yearStart(year)), cotisationAnneePrecedenteIn: money(0), cotisationDeReferenceIn: money(0) })
  const empty = { chiffreDAffairesA1In: money(0), periodeDifferenteDeDouzeMoisIn: false, chiffreDAffairesReelA2In: money(0), membreDUnGroupeIn: false, chiffreDAffairesGroupeA3In: money(0), valeurAjouteeIn: money(0), caseD0In: false, exonerationsIn: money(0), reductionSupplementaireIn: money(0), augmentationIn: money(0), diminutionIn: money(0), caseM0In: false }
  // The relevé of the year; that of 2025 alone has the contribution complémentaire
  const form = holdsMillesime(Cvae1329ac_releve, year) ? Cvae1329ac_releve.releveDAcompte({ ...empty, millesimeIn: millesimeIn(Cvae1329ac_releve, year, '1329-AC-SD'), acompteDeSeptembreIn: false }) : null
  const complementary = form ? optional(form.tauxContributionComplementaire) : null
  return {
    thresholdCents: cents(r.seuil),
    firstDueOn: isoDate(r.datePremierAcompte),
    secondDueOn: isoDate(r.dateSecondAcompte),
    dispenseUpToCents: form ? cents(form.seuilDispense) : null,
    complementaryPercent: complementary ? percentOf(complementary) : null,
  }
})
