/**
 * Form 2058-C-SD 2026, "Tableau d'affectation du résultat et
 * renseignements divers" (régime réel normal), on plain values (pure;
 * inputs in cents, boxes in whole euros, the totals 0F, ZH, ZJ and YX
 * adding the rounded lines as `affectationDuResultat` and `detailDesPostes`
 * of the 2058-C module do).
 *
 * Affectation du résultat: the form shows the allocation, made during the
 * year declared, of the result of the year before ("Résultat de l'exercice
 * précédant celui pour lequel la déclaration est établie"), read in the
 * validated entries of the year:
 * - origines: report à nouveau at the opening (0C, 11), result of the
 *   previous year at the opening (0D, 12), prélèvements sur les réserves
 *   (0E, debits of 106 during the year); total 0F;
 * - affectations: réserve légale (ZB, credits of 1061), autres réserves
 *   (ZD, credits of the other 106 accounts), dividendes (ZE, credits of
 *   457, Associés - dividendes à payer), autres répartitions (ZF, not in
 *   the books), report à nouveau after the allocation (ZG, 11 at the
 *   closing); total ZH. The form says "le total I doit être égal au total
 *   II": checked, and the dividends and reserves are compared with the
 *   allocation voted at the approval of the previous year's accounts
 *   (lib/approval, lib/accounting/result-allocation, C. com. art. L232-10
 *   and L232-11).
 *
 * Renseignements divers, their lines, boxes and accounts from
 * `lignesDuTableau` of the 2058-C module: the detail of "Autres achats et charges
 * externes" (ZJ, line FW of 2052-SD: 604, 605, 606, 608, 609, 61, 62) with
 * sous-traitance (YT, 611), locations et charges locatives (XQ, 613 and
 * 614), personnel extérieur (YU, 621), honoraires (SS, 622), rétrocessions
 * (YV, no account of its own: within 622) and the rest (ST); impôts et taxes
 * (YX, line FX, 63) with the contribution économique territoriale (YW,
 * 63511) and the rest (9Z); the VAT collected and deductible of the year (YY, YZ, vat.ts);
 * whether the company holds subsidiaries listed on 2059-G (ZR). ES, the
 * part of 6281 paid to trade unions and professional bodies, is a line
 * `lignesDuTableau` takes `conditional` on that fact: zero when 6281 is, else
 * the part the user types in the answers of the liasse (grid
 * conditional2058C), else to fill by hand. ØB, the gross wages, is read in
 * the DSN, not in an account (the form says so; `lignesDuTableau` gives it
 * no account): the gross of the payslips Kledg computed or imported for the
 * months of the exercice. Commitments of crédit-bail, effets escomptés, the
 * share of rents of more than six months, the highest interest rate paid to
 * associates, the group regime and the revenu brut social are not in the
 * books.
 *
 * Box codes: form n° 2058-C-SD 2026 (the digit zero printed "Ø" written
 * "0") and notice n° 2032-NOT-SD.
 */

import type { AccountYear } from '@/lib/annexe/build-annexe'
import { formatCentsFr } from '@/lib/utils/money'
import * as F2058C2025 from '@kledg/law/F2050_2025_2058_c'
import * as F2058C2026 from '@kledg/law/F2050_2026_2058_c'
import * as F2058CForm from '@kledg/law/F2050_2058_c'
import { millesimeIn } from '@/lib/law/millesime'
import { decimal, decimalOf, int, money, UNIT } from '@kledg/law/valeurs'
import { liasseLineOf, type LiasseLine } from './table-lines'
import { answered as answeredGrid, centsAt, type LiasseAnswers } from './answers'
import { DIVIDENDS_PAYABLE_ACCOUNT, LEGAL_RESERVE_ACCOUNT, RESERVES_ACCOUNT, RESULT_ACCOUNT, RETAINED_EARNINGS_ACCOUNT } from './law-accounts'
import { amount, cell, check, count, eurosAmount, eurosOf, field, lawEuros, lawModule, manual, percent, sumCells, type LiasseCell, type LiasseCheck, type LiasseForm, liasseDay } from './cells'
import type { VatTotals } from './vat'

// LAW-IN-KLEDG: the millésimes of the 2058-C-SD held (2025 and 2026), each to its module, for the scopes whose types differ by millésime (lines of the table, QualiteDansLeGroupe, renseignements divers, rate served to partners); F2050_2058_c dispatches the others
const F2058C = { 2025: { QualiteDansLeGroupe: F2058C2025.QualiteDansLeGroupe, lignesDuTableau: F2058C2025.lignesDuTableau, renseignementsDivers: F2058C2025.renseignementsDivers, tauxServiAuxAssocies: F2058C2025.tauxServiAuxAssocies }, 2026: { QualiteDansLeGroupe: F2058C2026.QualiteDansLeGroupe, lignesDuTableau: F2058C2026.lignesDuTableau, renseignementsDivers: F2058C2026.renseignementsDivers, tauxServiAuxAssocies: F2058C2026.tauxServiAuxAssocies } }

export interface Form2058CInput {
  accounts: readonly AccountYear[]
  vat: VatTotals
  /** The allocation voted at the approval of the previous year's accounts, when recorded in Kledg. */
  approvedAllocation: { year: number; dividendsCents: number; otherReservesCents: number } | null
  /** Rents still to pay of the crédit-bail commitments answered on the annexe (a hint). */
  leasingCommitmentsCents: number | null
  /** Companies held for 10 % or more (2059-G-SD) and subsidiaries that could not be read. */
  subsidiaries: { listed: number; unreachable: number }
  /** Gross of the payslips of the months of the exercice (payroll, the DSN Kledg writes or imported); null when Kledg holds none. */
  payroll?: { grossCents: number; payslips: number } | null
  /** What the user typed for the liasse: the part of 6281 on ES (grid conditional2058C). */
  answers?: LiasseAnswers
  /**
   * The current accounts and loans of the associés in the loan register
   * (lib/loans: kinds associate-current-account and associate-loan) open at
   * the closing, with their annual rate in hundredths of a percent (null: no
   * interest); null when the register holds none.
   */
  partnerLoanRatesBp?: ReadonlyArray<number | null> | null
}

const matches = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p))

export function buildForm2058C(input: Form2058CInput, millesime: number): LiasseForm {
  const euro = formatCentsFr
  const { accounts } = input
  const pick = (prefixes: string[], except: string[] = []) => accounts.filter((a) => matches(a.code, prefixes) && !matches(a.code, except))
  const codes = (list: AccountYear[]) => list.filter((a) => a.openingCents !== 0 || a.debitCents !== 0 || a.creditCents !== 0).map((a) => a.code)
  /** Credit-positive opening balance. */
  const opening = (prefixes: string[]) => pick(prefixes).reduce((s, a) => s - a.openingCents, 0)
  const credits = (prefixes: string[], except: string[] = []) => pick(prefixes, except).reduce((s, a) => s + a.creditCents, 0)
  const debits = (prefixes: string[], except: string[] = []) => pick(prefixes, except).reduce((s, a) => s + a.debitCents, 0)
  /** Debit minus credit over the year (income statement accounts). */
  const charge = (prefixes: string[], except: string[] = []) => pick(prefixes, except).reduce((s, a) => s + a.openingCents + a.debitCents - a.creditCents, 0)
  const books = (box: string, label: string, cents: number, prefixes: string[], except: string[] = []) => cell(box, label, amount(cents, liasseDay(millesime)), 'books', { accounts: codes(pick(prefixes, except)) })

  // Affectation du résultat: the accounts of PCG art. 1211-10 to 1211-12 and 1214-45 (@kledg/law, law-accounts.ts)
  const retainedOpening = books('0C', "Report à nouveau figurant au bilan de l'exercice antérieur à celui pour lequel la déclaration est établie", opening([RETAINED_EARNINGS_ACCOUNT]), [RETAINED_EARNINGS_ACCOUNT])
  const previousResult = books('0D', "Résultat de l'exercice précédant celui pour lequel la déclaration est établie", opening([RESULT_ACCOUNT]), [RESULT_ACCOUNT])
  const fromReserves = books('0E', 'Prélèvements sur les réserves', debits([RESERVES_ACCOUNT]), [RESERVES_ACCOUNT])
  const totalIParts = [retainedOpening, previousResult, fromReserves]
  const fromReservesCents = debits([RESERVES_ACCOUNT])
  const legal = books('ZB', 'Affectations aux réserves : réserves légales', credits([LEGAL_RESERVE_ACCOUNT]), [LEGAL_RESERVE_ACCOUNT])
  const otherReserves = books('ZD', 'Affectations aux réserves : autres réserves', credits([RESERVES_ACCOUNT], [LEGAL_RESERVE_ACCOUNT]), [RESERVES_ACCOUNT], [LEGAL_RESERVE_ACCOUNT])
  const dividends = books('ZE', 'Dividendes', credits([DIVIDENDS_PAYABLE_ACCOUNT]), [DIVIDENDS_PAYABLE_ACCOUNT])
  const otherAllocations = manual('ZF', 'Autres répartitions', 'Tantièmes, parts de bénéfices des associés en industrie... : ne se lisent pas dans les comptes.')
  const retainedClosingCents = pick([RETAINED_EARNINGS_ACCOUNT]).reduce((s, a) => s - (a.openingCents + a.debitCents - a.creditCents), 0)
  const retainedClosing = books('ZG', 'Report à nouveau', retainedClosingCents, [RETAINED_EARNINGS_ACCOUNT])
  const m2058C = lawModule(F2058C, millesime, '2058-C-SD')
  const year = millesimeIn(F2058CForm, millesime, '2058-C-SD')
  // Totals I and II: `affectationDuResultat`, the origins 0C, 0D, 0E and the allocations ZB, ZD, ZE, ZF (not typed: zero), ZG
  const allocationLaw = F2058CForm.affectationDuResultat({
    millesimeIn: year,
    originesIn: [opening([RETAINED_EARNINGS_ACCOUNT]), opening([RESULT_ACCOUNT]), fromReservesCents].map((c) => money(c)),
    affectationsIn: [credits([LEGAL_RESERVE_ACCOUNT]), credits([RESERVES_ACCOUNT], [LEGAL_RESERVE_ACCOUNT]), credits([DIVIDENDS_PAYABLE_ACCOUNT]), 0, retainedClosingCents].map((c) => money(c)),
  })
  const allocation = { lines: { '0F': lawEuros(allocationLaw.ligne0f), ZH: lawEuros(allocationLaw.ligneZh) } }
  const totalI = { ...sumCells('0F', 'Total I', totalIParts), value: eurosAmount(allocation.lines['0F']) }
  const totalII = { ...sumCells('ZH', 'Total II', [legal, otherReserves, dividends, otherAllocations, retainedClosing]), value: eurosAmount(allocation.lines.ZH) }

  // Renseignements divers: the lines of the 2058-SD, their boxes and accounts (`lignesDuTableau`)
  const lawLines = m2058C.lignesDuTableau({}).lignes.map((l) => liasseLineOf('2058-C', l))
  const line = (name: string): LiasseLine => {
    const found = lawLines.find((l) => l.line === name)
    if (!found) throw new Error(`The 2058-C module gives no line ${name} of the 2058-C-SD ${millesime}`)
    return found
  }
  const boxOf = (l: LiasseLine) => l.boxes[0]!
  /** The amount lines a total adds: those since the total before it (ZJ: YT to ST; YX: YW, 9Z). */
  const partsOf = (total: LiasseLine) => {
    const end = lawLines.indexOf(total)
    const start = lawLines.slice(0, end).findLastIndex((l) => l.role === 'total') + 1
    return lawLines.slice(start, end).filter((l) => l.role === 'amount' && !l.accounts.some((a) => a.startsWith('8')))
  }
  const externalLine = line('TotalDesChargesExternes')
  const taxesLine = line('TotalDesImpots')
  const externalParts = partsOf(externalLine)
  const taxParts = partsOf(taxesLine)
  const chargeOf = (l: LiasseLine) => charge(l.accounts, l.excluded)
  // The total of a poste: the accounts of its lines (604, 605, 606, 608, 609, 61, 62; 63)
  const accountsOfTotal = (parts: LiasseLine[]) => parts.flatMap((l) => l.accounts)
  const exceptOfTotal = (parts: LiasseLine[]) => parts.flatMap((l) => l.excluded).filter((x) => !accountsOfTotal(parts).includes(x))
  // ØB is read in the DSN (form 2058-C-SD), not in an account: 641 is only a hint when Kledg holds no payslip
  const salaries = charge(['641'])
  const answers = input.answers ?? {}
  const detailCells = (parts: LiasseLine[]) =>
    parts.map((l) =>
      l.accounts.length > 0
        ? books(boxOf(l), l.label, chargeOf(l), l.accounts, l.excluded)
        : cell(boxOf(l), l.label, amount(0, liasseDay(millesime)), 'books', { note: 'Aucun compte du plan ne les porte\u00a0: elles restent dans la ligne du compte qui les enregistre.' }),
    )
  const externalCells = detailCells(externalParts)
  const taxCells = detailCells(taxParts)
  // The totals ZJ and YX add their rounded lines (`detailDesPostes` of the 2058-C module), the lines in the order of the form.
  const partCents = (parts: LiasseLine[]) => parts.map((l) => money(l.accounts.length > 0 ? chargeOf(l) : 0))
  const detailLaw = F2058CForm.detailDesPostes({ millesimeIn: year, autresAchatsEtChargesExternesIn: partCents(externalParts), impotsEtTaxesIn: partCents(taxParts) })
  const detailLines: Record<string, number> = { [boxOf(externalLine)]: lawEuros(detailLaw.ligneZj), [boxOf(taxesLine)]: lawEuros(detailLaw.ligneYx) }
  const detailTotal = (box: string) => detailLines[box]!
  // YY and YZ rounded to the euro (`montantsDeTva` of the 2058-C module)
  const vatLaw = F2058CForm.montantsDeTva({ millesimeIn: year, tvaCollecteeIn: money(input.vat.collectedCents), tvaDeductibleBiensEtServicesIn: money(input.vat.deductibleCents) })
  const vat = { lines: { YY: lawEuros(vatLaw.ligneYy), YZ: lawEuros(vatLaw.ligneYz) } }
  /** The "dont" line of a line: J8 of XQ, ES of ST, ZS of 9Z. */
  const partOf = (of: LiasseLine) => lawLines.find((l) => l.role === 'of' && l.of === of.line)
  const after = (cells: LiasseCell[], parts: LiasseLine[], extra: (l: LiasseLine) => LiasseCell | null) => parts.flatMap((l, i) => [cells[i]!, ...[extra(l)].filter((c): c is LiasseCell => c !== null)])
  const dontCell = (l: LiasseLine): LiasseCell | null => {
    const part = partOf(l)
    if (!part) return null
    const box = boxOf(part)
    if (box === 'J8') return manual(box, part.label, 'Kledg ne connaît pas la durée des contrats de location.')
    if (part.conditional && part.accounts.length > 0) {
      // A part of the accounts the books do not tell (ES: the part of 6281 paid to trade unions and professional bodies)
      const total = charge(part.accounts, part.excluded)
      if (total === 0) return books(box, part.label, 0, part.accounts, part.excluded)
      if (answeredGrid(answers, 'conditional2058C') && part.accounts.some((a) => answers.conditional2058C?.[part.line]?.[a] !== undefined)) {
        const typed = part.accounts.reduce((s, a) => s + centsAt(answers, 'conditional2058C', part.line, a), 0)
        return cell(box, part.label, amount(typed, liasseDay(millesime)), 'answer', { accounts: codes(pick(part.accounts, part.excluded)), note: `Part saisie dans les saisies de la liasse, sur ${euro(total)} au compte ${part.accounts.join(', ')}.` })
      }
      return manual(box, part.label, `Le compte ${part.accounts.join(', ')} peut comprendre d'autres cotisations : indiquez la part qui relève de la ligne dans les saisies de la liasse (2058-C-SD).`, amount(total, liasseDay(millesime)))
    }
    if (box === 'ZS') return manual(box, part.label, 'Kledg ne la distingue pas des autres taxes.')
    return manual(box, part.label, 'Kledg ne distingue pas ce montant.')
  }
  const grossWages = (): LiasseCell => {
    const label = 'Montant brut des salaires (cf. la dernière déclaration sociale nominative DSN)'
    const payroll = input.payroll
    if (payroll) {
      return cell('0B', label, amount(payroll.grossCents, liasseDay(millesime)), 'record', {
        note: `Salaire brut des ${payroll.payslips} bulletin${payroll.payslips > 1 ? 's' : ''} de paie des mois de l'exercice, déclarés par la DSN. Retirez-en les sommes versées aux apprentis sous contrat et aux handicapés (notice 2032-NOT-SD) s'il y en a : Kledg ne les distingue pas.`,
      })
    }
    if (salaries === 0) return cell('0B', label, amount(0, liasseDay(millesime)), 'books', { note: 'Aucun bulletin de paie dans Kledg ni salaire dans les écritures (compte 641).' })
    return manual('0B', label, "Kledg ne tient pas les bulletins de paie de l'exercice : reprenez le montant brut des salaires de la DSN, sans les sommes versées aux apprentis sous contrat et aux handicapés (notice 2032-NOT-SD).", amount(salaries, liasseDay(millesime)))
  }
  // ZR, 1 when the company lists subsidiaries and holdings on the 2059-G-SD, and ZK, the highest rate of the sums the associés put at its
  // disposal that the loan register holds (`tauxServiAuxAssocies` and `renseignementsDivers` of the 2058-C module). Kledg holds neither the indexation rates,
  // nor RG and RH, nor whether the company is in an integrated group (JA to JH): they stay to fill by hand and are not given to the law.
  const partnerRates = input.partnerLoanRatesBp && input.partnerLoanRatesBp.length > 0 ? input.partnerLoanRatesBp : null
  const zkLaw = partnerRates
    ? m2058C.tauxServiAuxAssocies({ sommesIn: partnerRates.map((bp) => ({ tauxDeRemuneration: decimal(`${bp ?? 0}/100`), tauxDIndexation: decimal(0) })) }).ligneZk
    : decimal(0)
  const zero = money(0)
  const diversLaw = m2058C.renseignementsDivers({
    ligneZkIn: zkLaw,
    filialesEtParticipationsIn: input.subsidiaries.listed > 0,
    aidesPercuesIn: zero,
    investissementRecuIn: zero,
    societeJaIn: zero, societeJkIn: zero, societeJlIn: zero, societeJmIn: zero, societeJcIn: zero,
    groupeJdIn: zero, groupeJnIn: zero, groupeJoIn: zero, groupeJpIn: zero, groupeJfIn: zero,
    qualiteDansLeGroupeIn: m2058C.QualiteDansLeGroupe.HorsDuRegimeDeGroupe(UNIT),
  })
  const misc = { ZK: decimalOf(zkLaw), ZR: int(diversLaw.ligneZr) }
  const zr = misc.ZR
  const zkLabel = 'Taux d\'intérêt le plus élevé servi aux associés à raison des sommes mises à la disposition de la société'
  const zk = partnerRates
    ? cell('ZK', zkLabel, percent(Math.round(misc.ZK * 100)), 'record', {
        note: `Taux de rémunération le plus élevé des ${partnerRates.length > 1 ? `${partnerRates.length} comptes courants et prêts d'associés` : "compte courant ou prêt d'associé"} du registre des emprunts. Ajoutez le taux d'indexation s'il y en a un (notice 2032-NOT-SD).`,
      })
    : manual('ZK', zkLabel, "Selon les conventions de comptes courants : enregistrez les comptes courants et prêts d'associés et leur taux dans le registre des emprunts.")
  const commitments = (name: string, note: string, hint?: number | null) => {
    const l = line(name)
    return manual(boxOf(l), l.label, note, hint ? amount(hint, liasseDay(millesime)) : undefined)
  }
  const leasing = line('CreditBailMobilier')
  const divers: LiasseCell[] = [
    commitments(leasing.line, "Redevances restant à payer des contrats de crédit-bail mobilier : l'annexe ne distingue pas le mobilier de l'immobilier.", input.leasingCommitmentsCents),
    ...(partOf(leasing) ? [manual(boxOf(partOf(leasing)!), partOf(leasing)!.label, "Prix de revient d'origine des biens du contrat (notice 2032-NOT-SD).")] : []),
    commitments('CreditBailImmobilier', `Voir la case ${boxOf(leasing)}.`),
    commitments('EffetsEscomptesNonEchus', 'Kledg ne suit pas les effets escomptés.'),
    ...after(externalCells, externalParts, dontCell),
    { ...sumCells(boxOf(externalLine), externalLine.label, externalCells), value: eurosAmount(detailTotal(boxOf(externalLine))), accounts: codes(pick(accountsOfTotal(externalParts), exceptOfTotal(externalParts))) },
    ...after(taxCells, taxParts, dontCell),
    { ...sumCells(boxOf(taxesLine), taxesLine.label, taxCells), value: eurosAmount(detailTotal(boxOf(taxesLine))), accounts: codes(pick(accountsOfTotal(taxParts), exceptOfTotal(taxParts))) },
    cell('YY', 'Montant de la TVA collectée', eurosAmount(vat.lines.YY), 'books', { accounts: input.vat.collectedAccounts, note: input.vat.note }),
    cell('YZ', "Montant de la TVA déductible comptabilisée au cours de l'exercice au titre des biens et services ne constituant pas des immobilisations", eurosAmount(vat.lines.YZ), 'books', {
      accounts: input.vat.deductibleAccounts,
      note: input.vat.note,
    }),
    grossWages(),
    manual('0S', "Montant de la plus-value constatée en franchise d'impôt lors de la première option pour le régime simplifié d'imposition", 'Seulement pour les entreprises concernées depuis 1984.'),
    zk,
    input.subsidiaries.unreachable > 0
      ? manual('ZR', 'Filiales et participations (liste au tableau 2059-G-SD) : 1 si oui, 0 sinon', "Une filiale enregistrée dans Kledg ne vous est pas accessible.", count(zr))
      : cell('ZR', 'Filiales et participations (liste au tableau 2059-G-SD) : 1 si oui, 0 sinon', count(zr), 'record'),
    manual('RG', "Aides perçues ayant donné droit à la réduction d'impôt prévue au 4 de l'article 238 bis du CGI pour l'entreprise donatrice", 'Mécénat reçu.'),
    manual('RH', "Montant de l'investissement reçu qui a donné lieu à amortissement exceptionnel chez l'entreprise investisseur dans le cadre de l'article 217 octies du CGI", "Information détenue par l'investisseur."),
  ]
  const group: LiasseCell[] = [
    manual('JA', 'Régime de groupe : résultat comme si la société n\'avait jamais été membre du groupe, plus-values et imputations (JA, JK, JL, JM, JC)', 'Seulement pour une société membre d\'un groupe fiscal intégré (notice 2058-NOT-SD).'),
    manual('JD', "Régime de groupe : résultat d'ensemble, plus-values et imputations (JD, JN, JO, JP, JF)", 'Seulement pour la société mère.'),
    manual('JH', 'Régime de groupe : 1 si société mère, 2 si société filiale ; SIRET de la société mère (JJ)', 'Seulement pour un groupe fiscal intégré.'),
  ]
  const independents: LiasseCell[] = [
    manual('JQ', 'Sommes à réintégrer pour la détermination du revenu brut social', 'Revenu brut social des travailleurs indépendants (notice 2032-NOT-SD) : Kledg ne le calcule pas.'),
    manual('JR', 'Sommes à déduire pour la détermination du revenu brut social', 'Voir la case JQ.'),
    manual('JS', 'Revenu brut social (si le montant est négatif)', 'Voir la case JQ.'),
    manual('JT', 'Revenu brut social (si le montant est positif)', 'Voir la case JQ.'),
  ]

  const checks: LiasseCheck[] = []
  // The checks compare the books to the cent: the boxes are rounded to the euro.
  const t1 = opening([RETAINED_EARNINGS_ACCOUNT]) + opening([RESULT_ACCOUNT]) + debits([RESERVES_ACCOUNT])
  const t2 = credits([LEGAL_RESERVE_ACCOUNT]) + credits([RESERVES_ACCOUNT], [LEGAL_RESERVE_ACCOUNT]) + credits([DIVIDENDS_PAYABLE_ACCOUNT]) + retainedClosingCents
  checks.push(
    check(
      'allocation-totals',
      'Origines (total I) et affectations (total II) du résultat',
      t1 === t2,
      `Le total des origines (${euro(t1)}) diffère de celui des affectations (${euro(t2)}, sans les autres répartitions) : le résultat de l'exercice précédent n'est pas entièrement affecté dans les écritures, ou une autre répartition reste à indiquer (ZF).`,
    ),
  )
  const a = input.approvedAllocation
  if (a) {
    const zd = credits([RESERVES_ACCOUNT], [LEGAL_RESERVE_ACCOUNT])
    const ze = credits([DIVIDENDS_PAYABLE_ACCOUNT])
    checks.push(
      check('approved-dividends', `Dividendes (ZE) et affectation votée à l'approbation des comptes ${a.year}`, ze === a.dividendsCents, `Les écritures montrent ${euro(ze)} de dividendes, l'affectation votée ${euro(a.dividendsCents)} : comptabilisez l'affectation telle qu'elle a été votée, ou corrigez la décision enregistrée.`),
      check('approved-reserves', `Autres réserves (ZD) et affectation votée à l'approbation des comptes ${a.year}`, zd === a.otherReservesCents, `Les écritures montrent ${euro(zd)} d'autres réserves, l'affectation votée ${euro(a.otherReservesCents)}.`),
    )
  }
  const warnings: string[] = []
  const previous = opening([RESULT_ACCOUNT])
  const roundingGap = (eurosOf(totalI) ?? 0) - (eurosOf(totalII) ?? 0)
  if (t1 === t2 && roundingGap !== 0) {
    warnings.push(`Les totaux 0F et ZH diffèrent de ${Math.abs(roundingGap)}\u00a0€ par le seul effet des arrondis à l'euro\u00a0: ajustez une ligne d'affectation de cet écart pour que le total I égale le total II.`)
  }
  const leftInResult = pick([RESULT_ACCOUNT]).reduce((s, a2) => s - (a2.openingCents + a2.debitCents - a2.creditCents), 0)
  if (previous !== 0 && leftInResult === previous) warnings.push("Le résultat de l'exercice précédent est toujours au compte 12 : affectez-le depuis la page Exercices (affectation du résultat).")
  if (!a && previous !== 0) warnings.push("Aucune affectation votée n'est enregistrée pour l'exercice précédent dans Kledg : le contrôle avec la décision des associés n'est pas fait.")

  return {
    id: '2058-C',
    number: '2058-C-SD',
    title: "Tableau d'affectation du résultat et renseignements divers",
    sections: [
      { id: 'origins', title: 'Affectation du résultat : origines', columns: null, rows: [retainedOpening, previousResult, fromReserves, totalI].map((c, i) => ({ ...field(`origin-${i}`, c), total: c === totalI })) },
      { id: 'allocations', title: 'Affectation du résultat : affectations', columns: null, rows: [legal, otherReserves, dividends, otherAllocations, retainedClosing, totalII].map((c, i) => ({ ...field(`allocation-${i}`, c), total: c === totalII })) },
      { id: 'divers', title: 'Renseignements divers', columns: null, rows: divers.map((c, i) => ({ ...field(`divers-${i}`, c), total: c.box === boxOf(externalLine) || c.box === boxOf(taxesLine) })) },
      { id: 'group', title: 'Régime de groupe', columns: null, rows: group.map((c, i) => field(`group-${i}`, c)) },
      { id: 'independents', title: 'Travailleurs indépendants', columns: null, rows: independents.map((c, i) => field(`independents-${i}`, c)) },
    ],
    checks,
    warnings,
    required: { value: true, reason: null },
  }
}
