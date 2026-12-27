/**
 * The box letters and wording of the lines of the relevé 1329-AC-SD and of
 * the declaration 1329-DEF, so that the worksheets and the page read like
 * the forms ("Ligne 12, case J : Augmentation"): each box with its
 * numbered line, the wording quoted from the form and its kind, for the
 * millésime of the year, else the nearest one held (lib/forms/millesime.ts):
 * the letters do not move from one millésime to the next. The rates printed
 * in the wording (taxe additionnelle, contribution complémentaire) come
 * from @kledg/law (`liquidation` of Cvae1329def_declaration,
 * `releveDAcompte` of Cvae1329ac_releve). Pure and client-safe.
 */

import * as Cvae1329def from '@kledg/law/Cvae1329def_declaration'
import * as Cvae1329ac from '@kledg/law/Cvae1329ac_releve'
import { money, optional, percentOf, type Decimal } from '@kledg/law/valeurs'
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

// LAW-IN-KLEDG: the boxes of the 1329-DEF-SD (2024, 2025) and of the relevé 1329-AC-SD (2025, 2026), their lines and wording as printed
type BoxRow = [box: string, line: string | null, label: string, kind?: CvaeFormBox['kind']]
const boxesOf = (rows: BoxRow[]): CvaeFormBox[] => rows.map(([box, line, label, kind]) => ({ box, line, label, kind: kind ?? 'amount' }))

const CA_ROWS: BoxRow[] = [
  ['A1', '01', 'Montant du CA de la période de référence'],
  ['A2', '02', 'Montant du CA réel si la période de référence est différente de 12 mois'],
  ['A3', '03', 'Montant du CA de référence du groupe'],
  ['B', '04', 'Taux exprimé en pourcentage et arrondi au centième le plus proche', 'rate'],
  ['C', '05', 'VALEUR AJOUTÉE PRODUITE'],
  ['D0', null, 'Pour certaines entreprises notamment à caractère financier (Cf. notice), cochez la case ci-contre et ne remplissez pas la case D.', 'checkbox'],
  ['D', '06', 'LIMITATION DE LA VALEUR AJOUTÉE'],
  ['E', '07', 'MONTANT DE LA CVAE BRUTE'],
]

const DEF_ROWS = (chamberRate: string, contributionRate: string | null): BoxRow[] => [
  ...CA_ROWS,
  ['F', '08', 'Cotisation avant réduction'],
  ['G', '09', 'Exonérations'],
  ['H', '10', 'Réduction supplémentaire'],
  ['I1', '11', 'CVAE due (F - G – H) (Cf. notice)'],
  ['I2', '12', 'Acomptes de CVAE versés'],
  ['I3', '13', 'Solde de CVAE à payer (I1 - I2)'],
  ['I4', '14', 'Excédent de CVAE constaté (I2 - I1)'],
  ['J0', null, 'Si vous êtes exonéré du paiement de la taxe additionnelle (Cf. notice), cochez la case ci-contre :', 'checkbox'],
  ['J1', '15', `Taxe additionnelle due (I1 x ${chamberRate} %)`],
  ['J2', '16', 'Acomptes de taxe additionnelle versés'],
  ['J3', '17', 'Solde de taxe additionnelle à payer (J1 - J2 )'],
  ['J4', '18', 'Excédent de taxe additionnelle constaté (J2 - J1)'],
  ['K0', null, 'CADRE RÉSERVÉ', 'reserved'],
  ['K', '19', 'CADRE RÉSERVÉ', 'reserved'],
  ...(contributionRate !== null
    ? [
        ['L1', '20', `Contribution complémentaire due (I1 x ${contributionRate} %)`],
        ['L2', '21', 'Acompte de contribution complémentaire versé'],
        ['L3', '22', 'Solde de contribution complémentaire à payer (L1 – L2)'],
        ['L4', '23', 'Excédent de contribution complémentaire constaté (L2 - L1)'],
        ['M', '24', 'Total des acomptes versés (I2 + J2 + L2)'],
        ['N', '25', 'TOTAL À PAYER (I3 + J3 + L3)'],
        ['O', '26', 'TOTAL DES EXCÉDENTS (I4 + J4 + L4)'],
      ] as BoxRow[]
    : [
        ['L1', '20', 'FRAIS DE GESTION', 'reserved'],
        ['L2', '21', 'FRAIS DE GESTION', 'reserved'],
        ['L3', '22', 'FRAIS DE GESTION', 'reserved'],
        ['L4', '23', 'FRAIS DE GESTION', 'reserved'],
        ['M', '24', 'Total des acomptes versés (I2 + J2)'],
        ['N', '25', 'TOTAL À PAYER (I3 + J3)'],
        ['O', '26', 'TOTAL DES EXCÉDENTS (I4 + J4)'],
      ] as BoxRow[]),
  ['Y', '27', 'CVAE DUE (Ligne 25 - ligne 26)'],
  ['Z', '28', 'EXCÉDENT DE VERSEMENT (Ligne 26 - ligne 25)'],
]

const AC_ROWS = (chamberRate: string, contributionRate: string | null): BoxRow[] => [
  ['JUIN', null, 'PÉRIODE DE L\'ACOMPTE : JUIN', 'checkbox'],
  ['SEPTEMBRE', null, 'PÉRIODE DE L\'ACOMPTE : SEPTEMBRE', 'checkbox'],
  ['Z', '19', 'MONTANT TOTAL À PAYER (*) Report de la ligne 18, page 3'],
  ...CA_ROWS.map((r): BoxRow => (r[0] === 'D0' ? ['D0', null, 'Pour certaines entreprises à caractère financier (Cf. notice), cochez la case ci-contre et ne remplissez pas la case D', 'checkbox'] : r)),
  ['F', '08', 'Acompte avant réduction'],
  ['G', '09', 'Exonérations'],
  ['H', '10', 'Réduction supplémentaire'],
  ['I', '11', 'Acompte dû (F - G - H )'],
  ['J', '12', 'Augmentation'],
  ['K', '13', 'Diminution'],
  ['L', '14', 'Acompte à verser (I + J - K)'],
  ['M0', null, 'Si vous êtes exonéré du paiement de la taxe additionnelle (Cf. notice), cochez la case ci-contre :', 'checkbox'],
  ['M', '15', `Taxe additionnelle (L x ${chamberRate} %)`],
  ['N0', null, 'CADRE RÉSERVÉ', 'reserved'],
  ['N', '16', 'CADRE RÉSERVÉ', 'reserved'],
  contributionRate !== null ? ['O', '17', `Acompte de contribution complémentaire (L x 2 x ${contributionRate} %)`] : ['O', '17', 'CADRE RÉSERVÉ', 'reserved'],
  ['P', '18', contributionRate !== null ? 'TOTAL À PAYER (L + M + O)' : 'TOTAL À PAYER (L + M)'],
]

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
      ? Cvae1329def.liquidation({ ...common, millesimeIn: millesimeIn(Cvae1329def, millesime, '1329-DEF-SD'), acomptesCvaeIn: nil, acomptesTaxeAdditionnelleIn: nil, acompteContributionComplementaireIn: nil, caseJ0In: false })
      : Cvae1329ac.releveDAcompte({ ...common, millesimeIn: millesimeIn(Cvae1329ac, millesime, '1329-AC-SD'), acompteDeSeptembreIn: false, augmentationIn: nil, diminutionIn: nil, caseM0In: false })
  const contribution = optional(law.tauxContributionComplementaire)
  return { chamber: printedRate(law.tauxTaxeAdditionnelle), contribution: contribution === null ? null : printedRate(contribution) }
}

function boxesOfMillesime(form: CvaeForm, millesime: number): CvaeFormBox[] {
  const rates = printedRates(form, millesime)
  return boxesOf(form === '1329-DEF' ? DEF_ROWS(rates.chamber, rates.contribution) : AC_ROWS(rates.chamber, rates.contribution))
}

const MODULES = { '1329-DEF': Cvae1329def, '1329-AC': Cvae1329ac } as const satisfies Record<CvaeForm, unknown>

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
