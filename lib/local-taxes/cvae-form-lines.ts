/**
 * The box letters and wording of the numbered lines of the relevé
 * 1329-AC-SD and of the declaration 1329-DEF, so that the worksheets read
 * like the forms ("ligne 12, case J, Augmentation"). Pure and client-safe.
 *
 * @kledg/law fills the lines (`cvaeInstalment1329Ac`, `cvaeLiquidation1329Def`:
 * `lines`, keyed by number) and names some boxes in its results (boxB,
 * boxI1...), but gives the letter of each line only in the doc comment of
 * `lines`; the wording is the form's (cerfa 1329-AC-SD 2026, 1329-DEF 2025).
 */

// LAW-MISSING: the letter and wording of each numbered line of the 1329-AC-SD and of the 1329-DEF (@kledg/law gives them in the doc comment of `lines` of cvaeInstalment1329Ac and cvaeLiquidation1329Def, not as data)
const AC_LINES: Record<string, { box: string; label: string }> = {
  '01': { box: 'A1', label: 'Chiffre d’affaires de référence' },
  '02': { box: 'A2', label: 'Chiffre d’affaires réel (période autre que douze mois)' },
  '03': { box: 'A3', label: 'Chiffre d’affaires du groupe' },
  '04': { box: 'B', label: 'Taux d’imposition' },
  '05': { box: 'C', label: 'Valeur ajoutée produite' },
  '06': { box: 'D', label: 'Plafonnement de la valeur ajoutée' },
  '07': { box: 'E', label: 'CVAE brute' },
  '08': { box: 'F', label: 'Acompte avant réduction' },
  '09': { box: 'G', label: 'Exonérations' },
  '10': { box: 'H', label: 'Réduction supplémentaire' },
  '11': { box: 'I', label: 'Acompte dû (F - G - H)' },
  '12': { box: 'J', label: 'Ajustement du premier acompte\u00a0: augmentation' },
  '13': { box: 'K', label: 'Ajustement du premier acompte\u00a0: diminution' },
  '14': { box: 'L', label: 'Acompte à verser (I + J - K)' },
  '15': { box: 'M', label: 'Taxe additionnelle' },
  '16': { box: 'N', label: 'Cadre réservé' },
  '17': { box: 'O', label: 'Contribution complémentaire (2025)' },
  '18': { box: 'P', label: 'Total à payer (L + M + O)' },
}

const DEF_LINES: Record<string, { box: string; label: string }> = {
  '01': { box: 'A1', label: 'Chiffre d’affaires de référence' },
  '02': { box: 'A2', label: 'Chiffre d’affaires réel (période autre que douze mois)' },
  '03': { box: 'A3', label: 'Chiffre d’affaires du groupe' },
  '04': { box: 'B', label: 'Taux d’imposition' },
  '05': { box: 'C', label: 'Valeur ajoutée produite' },
  '06': { box: 'D', label: 'Plafonnement de la valeur ajoutée' },
  '07': { box: 'E', label: 'CVAE brute' },
  '08': { box: 'F', label: 'CVAE après dégrèvement' },
  '09': { box: 'G', label: 'Exonérations' },
  '10': { box: 'H', label: 'Réduction supplémentaire' },
  '11': { box: 'I1', label: 'CVAE due (F - G - H)' },
  '12': { box: 'I2', label: 'Acomptes de CVAE versés' },
  '13': { box: 'I3', label: 'Solde de CVAE à payer (I1 - I2)' },
  '14': { box: 'I4', label: 'Excédent de CVAE constaté (I2 - I1)' },
  '15': { box: 'J1', label: 'Taxe additionnelle due' },
  '16': { box: 'J2', label: 'Acomptes de taxe additionnelle versés' },
  '17': { box: 'J3', label: 'Solde de taxe additionnelle à payer (J1 - J2)' },
  '18': { box: 'J4', label: 'Excédent de taxe additionnelle constaté (J2 - J1)' },
  '19': { box: 'K', label: 'Cadre réservé' },
  '20': { box: 'L1', label: 'Contribution complémentaire due' },
  '21': { box: 'L2', label: 'Acompte de contribution complémentaire versé' },
  '22': { box: 'L3', label: 'Solde de contribution complémentaire à payer (L1 - L2)' },
  '23': { box: 'L4', label: 'Excédent de contribution complémentaire constaté (L2 - L1)' },
  '24': { box: 'M', label: 'Total des acomptes versés (I2 + J2 + L2)' },
  '25': { box: 'N', label: 'Total à payer (I3 + J3 + L3)' },
  '26': { box: 'O', label: 'Total des excédents (I4 + J4 + L4)' },
  '27': { box: 'Y', label: 'CVAE due (ligne 25 - ligne 26)' },
  '28': { box: 'Z', label: 'Excédent de versement (ligne 26 - ligne 25)' },
}

export type CvaeForm = '1329-AC' | '1329-DEF'

/** The box and wording of a numbered line of a form; null for a line the form does not have. */
export function cvaeFormLine(form: CvaeForm, line: string): { box: string; label: string } | null {
  return (form === '1329-AC' ? AC_LINES : DEF_LINES)[line] ?? null
}

/** "Ligne 12, case J : Ajustement du premier acompte : augmentation"; the bare number for an unknown line. */
export function cvaeFormLineLabel(form: CvaeForm, line: string): string {
  const known = cvaeFormLine(form, line)
  return known ? `Ligne ${line}, case ${known.box}\u00a0: ${known.label}` : `Ligne ${line}`
}
