/**
 * The renvois at the foot of the balance sheet (pure; inputs in cents, boxes
 * in whole euros): each « dont » box is a part of a poste of the bilan, and
 * the tables of @kledg/law round it and check that it fits in its poste.
 *
 * Régime simplifié, 2033-A-SD (form2033ABalanceSheet, options `renvois`
 * and `fixedAssets`; A33_RENVOIS): 193, the financial fixed assets due
 * within one year; 197, the receivables due in more than one year; 199, the
 * associés' current accounts in debit; 195, the debts due in more than one
 * year; 182, the cost of the fixed assets acquired or created in the
 * exercice; 184, their sale price when disposed of (box 584 of the
 * 2033-C-SD). And box 018 of the 2033-B-SD, ticked when the form is filed
 * for the impôt sur le revenu (form2033BAccountingResult, option
 * `incomeTaxReturn`): never for the companies Kledg prepares a liasse for,
 * which are at the impôt sur les sociétés.
 *
 * Régime réel normal, 2050-SD and 2051-SD (form2050Assets and
 * form2051Liabilities, option `renvois`; T2050_RENVOIS, T2051_RENVOIS): CP,
 * the net financial fixed assets due within one year; CR, the receivables
 * due in more than one year; 1B to 1E and EF, revaluation and special
 * reserves; EG, the debts and deferred income due within one year; EH, the
 * bank overdrafts and credit balances of banks.
 *
 * What Kledg reads: the boxes of the bilan (the company's layout), the
 * maturities of the annexe (lib/annexe/maturities.ts: a deposit, 275, is
 * due in more than one year; loans granted and receivables tied to
 * participations, 267, 268, 274, 276, have no schedule; every other
 * receivable, customers, State, associés, prepaid expenses, is due within
 * the year; the debts by the answer of the annexe or the loan register),
 * the partners' current account (455, currentAccountAccounts of @kledg/law)
 * and the accounts the law puts on line VG of the 2057-SD alone, the
 * overdrafts of 51 (liasseTableLines). The revaluation reserves are not
 * followed: to fill by hand.
 *
 * Régime réel normal, 2053-SD (form2053Result, option `renvois`;
 * form2053RenvoiAccounts): the accounts of each renvoi come from the law.
 * An unconditional renvoi (HP 6122, HQ 6125, A2 646) takes the balance of
 * its accounts; a conditional one (only part of the balance goes there, by
 * a fact the account does not tell: HY, HX, RC, RD, A3, A4, A5, A8 to A11,
 * HS) is to fill by hand with the balance as a figure to start from, or
 * zero when its accounts have no balance; a renvoi no account bears (HO,
 * 1G, 1H, 1J, 1K, 2025 A1) is to fill by hand. Each is checked against the
 * poste of the 2052-SD or 2053-SD it is part of, when the company's layout
 * of the income statement holds that poste.
 */

import { currentAccountAccounts, form2033ABalanceSheet, form2033BAccountingResult, form2050Assets, form2051Liabilities, form2053RenvoiAccounts, form2053Result, liasseTableLines, type PartsOfBoxes } from '@kledg/law'
import type { AccountYear } from '@/lib/annexe/build-annexe'
import type { ComputedMaturities } from '@/lib/annexe/maturities'
import { formatCentsFr } from '@/lib/utils/money'
import { answered as answeredGrid, centsAt, type LiasseAnswers } from './answers'
import { amount, cell, check, eurosAmount, field, flag, lawForm, liasseDay, manual, type LiasseCell, type LiasseCheck, type LiasseForm } from './cells'
import { renvoi2053Label } from './renvois-2053'

export interface RenvoisInput {
  /** The boxes of the bilan of the company's layout, in cents (brut and depreciation columns of the actif, the passif). */
  sheetBoxes: Readonly<Record<string, number>>
  /** Balances of the accounts of the year (opening included). */
  accounts: readonly AccountYear[]
  /** Maturities of the receivables Kledg tells from the books (receivableMaturities). */
  receivables: ComputedMaturities
  /** Part of the debts due in more than one year: the answer of the annexe, or the loan register; null when not known. */
  debtsOverOneYearCents: number | null
  /** Régime simplifié: the fixed assets acquired or created in the exercice and the sale price of those disposed of; null when not read. */
  fixedAssets?: { acquisitionsCents: number; disposalsSalePriceCents: number } | null
}

const balanceOf = (a: AccountYear) => a.openingCents + a.debitCents - a.creditCents
const matches = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p))

/** The boxes of `sheetBoxes` a table takes: a box it refuses (a total it computes, a box of another table) is left out. */
function takenBoxes(sheetBoxes: Readonly<Record<string, number>>, takes: (box: string) => void): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [box, cents] of Object.entries(sheetBoxes)) {
    try {
      takes(box)
      out[box] = cents
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
    }
  }
  return out
}

/** The checks of the parts that do not fit in their poste. */
function partChecks(form: string, parts: PartsOfBoxes<string> | undefined, computed: ReadonlySet<string>): LiasseCheck[] {
  return (parts?.parts ?? [])
    .filter((p) => computed.has(p.box))
    .map((p) =>
      check(
        `${form}-${p.box}`,
        `Case ${p.box} comprise dans ${p.partOf.map((b) => b.replace(/^-/, '− ')).join(' + ').replaceAll('+ − ', '− ')}`,
        p.within,
        `La case ${p.box} (${p.amount} €) dépasse le poste dont elle fait partie (${p.partOfAmount} €) : vérifiez les comptes du poste dans la présentation du bilan.`,
      ),
    )
}

const MATURITY_NOTE = 'Échéances lues comme dans l’annexe : les dépôts et cautionnements versés (275) sont à plus d’un an, les autres créances (clients, État, associés, charges constatées d’avance) à un an au plus.'

/** 193 and CP: the financial fixed assets due within one year; zero when Kledg holds no loan granted nor receivable tied to participations, whose schedule it does not know. */
function financialWithinYear(box: string, label: string, receivables: ComputedMaturities): { cell: LiasseCell; cents: number | null } {
  if (receivables.uncovered.length > 0) {
    return { cell: manual(box, label, `Kledg ne connaît pas l’échéancier des comptes ${receivables.uncovered.join(', ')} (prêts, créances rattachées à des participations) : indiquez la part à un an au plus.`), cents: null }
  }
  return { cell: cell(box, label, eurosAmount(0), 'books', { note: `Aucun prêt ni créance rattachée à des participations ; ${MATURITY_NOTE.charAt(0).toLowerCase()}${MATURITY_NOTE.slice(1)}` }), cents: 0 }
}

/** Renvois (1) to (5) of the 2033-A-SD and box 018 of the 2033-B-SD (régime simplifié). */
export function buildRenvois2033A(input: RenvoisInput, millesime: number): LiasseForm {
  const boxes = takenBoxes(input.sheetBoxes, (box) => form2033ABalanceSheet({ millesime, boxes: { [box]: 0 } }))
  const partners = currentAccountAccounts().partners.number
  const partnerAccounts = input.accounts.filter((a) => a.code.startsWith(partners) && balanceOf(a) > 0)
  const partnerDebitCents = partnerAccounts.reduce((s, a) => s + balanceOf(a), 0)
  const financial = financialWithinYear('193', "Dont immobilisations financières à moins d'un an", input.receivables)
  const renvois: Record<string, number> = { '197': 0, '199': partnerDebitCents }
  if (financial.cents !== null) renvois['193'] = financial.cents
  if (input.debtsOverOneYearCents !== null) renvois['195'] = input.debtsOverOneYearCents
  const law = lawForm(
    form2033ABalanceSheet({ millesime, boxes, renvois, ...(input.fixedAssets ? { fixedAssets: { acquisitionsCostCents: input.fixedAssets.acquisitionsCents, disposalsSalePriceCents: input.fixedAssets.disposalsSalePriceCents } } : {}) }),
    '2033-A-SD',
  )
  const parts = law.renvois!.lines
  const cells: LiasseCell[] = [
    financial.cents === null ? financial.cell : { ...financial.cell, value: eurosAmount(parts['193']) },
    cell('197', "Dont créances à plus d'un an", eurosAmount(parts['197']), 'books', { note: MATURITY_NOTE }),
    cell('199', "Dont compte courant d'associés débiteurs", eurosAmount(parts['199']), 'books', {
      accounts: partnerAccounts.map((a) => a.code),
      note: `Soldes débiteurs des comptes courants d'associés (${partners}).`,
    }),
    input.debtsOverOneYearCents === null
      ? manual('195', "Dont dettes à plus d'un an", "Part des dettes à plus d'un an à la clôture : répondez à la question de l'annexe (échéances des dettes), ou enregistrez les emprunts dans le registre des emprunts.")
      : cell('195', "Dont dettes à plus d'un an", eurosAmount(parts['195']), 'answer', { note: "Part des dettes à plus d'un an de l'annexe (réponse ou registre des emprunts)." }),
  ]
  const fixed: LiasseCell[] = law.fixedAssets
    ? [
        cell('182', "Coût de revient des immobilisations acquises ou créées au cours de l'exercice", eurosAmount(law.fixedAssets['182']), 'books', {
          note: "Entrées de l'exercice aux comptes d'immobilisations brutes (production immobilisée comprise), hors réévaluations et virements de poste à poste.",
        }),
        cell('184', "Prix de vente hors TVA des immobilisations cédées au cours de l'exercice", eurosAmount(law.fixedAssets['184']), 'record', { note: 'Case 584 du tableau 2033-C-SD : prix des sorties enregistrées au registre des immobilisations.' }),
      ]
    : [
        manual('182', "Coût de revient des immobilisations acquises ou créées au cours de l'exercice", 'Les mouvements des immobilisations ne sont pas lus pour cet exercice.'),
        manual('184', "Prix de vente hors TVA des immobilisations cédées au cours de l'exercice", 'Case 584 du tableau 2033-C-SD.'),
      ]
  // Box 018: the companies Kledg prepares a liasse for are at the impôt sur les sociétés
  const result = lawForm(form2033BAccountingResult({ millesime, boxes: {}, incomeTaxReturn: false }), '2033-B-SD')
  const computed = new Set(Object.keys(renvois))
  return {
    id: '2033-A-renvois',
    number: '2033-A-SD',
    title: 'Bilan simplifié : renvois',
    sections: [
      { id: 'renvois', title: 'Renvois (1) à (4)', columns: null, rows: cells.map((c, i) => field(`renvoi-${i}`, c)) },
      { id: 'fixed-assets', title: 'Renvoi (5) : immobilisations', columns: null, rows: fixed.map((c, i) => field(`fixed-${i}`, c)) },
      {
        id: 'income-tax',
        title: 'Compte de résultat simplifié (2033-B-SD)',
        columns: null,
        rows: [field('box-018', cell('018', "Formulaire déposé au titre de l'IR (case à cocher)", flag(result.box018 ?? false), 'record', { note: "La société est à l'impôt sur les sociétés : la case n'est pas cochée." }))],
      },
    ],
    checks: partChecks('2033-A', law.renvois, computed),
    warnings: [],
    required: { value: true, reason: null },
  }
}

// LAW-MISSING: labels of the renvois CP, CR (2050-SD) and 1B to EH (2051-SD): formBoxLabels covers the body boxes, not the renvois, liasse 2050 cerfa n° 15949*08
/** Renvois of the 2050-SD (CP, CR) and the 2051-SD (1B to EH), régime réel normal. */
export function buildRenvois2050(input: RenvoisInput, millesime: number): LiasseForm {
  const assets = takenBoxes(input.sheetBoxes, (box) => form2050Assets({ millesime, boxes: { [box]: 0 } }))
  const liabilities = takenBoxes(input.sheetBoxes, (box) => form2051Liabilities({ millesime, boxes: { [box]: 0 }, netAssetsCents: 0 }))

  // CP and CR
  const financial = financialWithinYear('CP', "Dont part à moins d'un an des immobilisations financières nettes", input.receivables)
  const assetRenvois: Record<string, number> = { CR: 0 }
  if (financial.cents !== null) assetRenvois.CP = financial.cents
  const assetLaw = lawForm(form2050Assets({ millesime, boxes: assets, renvois: assetRenvois }), '2050-SD')
  const assetParts = assetLaw.renvois!.lines

  // EG: the debts and deferred income due within one year, the total EC less the part due in more than one year
  const ecCents = input.sheetBoxes.EC ?? null
  // EH: the overdrafts, the accounts the law puts on the line VG of the 2057-SD and not on VH (51)
  const lines2057 = lawForm(liasseTableLines({ millesime, table: '2057' }), '2057-SD').lines
  const vg = lines2057.find((l) => l.boxes[0] === 'VG')
  const vh = lines2057.find((l) => l.boxes[0] === 'VH')
  if (!vg || !vh) throw new Error(`@kledg/law gives no line VG or VH of the 2057-SD ${millesime}`)
  const overdraftRoots = vg.accounts.filter((a) => !vh.accounts.includes(a))
  const overdrafts = input.accounts.filter((a) => matches(a.code, overdraftRoots) && !matches(a.code, vg.excluded) && balanceOf(a) < 0)
  const overdraftCents = overdrafts.reduce((s, a) => s - balanceOf(a), 0)
  const liabilityRenvois: Record<string, number> = { EH: overdraftCents }
  if (ecCents !== null && input.debtsOverOneYearCents !== null) liabilityRenvois.EG = ecCents - input.debtsOverOneYearCents
  const liabilityLaw = lawForm(form2051Liabilities({ millesime, boxes: liabilities, netAssetsCents: 0, renvois: liabilityRenvois }), '2051-SD')
  const liabilityParts = liabilityLaw.renvois!.lines

  const assetCells: LiasseCell[] = [
    financial.cents === null ? financial.cell : { ...financial.cell, value: eurosAmount(assetParts.CP) },
    cell('CR', "Dont créances à plus d'un an (clients, autres créances, charges constatées d'avance)", eurosAmount(assetParts.CR), 'books', { note: MATURITY_NOTE }),
  ]
  const revaluation = 'Kledg ne suit pas les réévaluations ni la réserve spéciale des provisions pour fluctuation des cours.'
  const liabilityCells: LiasseCell[] = [
    manual('1B', 'Dont écart de réévaluation incorporé au capital', revaluation),
    manual('1C', 'Dont réserve spéciale de réévaluation (1959)', revaluation),
    manual('1D', 'Dont écart de réévaluation libre', revaluation),
    manual('1E', 'Dont réserve de réévaluation (1976)', revaluation),
    manual('EF', 'Dont réserve spéciale des provisions pour fluctuation des cours', revaluation),
    'EG' in liabilityRenvois
      ? cell('EG', "Dettes et produits constatés d'avance à moins d'un an", eurosAmount(liabilityParts.EG), 'answer', {
          note: `Total des dettes (EC, ${formatCentsFr(ecCents ?? 0)}) moins leur part à plus d'un an de l'annexe (${formatCentsFr(input.debtsOverOneYearCents ?? 0)}) ; les produits constatés d'avance sont à un an au plus.`,
        })
      : manual('EG', "Dettes et produits constatés d'avance à moins d'un an", "Part des dettes à plus d'un an à la clôture : répondez à la question de l'annexe (échéances des dettes), ou enregistrez les emprunts dans le registre des emprunts."),
    cell('EH', 'Dont concours bancaires courants, et soldes créditeurs de banques et CCP', eurosAmount(liabilityParts.EH), 'books', {
      accounts: overdrafts.map((a) => a.code),
      note: `Soldes créditeurs des comptes ${overdraftRoots.join(', ')} (ligne VG du tableau 2057-SD).`,
    }),
  ]
  return {
    id: '2050-renvois',
    number: '2050-SD et 2051-SD',
    title: 'Bilan : renvois',
    sections: [
      { id: 'assets', title: 'Bilan actif (2050-SD)', columns: null, rows: assetCells.map((c, i) => field(`assets-${i}`, c)) },
      { id: 'liabilities', title: 'Bilan passif (2051-SD)', columns: null, rows: liabilityCells.map((c, i) => field(`liabilities-${i}`, c)) },
    ],
    checks: [...partChecks('2050', assetLaw.renvois, new Set(Object.keys(assetRenvois))), ...partChecks('2051', liabilityLaw.renvois, new Set(Object.keys(liabilityRenvois)))],
    warnings: [],
    required: { value: true, reason: null },
  }
}

export interface Renvois2053Input {
  /** Balances of the accounts of the year. */
  accounts: readonly AccountYear[]
  /** The boxes of the income statement of the company's layout (2052-SD and 2053-SD), in cents. */
  incomeBoxes: Readonly<Record<string, number>>
  /** What the user typed for the liasse: the part of each account of a conditional renvoi (grid conditional2053). */
  answers: LiasseAnswers
}

/** Renvois (1) to (14) of the 2053-SD, régime réel normal: the accounts of each from form2053RenvoiAccounts of @kledg/law. */
export function buildRenvois2053(input: Renvois2053Input, millesime: number): LiasseForm {
  const law = lawForm(form2053RenvoiAccounts({ millesime }), '2053-SD')
  const labelOf = (box: string) => renvoi2053Label(box, millesime)
  const { answers } = input
  // A charge (class 6) in debit, an income (class 7) in credit
  const amountOf = (a: AccountYear) => (a.code.startsWith('7') ? -balanceOf(a) : balanceOf(a))
  const renvois: Record<string, number> = {}
  const cells: LiasseCell[] = law.renvois.map((r) => {
    const label = labelOf(r.box)
    if (r.accounts.length === 0) return manual(r.box, label, 'Aucun compte du plan comptable ne porte ce renvoi : indiquez le montant.')
    const read = input.accounts.filter((a) => matches(a.code, r.accounts) && amountOf(a) !== 0)
    const cents = read.reduce((sum, a) => sum + amountOf(a), 0)
    const roots = r.accounts.join(', ')
    if (r.conditional && cents !== 0) {
      if (answeredGrid(answers, 'conditional2053') && r.accounts.some((a) => answers.conditional2053?.[r.box]?.[a] !== undefined)) {
        const typed = r.accounts.reduce((sum, a) => sum + centsAt(answers, 'conditional2053', r.box, a), 0)
        renvois[r.box] = typed
        return cell(r.box, label, eurosAmount(0), 'answer', { accounts: read.map((a) => a.code), note: `Part saisie dans les saisies de la liasse, sur ${formatCentsFr(cents)} aux comptes ${roots}.` })
      }
      return manual(r.box, label, `Seule une partie du solde des comptes ${roots} va dans ce renvoi : indiquez la part dans les saisies de la liasse (2053-SD). Le solde est proposé comme point de départ.`, amount(cents, liasseDay(millesime)))
    }
    renvois[r.box] = cents
    return cell(r.box, label, eurosAmount(cents), 'books', {
      accounts: read.map((a) => a.code),
      note: r.conditional ? `Aucun solde aux comptes ${roots}.` : `Solde des comptes ${roots}.`,
    })
  })
  // The postes the renvois are part of, when the layout holds them (a box the table does not take is left out)
  const partOf = takenBoxes(input.incomeBoxes, (box) => form2053Result({ millesime, boxes: {}, renvois: { [box]: 0 } as Record<string, number> }))
  for (const box of Object.keys(partOf)) if (box in renvois || law.renvois.some((r) => r.box === box)) delete partOf[box]
  const result = lawForm(form2053Result({ millesime, boxes: {}, renvois: { ...partOf, ...renvois } }), '2053-SD')
  const parts = result.renvois?.lines ?? {}
  const shown = cells.map((c) => (c.box && c.box in renvois ? { ...c, value: eurosAmount(parts[c.box as keyof typeof parts] ?? 0) } : c))
  // A check only when every poste the renvoi is part of is known: a box of the layout, or a renvoi Kledg computed
  const known = new Set([...Object.keys(partOf), ...Object.keys(renvois)])
  const checked = result.renvois ? { ...result.renvois, parts: result.renvois.parts.filter((p) => p.partOf.every((b) => known.has(b.replace(/^-/, '')))) } : undefined
  return {
    id: '2053-renvois',
    number: '2053-SD',
    title: 'Compte de résultat : renvois',
    sections: [{ id: 'renvois', title: 'Renvois (1) à (14)', columns: null, rows: shown.map((c, i) => field(`renvoi-${i}`, c)) }],
    checks: partChecks('2053', checked, new Set(Object.keys(renvois))),
    warnings: [],
    required: { value: true, reason: null },
  }
}
