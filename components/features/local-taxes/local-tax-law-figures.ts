/**
 * Figures of the CFE and CVAE rules shown in copy, read from the parameter
 * functions of @kledg/law for the year of imposition. Null when the law
 * holds no rule (or no form) for that year.
 */

import {
  cfeDeclarationsDue,
  cfeFirstYearReduction,
  cfeInstalmentRules,
  cfeMinimumBaseTable,
  cvaeInstalmentRules,
  cvaeLiabilityRules,
  cvaeMinimumRules,
  cvaeValueAddedCapRates,
} from '@kledg/law'
import * as Cvae1329ac2025 from '@kledg/law/Cvae1329ac_2025_releve'
import * as Cvae1329ac2026 from '@kledg/law/Cvae1329ac_2026_releve'
import { cents, money, percentOf } from '@kledg/law/valeurs'

function memo<T>(compute: (year: number) => T): (year: number) => T {
  const cache = new Map<number, T>()
  return (year) => {
    if (!cache.has(year)) cache.set(year, compute(year))
    return cache.get(year) as T
  }
}

/** CFE instalment (CGI art. 1679 quinquies, `cfeInstalmentRules`): threshold and share of last year's CFE, due day and day the balance is payable from. */
export const cfeInstalmentFigures = memo((year: number) => {
  const rules = cfeInstalmentRules({ year })
  if (!rules.applicable) return null
  return { thresholdCents: rules.thresholdCents, shareBp: Math.round(rules.sharePercent * 100), dueOn: rules.instalmentDueOn, balancePayableFrom: rules.balancePayableFrom }
})

/** CFE of the creation years (CGI art. 1478, II) and the day the 1447-C is due (art. 1477). */
export const cfeCreationFigures = memo((year: number) => {
  const first = cfeFirstYearReduction({ year: year + 1 })
  const due = cfeDeclarationsDue({ year })
  if (!first.applicable || !due.applicable) return null
  return { firstYearReductionBp: Math.round(first.reductionPercent * 100), creationDueOn: due.creationDueOn }
})

/** Turnover up to which no cotisation minimum of CFE is due (CGI art. 1647 D, `cfeMinimumBaseTable`), in the version in force on `asOf`. */
export function cfeMinimumExemptUpTo(asOf: string): number | null {
  const table = cfeMinimumBaseTable({ asOf })
  return table.applicable ? table.exemptUpToCents : null
}

/** CVAE of a year: threshold of liability, cap of the value added, franchise or minimum, the first year without CVAE. */
export const cvaeFigures = memo((year: number) => {
  const liability = cvaeLiabilityRules({ year })
  const cap = cvaeValueAddedCapRates({ year })
  const minimum = cvaeMinimumRules({ year })
  if (!liability.applicable || !cap.applicable || !minimum.applicable) return null
  return {
    liabilityThresholdCents: liability.liableAboveTurnoverCents,
    lowCapPercent: cap.upToPercent,
    highCapPercent: cap.abovePercent,
    lowCapUpToCents: cap.thresholdCents,
    franchiseUpToCents: minimum.franchiseProvided ? minimum.franchiseUpToCents : null,
    minimumCents: minimum.minimumCents,
    minimumAboveCents: minimum.minimumCents > 0 ? minimum.minimumAboveTurnoverCents : null,
    // The first year without CVAE (CGI art. 1586 ter, loi n° 2025-127, art. 62)
    abolishedFrom: liability.lastYear + 1,
  }
})

/** No CVAE in `year`, after years that had one (abolished, loi n° 2025-127, art. 62). */
export const cvaeAbolishedIn = memo((year: number) => {
  if (cvaeLiabilityRules({ year }).applicable) return false
  for (let y = year - 1; y >= year - 30; y--) {
    const rules = cvaeLiabilityRules({ year: y })
    if (rules.applicable) return year > rules.lastYear
  }
  return false
})

/** CVAE instalments of a year (CGI art. 1679 septies) and the 1329-AC form of that millésime: days, threshold, dispense, complementary contribution of 2025. */
export const cvaeInstalmentFigures = memo((year: number) => {
  const r = cvaeInstalmentRules({ year })
  if (!r.applicable) return null
  // LAW-IN-KLEDG: the millésimes of the relevé 1329-AC-SD held (2025 and 2026), each to its module; the relevé of 2025 alone has the contribution complémentaire
  const empty = { chiffreDAffairesA1In: money(0), periodeDifferenteDeDouzeMoisIn: false, chiffreDAffairesReelA2In: money(0), membreDUnGroupeIn: false, chiffreDAffairesGroupeA3In: money(0), valeurAjouteeIn: money(0), caseD0In: false, exonerationsIn: money(0), reductionSupplementaireIn: money(0), augmentationIn: money(0), diminutionIn: money(0), caseM0In: false }
  const of2025 = year === 2025 ? Cvae1329ac2025.releveDAcompte({ ...empty, acompteDeSeptembreIn: false }) : null
  const form = of2025 ?? (year === 2026 ? Cvae1329ac2026.releveDAcompte(empty) : null)
  return {
    thresholdCents: r.thresholdCents,
    firstDueOn: r.firstDueOn,
    secondDueOn: r.secondDueOn,
    dispenseUpToCents: form ? cents(form.seuilDispense) : null,
    complementaryPercent: of2025 ? percentOf(of2025.tauxContributionComplementaire) : null,
  }
})
