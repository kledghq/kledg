/**
 * The renvois at the foot of the balance sheet (pure; inputs in cents, boxes
 * in whole euros): each « dont » box is a part of a poste of the bilan, and
 * the tables of @kledg/law round it and check that it fits in its poste.
 *
 * Régime simplifié, 2033-A-SD (`renvois` and
 * `immobilisationsAcquisesEtCedees` of the 2033-A module; A33_RENVOIS): 193, the financial fixed assets due
 * within one year; 197, the receivables due in more than one year; 199, the
 * associés' current accounts in debit; 195, the debts due in more than one
 * year; 182, the cost of the fixed assets acquired or created in the
 * exercice; 184, their sale price when disposed of (box 584 of the
 * 2033-C-SD). And box 018 of the 2033-B-SD, ticked when the form is filed
 * for the impôt sur le revenu (`formulaireDeposeAuTitreDeLIR` of the
 * 2033-B module): never for the companies Kledg prepares a liasse for,
 * which are at the impôt sur les sociétés.
 *
 * Régime réel normal, 2050-SD and 2051-SD (`renvois` of the 2050 and 2051
 * modules; T2050_RENVOIS, T2051_RENVOIS): CP,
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
 * the partners' current account (455, `Pcg_1214_45.comptesCourants`)
 * and the accounts the law puts on line VG of the 2057-SD alone, the
 * overdrafts of 51 (`lignesDuTableau` of the 2057 module). The revaluation reserves are not
 * followed: to fill by hand.
 *
 * Régime réel normal, 2053-SD (`renvois` and `comptesDesRenvois` of the
 * 2053 module; T2053_RENVOIS): the accounts of each renvoi come from the law.
 * An unconditional renvoi (HP 6122, HQ 6125, A2 646) takes the balance of
 * its accounts; a conditional one (only part of the balance goes there, by
 * a fact the account does not tell: HY, HX, RC, RD, A3, A4, A5, A8 to A11,
 * HS) is to fill by hand with the balance as a figure to start from, or
 * zero when its accounts have no balance; a renvoi no account bears (HO,
 * 1G, 1H, 1J, 1K, 2025 A1) is to fill by hand. Each is checked against the
 * poste of the 2052-SD or 2053-SD it is part of, when the company's layout
 * of the income statement holds that poste.
 */

import { comptesCourants } from '@kledg/law/Pcg_1214_45'
import * as F2033A2025 from '@kledg/law/F2033_2025_2033_a'
import * as F2033A2026 from '@kledg/law/F2033_2026_2033_a'
import * as F2033B2025 from '@kledg/law/F2033_2025_2033_b'
import * as F2033B2026 from '@kledg/law/F2033_2026_2033_b'
import * as F2050_2025 from '@kledg/law/F2050_2025_2050'
import * as F2050_2026 from '@kledg/law/F2050_2026_2050'
import * as F2051_2025 from '@kledg/law/F2050_2025_2051'
import * as F2051_2026 from '@kledg/law/F2050_2026_2051'
import * as F2057_2025 from '@kledg/law/F2050_2025_2057'
import * as F2057_2026 from '@kledg/law/F2050_2026_2057'
import { money, type Money } from '@kledg/law/valeurs'
import type { AccountYear } from '@/lib/annexe/build-annexe'
import type { ComputedMaturities } from '@/lib/annexe/maturities'
import { formatCentsFr } from '@/lib/utils/money'
import { answered as answeredGrid, centsAt, type LiasseAnswers } from './answers'
import { amount, cell, check, eurosAmount, field, flag, lawEuros, lawModule, liasseDay, manual, type LiasseCell, type LiasseCheck, type LiasseForm } from './cells'
import { F2053, renvoi2053Label, renvois2053Accounts } from './renvois-2053'
import { liasseLineOf } from './table-lines'

// LAW-IN-KLEDG: the millésimes of the 2033-A-SD, 2033-B-SD, 2050-SD, 2051-SD and 2057-SD held (2025 and 2026), each to its module
const F2033A = { 2025: { immobilisationsAcquisesEtCedees: F2033A2025.immobilisationsAcquisesEtCedees, renvois: F2033A2025.renvois }, 2026: { immobilisationsAcquisesEtCedees: F2033A2026.immobilisationsAcquisesEtCedees, renvois: F2033A2026.renvois } }
const F2033B = { 2025: { formulaireDeposeAuTitreDeLIR: F2033B2025.formulaireDeposeAuTitreDeLIR }, 2026: { formulaireDeposeAuTitreDeLIR: F2033B2026.formulaireDeposeAuTitreDeLIR } }
const F2050 = { 2025: { renvois: F2050_2025.renvois }, 2026: { renvois: F2050_2026.renvois } }
const F2051 = { 2025: { bilanPassif: F2051_2025.bilanPassif, casesDuTableau: F2051_2025.casesDuTableau, renvois: F2051_2025.renvois }, 2026: { bilanPassif: F2051_2026.bilanPassif, casesDuTableau: F2051_2026.casesDuTableau, renvois: F2051_2026.renvois } }
const F2057 = { 2025: { lignesDuTableau: F2057_2025.lignesDuTableau }, 2026: { lignesDuTableau: F2057_2026.lignesDuTableau } }

/** The boxes a "dont" box is part of, in the order of the form ('-042': less box 042). */
type PartsSpec = Readonly<Record<string, readonly string[]>>

// LAW-IN-KLEDG: the boxes each renvoi of the 2033-A-SD, 2050-SD, 2051-SD and 2053-SD is part of, as the forms of 2025 and 2026 print them (liasse 2033 cerfa 15948, liasse 2050 cerfa 15949); the `renvois` scopes take those boxes but do not list them
/** 2033-A-SD: 193 in the net financial fixed assets (040 − 042), 197 in the net receivables (068 − 070 + 072 − 074), 199 in the net other receivables (072 − 074), 195 in the debts (156 to 175, without the deferred income 174). */
const A33_RENVOIS: PartsSpec = {
  '193': ['040', '-042'], '197': ['068', '-070', '072', '-074'], '199': ['072', '-074'], '195': ['156', '164', '166', '172', '173', '175'],
}
/** 2050-SD: CP in the net financial fixed assets (CS to BI), CR in the net receivables (BX, BZ, CH). */
const T2050_RENVOIS: PartsSpec = {
  CP: ['CS', '-CT', 'CU', '-CV', 'BB', '-BC', 'BD', '-BE', 'BF', '-BG', 'BH', '-BI'],
  CR: ['BX', '-BY', 'BZ', '-CA', 'CH', '-CI'],
}
/** 2051-SD: 1B in DA; 1C, 1D, 1E in DC; EF in DD and DF; EG in EC (total IV); EH in DU. */
const T2051_RENVOIS: PartsSpec = { '1B': ['DA'], '1C': ['DC'], '1D': ['DC'], '1E': ['DC'], EF: ['DD', 'DF'], EG: ['EC'], EH: ['DU'] }
/** 2053-SD, millésime 2026: the boxes of the 2052-SD (or HH, or another renvoi) each renvoi is part of. */
const T2053_RENVOIS: PartsSpec = {
  HO: ['FQ'], HY: ['FR'], '1G': ['FR'], HP: ['FW'], HQ: ['FW'], '1H': ['GF'], '1J': ['GJ', 'GK', 'GL'], '1K': ['GR'],
  HX: ['FW', 'HH'], RC: ['HH'], RD: ['HH'], A2: ['FZ'], A5: ['A2'], A3: ['FQ'], A4: ['GE'], A8: ['A2'], A10: ['A8'], A11: ['A8'], HS: ['GA'],
}
/** 2053-SD, millésime 2025: HG instead of HH; A1 in FP; A6 and A9 in A2, A7 and A8 in A6. */
const T2053_RENVOIS_2025: PartsSpec = {
  HO: ['FQ'], HY: ['FR'], '1G': ['FR'], HP: ['FW'], HQ: ['FW'], '1H': ['GF'], '1J': ['GJ', 'GK', 'GL'], '1K': ['GR'],
  HX: ['FW', 'HG'], RC: ['HG'], RD: ['HG'], A1: ['FP'], A2: ['FZ'], A5: ['A2'], A3: ['FQ'], A4: ['GE'], A6: ['A2'], A9: ['A2'], HS: ['GA'], A7: ['A6'], A8: ['A6'],
}

/** A "dont" box, rounded to the euro, and whether it fits in the boxes it is part of. */
interface PartOfBox {
  box: string
  amount: number
  partOf: readonly string[]
  partOfAmount: number
  within: boolean
}
interface PartsOfBoxes {
  lines: Record<string, number>
  parts: PartOfBox[]
}

/** The boxes of the spec, the parts and the boxes they are part of. */
const specBoxes = (spec: PartsSpec) => [...new Set([...Object.keys(spec), ...Object.values(spec).flat().map((b) => b.replace(/^-/, ''))])]

/** The input the `renvois` scopes give a box: 'HO' to 'ligneHoIn', '1G' to 'ligne1gIn', 'A10' to 'ligneA10In'. */
const scopeInput = (box: string) => `ligne${box.charAt(0).toUpperCase()}${box.slice(1).toLowerCase()}In`

/**
 * Runs the `renvois` scope of a form on the boxes of `spec`: `value` gives
 * each box (the parts and the boxes they are part of), zero when absent;
 * each part comes back rounded, with the amount of its boxes and whether it fits.
 */
function partsOfBoxes(
  spec: PartsSpec,
  value: (box: string) => Money,
  run: (input: never) => { renvois: readonly { caseDuRenvoi: { tag: string }; montant: Money; montantDeLaCase: Money; comprise: boolean }[] },
): PartsOfBoxes {
  const input = Object.fromEntries(specBoxes(spec).map((box) => [scopeInput(box), value(box)]))
  const parts = run(input as never).renvois.map((p): PartOfBox => {
    const box = p.caseDuRenvoi.tag.replace(/^Ligne/, '')
    return { box, amount: lawEuros(p.montant), partOf: spec[box] ?? [], partOfAmount: lawEuros(p.montantDeLaCase), within: p.comprise }
  })
  return { lines: Object.fromEntries(parts.map((p) => [p.box, p.amount])), parts }
}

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

/** The checks of the parts that do not fit in their poste. */
function partChecks(form: string, parts: PartsOfBoxes | undefined, computed: ReadonlySet<string>): LiasseCheck[] {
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

/**
 * EC, total IV of the 2051-SD (the debts), from the boxes of the company's
 * layout: `bilanPassif` of the 2051 module on the groups of boxes of
 * `casesDuTableau` (each run of amount boxes up to the total that adds it),
 * as the renvoi EG is checked against it.
 */
function totalIV(millesime: number, sheetBoxes: Readonly<Record<string, number>>): Money {
  const m = lawModule(F2051, millesime, '2051-SD')
  const groups: string[][] = [[]]
  for (const c of m.casesDuTableau({}).cases) {
    if (c.role.tag === 'Total') groups.push([])
    else if (c.role.tag !== 'Dont') groups.at(-1)!.push(c.caseDuTableau.tag.replace(/^Case/, ''))
  }
  const [equity, otherEquity, provisions, debts, [ed]] = groups.map((g) => g.map((box) => money(sheetBoxes[box] ?? 0, `2051-SD ${box}`)))
  if (!equity || !otherEquity || !provisions || !debts || ed === undefined) throw new Error(`The 2051 module gives no total IV of the 2051-SD ${millesime}`)
  return m.bilanPassif({ capitauxPropresIn: equity, autresFondsPropresIn: otherEquity, provisionsIn: provisions, dettesIn: debts, ligneEdIn: ed, totalNetActifIn: money(0) }).ligneEc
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
  const partners = String(comptesCourants({}).compteDesAssocies)
  const partnerAccounts = input.accounts.filter((a) => a.code.startsWith(partners) && balanceOf(a) > 0)
  const partnerDebitCents = partnerAccounts.reduce((s, a) => s + balanceOf(a), 0)
  const financial = financialWithinYear('193', "Dont immobilisations financières à moins d'un an", input.receivables)
  const renvois: Record<string, number> = { '197': 0, '199': partnerDebitCents }
  if (financial.cents !== null) renvois['193'] = financial.cents
  if (input.debtsOverOneYearCents !== null) renvois['195'] = input.debtsOverOneYearCents
  const m2033A = lawModule(F2033A, millesime, '2033-A-SD')
  const sheetValue = (box: string) => money((box in A33_RENVOIS ? renvois[box] : input.sheetBoxes[box]) ?? 0, `2033-A-SD ${box}`)
  const renvoisLaw = partsOfBoxes(A33_RENVOIS, sheetValue, (i) => m2033A.renvois(i))
  const fixedLaw = input.fixedAssets
    ? m2033A.immobilisationsAcquisesEtCedees({ coutDeRevientDesAcquisitionsIn: money(input.fixedAssets.acquisitionsCents), ligne584In: money(input.fixedAssets.disposalsSalePriceCents) })
    : null
  const law = { renvois: renvoisLaw, fixedAssets: fixedLaw ? { '182': lawEuros(fixedLaw.ligne182), '184': lawEuros(fixedLaw.ligne184) } : null }
  const parts = law.renvois.lines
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
  const result = { box018: lawModule(F2033B, millesime, '2033-B-SD').formulaireDeposeAuTitreDeLIR({ impotSurLeRevenuIn: false }).ligne018 }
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

// LAW-MISSING: labels of the renvois CP, CR (2050-SD) and 1B to EH (2051-SD): the box labels (box-label-parts.ts) cover the body boxes, not the renvois, liasse 2050 cerfa n° 15949*08
/** Renvois of the 2050-SD (CP, CR) and the 2051-SD (1B to EH), régime réel normal. */
export function buildRenvois2050(input: RenvoisInput, millesime: number): LiasseForm {

  // CP and CR
  const financial = financialWithinYear('CP', "Dont part à moins d'un an des immobilisations financières nettes", input.receivables)
  const assetRenvois: Record<string, number> = { CR: 0 }
  if (financial.cents !== null) assetRenvois.CP = financial.cents
  const m2050 = lawModule(F2050, millesime, '2050-SD')
  const assetLaw = { renvois: partsOfBoxes(T2050_RENVOIS, (box) => money((box in T2050_RENVOIS ? assetRenvois[box] : input.sheetBoxes[box]) ?? 0, `2050-SD ${box}`), (i) => m2050.renvois(i)) }
  const assetParts = assetLaw.renvois.lines

  // EG: the debts and deferred income due within one year, the total EC less the part due in more than one year
  const ecCents = input.sheetBoxes.EC ?? null
  // EH: the overdrafts, the accounts the law puts on the line VG of the 2057-SD and not on VH (51)
  const lines2057 = lawModule(F2057, millesime, '2057-SD')
    .lignesDuTableau({})
    .lignes.map((l) => liasseLineOf('2057', l))
  const vg = lines2057.find((l) => l.boxes[0] === 'VG')
  const vh = lines2057.find((l) => l.boxes[0] === 'VH')
  if (!vg || !vh) throw new Error(`The 2057 module gives no line VG or VH of the 2057-SD ${millesime}`)
  const overdraftRoots = vg.accounts.filter((a) => !vh.accounts.includes(a))
  const overdrafts = input.accounts.filter((a) => matches(a.code, overdraftRoots) && !matches(a.code, vg.excluded) && balanceOf(a) < 0)
  const overdraftCents = overdrafts.reduce((s, a) => s - balanceOf(a), 0)
  const liabilityRenvois: Record<string, number> = { EH: overdraftCents }
  if (ecCents !== null && input.debtsOverOneYearCents !== null) liabilityRenvois.EG = ecCents - input.debtsOverOneYearCents
  const m2051 = lawModule(F2051, millesime, '2051-SD')
  const ec = totalIV(millesime, input.sheetBoxes)
  const liabilityValue = (box: string) => (box === 'EC' ? ec : money((box in T2051_RENVOIS ? liabilityRenvois[box] : input.sheetBoxes[box]) ?? 0, `2051-SD ${box}`))
  const liabilityLaw = { renvois: partsOfBoxes(T2051_RENVOIS, liabilityValue, (i) => m2051.renvois(i)) }
  const liabilityParts = liabilityLaw.renvois.lines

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

/** Renvois (1) to (14) of the 2053-SD, régime réel normal: the accounts of each from `comptesDesRenvois` of the 2053 module. */
export function buildRenvois2053(input: Renvois2053Input, millesime: number): LiasseForm {
  const law = { renvois: renvois2053Accounts(millesime) }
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
  const spec = millesime === 2025 ? T2053_RENVOIS_2025 : T2053_RENVOIS
  const specKnown = new Set(specBoxes(spec))
  const partOf = Object.fromEntries(Object.entries(input.incomeBoxes).filter(([box]) => specKnown.has(box) && !(box in renvois) && !law.renvois.some((r) => r.box === box)))
  const m2053 = lawModule(F2053, millesime, '2053-SD')
  const values: Record<string, number> = { ...partOf, ...renvois }
  const result = { renvois: partsOfBoxes(spec, (box) => money(values[box] ?? 0, `2053-SD ${box}`), (i) => m2053.renvois(i)) }
  const parts = result.renvois.lines
  const shown = cells.map((c) => (c.box && c.box in renvois ? { ...c, value: eurosAmount(parts[c.box as keyof typeof parts] ?? 0) } : c))
  // A check only when every poste the renvoi is part of is known: a box of the layout, or a renvoi Kledg computed
  const known = new Set([...Object.keys(partOf), ...Object.keys(renvois)])
  const checked = { ...result.renvois, parts: result.renvois.parts.filter((p) => p.partOf.every((b) => known.has(b.replace(/^-/, '')))) }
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
