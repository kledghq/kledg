/**
 * The chart of accounts Kledg seeds (Plan comptable général, règlement ANC
 * n° 2014-03): the list of accounts of PCG art. 1121-1 as @kledg/law holds
 * it (`PCG_ACCOUNT_LIST`, `PCG_CLASSES`, consolidation of 1 January 2026,
 * for fiscal years opened from 1 January 2025), each account attached to
 * the account of the list it subdivides (`Pcg_1131_1.compteDivisionnaire`,
 * art. 1131-1), and the class 8 accounts, which the list does not hold
 * (`Pcg_1231_80`, `Pcg_1231_88`, `Pcg_1231_89`).
 *
 * Labels are those of the list, as a chart shows them: typographic
 * apostrophes and dashes made plain, the notes of the text that are not
 * part of the label left out ("(même ventilation que celle du compte
 * 211)"), and the accounts the text names inside a note (36, 38, 608, 672,
 * 772) given the name the note says.
 */

import { PCG_ACCOUNT_LIST, PCG_CLASSES } from '@kledg/law/plan-comptable'
import { classeDeCompte } from '@kledg/law/Pcg_1111_1'
import { compteDivisionnaire } from '@kledg/law/Pcg_1131_1'
import { Taxe, compteDeTaxe } from '@kledg/law/Pcg_1214_44'
import { comptesDEngagements } from '@kledg/law/Pcg_1231_80'
import { compte as compteDuResultatEnInstance } from '@kledg/law/Pcg_1231_88'
import { comptes as comptesDeBilan } from '@kledg/law/Pcg_1231_89'
import { date, optional, UNIT, type Integer, type Option } from '@kledg/law/valeurs'
import { chartLabel, currentChartDay, listedOrNull, subdivisionIn } from './pcg-labels'

export { chartLabel } from './pcg-labels'

export interface PCGAccount {
  code: string
  label: string
  parentCode?: string
}

/** "COMPTES DE CAPITAUX" as "Comptes de capitaux". */
const classLabel = (text: string) => chartLabel(text.charAt(0) + text.slice(1).toLowerCase())

/** The day the seeded chart is read for: a fiscal year opened today (`currentChartDay`). */
const CHART_DAY = currentChartDay()

function listAccounts(): PCGAccount[] {
  const classes: PCGAccount[] = [...PCG_CLASSES].map(([digit, label]) => ({ code: String(digit), label: classLabel(label) }))
  const accounts = PCG_ACCOUNT_LIST.map(([code, label]): PCGAccount => {
    const account = compteDivisionnaire(subdivisionIn(code, CHART_DAY))
    const parent = account.applicable ? listedOrNull(account.compteSubdivise) : null
    const parentCode = parent ? parent.number : code.charAt(0)
    return { code, label: chartLabel(label), parentCode }
  })
  return [...classes, ...accounts]
}

// LAW-IN-KLEDG: the labels of the class 8 accounts as PCG art. 1231-80 to 1231-89 name them (the list of art. 1121-1 has no class 8, the compiled modules give numbers only), PCG art. 1231-80, 1231-88, 1231-89
const CLASS_8_LABELS: ReadonlyMap<string, string> = new Map([
  ['80', 'Engagements'],
  ['801', "Engagements donnés par l'entité"],
  ['8011', 'Avals, cautions, garanties'],
  ['8014', "Effets circulant sous l'endos de l'entité"],
  ['8016', 'Redevances crédit-bail restant à courir'],
  ['80161', 'Crédit-bail mobilier'],
  ['80165', 'Crédit-bail immobilier'],
  ['8018', 'Autres engagements donnés'],
  ['802', "Engagements reçus par l'entité"],
  ['8021', 'Avals, cautions, garanties'],
  ['8024', 'Créances escomptées non échues'],
  ['8026', 'Engagements reçus pour utilisation en crédit-bail'],
  ['80261', 'Crédit-bail mobilier'],
  ['80265', 'Crédit-bail immobilier'],
  ['8028', 'Autres engagements reçus'],
  ['809', 'Contrepartie des engagements'],
  ['8091', 'Contrepartie 801'],
  ['8092', 'Contrepartie 802'],
  ['88', "Résultat en instance d'affectation"],
  ['89', 'Bilan'],
  ['890', "Bilan d'ouverture"],
  ['891', 'Bilan de clôture'],
])

/** A class 8 account a compiled module names, with its label (CLASS_8_LABELS); throws when the articles do not name it (a bug). */
function special(n: Integer): { number: string; label: string } {
  const number = String(n)
  const label = CLASS_8_LABELS.get(number)
  if (label === undefined) throw new Error(`account ${number} is not named by PCG art. 1231-80 to 1231-89`)
  return { number, label }
}
const optionalSpecial = (o: Option<Integer>) => {
  const n = optional(o)
  return n === null ? null : special(n)
}

/**
 * The class 8 accounts of PCG art. 1111-1, 1231-80, 1231-88 and 1231-89
 * (`Pcg_1111_1.classeDeCompte`, `Pcg_1231_80.comptesDEngagements`,
 * `Pcg_1231_88.compte`, `Pcg_1231_89.comptes` of @kledg/law): the class
 * itself (« Comptes spéciaux »), commitments (80), result pending
 * allocation (88), balance sheet (89) with the opening and closing balance
 * (890, 891); each attached to the longest of them it starts with.
 */
function specialAccounts(): PCGAccount[] {
  const day = date(CHART_DAY)
  const commitments = comptesDEngagements({ dateAppreciationIn: day })
  if (!commitments.applicable) throw new Error(`No class 8 accounts of the PCG on ${CHART_DAY}`)
  // Class 8, « COMPTES SPECIAUX » of the cadre comptable (art. 1111-1)
  if (optional(classeDeCompte({ classeIn: BigInt(8) }).comptes)?.tag !== 'Speciaux') throw new Error('class 8 is not the class of special accounts')
  const pending = compteDuResultatEnInstance({ dateAppreciationIn: day })
  const balance = comptesDeBilan({ dateAppreciationIn: day })
  const refs = [...commitments.comptes.map(special), optionalSpecial(pending.compte), optionalSpecial(balance.compteBilan), optionalSpecial(balance.bilanDOuverture), optionalSpecial(balance.bilanDeCloture)]
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .sort((a, b) => a.number.localeCompare(b.number))
  const codes = ['8', ...refs.map((r) => r.number)]
  const parentOf = (code: string) => codes.filter((c) => c !== code && code.startsWith(c)).sort((a, b) => b.length - a.length)[0]
  const specialClass: PCGAccount = { code: '8', label: chartLabel('Comptes spéciaux') }
  return [specialClass, ...refs.map((r) => ({ code: r.number, label: chartLabel(r.label), parentCode: parentOf(r.number) }))]
}

const CLASS_8 = specialAccounts()

/** The accounts Kledg seeds: the list of PCG art. 1121-1 (@kledg/law) and class 8. */
export const PCG_ACCOUNTS: PCGAccount[] = [...listAccounts(), ...CLASS_8]

/**
 * Detailed accounts (more than 4 digits) that Kledg posts to itself, so every
 * chart has them even without the optional accounts: deductible VAT on fixed
 * assets and on other goods and services, collected VAT (invoices and expense
 * reports, lib/invoices/posting-plan.ts, lib/expense-reports): 44562, 44566
 * and 44571, the subdivisions `Pcg_1214_44.compteDeTaxe` of @kledg/law names (PCG art.
 * 1214-44 and list of accounts).
 */
export const KLEDG_POSTING_ACCOUNTS: readonly string[] = [Taxe.DeductibleSurImmobilisations(UNIT), Taxe.DeductibleSurAutresBiensEtServices(UNIT), Taxe.Collectee(UNIT)].map(
  (taxe) => listedOrNull(compteDeTaxe({ taxeIn: taxe }).subdivision)?.number as string,
)

/** Class 8 and accounts of more than 4 digits are optional in a chart, except KLEDG_POSTING_ACCOUNTS. */
export function isOptionalPcgAccount(code: string): boolean {
  if (KLEDG_POSTING_ACCOUNTS.includes(code)) return false
  return code.startsWith('8') || code.length > 4
}
