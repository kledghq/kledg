/**
 * Form 2058-B-SD 2026, "Déficits, indemnités pour congés à payer et
 * provisions non déductibles" (régime réel normal), on plain values (pure):
 * - cadre I, suivi des déficits (K4 to YK): deficits.ts, from the impôt sur
 *   les sociétés worksheet (CGI art. 209, I);
 * - cadre II (ZT): the dotations of the exercice of the paid-leave rights
 *   acquired by the employees, deductible under the régime of art.
 *   39-1-1° bis, 1er alinéa du CGI (the ordinary one): the credits of the
 *   year of 4282 and 4382 (dettes provisionnées pour congés à payer and
 *   their charges sociales), rounded by `cadreIIEtComposants` of the 2058-B module.
 *   A company under the option of the 2e alinéa puts them in cadre III
 *   (ZV) instead: Kledg does not hold the option, the cell says so;
 * - the consequences of the méthode par composants (art. 237 septies, the
 *   reintegration or deduction spread from its first application, box L1,
 *   and the amounts imputed and left of the three columns of the table):
 *   typed by the user (grid components2058B of answers.ts, the opening and
 *   the imputations), L1 and the net amount at the end from
 *   `cadreIIEtComposants`; untyped, L1 stays to fill by hand;
 * - cadre III: dotations and reprises of the year of the provisions the
 *   register marks non deductible (CGI art. 39, 1-5° and 39, 2), in the
 *   slots of the form (8X to 9C for provisions pour risques et charges, 9D
 *   to 9J for dépréciations; more provisions are added up in the last slot,
 *   the form asks for the detail "sur feuillet séparé"); charges à payer
 *   non déductibles (9K to 9T) are not known. Totals YN and YO go to lines
 *   WI and WU of 2058-A-SD.
 *
 * Box codes: form n° 2058-B-SD 2026 and notice n° 2032-NOT-SD.
 */

import * as F2058B2025 from '@kledg/law/F2050_2025_2058_b'
import * as F2058B2026 from '@kledg/law/F2050_2026_2058_b'
import * as F2058B from '@kledg/law/F2050_2058_b'
import { millesimeIn } from '@/lib/law/millesime'
import { money, UNIT } from '@kledg/law/valeurs'
import type { AccountYear } from '@/lib/annexe/build-annexe'
import { amount, cell, eurosAmount, field, lawEuros, lawModule, manual, sumCells, type LiasseCell, type LiasseForm, type LiasseRow, liasseDay } from './cells'
import { deficitsSection, type DeficitsInput } from './deficits'
import type { ProvisionRegisterItem } from './provisions'
import { centsAt, rowAnswered, type LiasseAnswers } from './answers'

// LAW-IN-KLEDG: the millésimes of the 2058-B-SD held (2025 and 2026), each to its module, for `casesDuCadreIII`, whose NatureDuCadreIII and CasesDuCadreIII differ by millésime (F2050_2058_b dispatches the others)
const CASES_2058B = { 2025: { NatureDuCadreIII: F2058B2025.NatureDuCadreIII, casesDuCadreIII: F2058B2025.casesDuCadreIII }, 2026: { NatureDuCadreIII: F2058B2026.NatureDuCadreIII, casesDuCadreIII: F2058B2026.casesDuCadreIII } }
const module2058B = (millesime: number) => lawModule(CASES_2058B, millesime, '2058-B-SD')

/** A kind of non-deductible provision or accrued charge of cadre III, as `NatureDuCadreIII` of the module names it. */
type ProvisionKind = 'CongesAPayer' | 'ProvisionsPourRisquesEtCharges' | 'ProvisionsPourDepreciation' | 'ChargesAPayer'
const KINDS: readonly ProvisionKind[] = ['CongesAPayer', 'ProvisionsPourRisquesEtCharges', 'ProvisionsPourDepreciation', 'ChargesAPayer']

/** The dotation and reprise boxes cadre III prints for a kind, in the order of the table: `casesDuCadreIII` of the 2058-B module. */
function slotsOf(kind: ProvisionKind, millesime: number): ReadonlyArray<[string, string]> {
  const m = module2058B(millesime)
  const box = (c: { tag: string }) => c.tag.replace(/^Case/, '')
  return m.casesDuCadreIII({ natureIn: m.NatureDuCadreIII[kind](UNIT) }).lignes.map((l) => [box(l.dotation), box(l.reprise)] as [string, string])
}

export interface Form2058BInput {
  deficits: DeficitsInput | null
  deficitsWhy: string
  register: readonly ProvisionRegisterItem[]
  /** The accounts of the year (opening, debits, credits): the paid-leave dotations of ZT. */
  accounts?: readonly AccountYear[]
  /** What the user typed for the liasse: the components table (grid components2058B). */
  answers?: LiasseAnswers
}

// LAW-MISSING: the accounts of the paid-leave rights of box ZT of the 2058-B-SD (notice 2032-NOT-SD; PCG 4282 dettes provisionnées pour congés à payer, 4382 charges sociales sur congés à payer); no function of @kledg/law lists them
const PAID_LEAVE_ACCOUNTS = ['4282', '4382']

/** The provisions of a kind in the slots of the form: one per slot, the rest added up in the last one. */
function slotRows(prefix: string, items: readonly ProvisionRegisterItem[], slots: ReadonlyArray<[string, string]>, empty: string, cents: Record<string, number>, millesime: number): LiasseRow[] {
  return slots.map(([dotationBox, repriseBox], i) => {
    const last = i === slots.length - 1
    const here = last ? items.slice(i) : items.slice(i, i + 1)
    if (here.length === 0) {
      return { id: `${prefix}-${i}`, label: empty, cells: [cell(dotationBox, 'Dotation de l\'exercice', amount(0, liasseDay(millesime)), 'record'), cell(repriseBox, "Reprises sur l'exercice", amount(0, liasseDay(millesime)), 'record')] }
    }
    const dotation = here.reduce((s, p) => s + Math.max(p.movementCents, 0), 0)
    const reprise = here.reduce((s, p) => s + Math.max(-p.movementCents, 0), 0)
    cents[dotationBox] = dotation
    cents[repriseBox] = reprise
    const label = here.length === 1 ? here[0].label : `${here.length} provisions (détail sur feuillet séparé) : ${here.map((p) => p.label).join(', ')}`
    const accounts = [...new Set(here.map((p) => p.accountCode))]
    return {
      id: `${prefix}-${i}`,
      label,
      cells: [
        cell(dotationBox, "Dotation de l'exercice", amount(dotation, liasseDay(millesime)), 'record', { accounts, note: 'Provision marquée non déductible dans le registre des provisions.' }),
        cell(repriseBox, "Reprises sur l'exercice", amount(reprise, liasseDay(millesime)), 'record', { accounts }),
      ],
    }
  })
}

export function buildForm2058B(input: Form2058BInput, millesime: number): LiasseForm {
  const deficits = deficitsSection('deficits', 'I. Suivi des déficits', 'normal', input.deficits, input.deficitsWhy, millesime)
  const nonDeductible = input.register.filter((p) => !p.taxDeductible && p.movementCents !== 0)
  const risks = nonDeductible.filter((p) => p.category === 'RISK_CHARGE')
  const impairments = nonDeductible.filter((p) => p.category !== 'RISK_CHARGE')

  const [[paidLeaveDotation, paidLeaveReprise]] = slotsOf('CongesAPayer', millesime)
  const paidLeave: LiasseRow = {
    id: 'paid-leave',
    label: 'Indemnités pour congés à payer, charges sociales et fiscales correspondantes non déductibles (article 39-1-1° bis, 2e alinéa du CGI)',
    cells: [
      manual(paidLeaveDotation, "Dotation de l'exercice", "Seulement pour les entreprises placées sous le régime optionnel de l'article 39-1-1° bis, 2e alinéa du CGI."),
      manual(paidLeaveReprise, "Reprises sur l'exercice", `Voir la case ${paidLeaveDotation}.`),
    ],
  }
  const accruals: LiasseRow[] = slotsOf('ChargesAPayer', millesime).map(([d, r], i) => ({
    id: `accrual-${i}`,
    label: 'Charges à payer non déductibles',
    cells: [manual(d, "Dotation de l'exercice", "Kledg ne sait pas quelles charges à payer ne sont pas déductibles : ajoutez-les s'il y en a."), manual(r, "Reprises sur l'exercice", 'Voir la dotation.')],
  }))
  const cents: Record<string, number> = {}
  const rows: LiasseRow[] = [
    paidLeave,
    ...slotRows('risks', risks, slotsOf('ProvisionsPourRisquesEtCharges', millesime), 'Provisions pour risques et charges (aucune non déductible au registre)', cents, millesime),
    ...slotRows('impairments', impairments, slotsOf('ProvisionsPourDepreciation', millesime), 'Provisions pour dépréciation (aucune non déductible au registre)', cents, millesime),
    ...accruals,
  ]
  const column = (i: number) => rows.map((r) => r.cells[i])
  // YN and YO: `provisionsNonDeductibles` on the boxes of every slot of cadre III, in the order of the table
  const slots = KINDS.flatMap((kind) => slotsOf(kind, millesime))
  const boxCents = (box: string) => money(cents[box] ?? 0, `2058-B-SD ${box}`)
  const r = F2058B.provisionsNonDeductibles({ millesimeIn: millesimeIn(F2058B, millesime, '2058-B-SD'), dotationsIn: slots.map(([d]) => boxCents(d)), reprisesIn: slots.map(([, re]) => boxCents(re)) })
  const law = { lines: { YN: lawEuros(r.ligneYn), YO: lawEuros(r.ligneYo) } }
  const yn = { ...sumCells('YN', "Total des dotations, à reporter ligne WI du tableau n° 2058-A-SD", column(0), 'record'), value: eurosAmount(law.lines.YN) }
  const yo = { ...sumCells('YO', 'Total des reprises, à reporter ligne WU du tableau n° 2058-A-SD', column(1), 'record'), value: eurosAmount(law.lines.YO) }
  rows.push({ id: 'totals', label: 'Totaux', total: true, cells: [yn, yo] })

  // ZT: the credits of the year of the paid-leave accounts, rounded to the euro (`cadreIIEtComposants` of the 2058-B module)
  const leaveAccounts = (input.accounts ?? []).filter((a) => PAID_LEAVE_ACCOUNTS.some((p) => a.code.startsWith(p)))
  const leaveDotationsCents = leaveAccounts.reduce((s, a) => s + Math.max(a.creditCents, 0), 0)
  // L1 and the net amount at the end of the components table: what the user typed of the opening and the imputations (grid components2058B)
  const answers = input.answers ?? {}
  const componentsTyped = rowAnswered(answers, 'components2058B', 'components')
  const componentsOpeningCents = centsAt(answers, 'components2058B', 'components', 'opening')
  const componentsImputationsCents = centsAt(answers, 'components2058B', 'components', 'imputations')
  const leaveLaw = F2058B.cadreIIEtComposants({
    millesimeIn: millesimeIn(F2058B, millesime, '2058-B-SD'),
    dotationsCongesPayesIn: money(leaveDotationsCents),
    montantAuDebutIn: money(componentsTyped ? componentsOpeningCents : 0),
    imputationsIn: money(componentsTyped ? componentsImputationsCents : 0),
  })
  const leave = { lines: { ZT: lawEuros(leaveLaw.ligneZt), L1: lawEuros(leaveLaw.ligneL1) }, componentsNetClosing: lawEuros(leaveLaw.montantNetALaFin) }
  const ztLabel = "Montant déductible correspondant aux droits acquis par les salariés (article 39-1-1° bis, 1er alinéa du CGI), dotations de l'exercice"
  const zt: LiasseCell = input.accounts
    ? cell('ZT', ztLabel, eurosAmount(leave.lines.ZT), 'books', {
        accounts: leaveAccounts.filter((a) => a.creditCents !== 0).map((a) => a.code),
        note: `Dotations de l'exercice aux comptes ${PAID_LEAVE_ACCOUNTS.join(' et ')}. Ajoutez les taxes sur les salaires correspondantes s'il y en a. Sous l'option de l'article 39-1-1° bis, 2e alinéa, ces dotations ne sont pas déductibles : portez-les en ${paidLeaveDotation} et laissez ZT à zéro.`,
      })
    : manual('ZT', ztLabel, 'Seulement pour les entreprises placées sous ce régime.')
  const l1Label = 'Conséquences de la méthode par composants (art. 237 septies du CGI) : montant de la réintégration ou de la déduction'
  const components: LiasseCell[] = componentsTyped
    ? [
        cell('L1', l1Label, eurosAmount(leave.lines.L1), 'answer', { note: "Montant au début de l'exercice saisi dans les saisies de la liasse (tableau de la méthode par composants), positif pour une réintégration, négatif pour une déduction." }),
        cell(null, "Imputations de l'exercice", amount(componentsImputationsCents, liasseDay(millesime)), 'answer', { note: 'Saisi dans les saisies de la liasse ; le formulaire n’imprime que la case L1.' }),
        cell(null, "Montant net à la fin de l'exercice", eurosAmount(leave.componentsNetClosing), 'answer', { note: 'Montant au début de l’exercice diminué des imputations de l’exercice.' }),
      ]
    : [manual('L1', l1Label, "Seulement pour la première application de la méthode par composants : saisissez le montant au début de l'exercice et les imputations dans les saisies de la liasse (tableau 2058-B-SD).")]
  const dotations = risks.concat(impairments).reduce((s, p) => s + Math.max(p.movementCents, 0), 0)
  const reprises = risks.concat(impairments).reduce((s, p) => s + Math.max(-p.movementCents, 0), 0)
  return {
    id: '2058-B',
    number: '2058-B-SD',
    title: 'Déficits, indemnités pour congés à payer et provisions non déductibles',
    sections: [
      deficits,
      {
        id: 'paid-leave-deductible',
        title: 'II. Indemnités pour congés à payer, charges sociales et fiscales correspondantes',
        columns: null,
        rows: [field('zt', zt)],
      },
      { id: 'non-deductible', title: "III. Provisions et charges à payer, non déductibles pour l'assiette de l'impôt", columns: ["Dotation de l'exercice", "Reprises sur l'exercice"], rows },
      { id: 'components', title: 'Conséquences de la méthode par composants', columns: null, rows: components.map((c, i) => field(`components-${i}`, c)) },
    ],
    checks: [],
    warnings: [
      ...(dotations > 0 ? ['Les dotations non déductibles (YN) se réintègrent ligne WI du 2058-A-SD : la page Impôt sur les sociétés réintègre celles des provisions marquées non déductibles ; ajoutez-y à la main les charges à payer non déductibles.'] : []),
      ...(reprises > 0 ? ['Les reprises de provisions non déductibles (YO), déjà taxées, se déduisent ligne WU du 2058-A-SD : la page Impôt sur les sociétés déduit celles des provisions marquées non déductibles.'] : []),
    ],
    required: { value: true, reason: null },
  }
}
