/**
 * The figures and rules of the registers of a share company that
 * @kledg/law does not give yet (0.14.0). Each one is isolated here, behind
 * a function shaped like the law function expected from kledghq/law, with a
 * LAW-MISSING note: swapping a provisional value for the law is a change of
 * this file only. Pure and client-safe.
 *
 * What already comes from @kledg/law is not restated: whether a SAS has an
 * associé unique (soleAssociate, C. com. L227-1) and whether its decisions
 * go to a register (sasDecisionFormAllowed, L227-9), the records of the
 * approval of an EURL or a SARL (approvalRecords).
 */

import type { LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

/** Articles the registers cite, with their Légifrance ids (versions read in ~/code/kledg-law/codes). */
export const REGISTER_SOURCES = {
  CMF_L211_3: source('CMF, art. L211-3', 'LEGIARTI000050367135'),
  CMF_L211_4: source('CMF, art. L211-4', 'LEGIARTI000050367130'),
  CMF_L211_15: source('CMF, art. L211-15', 'LEGIARTI000050367117'),
  CMF_L211_17: source('CMF, art. L211-17', 'LEGIARTI000050367110'),
  CMF_L211_20: source('CMF, art. L211-20', 'LEGIARTI000050367105'),
  CMF_R211_1: source('CMF, art. R211-1', 'LEGIARTI000037927381'),
  CMF_R211_2: source('CMF, art. R211-2', 'LEGIARTI000047621628'),
  L228_1: source('C. com., art. L228-1', 'LEGIARTI000038591684'),
  R228_8: source('C. com., art. R228-8', 'LEGIARTI000037926569'),
  R228_10: source('C. com., art. R228-10', 'LEGIARTI000037926562'),
  L227_9: source('C. com., art. L227-9', 'LEGIARTI000051322706'),
  L227_10: source('C. com., art. L227-10', 'LEGIARTI000034584108'),
  L227_14: source('C. com., art. L227-14', 'LEGIARTI000006227136'),
  R227_1_1: source('C. com., art. R227-1-1', 'LEGIARTI000039307822'),
  L233_3: source('C. com., art. L233-3', 'LEGIARTI000031564650'),
  CMF_L561_2_2: source('CMF, art. L561-2-2', 'LEGIARTI000033517537'),
  CMF_R561_1: source('CMF, art. R561-1', 'LEGIARTI000036824564'),
  CMF_L561_46: source('CMF, art. L561-46', 'LEGIARTI000051559441'),
  CMF_L561_47: source('CMF, art. L561-47', 'LEGIARTI000051752588'),
  CMF_L561_48: source('CMF, art. L561-48', 'LEGIARTI000051752575'),
  CMF_R561_55: source('CMF, art. R561-55', 'LEGIARTI000053964090'),
  CMF_R561_56: source('CMF, art. R561-56', 'LEGIARTI000053964081'),
} as const

/** Forms whose capital is made of shares (actions) a register of registered shares records. */
export const SHARE_COMPANY_FORMS = ['SA', 'SAS', 'SASU', 'SELAS', 'SCA'] as const

/**
 * Whether the company keeps a register of registered shares, and how: the
 * shares of a société par actions are inscribed in a compte-titres in the
 * name of their owner (C. com. L228-1, CMF L211-3, R211-1); kept by the
 * issuer, they are registered (nominatives, CMF R211-2); the issuer keeps
 * the registers chronologically, on paper or any durable medium (C. com.
 * R228-8), and the ownership passes by the inscription in the account of
 * the acquirer (CMF L211-15, L211-17), on the day the parties agree and
 * notify to the company (C. com. R228-10). Other forms hold parts sociales,
 * transferred by deed (no register of this kind).
 */
// LAW-MISSING: share register of a société par actions (expected from kledghq/law as "shareRegister", C. com. L228-1, R228-8, R228-10; CMF L211-3, L211-17, R211-1, R211-2): provisional, the forms SA, SAS, SASU, SELAS and SCA keep a chronological register
export function shareRegisterRules(input: { legalType: string | null }): { required: boolean; chronological: boolean; ownershipOnInscription: boolean; sources: LawSource[] } {
  const required = input.legalType !== null && (SHARE_COMPANY_FORMS as readonly string[]).includes(input.legalType)
  return {
    required,
    chronological: true,
    ownershipOnInscription: true,
    sources: [REGISTER_SOURCES.L228_1, REGISTER_SOURCES.CMF_L211_3, REGISTER_SOURCES.CMF_R211_1, REGISTER_SOURCES.CMF_R211_2, REGISTER_SOURCES.R228_8, REGISTER_SOURCES.CMF_L211_17, REGISTER_SOURCES.R228_10],
  }
}

/**
 * The threshold of a beneficial owner of a company: a natural person who
 * holds, directly or indirectly, more than 25 % of the capital or of the
 * voting rights (CMF R561-1, al. 1, for the definition of L561-2-2, 1°).
 * Strictly more: 25 % exactly does not qualify.
 */
// LAW-MISSING: beneficial owner threshold of CMF R561-1 (expected from kledghq/law as "beneficialOwnerThreshold"): provisional 2 500 basis points, strictly above
export function beneficialOwnerThreshold(input: { asOf: string }): { thresholdBp: number; strictlyAbove: true; sources: LawSource[] } {
  void input.asOf
  const PROVISIONAL_THRESHOLD_BP = 2_500
  return { thresholdBp: PROVISIONAL_THRESHOLD_BP, strictlyAbove: true, sources: [REGISTER_SOURCES.CMF_L561_2_2, REGISTER_SOURCES.CMF_R561_1] }
}

/**
 * Last day to ask the registry for the modification of the beneficial
 * owners declared: "dans les trente jours suivant tout fait ou acte rendant
 * nécessaire la rectification ou le complément des informations déclarées"
 * (CMF R561-55, al. 1), counted from the day of the change. The first
 * declaration goes with the application for registration (same alinéa).
 */
// LAW-MISSING: delay of the update of the beneficial owners of CMF R561-55 (expected from kledghq/law as "beneficialOwnerUpdateDeadline"): provisional 30 calendar days after the change, not postponed
export function beneficialOwnerUpdateDeadline(input: { changedOn: string }): { dueDate: string; days: number; sources: LawSource[] } {
  const PROVISIONAL_DAYS = 30
  const [y, m, d] = input.changedOn.split('-').map(Number)
  const due = new Date(Date.UTC(y, m - 1, d + PROVISIONAL_DAYS))
  return { dueDate: due.toISOString().slice(0, 10), days: PROVISIONAL_DAYS, sources: [REGISTER_SOURCES.CMF_L561_46, REGISTER_SOURCES.CMF_R561_55] }
}

/**
 * Who is the beneficial owner of a company when no natural person holds
 * more than the threshold or controls it otherwise: its legal
 * representatives (CMF R561-1, al. 2): the président and, if any, the
 * directeur général of an SAS (d); the gérants of a SARL, an SNC, an SCS,
 * an SCA or a société civile (a); the directeur général of an SA with a
 * board (b). A legal person representative is replaced by its own legal
 * representatives (last alinéa).
 */
// LAW-MISSING: fallback beneficial owners of CMF R561-1, al. 2 (expected from kledghq/law as "beneficialOwnerFallback"): provisional titles by form
export function beneficialOwnerFallback(input: { legalType: string | null }): { titles: string[]; sources: LawSource[] } {
  const form = input.legalType ?? ''
  const titles = ['SAS', 'SASU', 'SELAS'].includes(form)
    ? ['président', 'directeur général']
    : form === 'SA'
      ? ['directeur général']
      : ['SARL', 'EURL', 'SELARL', 'SNC', 'SCS', 'SCA', 'SCI'].includes(form)
        ? ['gérant']
        : ['représentant légal']
  return { titles, sources: [REGISTER_SOURCES.CMF_R561_1] }
}

/**
 * What the declaration of the beneficial owners carries (CMF R561-56): the
 * company (name, form, seat, SIREN and RCS), and for each beneficial owner
 * the names, usual name, first names, day and place of birth, nationality,
 * personal address, the nature, terms and extent of the control, and the
 * day the person became a beneficial owner.
 */
// LAW-MISSING: contents of the declaration of CMF R561-56 (expected from kledghq/law as "beneficialOwnerDeclarationContents"): provisional list of the fields of 1° and 2°
export function beneficialOwnerDeclarationContents(): { company: string[]; owner: string[]; sources: LawSource[] } {
  return {
    company: ['Dénomination', 'Forme juridique', 'Adresse du siège', 'Numéro unique d’identification et ville du greffe (RCS)'],
    owner: ['Nom, nom d’usage, prénoms', 'Date et lieu de naissance', 'Nationalité', 'Adresse personnelle', 'Nature, modalités et étendue du contrôle', 'Date à laquelle la personne est devenue bénéficiaire effectif'],
    sources: [REGISTER_SOURCES.CMF_R561_56],
  }
}

/**
 * The agreements of an SAS with one associé: the report of L227-10, al. 1
 * does not apply; the agreements made, directly or through an interposed
 * person, between the company and its dirigeant, its associé unique or the
 * company controlling it are only mentioned in the register of decisions
 * (L227-10, al. 4).
 */
// LAW-MISSING: regulated agreements of an SAS with an associé unique (expected from kledghq/law as "sasRegulatedAgreements", C. com. L227-10): provisional, mention in the register of decisions
export function soleAssociateAgreements(input: { soleAssociate: boolean }): { mentionInRegister: boolean; reportToAssociates: boolean; sources: LawSource[] } {
  return { mentionInRegister: input.soleAssociate, reportToAssociates: !input.soleAssociate, sources: [REGISTER_SOURCES.L227_10] }
}

/**
 * How the register of the decisions of the associé unique of an SAS is
 * kept: "Ses décisions sont répertoriées dans un registre" (C. com. L227-9,
 * al. 3). No text extends to the SAS the numbered and initialled register
 * of R221-3 (SNC, SARL by R223-24 and R223-26): Kledg numbers the entries
 * and the pages without discontinuity all the same. Kept electronically,
 * the minutes bear an advanced electronic signature and a time-stamp
 * (R227-1-1), which Kledg does not apply.
 */
// LAW-MISSING: form of the register of decisions of an SAS (expected from kledghq/law with sasDecisionFormAllowed, C. com. L227-9, R227-1-1): provisional, no legal "coté et paraphé", electronic form needs an advanced signature and a time-stamp
export function sasDecisionRegisterForm(): { numberedAndInitialledRequired: boolean; electronicRequiresAdvancedSignature: boolean; sources: LawSource[] } {
  return { numberedAndInitialledRequired: false, electronicRequiresAdvancedSignature: true, sources: [REGISTER_SOURCES.L227_9, REGISTER_SOURCES.R227_1_1] }
}

/**
 * Loans to the président of an SAS: "Les interdictions prévues à l'article
 * L. 225-43 s'appliquent [...] au président et aux dirigeants de la
 * société" (C. com. L227-12): a natural person may not borrow from the
 * company, nor be granted an overdraft "en compte courant ou autrement", on
 * pain of nullity of the contract (L225-43, al. 1); a legal person président
 * is not concerned.
 */
// LAW-MISSING: prohibition of loans to the président of an SAS (expected from kledghq/law as "officerLoanProhibited", C. com. L227-12, L225-43): provisional, prohibited for a natural person, nullity
export function presidentLoanProhibited(input: { naturalPerson: boolean }): { prohibited: boolean; sanction: 'nullity'; sources: LawSource[] } {
  return {
    prohibited: input.naturalPerson,
    sanction: 'nullity',
    sources: [source('C. com., art. L227-12', 'LEGIARTI000006227093'), source('C. com., art. L225-43', 'LEGIARTI000020465599')],
  }
}
