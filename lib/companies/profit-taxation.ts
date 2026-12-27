/**
 * How the profits of a company are taxed on a day: impôt sur les sociétés
 * (IS) or impôt sur le revenu of the exploitant or the associés (IR), on
 * plain values. Pure module (its one import is @kledg/law): the expense report and simple
 * mode rules on meals (lib/expense-reports/exploitant-meals.ts), the
 * services and the UI share it.
 *
 * Kledg records the corporate tax regime of a company in its tax regime
 * history (lib/companies/tax-regimes.ts, regimeType corporateTax) and in
 * Company.corporateTaxRegime: normal or simplified (IS), micro, and
 * income_tax ("Impôt sur le revenu", for a company at IR by law or by
 * option). A null company field means "not subject to IS" when the wizard
 * or the MCP created the company, but also "not set" for older companies:
 * it is never read as IR on its own. In order:
 *
 * 1. the regime of the day (history row covering it, else the company
 *    field): normal or simplified: IS; income_tax: IR; micro: IR under the
 *    micro regime (the profit is a flat share of the turnover, real
 *    charges are not deducted);
 * 2. else the legal form:
 *    - EI, SNC, SCI: IR. The associés of an SNC are taxed on their share
 *      of the profit (CGI art. 8, first paragraph), so are the members of
 *      a société civile that carries on no activity of art. 34 and 35
 *      (art. 8, 1°; 2° is the société en participation, which Kledg does
 *      not offer); an entrepreneur individuel is not a company and is
 *      taxed on the profit as his own income. An option for IS is
 *      recorded as a regime (CGI art. 206, 3 and art. 1655 sexies). Text:
 *      https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000025842591.
 *      A société civile that carries
 *      on a commercial activity (art. 34 and 35: habitual furnished
 *      letting, property dealing) is at IS by law (art. 206, 2): the
 *      explanation says so, the user records the regime;
 *    - SCS: unknown. Only the commandités are at IR (art. 8, first
 *      paragraph); the share of the commanditaires is at IS even without
 *      an option (art. 206, 4). The user records the regime;
 *    - EURL and SELARL with a single associé who is a natural person: IR
 *      unless it opted for IS (CGI art. 8, 4°); with a single associé that
 *      is a legal person: IS (CGI art. 206, 1); without a recorded associé:
 *      unknown, the user is asked to record the regime;
 *    - SARL, SAS, SASU, SA, SELAS, SCA: IS (CGI art. 206, 1); the option
 *      for IR (SARL de famille, CGI art. 239 bis AA; temporary option of
 *      art. 239 bis AB) is recorded as an income_tax regime;
 * 3. no legal form: unknown.
 */

import * as Cgi_206 from '@kledg/law/Cgi_206'
import * as Cgi_50_0 from '@kledg/law/Cgi_50_0'
import { date, textInForce, UNIT } from '@kledg/law/valeurs'

export type ProfitTaxationKind = 'IS' | 'IR' | 'unknown'

/** Where the answer comes from: the recorded regime, the legal form, or nothing. */
export type ProfitTaxationBasis = 'regime' | 'legal-form' | 'none'

export interface ProfitTaxation {
  taxation: ProfitTaxationKind
  /** IR under the micro regime: no real charges deducted. */
  micro: boolean
  basis: ProfitTaxationBasis
  /** Plain French explanation, shown with the rules that depend on it. */
  explanation: string
}

export interface ProfitTaxationInput {
  /** The day (yyyy-mm-dd): the version of CGI art. 206 read for the legal form; today by default. */
  asOf?: string
  legalType: string | null
  /** Corporate tax regime of the day: history row covering it, else Company.corporateTaxRegime. */
  regime: string | null
  /** Associés recorded for the company (Shareholder rows). */
  shareholders: ReadonlyArray<{ type: 'PHYSICAL' | 'LEGAL' }>
}

/** Value of a corporate tax regime that records an imposition at the impôt sur le revenu. */
export const INCOME_TAX_REGIME = 'income_tax'

/** Label of the regime values of type corporateTax, for the settings and messages. */
const PROFIT_REGIME_LABELS: Record<string, string> = {
  normal: 'IS, régime normal',
  simplified: 'IS, régime simplifié',
  micro: 'Micro-entreprise (impôt sur le revenu)',
  [INCOME_TAX_REGIME]: 'Impôt sur le revenu (régime réel)',
}

const SINGLE_MEMBER_SARL_FORMS = new Set(['EURL', 'SELARL'])

/** The form of CGI art. 206 for each legal form of a company (EI is no company: its profit is its own income). */
const TAX_FORMS: Record<string, Cgi_206.Forme> = {
  SARL: Cgi_206.Forme.SocieteAResponsabiliteLimitee(UNIT),
  EURL: Cgi_206.Forme.SocieteAResponsabiliteLimitee(UNIT),
  SELARL: Cgi_206.Forme.SocieteAResponsabiliteLimitee(UNIT),
  SAS: Cgi_206.Forme.SocieteParActionsSimplifiee(UNIT),
  SASU: Cgi_206.Forme.SocieteParActionsSimplifiee(UNIT),
  SELAS: Cgi_206.Forme.SocieteParActionsSimplifiee(UNIT),
  SA: Cgi_206.Forme.SocieteAnonyme(UNIT),
  SCA: Cgi_206.Forme.SocieteEnCommanditeParActions(UNIT),
  SNC: Cgi_206.Forme.SocieteEnNomCollectif(UNIT),
  SCS: Cgi_206.Forme.SocieteEnCommanditeSimple(UNIT),
  SCI: Cgi_206.Forme.SocieteCivile(UNIT),
}

/** Liability to IS of a form without option (CGI art. 206, `Cgi_206.assujettissementImpotSocietes`); null when Kledg holds no version of the article on `asOf`. */
function liabilityOf(asOf: string, forme: Cgi_206.Forme, soleNaturalPersonPartner: boolean): Cgi_206.Assujettissement['tag'] | null {
  if (textInForce(Cgi_206, asOf) === null) return null
  return Cgi_206.assujettissementImpotSocietes({
    dateAppreciationIn: date(asOf),
    formeIn: forme,
    optionImpotSurLesSocietesIn: false,
    optionSocietesDePersonnesIn: false,
    associeUniquePersonnePhysiqueIn: soleNaturalPersonPartner,
    activiteDesArticles34Et35In: false,
  }).assujettissement.tag
}

const SET_REGIME_HINT = 'Renseignez le régime d’imposition des bénéfices dans Informations de la société, Régimes fiscaux.'

export function profitTaxationOf(input: ProfitTaxationInput): ProfitTaxation {
  const regime = input.regime
  if (regime === 'normal' || regime === 'simplified') {
    return { taxation: 'IS', micro: false, basis: 'regime', explanation: `Société à l’impôt sur les sociétés (${PROFIT_REGIME_LABELS[regime]}), d’après ses régimes fiscaux.` }
  }
  if (regime === INCOME_TAX_REGIME) {
    return { taxation: 'IR', micro: false, basis: 'regime', explanation: 'Bénéfice imposé à l’impôt sur le revenu de l’exploitant ou des associés, d’après les régimes fiscaux de la société.' }
  }
  if (regime === 'micro') {
    return {
      taxation: 'IR',
      micro: true,
      basis: 'regime',
      explanation: 'Régime micro-entreprise : le bénéfice imposable est un abattement forfaitaire sur le chiffre d’affaires, les charges réelles ne sont pas déduites.',
    }
  }
  const form = input.legalType
  if (!form) return { taxation: 'unknown', micro: false, basis: 'none', explanation: `Forme juridique et régime d’imposition des bénéfices non renseignés. ${SET_REGIME_HINT}` }
  if (form === 'EI') {
    return { taxation: 'IR', micro: false, basis: 'legal-form', explanation: 'Entrepreneur individuel : bénéfice imposé à l’impôt sur le revenu (option pour l’IS à renseigner dans les régimes fiscaux le cas échéant).' }
  }
  const taxForm = TAX_FORMS[form]
  if (!taxForm) return { taxation: 'unknown', micro: false, basis: 'none', explanation: `Régime d’imposition des bénéfices non renseigné. ${SET_REGIME_HINT}` }
  // A single-member SARL: its associé decides (CGI art. 8, 4°, art. 206, 1); unknown while none is recorded
  const [only, ...others] = input.shareholders
  const singleMember = SINGLE_MEMBER_SARL_FORMS.has(form) && (form === 'EURL' || others.length === 0)
  if (singleMember && (!only || others.length > 0)) {
    return {
      taxation: 'unknown',
      micro: false,
      basis: 'none',
      explanation: `${form} : l’associé unique n’est pas renseigné, Kledg ne sait pas si le bénéfice est imposé à l’IR ou à l’IS. ${SET_REGIME_HINT}`,
    }
  }
  const soleNaturalPersonPartner = singleMember && only?.type === 'PHYSICAL'
  // Liable to IS by law, or not, from the legal form (Cgi_206.assujettissementImpotSocietes of @kledg/law, CGI art. 206)
  const asOf = input.asOf ?? new Date().toISOString().slice(0, 10)
  const liability = liabilityOf(asOf, taxForm, soleNaturalPersonPartner)
  if (liability === null) {
    return { taxation: 'unknown', micro: false, basis: 'none', explanation: `Kledg ne connaît pas la rédaction de l’article 206 du CGI en vigueur le ${asOf}. ${SET_REGIME_HINT}` }
  }
  if (liability === 'PartDesCommanditaires') {
    return {
      taxation: 'unknown',
      micro: false,
      basis: 'none',
      explanation: `${form} : la part des bénéfices des commandités est imposée à l’impôt sur le revenu (CGI, art. 8), celle des commanditaires à l’impôt sur les sociétés, même sans option (CGI, art. 206, 4). ${SET_REGIME_HINT}`,
    }
  }
  if (liability === 'NonPassible') {
    return {
      taxation: 'IR',
      micro: false,
      basis: 'legal-form',
      explanation: singleMember
        ? `${form} dont l’associé unique est une personne physique : impôt sur le revenu par défaut (CGI, art. 8, 4°). Si la société a opté pour l’IS, renseignez-le dans les régimes fiscaux.`
        : form === 'SCI'
          ? 'SCI : bénéfice imposé à l’impôt sur le revenu des associés (CGI, art. 8), sauf option pour l’IS ou activité commerciale (location meublée habituelle, achat-revente d’immeubles : impôt sur les sociétés de plein droit, CGI, art. 206, 2), à renseigner dans les régimes fiscaux.'
          : `${form} : bénéfice imposé à l’impôt sur le revenu des associés (CGI, art. 8), sauf option pour l’IS à renseigner dans les régimes fiscaux.`,
    }
  }
  return {
    taxation: 'IS',
    micro: false,
    basis: 'legal-form',
    explanation: singleMember
      ? `${form} dont l’associé unique est une société : impôt sur les sociétés (CGI, art. 206, 1).`
      : SINGLE_MEMBER_SARL_FORMS.has(form)
        ? `${form} à plusieurs associés : impôt sur les sociétés (CGI, art. 206, 1).`
        : `${form} : impôt sur les sociétés par défaut (CGI, art. 206, 1). Si la société a opté pour l’impôt sur le revenu (SARL de famille, option temporaire), renseignez-le dans les régimes fiscaux.`,
  }
}

/**
 * Why the micro regime (CGI art. 50-0 for the BIC, 102 ter for the BNC) is
 * refused for a company, null when it may apply: @kledg/law `Cgi_50_0.exclusionMicro`
 * (art. 50-0, 2, c and d) with the company's facts. Its liability to IS by
 * law, and whether it is a société de personnes of art. 8, come from
 * `Cgi_206.assujettissementImpotSocietes` (art. 206) on the legal form and the associés
 * recorded. An EURL or SELARL whose recorded associé is a single natural
 * person (or none recorded yet) is read as run by that associé: Kledg does
 * not hold who the gérant is. EI and unknown legal form: accepted.
 */
export function microRegimeRefusal(input: Pick<ProfitTaxationInput, 'legalType' | 'shareholders' | 'asOf'>): string | null {
  const form = input.legalType
  if (!form || form === 'EI') return null
  const taxForm = TAX_FORMS[form]
  if (!taxForm) return null
  const asOf = input.asOf ?? new Date().toISOString().slice(0, 10)
  const [only, ...others] = input.shareholders
  const singleMemberSarl = SINGLE_MEMBER_SARL_FORMS.has(form)
  const soleNaturalPerson = singleMemberSarl && others.length === 0 && (!only || only.type === 'PHYSICAL')
  const liability = liabilityOf(asOf, taxForm, soleNaturalPerson)
  const law =
    liability !== null && textInForce(Cgi_50_0, asOf)
      ? Cgi_50_0.exclusionMicro({
          dateAppreciationIn: date(asOf),
          societeDePersonnesIn: liability !== 'DePleinDroit',
          sarlAssocieUniqueDirigeantIn: soleNaturalPerson,
          passibleImpotSurLesSocietesIn: liability === 'DePleinDroit' || liability === 'PartDesCommanditaires',
        })
      : null
  if (!law) return `Kledg ne connaît pas la rédaction de l’article 50-0 du CGI en vigueur le ${asOf} : il ne peut pas dire si le régime micro-entreprise est ouvert à cette société.`
  if (!law.exclue) return null
  if (singleMemberSarl) {
    return `Le régime micro-entreprise n’est ouvert à une ${form} que si son associé unique est une personne physique qui la dirige (CGI, art. 50-0, 2, c) : les associés enregistrés ne le permettent pas.`
  }
  return `Le régime micro-entreprise n’est pas ouvert à une ${form} : il exclut les sociétés de personnes et les sociétés soumises à l’impôt sur les sociétés (CGI, art. 50-0, 2, c et d). Choisissez l’impôt sur le revenu (régime réel) ou un régime d’impôt sur les sociétés.`
}

/** The corporate tax regime covering a day: the history row (company-wide) that covers it, else the company field. */
export function corporateTaxRegimeOn(
  day: string,
  history: ReadonlyArray<{ regime: string; startDate: string; endDate: string | null; establishmentId?: string | null }>,
  companyField: string | null,
): string | null {
  const row = history
    .filter((r) => !r.establishmentId && r.startDate <= day && (r.endDate === null || r.endDate >= day))
    .sort((a, b) => b.startDate.localeCompare(a.startDate))[0]
  return row?.regime ?? companyField
}
