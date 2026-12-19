/**
 * Where the VAT of the imports of a period is declared (CGI art. 1695):
 * self-assessed on the CA3 (lines A4, I1 to I6 and 24, read by classify.ts
 * and compute.ts from the sub-account 44575, 44527 before) or paid at
 * customs. Since 2022-01-01 every importer identified for VAT self-assesses
 * it on its return; from 2015 to 2021 only with the option (2015, 2016) or
 * the authorisation (2017 to 2021) of art. 1695, II, which covered the
 * period from the first day of the month after the request or the decision
 * to 31 December of the third year after. Kledg holds the day of that
 * request or decision when the user enters it (Company.deadlineSettings,
 * importVatAuthorisationOn), and the conditions the company met on that day
 * when the user records them (importVatAuthorisationConditions: established
 * in the Union, clearance approval with single domiciliation, imports of the
 * last twelve months, records, no serious infringement, solvency,
 * authorised economic operator): `importVatOptionEligibility` of
 * @kledg/law says whether they allowed the option or the authorisation,
 * and the check warns when they did not.
 *
 * An import entry whose VAT (44575) has no base in classes 6 or 2 (the
 * customs declaration booked alone, classify.ts importsWithoutBase): its
 * VAT is declared on the line of the normal rate with a base reconstituted
 * from it, and importsWithoutBaseCheck lists them to check against the
 * customs declaration.
 *
 * Pure: `importVatCollection`, `importVatOptionPeriod` and
 * `importVatOptionEligibility` of @kledg/law, named imports.
 */

import { importVatCollection, importVatOptionEligibility, importVatOptionPeriod, type ImportVatOptionInput, type LawSource } from '@kledg/law'
import { formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import type { VatCheck } from './checks'

export interface ImportVatCollection {
  /** The import VAT of the period goes on the VAT return (self-assessed). */
  onVatReturn: boolean
  /** The period the option or authorisation recorded covers, null without one (or from 2022, where the law provides none). */
  option: { from: string; to: string } | null
  sources: LawSource[]
}

/**
 * Where the import VAT of the period `start` to `end` is declared, for a
 * company taxable and identified for VAT (every company Kledg prepares a
 * return for). `authorisationOn`: the day of the request of the option or
 * of the decision of authorisation of CGI art. 1695, II, null when none
 * was recorded. Null when @kledg/law holds no version of art. 1695 for
 * `end`.
 */
export function importVatCollectionOf(input: { start: string; end: string; authorisationOn: string | null }): ImportVatCollection | null {
  const period = input.authorisationOn ? importVatOptionPeriod({ asOf: input.authorisationOn, requestOrDecision: input.authorisationOn }) : null
  const option = period?.applicable ? { from: period.from, to: period.to } : null
  const covered = option !== null && option.from <= input.start && input.end <= option.to
  const law = importVatCollection({ asOf: input.end, importerTaxable: true, importerIdentified: true, optionOrAuthorisation: covered })
  if (!law.applicable) return null
  const sources = [...law.sources, ...(period?.applicable ? period.sources : [])]
  return { onVatReturn: law.onVatReturn, option, sources }
}

/**
 * The check of a period whose books hold self-assessed import VAT
 * (`importVatCents` > 0) when the law says that VAT was paid at customs
 * (before 2022, without an option or authorisation covering the period):
 * null when the self-assessment is right, or when there is none.
 */
/** Base of an import whose entry holds only its VAT, at `rateBp`: the VAT over the rate, to the cent. */
export function reconstitutedImportBaseCents(vatCents: number, rateBp: number): number {
  return rateBp > 0 ? Math.round((vatCents * 10_000) / rateBp) : 0
}

/** The conditions of CGI art. 1695, II the company met on the day of its request or decision (DeadlineSettings.importVatAuthorisationConditions). */
export type ImportVatConditions = Omit<ImportVatOptionInput, 'asOf'>

export interface ImportVatEligibility {
  eligible: boolean
  sources: LawSource[]
}

/**
 * Whether the conditions recorded allowed the option (2015, 2016) or the
 * authorisation (2017 to 2021) of CGI art. 1695, II on the day of the
 * request or decision (`importVatOptionEligibility` of @kledg/law). Null
 * without a day or conditions, or on a day the law holds no version for.
 */
export function importVatEligibilityOf(authorisationOn: string | null, conditions: ImportVatConditions | null): ImportVatEligibility | null {
  if (!authorisationOn || !conditions) return null
  const law = importVatOptionEligibility({ asOf: authorisationOn, ...conditions })
  if (!law.applicable) return null
  return { eligible: law.eligible, sources: law.sources }
}

export function importVatCheck(input: { start: string; end: string; authorisationOn: string | null; importVatCents: number; conditions?: ImportVatConditions | null }): VatCheck | null {
  if (input.importVatCents <= 0) return null
  const law = importVatCollectionOf(input)
  if (law === null) return null
  if (law.onVatReturn) {
    // Covered by the option or authorisation recorded: were its conditions met? (from 2022 none is needed)
    if (law.option === null || importVatCollectionOf({ ...input, authorisationOn: null })?.onVatReturn !== false) return null
    const eligibility = importVatEligibilityOf(input.authorisationOn, input.conditions ?? null)
    if (eligibility === null || eligibility.eligible) return null
    return {
      id: 'import-vat',
      severity: 'warning',
      title: 'Conditions de l’autorisation d’autoliquider la TVA à l’importation non remplies',
      detail: `La TVA à l’importation de la période (${formatCentsFr(input.importVatCents)}) est autoliquidée sous l’option ou l’autorisation du ${formatIsoDateFr(input.authorisationOn as string)}, mais les conditions enregistrées dans les réglages des échéances ne la permettaient pas à cette date (${eligibility.sources.map((s) => s.label).join(', ')}). Sans elle, cette TVA se payait en douane : vérifiez les conditions, ou la décision de l’administration.`,
      link: { label: 'Réglages des échéances', page: 'informations' },
    }
  }
  const cited = law.sources.map((s) => s.label).join(', ')
  const option = law.option
    ? `L’autorisation enregistrée (demande ou décision du ${formatIsoDateFr(input.authorisationOn as string)}) couvre du ${formatIsoDateFr(law.option.from)} au ${formatIsoDateFr(law.option.to)}, pas cette période.`
    : 'Si la société avait l’option ou l’autorisation de l’article 1695, II, indiquez la date de sa demande ou de la décision dans les réglages des échéances : Kledg la reporte alors sur la déclaration.'
  return {
    id: 'import-vat',
    severity: 'warning',
    title: 'TVA à l’importation payée en douane sur cette période',
    detail: `Les écritures de la période portent ${formatCentsFr(input.importVatCents)} de TVA à l’importation autoliquidée (sous-compte 44575, 44527 avant). Avant le 1er janvier 2022, cette TVA se payait en douane, sauf option ou autorisation d’autoliquidation (${cited}). ${option}`,
    link: { label: 'Réglages des échéances', page: 'informations' },
  }
}

/**
 * The check of the import entries without a base (classify.ts
 * importsWithoutBase): their VAT is on the line of the normal rate (CA3 I1,
 * a CA12 rate line) with a base reconstituted from it, which the user
 * checks against the customs declaration. Null without any.
 */
export function importsWithoutBaseCheck(entries: ReadonlyArray<{ number: string; date: string; vatCents: number; baseCents: number }>, rateLabel: string): VatCheck | null {
  if (entries.length === 0) return null
  return {
    id: 'import-vat-base',
    severity: 'warning',
    title: `${entries.length > 1 ? `${entries.length} importations` : 'Une importation'} sans base dans l’écriture`,
    detail: `La TVA à l’importation de ${entries.length > 1 ? 'ces écritures' : 'cette écriture'} (sous-compte 44575) n’a pas de base en charges ou en immobilisations : Kledg la déclare au taux normal de ${rateLabel}, sur une base reconstituée à partir de la TVA (ligne A4 et ligne de taux des importations). Comparez avec la déclaration en douane (valeur en douane et taux) et corrigez la ligne si besoin.`,
    items: entries.map((e) => `N° ${e.number} du ${formatIsoDateFr(e.date)} : TVA ${formatCentsFr(e.vatCents)}, base reconstituée ${formatCentsFr(e.baseCents)}`),
  }
}
