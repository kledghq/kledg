/**
 * The figures of the declaration of fees (DAS2, CGI art. 240 and 241) that
 * @kledg/law does not give yet. Each one is isolated here, behind a
 * function shaped like the law function expected from kledghq/law, with a
 * LAW-MISSING note: swapping a provisional value for the law is a change of
 * this file only. Pure and client-safe.
 *
 * What already comes from @kledg/law is not restated: the columns of the
 * form and their zones (colonnesDeLEtat and caseNat of the Das2 modules,
 * called by feeColumns), the amount of a zone (montantADeclarer: paid in the
 * year, VAT included, less the withholding), whether a beneficiary is listed
 * (sommesAIndiquer, else feesReturnThreshold: doctrine, 2 400 € from the payments of 2024,
 * 1 200 € before), the due days (feesReturnDue), the fines
 * (undeclaredSumsFine, thirdPartyReturnPaperFine) and the labels of the
 * accounts (Pcg_1131_1.compteDivisionnaire).
 */

import { nearestHeldMillesime } from '@/lib/forms/millesime'
import type { TextSource } from '@/lib/law/text-source'
import { compteDivisionnaire } from '@kledg/law/Pcg_1131_1'
import { listLabel, subdivisionIn } from '@/lib/accounting/pcg-labels'
import * as Das2_2025 from '@kledg/law/Das2_2025_etat'
import * as Das2_2026 from '@kledg/law/Das2_2026_etat'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const BOFIP = 'https://bofip.impots.gouv.fr/bofip/8661-PGP.html/identifiant=BOI-BIC-DECLA-30-70-20-20250212'
const source = (label: string, id: string): TextSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const CGI_240 = source('CGI, art. 240', 'LEGIARTI000030751913')
export const CGI_241 = source('CGI, art. 241', 'LEGIARTI000030751910')
export const CGI_ANN3_47 = source('CGI, annexe III, art. 47', 'LEGIARTI000021659461')
export const BOI_DAS2 = (paragraphs: string): TextSource => ({ label: `BOI-BIC-DECLA-30-70-20, ${paragraphs}`, url: BOFIP })

/**
 * The état DAS2-T-SD of the sums paid in a year (the millésime is the year
 * of payment), as the Das2 modules hold it, with the form it fills.
 * LAW-IN-KLEDG: the millésimes held and their forms, DAS2-T-SD 2025 (cerfa n° 10144*30) and 2026 (cerfa n° 10144*31)
 */
export interface Das2Form {
  colonnesDeLEtat: typeof Das2_2026.colonnesDeLEtat
  caseNat: typeof Das2_2026.caseNat
  montantADeclarer: typeof Das2_2026.montantADeclarer
  sommesAIndiquer: typeof Das2_2026.sommesAIndiquer
  source: TextSource
}

const DAS2_FORMS: Record<number, Das2Form> = {
  2025: {
    colonnesDeLEtat: Das2_2025.colonnesDeLEtat,
    caseNat: Das2_2025.caseNat,
    montantADeclarer: Das2_2025.montantADeclarer,
    sommesAIndiquer: Das2_2025.sommesAIndiquer,
    source: { label: 'Formulaire DAS2-T-SD (cerfa n° 10144*30), état et remarques', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/das2/2025/das2_5236.pdf' },
  },
  2026: {
    colonnesDeLEtat: Das2_2026.colonnesDeLEtat,
    caseNat: Das2_2026.caseNat,
    montantADeclarer: Das2_2026.montantADeclarer,
    sommesAIndiquer: Das2_2026.sommesAIndiquer,
    source: { label: 'Formulaire DAS2-T-SD (cerfa n° 10144*31), état et remarques', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/das2/2026/das2_5607.pdf' },
  },
}

/** The état of the sums paid in `millesime`, null when @kledg/law holds none for it. */
export function das2Form(millesime: number): Das2Form | null {
  return DAS2_FORMS[millesime] ?? null
}

type Nature = ReturnType<Das2Form['colonnesDeLEtat']>['natures'][number]
type Zone = ReturnType<Das2Form['colonnesDeLEtat']>['zones'][number]

/**
 * The columns Kledg fills: the natures of the case « Nat. » (zones 4 and 5)
 * and zones 6 and 7 of the form. The net VAT on author rights (zone 8) and
 * the withholding of a beneficiary domiciled outside France (zone 9) are not
 * read from the books.
 */
export type FeeNature = 'fees' | 'commissions' | 'brokerage' | 'rebates' | 'directorsFees' | 'authorRights' | 'inventorRights' | 'other' | 'benefitsInKind' | 'allowances'
/** The ids of the columns Kledg fills, in the order of the form (colonnesDeLEtat). */
export const FEE_NATURES = ['fees', 'commissions', 'brokerage', 'rebates', 'directorsFees', 'authorRights', 'inventorRights', 'other', 'benefitsInKind', 'allowances'] as const satisfies readonly FeeNature[]

// LAW-IN-KLEDG: the words of each column of the état, as printed on the form (DAS2-T-SD, zones 4 to 9)
const NATURE_COLUMNS: Record<Nature['tag'], { nature: FeeNature; label: string }> = {
  HonorairesEtVacations: { nature: 'fees', label: 'Honoraires et vacations' },
  Commissions: { nature: 'commissions', label: 'Commissions' },
  Courtages: { nature: 'brokerage', label: 'Courtages' },
  Ristournes: { nature: 'rebates', label: 'Ristournes' },
  JetonsDePresence: { nature: 'directorsFees', label: 'Jetons de présence' },
  DroitsDAuteur: { nature: 'authorRights', label: 'Droits d’auteur' },
  DroitsDInventeur: { nature: 'inventorRights', label: 'Droits d’inventeur' },
  AutresRemunerations: { nature: 'other', label: 'Autres rémunérations' },
}
const ZONE_COLUMNS: Record<Zone['tag'], { zone: number; nature?: FeeNature; label?: string }> = {
  Zone4Montant: { zone: 4 },
  Zone5Montant: { zone: 5 },
  Zone6AvantagesEnNature: { zone: 6, nature: 'benefitsInKind', label: 'Avantages en nature' },
  Zone7IndemnitesEtRemboursements: { zone: 7, nature: 'allowances', label: 'Indemnités et remboursements' },
  Zone8TvaNetteSurDroitsDAuteur: { zone: 8 },
  Zone9RetenueALaSource: { zone: 9 },
}
/** The code of the case « Nat. »: the tag of CodeNat without its prefix (CodeH is H). */
const natureCodeOf = (tag: string) => tag.replace(/^Code/, '')

export interface FeeColumn {
  nature: FeeNature
  /** The words of the form. */
  label: string
  /** The code of the case « Nat. » (H, C, CO...), null for zones 6 and 7. */
  natureCode: string | null
  /** The zones of the form the column fills. */
  zones: number[]
}

/**
 * The columns of the DAS2 of the sums paid in `year`, in the order and
 * words of the form (colonnesDeLEtat of the Das2 module, millésime = year
 * of payment). When @kledg/law holds no form for that year, the columns of
 * the closest millésime it holds, and `heldMillesime` says which: the
 * caller shows it. Throws when it holds none.
 */
export function feeColumns(year: number): { millesime: number; heldMillesime: number; columns: FeeColumn[]; sources: TextSource[] } {
  const held = nearestHeldMillesime(year, (millesime) => das2Form(millesime) !== null)
  if (!held) throw new RangeError(`No DAS2 form held near ${year}`)
  const form = das2Form(held.millesime)!
  const r = form.colonnesDeLEtat({})
  const natureZones = r.zones.filter((z) => ZONE_COLUMNS[z.tag].nature === undefined && ZONE_COLUMNS[z.tag].zone <= 5).map((z) => ZONE_COLUMNS[z.tag].zone)
  const all: FeeColumn[] = [
    ...r.natures.map((n) => ({ ...NATURE_COLUMNS[n.tag], natureCode: natureCodeOf(form.caseNat({ natureIn: n }).code.tag), zones: natureZones })),
    ...r.zones.flatMap((z) => {
      const c = ZONE_COLUMNS[z.tag]
      return c.nature && c.label ? [{ nature: c.nature, label: c.label, natureCode: null, zones: [c.zone] }] : []
    }),
  ]
  const byId = new Map(all.map((c) => [c.nature, c]))
  const columns = FEE_NATURES.map((nature) => {
    const column = byId.get(nature)
    if (!column) throw new RangeError(`No DAS2 column ${nature} on the form of ${held.millesime}`)
    return column
  })
  return { millesime: year, heldMillesime: held.millesime, columns, sources: [form.source] }
}

export interface FeesAccount {
  /** Account root: a line on an account starting with it counts (the longest root wins). */
  number: string
  label: string
  nature: FeeNature
}

/**
 * The PCG accounts whose lines Kledg declares, with the column of each:
 * 6226 "Honoraires" (fees), 6221 and 6222 "Commissions et courtages" on
 * purchases and sales (commissions), 6228 "Divers" of 622 (other
 * remuneration), 6516 "Droits d'auteur et de reproduction" (author rights),
 * 6511 "Redevances pour concessions, brevets, licences..." (inventor
 * rights: a software subscription is not one, the user leaves such a
 * supplier out), 653 "Rémunérations de l'activité des administrateurs et
 * des gérants" (directors' fees). Not declared: 6224 (transitaires, whose
 * customs commissions the doctrine excuses, BOI § 200), 6225 (affacturage),
 * 6227 (frais d'actes). No text maps the columns to accounts.
 */
// LAW-MISSING: the PCG accounts declared on the DAS2 and the column of each (CGI art. 240, 241; PCG art. 932-1; no posting scheme in @kledg/law): provisional 6226 fees, 6221 and 6222 commissions, 6228 other, 6516 author rights, 6511 inventor rights, 653 directors' fees
export function feesAccounts(asOf: string): FeesAccount[] {
  const label = (number: string) => {
    const account = compteDivisionnaire(subdivisionIn(number, asOf))
    return (account.applicable && account.dansLaListe && listLabel(number)) || number
  }
  const account = (number: string, nature: FeeNature): FeesAccount => ({ number, label: label(number), nature })
  return [account('6226', 'fees'), account('6221', 'commissions'), account('6222', 'commissions'), account('6228', 'other'), account('6516', 'authorRights'), account('6511', 'inventorRights'), account('653', 'directorsFees')]
}

/**
 * The accounts of the costs a beneficiary of fees bills with them (travel,
 * missions, receptions: 625 "Déplacements, missions et réceptions"): on an
 * invoice that also bills fees, they are the "indemnités ou remboursements
 * pour frais" the declaration shows apart (CGI art. 240, 1 bis; BOI § 310:
 * forfaitaires or réels, alike).
 */
// LAW-MISSING: the accounts of the reimbursed costs of a beneficiary of fees (CGI art. 240, 1 bis; BOI-BIC-DECLA-30-70-20 § 310; no posting scheme in @kledg/law): provisional 625 on an invoice that bills fees
export function feesAllowanceAccounts(asOf: string): Array<{ number: string; label: string }> {
  const account = compteDivisionnaire(subdivisionIn('625', asOf))
  return [{ number: '625', label: (account.applicable && account.dansLaListe && listLabel('625')) || '625' }]
}

/**
 * The online form takes one sending of 50 beneficiaries at most; above, the
 * declaration is a file (TD/bilatéral) or the DSN (BOI § 365).
 */
// LAW-MISSING: the 50 beneficiaries of the online DAS2 (BOI-BIC-DECLA-30-70-20 § 365; no function in @kledg/law): provisional 50
export function onlineFormLimit(): { beneficiaries: number; sources: TextSource[] } {
  return { beneficiaries: 50, sources: [BOI_DAS2('§ 365')] }
}
