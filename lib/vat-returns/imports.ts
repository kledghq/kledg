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
 * authorised economic operator): `eligibiliteOption` of CGI art. 1695 in
 * @kledg/law says whether they allowed the option or the authorisation,
 * and the check warns when they did not.
 *
 * An import entry whose VAT (44575) has no base in classes 6 or 2 (the
 * customs declaration booked alone, classify.ts importsWithoutBase): its
 * VAT is declared on the line of the normal rate with a base reconstituted
 * from it, and importsWithoutBaseCheck lists them to check against the
 * customs declaration.
 *
 * Pure: `perceptionImportation`, `periodeOption` and `eligibiliteOption` of
 * CGI art. 1695 in @kledg/law.
 */

import * as Ca12Imports from '@kledg/law/Ca12_2026_importations'
import * as Cgi1695 from '@kledg/law/Cgi_1695'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'
import { formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import type { VatCheck } from './checks'
import { FORM_SOURCES } from './forms'
import type { VatForm } from './periods'

/** An article and its page on Légifrance. */
export interface LawSource {
  label: string
  url: string
}

/** The article 1695 in force on `day` as a source, null before the first version held. */
function cgi1695(day: string, label: string): LawSource | null {
  const text = textInForce(Cgi1695, day)
  return text ? { label, url: text.text?.url ?? '' } : null
}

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
  const periodSource = input.authorisationOn ? cgi1695(input.authorisationOn, 'CGI, art. 1695') : null
  const period = input.authorisationOn && periodSource ? Cgi1695.periodeOption({ dateAppreciationIn: date(input.authorisationOn), dateDemandeOuDecisionIn: date(input.authorisationOn) }) : null
  const option = period?.prevue ? { from: isoDate(period.debut), to: isoDate(period.fin) } : null
  const covered = option !== null && option.from <= input.start && input.end <= option.to
  const source = cgi1695(input.end, 'CGI, art. 1695, I')
  if (!source) return null
  const law = Cgi1695.perceptionImportation({ dateAppreciationIn: date(input.end), redevableAssujettiIn: true, redevableIdentifieIn: true, optionOuAutorisationIn: covered })
  const sources = [source, ...(option && periodSource ? [periodSource] : [])]
  return { onVatReturn: law.porteeSurLaDeclaration, option, sources }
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
export interface ImportVatConditions {
  establishedInEu: boolean
  /** 2015: single-domiciliation clearance approval of the importer; for a non-EU importer (2015, 2016), of its customs representative. */
  singleDomiciliationApproval?: boolean
  /** 2017 to 2021: imports in the Union over the twelve months before the request. */
  importsLastTwelveMonths?: number
  recordsSystem?: boolean
  noSeriousInfringement?: boolean
  solvent?: boolean
  /** Authorised economic operator: the importer, or the customs representative of a non-EU importer. */
  authorisedEconomicOperator?: boolean
}

export interface ImportVatEligibility {
  eligible: boolean
  sources: LawSource[]
}

/**
 * Whether the conditions recorded allowed the option (2015, 2016) or the
 * authorisation (2017 to 2021) of CGI art. 1695, II on the day of the
 * request or decision (`eligibiliteOption` of @kledg/law). Null
 * without a day or conditions, or on a day the law holds no version for.
 */
export function importVatEligibilityOf(authorisationOn: string | null, conditions: ImportVatConditions | null): ImportVatEligibility | null {
  if (!authorisationOn || !conditions) return null
  const source = cgi1695(authorisationOn, 'CGI, art. 1695, II')
  if (!source) return null
  const imports = conditions.importsLastTwelveMonths ?? 0
  if (!Number.isSafeInteger(imports) || imports < 0) throw new RangeError(`importsLastTwelveMonths must be a whole number, got ${imports}`)
  const law = Cgi1695.eligibiliteOption({
    dateAppreciationIn: date(authorisationOn),
    etabliDansLUnionIn: conditions.establishedInEu,
    agrementDomiciliationUniqueIn: conditions.singleDomiciliationApproval ?? false,
    nombreImportationsDouzeMoisIn: BigInt(imports),
    systemeDeGestionIn: conditions.recordsSystem ?? false,
    absenceDInfractionsIn: conditions.noSeriousInfringement ?? false,
    solvabiliteIn: conditions.solvent ?? false,
    operateurEconomiqueAgreeIn: conditions.authorisedEconomicOperator ?? false,
  })
  return { eligible: law.eligible, sources: [source] }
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

/**
 * The check of a CA12 whose period holds self-assessed import VAT
 * (`importVatCents` > 0): the CA12 has no line for it
 * (`declarationDesImportations` of Ca12_2026_importations, notice 3517-S-NOT-SD: the importer files « une déclaration
 * de TVA selon le régime réel normal », the CA3, base on line A4, VAT due
 * on lines I1 to I6, deducted on line 24), and from 2022 a company under
 * the simplified regime that imports files monthly or quarterly CA3
 * returns (CGI art. 287, 3 ter). Kledg leaves the imports on the rate lines
 * of the CA12, so the return still matches the books: the check is
 * blocking until the company files CA3 returns. Null on a CA3, without
 * import VAT, or when the CA12 of the millésime has a line for imports.
 */
export function ca12ImportsCheck(input: { form: VatForm; importVatCents: number }): VatCheck | null {
  if (input.form !== 'CA12' || input.importVatCents <= 0) return null
  const law = Ca12Imports.declarationDesImportations({})
  if (law.ligneDeLaCa12 || law.formulaire.tag !== 'DeclarationDuRegimeReelNormal') return null
  const form = 'la CA3 (formulaire 3310-CA3-SD)'
  return {
    id: 'import-ca12',
    severity: 'blocking',
    title: 'Importations sur une CA12\u00a0: elles se déclarent sur une CA3',
    detail: `Les écritures de la période portent ${formatCentsFr(input.importVatCents)} de TVA à l’importation autoliquidée (sous-compte 44575, 44527 avant). La CA12 n’a aucune ligne pour cette TVA\u00a0: la notice de la 3517-S-SD renvoie les importateurs vers ${form}, base ligne A4, TVA due lignes I1 à I6, TVA déductible ligne 24 (${FORM_SOURCES.ca12.map((s) => s.label).join(', ')}). Une société au régime simplifié qui importe dépose des CA3 mensuelles ou trimestrielles (CGI, art. 287, 3 ter)\u00a0: changez le régime de TVA de la société. En attendant, Kledg laisse ces importations sur les lignes de taux de la CA12 pour que la déclaration corresponde aux écritures.`,
    link: { label: 'Régime de TVA', page: 'informations' },
  }
}
