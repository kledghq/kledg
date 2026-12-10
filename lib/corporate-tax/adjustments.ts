/**
 * The reintegrations and deductions Kledg can read with certainty in the
 * books of a fiscal year, and the manual lines the user adds. Pure: the
 * loader passes the balances of the accounts (closing entry excluded) and
 * the dividends received from subsidiaries.
 *
 * Read from the accounts, only what the account says for sure:
 * - 695 impôts sur les bénéfices (6954, impôts dus à l'étranger, aside: a
 *   foreign tax may give a credit instead) and 696 suppléments d'IS liés
 *   aux distributions: never deductible (CGI art. 213, and art. 235 ter ZC
 *   for the contribution sociale). A credit balance (an IS provision
 *   reversed) is deducted. 2033-B-SD 324, 2058-A-SD I7.
 * - 63514 taxe sur les véhicules des sociétés: the annual taxes on vehicles
 *   of CIBS art. L. 421-94 are not deductible (CGI art. 213). 2033-B 324,
 *   2058-A WG.
 * - 6582 pénalités, amendes fiscales et pénales (PCG 2025), and 6712 of
 *   older charts: not deductible (CGI art. 39, 2). 2033-B 330, 2058-A WJ.
 *   The contractual penalties (6581, 6711 of older charts) stay deductible.
 * - 699 produits, reports en arrière des déficits: the carry-back credit is
 *   not taxable (CGI art. 220 quinquies). 2033-B 350, 2058-A XG (ZI).
 * - 63516 taxe sur les actifs non professionnels, the sub-account Kledg
 *   gives it (non-professional-assets.ts): not deductible (CGI art. 235
 *   ter C, IX, and art. 39, 1, 4°). 2033-B 324 (impôts et taxes non
 *   déductibles), 2058-A WQ (réintégrations diverses): the forms of the
 *   first returns that carry it are not published yet, the boxes are the
 *   closest ones of the 2026 forms.
 *
 * From the fixed asset register and the provisions (goodwillAdjustments,
 * provisionAdjustments):
 * - amortisation of a fonds commercial (207): not deductible, except for a
 *   fonds acquired from 1 January 2022 to 31 December 2029 (CGI art. 39,
 *   1, 2°, second and third paragraphs, as amended by the loi de finances
 *   pour 2026, art. 13). 2033-B 318, 2058-A WE;
 * - dotations of the provisions marked not deductible (CGI art. 39, 1, 5°:
 *   retirement allowances; art. 39, 2: fines) reintegrated, 2033-B 322,
 *   2058-A WI; their reprises deducted, as already taxed, 2033-B 350,
 *   2058-A WU.
 * Not read, because the account alone does not say it: réceptions (6257),
 * gifts, vehicle depreciation above the ceilings of art. 39-4 (needs the
 * CO2 rate), sumptuary expenses: manual lines, flagged by the checks when
 * the account moved.
 *
 * Parent-subsidiary regime (CGI art. 145 and 216; BOI-IS-BASE-10-10): the
 * dividends (761) received from a subsidiary the company holds for 5 % at
 * least, as the group data records it, are deducted, and a quote-part de
 * frais et charges of 5 % of them is reintegrated. Kledg cannot check that
 * the titres are nominatifs and kept two years: the line says so. Other
 * dividends stay taxable unless the user adds a manual line.
 */

import type { AccountTotals } from '@/lib/reports/statements/allocation'
import type { Adjustment, CreditLine } from './compute'
import { NON_PROFESSIONAL_ASSETS_ACCOUNT } from './non-professional-assets'
import { mulDivRound, PARENT_QUOTE_PART_BP, PARENT_SUBSIDIARY_MIN_STAKE_BP } from './rules'

const debitBalance = (accounts: readonly AccountTotals[], test: (code: string) => boolean) =>
  accounts.filter((a) => test(a.code)).reduce((s, a) => s + a.debitCents - a.creditCents, 0)

const isIncomeTax = (code: string) => (code.startsWith('695') && !code.startsWith('6954')) || code.startsWith('696')
const isVehicleTax = (code: string) => code.startsWith('63514')
const isPenalty = (code: string) => code.startsWith('6582') || code.startsWith('6712')
const isCarryBack = (code: string) => code.startsWith('699')
const isNonProfessionalAssetsTax = (code: string) => code.startsWith(NON_PROFESSIONAL_ASSETS_ACCOUNT)

/** A reintegration for a debit balance, a deduction for a credit one; nothing at zero. */
function signed(base: Omit<Adjustment, 'kind' | 'amountCents'>, debitCents: number, onCredit: Pick<Adjustment, 'label' | 'form' | 'hint'> | null): Adjustment | null {
  if (debitCents > 0) return { ...base, kind: 'reintegration', amountCents: debitCents }
  if (debitCents < 0 && onCredit) return { ...base, ...onCredit, kind: 'deduction', amountCents: -debitCents }
  return null
}

export function bookAdjustments(accounts: readonly AccountTotals[]): Adjustment[] {
  const out: Array<Adjustment | null> = [
    signed(
      {
        id: 'books-income-tax',
        origin: 'books',
        label: 'Impôt sur les sociétés comptabilisé (comptes 695 et 696)',
        form: { simplified: '324', normal: 'I7' },
        source: 'cgi213',
        hint: 'L’impôt sur les sociétés et la contribution sociale ne sont pas déductibles de leur propre base.',
      },
      debitBalance(accounts, isIncomeTax),
      {
        label: 'Reprise d’impôt sur les sociétés (comptes 695 et 696 créditeurs)',
        form: { simplified: '350', normal: 'XG' },
        hint: 'Un impôt comptabilisé en trop puis repris n’est pas un produit imposable.',
      },
    ),
    signed(
      {
        id: 'books-vehicle-tax',
        origin: 'books',
        label: 'Taxes sur les véhicules des sociétés (compte 63514)',
        form: { simplified: '324', normal: 'WG' },
        source: 'cgi213',
        hint: 'Les taxes annuelles sur les véhicules (CIBS, art. L. 421-94) ne sont pas déductibles.',
      },
      debitBalance(accounts, isVehicleTax),
      null,
    ),
    signed(
      {
        id: 'books-penalties',
        origin: 'books',
        label: 'Pénalités, amendes fiscales et pénales (compte 6582, ou 6712)',
        form: { simplified: '330', normal: 'WJ' },
        source: 'cgi39',
        hint: 'Les sanctions pécuniaires et pénalités mises à la charge des contrevenants à des obligations légales ne sont pas déductibles. Les pénalités contractuelles (6581) le restent.',
      },
      debitBalance(accounts, isPenalty),
      null,
    ),
    signed(
      {
        id: 'books-non-professional-assets',
        origin: 'books',
        label: `Taxe sur les actifs non professionnels (compte ${NON_PROFESSIONAL_ASSETS_ACCOUNT})`,
        form: { simplified: '324', normal: 'WQ' },
        source: 'cgi235terC',
        hint: 'La taxe sur les actifs non professionnels n’est pas déductible (CGI, art. 235 ter C, IX, et art. 39, 1, 4°). Case à confirmer sur les formulaires de l’année, pas encore publiés.',
      },
      debitBalance(accounts, isNonProfessionalAssetsTax),
      null,
    ),
  ]
  const carryBack = -debitBalance(accounts, isCarryBack)
  if (carryBack > 0) {
    out.push({
      id: 'books-carry-back',
      kind: 'deduction',
      origin: 'books',
      label: 'Créance de report en arrière des déficits (compte 699)',
      amountCents: carryBack,
      form: { simplified: '350', normal: 'XG' },
      source: null,
      hint: 'La créance née du report en arrière n’est pas imposable (CGI, art. 220 quinquies).',
    })
  }
  return out.filter((a): a is Adjustment => a !== null)
}

/** First and last acquisition days of the fonds commerciaux whose amortisation is deductible (CGI art. 39, 1, 2°, third paragraph). */
export const DEDUCTIBLE_GOODWILL_FROM = '2022-01-01'
export const DEDUCTIBLE_GOODWILL_TO = '2029-12-31'

/** A fonds commercial of the register (account 207) and its amortisation of the fiscal year. */
export interface GoodwillAsset {
  label: string
  acquisitionDate: string
  /** Amortisation of the fiscal year (recorded, else the plan's), cents. */
  yearCents: number
}

export const isDeductibleGoodwill = (acquisitionDate: string) => acquisitionDate >= DEDUCTIBLE_GOODWILL_FROM && acquisitionDate <= DEDUCTIBLE_GOODWILL_TO

/**
 * The amortisation of the fonds commerciaux that is not deductible, at
 * most what the year booked on 2807 (nothing booked, nothing to add back).
 * Also returns the fonds whose amortisation is deductible, for the check
 * on the related-party exclusion Kledg cannot judge.
 */
export function goodwillAdjustments(assets: readonly GoodwillAsset[], bookedCents: number): { adjustments: Adjustment[]; deductible: GoodwillAsset[]; nonDeductible: GoodwillAsset[] } {
  const amortised = assets.filter((a) => a.yearCents > 0)
  const nonDeductible = amortised.filter((a) => !isDeductibleGoodwill(a.acquisitionDate))
  const deductible = amortised.filter((a) => isDeductibleGoodwill(a.acquisitionDate))
  const amount = Math.min(nonDeductible.reduce((s, a) => s + a.yearCents, 0), Math.max(bookedCents, 0))
  if (amount <= 0) return { adjustments: [], deductible, nonDeductible }
  return {
    deductible,
    nonDeductible,
    adjustments: [
      {
        id: 'register-goodwill',
        kind: 'reintegration',
        origin: 'books',
        label: 'Amortissement du fonds commercial non déductible (compte 2807)',
        amountCents: amount,
        form: { simplified: '318', normal: 'WE' },
        source: 'cgi39',
        hint: `Fonds acquis avant le 1er janvier 2022 ou après le 31 décembre 2029 : ${nonDeductible.map((a) => a.label).join(', ')}. Leur amortissement n’est pas déductible (CGI, art. 39, 1, 2°).`,
      },
    ],
  }
}

/** A provision marked not deductible and its movement of the fiscal year, read on the lines of its entry. */
export interface NonDeductibleProvision {
  label: string
  /** Debit of the 68 lines (dotation), cents. */
  dotationCents: number
  /** Credit of the 78 lines (reprise), cents. */
  repriseCents: number
}

/** Dotations of non-deductible provisions reintegrated, their reprises deducted (already taxed). */
export function provisionAdjustments(provisions: readonly NonDeductibleProvision[]): Adjustment[] {
  const dotations = provisions.filter((p) => p.dotationCents > 0)
  const reprises = provisions.filter((p) => p.repriseCents > 0)
  const out: Adjustment[] = []
  const dotationCents = dotations.reduce((s, p) => s + p.dotationCents, 0)
  if (dotationCents > 0) {
    out.push({
      id: 'provisions-dotations',
      kind: 'reintegration',
      origin: 'books',
      label: 'Dotations aux provisions non déductibles',
      amountCents: dotationCents,
      form: { simplified: '322', normal: 'WI' },
      source: 'cgi39',
      hint: `Provisions marquées non déductibles : ${dotations.map((p) => p.label).join(', ')} (CGI, art. 39, 1, 5° ; amendes et pénalités, art. 39, 2). À reporter aussi sur le relevé des provisions (2033-D ou 2058-B).`,
    })
  }
  const repriseCents = reprises.reduce((s, p) => s + p.repriseCents, 0)
  if (repriseCents > 0) {
    out.push({
      id: 'provisions-reprises',
      kind: 'deduction',
      origin: 'books',
      label: 'Reprises de provisions non déductibles, déjà taxées',
      amountCents: repriseCents,
      form: { simplified: '350', normal: 'WU' },
      source: 'cgi39',
      hint: `Reprises de ${reprises.map((p) => p.label).join(', ')} : leur dotation a été réintégrée, la reprise n’est pas imposée une seconde fois. Si la dotation n’avait pas été réintégrée, compensez cette déduction par une réintégration à la main du même montant.`,
    })
  }
  return out
}

/** Dividends received from a company of the group, with the stake the group data records. */
export interface SubsidiaryDividend {
  subsidiaryId: string
  name: string
  /** Stake in basis points of a percent (500 = 5 %). */
  stakeBp: number
  dividendsCents: number
}

/** The deduction of the dividends of qualifying subsidiaries and the reintegration of the 5 % quote-part. */
export function parentSubsidiaryAdjustments(dividends: readonly SubsidiaryDividend[]): { adjustments: Adjustment[]; qualifying: SubsidiaryDividend[] } {
  const qualifying = dividends.filter((d) => d.stakeBp >= PARENT_SUBSIDIARY_MIN_STAKE_BP && d.dividendsCents > 0)
  const total = qualifying.reduce((s, d) => s + d.dividendsCents, 0)
  if (total === 0) return { adjustments: [], qualifying: [] }
  const names = qualifying.map((d) => `${d.name} (${(d.stakeBp / 100).toLocaleString('fr-FR')} %)`).join(', ')
  return {
    qualifying,
    adjustments: [
      {
        id: 'group-dividends',
        kind: 'deduction',
        origin: 'group',
        label: 'Dividendes de filiales, régime des sociétés mères',
        amountCents: total,
        form: { simplified: '350', normal: 'XA' },
        source: 'cgi145',
        hint: `Filiales détenues à 5 % au moins d’après les associés enregistrés : ${names}. À vérifier : titres nominatifs, conservés deux ans, option pour le régime sur la déclaration.`,
      },
      {
        id: 'group-quote-part',
        kind: 'reintegration',
        origin: 'group',
        label: 'Quote-part de frais et charges de 5 % sur ces dividendes',
        amountCents: mulDivRound(total, PARENT_QUOTE_PART_BP, 10_000),
        form: { simplified: '330', normal: 'XA' },
        source: 'cgi216',
        hint: 'Sur la 2058-A, ligne XA, les dividendes sont portés nets de la quote-part (case 2A). 1 % au lieu de 5 % dans un groupe intégré : non couvert.',
      },
    ],
  }
}

export type ManualKind = 'reintegration' | 'deduction' | 'credit'

export interface ManualLine {
  id: string
  kind: ManualKind
  label: string
  amountCents: number
}

/** Manual lines of the user as adjustments of the worksheet, and the credits d'impôt apart. */
export function manualAdjustments(lines: readonly ManualLine[]): { adjustments: Adjustment[]; credits: CreditLine[] } {
  const adjustments: Adjustment[] = []
  const credits: CreditLine[] = []
  for (const line of lines) {
    if (line.kind === 'credit') {
      credits.push({ id: line.id, label: line.label, amountCents: line.amountCents })
      continue
    }
    adjustments.push({
      id: `manual-${line.id}`,
      kind: line.kind,
      origin: 'manual',
      label: line.label,
      amountCents: line.amountCents,
      form: { simplified: line.kind === 'reintegration' ? '330' : '350', normal: line.kind === 'reintegration' ? 'WQ' : 'XG' },
      source: null,
      hint: 'Ligne ajoutée à la main. Portez-la sur la ligne du formulaire qui lui correspond ; à défaut, sur les lignes « divers ».',
    })
  }
  return { adjustments, credits }
}
