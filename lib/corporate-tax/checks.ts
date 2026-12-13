/**
 * Checks shown with the impôt sur les sociétés worksheet: what makes the
 * figures incomplete (blocking) and what deserves a look (warning). Pure:
 * the loader gathers the counts and balances.
 *
 * Blocking, the tax result would be wrong:
 * - draft entries of the fiscal year: only validated entries make the
 *   result (validation makes an entry definitive, PCG art. 1031-3);
 * - bank lines of the year not reconciled: their entries, charges or
 *   products, are probably missing.
 * Warnings and information:
 * - the year is not over: the figures are those of the entries so far;
 * - a reduced rate question is not answered (CGI art. 219, I, b);
 * - the deficits carried forward are not known (CGI art. 209, I);
 * - dividends (761) Kledg did not attribute to a subsidiary held for 5 %;
 * - accounts whose deductibility Kledg cannot judge (réceptions 6257,
 *   foreign taxes 6954, intégration fiscale 698);
 * - the acomptes recorded differ from the payments booked on 444;
 * - the taxe sur les actifs non professionnels may be due (CGI art. 235
 *   ter C): assets of 5 M€ or more and passive income above half the
 *   products, read in the books; the control by a natural person is for
 *   the user to confirm (non-professional-assets.ts);
 * - fonds commerciaux amortised and deductible only if not acquired from a
 *   related business (CGI art. 39, 1, 2°), or amortised on 2807 without an
 *   asset of the register;
 * - an SCS: only the commanditaires' share is at IS by law (CGI art. 206,
 *   4), the commandités' share is at IR (art. 8) unless the SCS opted;
 * - the acomptes paid already reach the IS of the exercice in progress:
 *   the company may stop paying (CGI art. 1668, 4 bis);
 * - a carry-back asked without a deficit, above its ceiling, without the
 *   previous return, or whose créance differs from account 699 (CGI art.
 *   220 quinquies);
 * - a mécénat reduction the IS cannot absorb, gifts above the ceiling or
 *   above 10 000 € (CGI art. 238 bis);
 * - vehicles in the books (2182) without any tax on vehicles booked
 *   (63514): the annual taxes on CO2 and pollutant emissions may be due
 *   (CIBS art. L. 421-94 and following; vehicle-taxes.ts computes them);
 * - interest paid to partners (6615): deductible within the rate of CGI
 *   art. 39, 1, 3° only;
 * - a chiffre d'affaires of 250 M€ or more: floor of the last acompte.
 */

import { formatCentsFr } from '@/lib/utils/money'
import { passiveSharePercent, type NonProfessionalAssetsTest, NON_PROFESSIONAL_ASSETS_ACCOUNT } from './non-professional-assets'

export type CheckSeverity = 'blocking' | 'warning' | 'info' | 'ok'

export interface CorporateTaxCheck {
  id: 'drafts' | 'bank' | 'in-progress' | 'reduced-rate' | 'deficits' | 'dividends' | 'group' | 'receptions' | 'foreign-tax' | 'tax-group' | 'acomptes' | 'non-professional-assets' | 'goodwill' | 'scs-share' | 'acomptes-cover' | 'carry-back' | 'patronage' | 'vehicle-taxes' | 'partner-interest' | 'last-acompte'
  severity: CheckSeverity
  title: string
  detail: string
  /** Page of the company that fixes it, relative to the company. */
  link?: { label: string; page: string }
  items?: string[]
}

export interface CheckInput {
  drafts: { count: number; numbers: string[] }
  unreconciled: { count: number; totalCents: number }
  yearInProgress: boolean
  unanswered: string[]
  deficitsKnown: boolean
  /** Dividends of 761 not deducted under the parent-subsidiary regime. */
  otherDividendsCents: number
  /** Subsidiaries the user cannot read (their stake and dividends are not known). */
  unreachableSubsidiaries: number
  receptionsCents: number
  foreignTaxCents: number
  taxGroupCents: number
  acomptes: { recordedCents: number; bookedCents: number }
  /** Conditions of the taxe sur les actifs non professionnels read in the books (CGI art. 235 ter C). */
  nonProfessionalAssets?: NonProfessionalAssetsTest
  /** Fonds commerciaux: those whose amortisation is deductible, and amortisation booked on 2807 without a fonds in the register. */
  goodwill?: { deductibleLabels: string[]; unmatchedBookedCents: number }
  /** The company is a société en commandite simple. */
  scs?: boolean
  /** The exercice is in progress and the acomptes paid reach its IS (CGI art. 1668, 4 bis). */
  acomptesCoverTax?: boolean
  /** The carry-back option typed by the user, with the deficit of the year and the créance booked on 699. */
  carryBack?: { requestedCents: number; previousKnown: boolean; ceilingCents: number; carriedBackCents: number; receivableCents: number; bookedCents: number; deficitCents: number } | null
  /** Part of a non-refundable reduction the IS could not absorb. */
  creditsLostCents?: number
  patronage?: { giftsCents: number; ceilingCents: number; reductionCents: number; carriedForwardGiftsCents: number; declarationRequired: boolean } | null
  /** Vehicles in the books (2182, net debit) and taxes on vehicles booked (63514). */
  vehicles?: { assetsCents: number; taxBookedCents: number }
  /** Interest on partners' current accounts booked (6615). */
  partnerInterestCents?: number
  /** 95 or 98 when the chiffre d'affaires reaches 250 M€ (CGI art. 1668, 1, a and b). */
  largeCompanyFloorPercent?: 95 | 98 | null
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
/** "1 790,00 €": formatCentsFr already ends with the euro sign. */
const euros = (cents: number) => formatCentsFr(cents)

export function corporateTaxChecks(input: CheckInput): CorporateTaxCheck[] {
  const checks: CorporateTaxCheck[] = []
  checks.push(
    input.drafts.count > 0
      ? {
          id: 'drafts',
          severity: 'blocking',
          title: `${plural(input.drafts.count, 'écriture', 'écritures')} en brouillon sur l’exercice`,
          detail: 'Seules les écritures validées font le résultat. Validez ou supprimez les brouillons de l’exercice, puis revenez à l’impôt.',
          link: { label: 'Voir les brouillons', page: 'entries?statut=brouillon' },
          items: input.drafts.numbers,
        }
      : { id: 'drafts', severity: 'ok', title: 'Aucune écriture en brouillon sur l’exercice', detail: 'Toutes les écritures de l’exercice sont validées.' },
  )
  checks.push(
    input.unreconciled.count > 0
      ? {
          id: 'bank',
          severity: 'blocking',
          title: `${plural(input.unreconciled.count, 'opération bancaire', 'opérations bancaires')} non ${input.unreconciled.count > 1 ? 'rapprochées' : 'rapprochée'} sur l’exercice`,
          detail: `Pour ${euros(input.unreconciled.totalCents)} : leurs écritures manquent peut-être, et avec elles des charges ou des produits. Rapprochez-les avant de calculer l’impôt.`,
          link: { label: 'Rapprocher', page: 'reconciliation' },
        }
      : { id: 'bank', severity: 'ok', title: 'Opérations bancaires de l’exercice rapprochées', detail: 'Chaque opération bancaire de l’exercice a son écriture.' },
  )
  if (input.yearInProgress) {
    checks.push({
      id: 'in-progress',
      severity: 'info',
      title: 'Exercice en cours',
      detail: 'Le résultat est celui des écritures passées jusqu’à aujourd’hui : l’impôt affiché est une estimation, qui changera d’ici la clôture.',
    })
  }
  if (input.unanswered.length > 0) {
    checks.push({
      id: 'reduced-rate',
      severity: 'warning',
      title: 'Conditions du taux réduit à confirmer',
      detail: 'Tant qu’une condition n’est pas confirmée, Kledg calcule tout le bénéfice au taux normal de 25 % et indique ce que donnerait le taux réduit de 15 %.',
      items: input.unanswered,
    })
  }
  if (!input.deficitsKnown) {
    checks.push({
      id: 'deficits',
      severity: 'warning',
      title: 'Déficits reportables non renseignés',
      detail: 'Indiquez les déficits fiscaux reportables au début de l’exercice (0 s’il n’y en a pas), d’après la dernière déclaration (2033-B ligne 370 ou tableau 2058-B).',
    })
  }
  if (input.otherDividendsCents > 0) {
    checks.push({
      id: 'dividends',
      severity: 'warning',
      title: 'Produits de participations à examiner',
      detail: `${euros(input.otherDividendsCents)} de produits de participations (761) ne viennent pas d’une filiale détenue à 5 % au moins d’après les associés enregistrés : ils restent imposables. Si le régime des sociétés mères s’applique (CGI, art. 145), ajoutez la déduction et la quote-part de 5 % à la main.`,
    })
  }
  if (input.unreachableSubsidiaries > 0) {
    checks.push({
      id: 'group',
      severity: 'info',
      title: `${plural(input.unreachableSubsidiaries, 'filiale', 'filiales')} hors de votre accès`,
      detail: 'Kledg ne lit pas la participation ni les dividendes d’une filiale dont vous n’êtes pas membre : vérifiez à la main le régime des sociétés mères pour elle.',
    })
  }
  if (input.receptionsCents > 0) {
    checks.push({
      id: 'receptions',
      severity: 'info',
      title: 'Réceptions à vérifier',
      detail: `${euros(input.receptionsCents)} au compte 6257 (réceptions). Elles sont déductibles si elles servent l’intérêt de la société ; une dépense somptuaire ou personnelle se réintègre à la main (CGI, art. 39, 4 ; approbation par les associés, art. 223 quater).`,
    })
  }
  if (input.foreignTaxCents !== 0) {
    checks.push({
      id: 'foreign-tax',
      severity: 'info',
      title: 'Impôts dus à l’étranger',
      detail: `${euros(input.foreignTaxCents)} au compte 6954. Selon la convention fiscale, l’impôt étranger ouvre un crédit d’impôt (il n’est alors pas déductible) ou se déduit : ajoutez la ligne à la main.`,
    })
  }
  if (input.taxGroupCents !== 0) {
    checks.push({
      id: 'tax-group',
      severity: 'warning',
      title: 'Intégration fiscale',
      detail: 'Le compte 698 a bougé : dans un groupe intégré, l’impôt est calculé par la société tête de groupe (CGI, art. 223 A). Kledg ne prépare pas cet impôt.',
    })
  }
  const { recordedCents, bookedCents } = input.acomptes
  if ((recordedCents !== 0 || bookedCents !== 0) && recordedCents !== bookedCents) {
    checks.push({
      id: 'acomptes',
      severity: 'warning',
      title: 'Acomptes enregistrés et comptabilisés différents',
      detail: 'Les acomptes versés pour cet exercice, enregistrés ici, ne correspondent pas aux paiements passés au débit du compte 444. Vérifiez les deux.',
      items: [`Acomptes enregistrés : ${euros(recordedCents)}`, `Débits du compte 444 sur l’exercice : ${euros(bookedCents)}`],
    })
  }
  const assets = input.nonProfessionalAssets
  if (assets?.possible) {
    checks.push({
      id: 'non-professional-assets',
      severity: 'warning',
      title: 'Taxe sur les actifs non professionnels à examiner',
      detail: `Actif de ${euros(assets.assetsCents)} en valeur nette comptable et revenus passifs (loyers, dividendes, intérêts, redevances) de ${passiveSharePercent(assets)} % des produits d’exploitation et financiers\u00a0: la société remplit deux des conditions de la taxe de 20 % sur ses actifs non professionnels (CGI, art. 235 ter C), due pour les exercices clos à compter du 31 décembre 2026. Elle est due si, de plus, une personne physique, avec son conjoint ou partenaire, ses ascendants, descendants, frères et sœurs, détient au moins 50 % des droits de vote ou des droits financiers, directement ou non, ou exerce en fait le pouvoir de décision\u00a0: Kledg ne peut pas le vérifier. Le seuil de 5 000 000 € porte sur la valeur vénale des actifs. La taxe porte sur les biens non affectés à l’activité (chasse, pêche, véhicules de tourisme, yachts, aéronefs, bijoux, chevaux, vins, logements dont l’associé se réserve la jouissance)\u00a0: Kledg ne la calcule pas. Elle se déclare sur une annexe à la déclaration de résultat et se paie au plus tard avec le solde de l’impôt sur les sociétés (relevé 2572). Comptabilisée au compte ${NON_PROFESSIONAL_ASSETS_ACCOUNT}, Kledg la réintègre (non déductible).`,
    })
  }
  if (input.goodwill && input.goodwill.deductibleLabels.length > 0) {
    checks.push({
      id: 'goodwill',
      severity: 'info',
      title: 'Amortissement du fonds commercial déduit',
      detail: 'Le fonds acquis entre le 1er janvier 2022 et le 31 décembre 2029 s’amortit en franchise d’impôt, sauf s’il a été acquis auprès d’une entreprise liée ou contrôlée par la même personne physique que la société (CGI, art. 39, 1, 2°)\u00a0: dans ce cas, réintégrez l’amortissement à la main (2033-B ligne 318, 2058-A ligne WE).',
      items: input.goodwill.deductibleLabels,
    })
  }
  if (input.goodwill && input.goodwill.unmatchedBookedCents > 0) {
    checks.push({
      id: 'goodwill',
      severity: 'warning',
      title: 'Amortissement d’un fonds commercial hors du registre',
      detail: `${euros(input.goodwill.unmatchedBookedCents)} d’amortissement au compte 2807 sans fonds commercial suivi dans les immobilisations. Il n’est déductible que pour un fonds acquis entre le 1er janvier 2022 et le 31 décembre 2029 (CGI, art. 39, 1, 2°)\u00a0: sinon, réintégrez-le à la main, ou enregistrez le fonds dans les immobilisations.`,
      link: { label: 'Voir les immobilisations', page: 'fixed-assets' },
    })
  }
  if (input.scs) {
    checks.push({
      id: 'scs-share',
      severity: 'warning',
      title: 'Société en commandite simple',
      detail: 'Sauf option de la société pour l’impôt sur les sociétés, seule la part des bénéfices des commanditaires y est soumise (CGI, art. 206, 4)\u00a0; la part des commandités est imposée à l’impôt sur le revenu (art. 8). Kledg calcule l’impôt sur tout le résultat\u00a0: déduisez la part des commandités par une ligne à la main.',
    })
  }
  if (input.acomptesCoverTax) {
    checks.push({
      id: 'acomptes-cover',
      severity: 'info',
      title: 'Acomptes versés au moins égaux à l’impôt estimé',
      detail: 'Les acomptes déjà versés pour cet exercice atteignent l’impôt sur les sociétés que Kledg estime pour lui, avant crédits d’impôt : vous pouvez vous dispenser des acomptes restants (CGI, art. 1668, 4 bis : case 04 du relevé 2571). Si l’impôt définitif se révèle plus élevé, l’insuffisance d’acomptes expose à des pénalités.',
    })
  }
  const carryBack = input.carryBack
  if (carryBack) {
    const items: string[] = []
    if (carryBack.deficitCents === 0) items.push('L’exercice n’est pas déficitaire : il n’y a rien à reporter en arrière.')
    if (!carryBack.previousKnown) items.push('Le dépôt de la déclaration de l’exercice précédent n’est pas enregistré : son bénéfice, limite du report, n’est pas connu.')
    else if (carryBack.requestedCents > carryBack.carriedBackCents && carryBack.deficitCents > 0) items.push(`Montant demandé ramené à ${euros(carryBack.carriedBackCents)} : au plus le déficit de l’exercice, le bénéfice de l’exercice précédent et 1 000 000 €.`)
    if (carryBack.carriedBackCents > 0 && carryBack.bookedCents !== carryBack.receivableCents) items.push(`Créance estimée à ${euros(carryBack.receivableCents)}, compte 699 créditeur de ${euros(carryBack.bookedCents)} : comptabilisez la créance (débit 444, crédit 699) ou vérifiez son montant.`)
    checks.push({
      id: 'carry-back',
      severity: items.length > 0 ? 'warning' : 'info',
      title: 'Report en arrière du déficit',
      detail: 'L’option se formule sur la déclaration de résultat (2058-A ligne ZL, 2033-B ligne 356) et le formulaire 2039-SD, que Kledg ne remplit pas. Kledg ne connaît ni la part du bénéfice précédent distribuée ou exonérée, ni l’impôt payé par des crédits : retirez-les du montant demandé (CGI, art. 220 quinquies). La créance se rembourse au terme de cinq ans si elle n’a pas servi à payer l’impôt.',
      items,
    })
  }
  const patronage = input.patronage
  if (patronage && patronage.giftsCents > 0) {
    const items: string[] = [`Réduction d’impôt : ${euros(patronage.reductionCents)} (plafond des dons retenus : ${euros(patronage.ceilingCents)}).`]
    if (patronage.carriedForwardGiftsCents > 0) items.push(`${euros(patronage.carriedForwardGiftsCents)} de dons dépassent le plafond : ils ouvrent droit à la réduction sur les cinq exercices suivants.`)
    if ((input.creditsLostCents ?? 0) > 0) items.push(`${euros(input.creditsLostCents ?? 0)} de réduction dépassent l’impôt de l’exercice : non remboursés, à reporter sur l’impôt des cinq exercices suivants.`)
    if (patronage.declarationRequired) items.push('Dons de plus de 10 000 € : déclarez les montants, les bénéficiaires et les contreparties sur la déclaration des réductions et crédits d’impôt (art. 238 bis, 6).')
    checks.push({
      id: 'patronage',
      severity: 'info',
      title: 'Réduction d’impôt mécénat',
      detail: 'Kledg réintègre les dons saisis et calcule la réduction (CGI, art. 238 bis) : 60 % des dons, 40 % au-delà de 2 000 000 €, retenus dans la limite de 20 000 € ou de 5 ‰ du chiffre d’affaires. Les dons à des organismes d’aide aux personnes en difficulté restent à 60 % : saisis ici, ils sont comptés avec les autres.',
      items,
    })
  }
  if (input.vehicles && input.vehicles.assetsCents > 0 && input.vehicles.taxBookedCents === 0) {
    checks.push({
      id: 'vehicle-taxes',
      severity: 'info',
      title: 'Taxes annuelles sur les véhicules à examiner',
      detail: `${euros(input.vehicles.assetsCents)} de matériel de transport (compte 2182) et aucune taxe au compte 63514. Les voitures de tourisme affectées à l’activité supportent deux taxes annuelles, sur les émissions de CO2 et de polluants (CIBS, art. L. 421-94 et suivants), déclarées en janvier (annexe 3310-A de la déclaration de TVA au régime réel normal) et non déductibles du résultat. Kledg ne tient pas les caractéristiques des véhicules et ne les calcule pas ici.`,
    })
  }
  if ((input.partnerInterestCents ?? 0) > 0) {
    checks.push({
      id: 'partner-interest',
      severity: 'info',
      title: 'Intérêts des comptes courants d’associés',
      detail: `${euros(input.partnerInterestCents ?? 0)} au compte 6615. Ces intérêts ne sont déductibles que dans la limite du taux effectif moyen des prêts à taux variable aux entreprises, publié chaque trimestre, et si le capital est entièrement libéré (CGI, art. 39, 1, 3°) : réintégrez l’excédent à la main (2058-A ligne WQ, 2033-B ligne 330).`,
    })
  }
  if (input.largeCompanyFloorPercent) {
    checks.push({
      id: 'last-acompte',
      severity: 'warning',
      title: 'Dernier acompte des grandes entreprises',
      detail: `Chiffre d’affaires de 250 M€ ou plus : le dernier acompte de l’exercice suivant doit porter le total des acomptes à ${input.largeCompanyFloorPercent} % au moins de l’impôt estimé pour cet exercice (CGI, art. 1668, 1). Kledg calcule le quart de l’impôt de référence : ajustez le dernier acompte à votre estimation.`,
    })
  }
  return checks
}

/** The figures can be declared as computed: no blocking check. */
export function isReliable(checks: CorporateTaxCheck[]): boolean {
  return checks.every((c) => c.severity !== 'blocking')
}
