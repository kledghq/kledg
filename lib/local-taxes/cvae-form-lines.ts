/**
 * The box letters and wording of the lines of the relevé 1329-AC-SD and of
 * the declaration 1329-DEF, so that the worksheets and the page read like
 * the forms ("Ligne 12, case J : Augmentation"): each box with its
 * numbered line, the wording quoted from the form and its kind, for the
 * millésime of the year, else the nearest one held (lib/forms/millesime.ts):
 * the letters do not move from one millésime to the next. The rates printed
 * in the wording (taxe additionnelle, contribution complémentaire) come
 * from @kledg/law (`liquidation` of Cvae1329def_declaration,
 * `releveDAcompte` of Cvae1329ac_releve), and so do the boxes each
 * millésime has, their line and their nature (`casesDeLaDeclaration`,
 * `casesDuReleve`): Kledg keeps only the wording, keyed by letter. Pure and
 * client-safe.
 */

import * as Cvae1329def_declaration from '@kledg/law/Cvae1329def_declaration'
import * as Cvae1329ac_releve from '@kledg/law/Cvae1329ac_releve'
import { int, money, optional, percentOf, type Decimal } from '@kledg/law/valeurs'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'

export type CvaeForm = '1329-AC' | '1329-DEF'

/** A box of a CVAE form: its letter, the numbered line it sits on (null when unnumbered), its wording on the form and what it holds. */
export interface CvaeFormBox {
  box: string
  line: string | null
  /** The wording printed on the line, or the heading above an unworded line; quoted from the form. */
  label: string
  kind: 'amount' | 'rate' | 'checkbox' | 'reserved'
}

type DefBox = Cvae1329def_declaration.CasesDeLaDeclaration['cases'][number]['caseDuFormulaire']['tag']
type AcBox = Cvae1329ac_releve.CasesDuReleve['cases'][number]['caseDuFormulaire']['tag']
type LawNature = Cvae1329def_declaration.CasesDeLaDeclaration['cases'][number]['nature']['tag']

/** What a box holds, from its `nature` in @kledg/law; the frais de gestion boxes are shaded like a cadre réservé. */
const KIND_OF_NATURE: Record<LawNature, CvaeFormBox['kind']> = { Montant: 'amount', Taux: 'rate', CaseACocher: 'checkbox', CadreReserve: 'reserved', FraisDeGestion: 'reserved' }

/** What the wording of some lines depends on: the rates the form prints, and whether it carries the contribution complémentaire (its boxes hold amounts in @kledg/law). */
interface WordingContext {
  chamberRate: string
  contributionRate: string | null
  withContribution: boolean
}
type Wording = string | ((c: WordingContext) => string)

/** The rate of the contribution complémentaire a box worded with it prints; @kledg/law gives one on every millésime whose form carries it. */
const contributionRateOf = (c: WordingContext): string => {
  if (c.contributionRate === null) throw new Error('Le taux de la contribution complémentaire manque pour ce millésime du formulaire de CVAE.')
  return c.contributionRate
}

// LABELS: the wording printed on each box of the 1329-DEF-SD (2024, 2025) and of the relevé 1329-AC-SD (2025, 2026), quoted from the forms, keyed by the letter of @kledg/law (the modules give no labels); which boxes a millésime has, their line and nature come from the law (casesDeLaDeclaration, casesDuReleve)
const CA_WORDING = {
  A1: 'Montant du CA de la période de référence',
  A2: 'Montant du CA réel si la période de référence est différente de 12 mois',
  A3: 'Montant du CA de référence du groupe',
  B: 'Taux exprimé en pourcentage et arrondi au centième le plus proche',
  C: 'VALEUR AJOUTÉE PRODUITE',
  D: 'LIMITATION DE LA VALEUR AJOUTÉE',
  E: 'MONTANT DE LA CVAE BRUTE',
  F: 'Cotisation avant réduction',
  G: 'Exonérations',
  H: 'Réduction supplémentaire',
} as const

const DEF_WORDING: Record<DefBox, Wording> = {
  ...CA_WORDING,
  D0: 'Pour certaines entreprises notamment à caractère financier (Cf. notice), cochez la case ci-contre et ne remplissez pas la case D.',
  I1: 'CVAE due (F - G - H) (Cf. notice)',
  I2: 'Acomptes de CVAE versés',
  I3: 'Solde de CVAE à payer (I1 - I2)',
  I4: 'Excédent de CVAE constaté (I2 - I1)',
  J0: 'Si vous êtes exonéré du paiement de la taxe additionnelle (Cf. notice), cochez la case ci-contre\u00a0:',
  J1: (c) => `Taxe additionnelle due (I1 x ${c.chamberRate} %)`,
  J2: 'Acomptes de taxe additionnelle versés',
  J3: 'Solde de taxe additionnelle à payer (J1 - J2 )',
  J4: 'Excédent de taxe additionnelle constaté (J2 - J1)',
  K0: 'CADRE RÉSERVÉ',
  K: 'CADRE RÉSERVÉ',
  L1: (c) => (c.withContribution ? `Contribution complémentaire due (I1 x ${contributionRateOf(c)} %)` : 'FRAIS DE GESTION'),
  L2: (c) => (c.withContribution ? 'Acompte de contribution complémentaire versé' : 'FRAIS DE GESTION'),
  L3: (c) => (c.withContribution ? 'Solde de contribution complémentaire à payer (L1 - L2)' : 'FRAIS DE GESTION'),
  L4: (c) => (c.withContribution ? 'Excédent de contribution complémentaire constaté (L2 - L1)' : 'FRAIS DE GESTION'),
  M: (c) => (c.withContribution ? 'Total des acomptes versés (I2 + J2 + L2)' : 'Total des acomptes versés (I2 + J2)'),
  N: (c) => (c.withContribution ? 'TOTAL À PAYER (I3 + J3 + L3)' : 'TOTAL À PAYER (I3 + J3)'),
  O: (c) => (c.withContribution ? 'TOTAL DES EXCÉDENTS (I4 + J4 + L4)' : 'TOTAL DES EXCÉDENTS (I4 + J4)'),
  Y: 'CVAE DUE (Ligne 25 - ligne 26)',
  Z: 'EXCÉDENT DE VERSEMENT (Ligne 26 - ligne 25)',
}

const AC_WORDING: Record<AcBox, Wording> = {
  ...CA_WORDING,
  AcompteDeJuin: 'PÉRIODE DE L\'ACOMPTE\u00a0: JUIN',
  AcompteDeSeptembre: 'PÉRIODE DE L\'ACOMPTE\u00a0: SEPTEMBRE',
  Z: 'MONTANT TOTAL À PAYER (*) Report de la ligne 18, page 3',
  D0: 'Pour certaines entreprises à caractère financier (Cf. notice), cochez la case ci-contre et ne remplissez pas la case D',
  F: 'Acompte avant réduction',
  I: 'Acompte dû (F - G - H )',
  J: 'Augmentation',
  K: 'Diminution',
  L: 'Acompte à verser (I + J - K)',
  M0: 'Si vous êtes exonéré du paiement de la taxe additionnelle (Cf. notice), cochez la case ci-contre\u00a0:',
  M: (c) => `Taxe additionnelle (L x ${c.chamberRate} %)`,
  N0: 'CADRE RÉSERVÉ',
  N: 'CADRE RÉSERVÉ',
  O: (c) => (c.withContribution ? `Acompte de contribution complémentaire (L x 2 x ${contributionRateOf(c)} %)` : 'CADRE RÉSERVÉ'),
  P: (c) => (c.withContribution ? 'TOTAL À PAYER (L + M + O)' : 'TOTAL À PAYER (L + M)'),
}

/** The name Kledg shows for a box with no letter on the form (the period boxes of the relevé); the letter otherwise. */
const BOX_NAME: Partial<Record<DefBox | AcBox, string>> = { AcompteDeJuin: 'JUIN', AcompteDeSeptembre: 'SEPTEMBRE' }

/** The millésimes whose boxes and wording above were read on the form. */
const WORDED_MILLESIMES: Record<CvaeForm, readonly number[]> = { '1329-DEF': [2024, 2025], '1329-AC': [2025, 2026] }

/** A rate as the forms print it, in percent with a decimal comma: 9,23, 13,84, 47,4. */
const printedRate = (rate: Decimal) => percentOf(rate).toLocaleString('fr-FR', { maximumFractionDigits: 2 })

/** The rates the form of `millesime` prints: the taxe additionnelle (CGI art. 1600, III) and the contribution complémentaire, null on a millésime without it. */
function printedRates(form: CvaeForm, millesime: number): { chamber: string; contribution: string | null } {
  // The rates do not depend on the amounts: the scopes run on a nil declaration
  const nil = money(0)
  const common = {
    chiffreDAffairesA1In: nil,
    periodeDifferenteDeDouzeMoisIn: false,
    chiffreDAffairesReelA2In: nil,
    membreDUnGroupeIn: false,
    chiffreDAffairesGroupeA3In: nil,
    valeurAjouteeIn: nil,
    caseD0In: false,
    exonerationsIn: nil,
    reductionSupplementaireIn: nil,
  }
  const law =
    form === '1329-DEF'
      ? Cvae1329def_declaration.liquidation({ ...common, millesimeIn: millesimeIn(Cvae1329def_declaration, millesime, '1329-DEF-SD'), acomptesCvaeIn: nil, acomptesTaxeAdditionnelleIn: nil, acompteContributionComplementaireIn: nil, caseJ0In: false })
      : Cvae1329ac_releve.releveDAcompte({ ...common, millesimeIn: millesimeIn(Cvae1329ac_releve, millesime, '1329-AC-SD'), acompteDeSeptembreIn: false, augmentationIn: nil, diminutionIn: nil, caseM0In: false })
  const contribution = optional(law.tauxContributionComplementaire)
  return { chamber: printedRate(law.tauxTaxeAdditionnelle), contribution: contribution === null ? null : printedRate(contribution) }
}

/** The boxes of the form of `millesime`, in the order of the form's pages (1329-DEF: Y and Z first): which boxes, their line and nature from @kledg/law, their wording from Kledg. */
function boxesOfMillesime(form: CvaeForm, millesime: number): CvaeFormBox[] {
  const rates = printedRates(form, millesime)
  const cases =
    form === '1329-DEF'
      ? Cvae1329def_declaration.casesDeLaDeclaration({ millesimeIn: millesimeIn(Cvae1329def_declaration, millesime, '1329-DEF-SD') }).cases
      : Cvae1329ac_releve.casesDuReleve({ millesimeIn: millesimeIn(Cvae1329ac_releve, millesime, '1329-AC-SD') }).cases
  const wording: Record<string, Wording> = form === '1329-DEF' ? DEF_WORDING : AC_WORDING
  // The contribution complémentaire is on the form when its first box holds an amount (L1 of the 1329-DEF, O of the 1329-AC)
  const contributionBox = form === '1329-DEF' ? 'L1' : 'O'
  const withContribution = cases.some((c) => c.caseDuFormulaire.tag === contributionBox && c.nature.tag === 'Montant')
  const context: WordingContext = { chamberRate: rates.chamber, contributionRate: rates.contribution, withContribution }
  return cases.map((c) => {
    const tag = c.caseDuFormulaire.tag
    const label = wording[tag]
    const line = optional(c.ligne)
    return {
      box: BOX_NAME[tag] ?? tag,
      line: line === null ? null : String(int(line)).padStart(2, '0'),
      label: typeof label === 'function' ? label(context) : label,
      kind: KIND_OF_NATURE[c.nature.tag],
    }
  })
}

const MODULES = { '1329-DEF': Cvae1329def_declaration, '1329-AC': Cvae1329ac_releve } as const satisfies Record<CvaeForm, unknown>

const cache = new Map<string, CvaeFormBox[] | null>()

/** The boxes of `form` for `millesime`, else for the nearest millésime held; null when none is. */
export function cvaeFormBoxes(form: CvaeForm, millesime: number): CvaeFormBox[] | null {
  const key = `${form}:${millesime}`
  if (!cache.has(key)) {
    const held = nearestHeldMillesime(millesime, (m) => WORDED_MILLESIMES[form].includes(m) && holdsMillesime(MODULES[form], m))
    cache.set(key, held ? boxesOfMillesime(form, held.millesime) : null)
  }
  return cache.get(key) ?? null
}

/** The box and wording of a numbered line of a form; null for a line the form does not have. */
export function cvaeFormLine(form: CvaeForm, millesime: number, line: string): { box: string; label: string } | null {
  const known = cvaeFormBoxes(form, millesime)?.find((b) => b.line === line)
  return known ? { box: known.box, label: known.label } : null
}

/** "Ligne 12, case J : Augmentation"; the bare number for an unknown line. */
export function cvaeFormLineLabel(form: CvaeForm, millesime: number, line: string): string {
  const known = cvaeFormLine(form, millesime, line)
  return known ? `Ligne ${line}, case ${known.box}\u00a0: ${known.label}` : `Ligne ${line}`
}

/** Where a box sits on the form: "ligne 09, case G", "case M0" for an unnumbered one; null when the form has no such box. */
export function cvaeBoxPlace(form: CvaeForm, millesime: number, box: string): string | null {
  const known = cvaeFormBoxes(form, millesime)?.find((b) => b.box === box)
  if (!known) return null
  return known.line ? `ligne ${known.line}, case ${known.box}` : `case ${known.box}`
}
