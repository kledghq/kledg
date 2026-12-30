/**
 * The international obligations of a company at the IS, from @kledg/law
 * (is-complements.ts), on the facts the company types on the IS page
 * (CorporateTaxReturn.international, InternationalFactsSchema):
 *
 * - transferPricingReturn: the return n° 2257-SD on the transfer pricing
 *   policy (CGI art. 223 quinquies B), due six months after the result
 *   return by a company of 50 M€ of turnover or gross assets or linked to one;
 * - transferPricingDocumentation and transferPricingDocumentationFine: the
 *   master file and local file of LPF art. L13 AA (and L13 AB for a
 *   non-cooperative State), to produce within thirty days of a formal notice,
 *   and the fine of CGI art. 1735 ter;
 * - controlledForeignCompany: the profits of a branch or an entity under a
 *   privileged regime taxed in France (CGI art. 209 B) and the statement of
 *   CGI ann. II art. 102 Z;
 * - overseasInvestmentDeclaration: the declaration 2083-SD of an overseas
 *   productive investment (CGI art. 242 sexies), due with the result return;
 * - overseasInvestmentCredit: the credit of CGI art. 244 quater W on the base
 *   typed for an investment under that scheme.
 *
 * What Kledg decides: the gross assets are read from the books (debit
 * balances of classes 2 to 5 before depreciation and impairment, accounts 28,
 * 29, 39, 49 and 59 left out), an approximation of the « actif brut » of the
 * balance sheet; the turnover is that of the SIG. The share of a controlled
 * entity's profit taxed under 209 B is added back on the line
 * `liasseAdjustmentLine` names (controlledForeignAdjustments). Pure,
 * client-safe.
 */

import { z } from 'zod'
import * as Cgi_1735_ter from '@kledg/law/Cgi_1735_ter'
import * as Cgi_209_b from '@kledg/law/Cgi_209_b'
import * as Cgi_223_quinquies_b from '@kledg/law/Cgi_223_quinquies_b'
import * as Cgi_242_sexies from '@kledg/law/Cgi_242_sexies'
import * as Cgi_244_quater_w from '@kledg/law/Cgi_244_quater_w'
import * as Cgian2_102_z from '@kledg/law/Cgian2_102_z'
import * as Lpf_l13_aa from '@kledg/law/Lpf_l13_aa'
import * as Lpf_l13_ab from '@kledg/law/Lpf_l13_ab'
import { cents, date, decimal, isoDate, money, textInForce, UNIT } from '@kledg/law/valeurs'
import { formatEuros, formatLawDay } from '@/lib/utils/law-format'
import { MAX_AMOUNT_CENTS } from '@/lib/utils/money'
import type { Adjustment } from './compute'
import { liasseLinesOf } from './liasse-lines'
import { bpRound } from '@/lib/law/numbers'

export const OVERSEAS_SCHEMES = ['199 undecies A', '199 undecies B', '199 undecies C', '217 undecies', '217 duodecies', '244 quater W', '244 quater X', '244 quater Y', 'other'] as const
/** The scheme of an overseas productive investment (the cases of Cgi_242_sexies.Regime). */
export type OverseasInvestmentScheme = (typeof OVERSEAS_SCHEMES)[number]

const SCHEMES: Record<OverseasInvestmentScheme, () => Cgi_242_sexies.Regime> = {
  '199 undecies A': () => Cgi_242_sexies.Regime.Article199UndeciesA(UNIT),
  '199 undecies B': () => Cgi_242_sexies.Regime.Article199UndeciesB(UNIT),
  '199 undecies C': () => Cgi_242_sexies.Regime.Article199UndeciesC(UNIT),
  '217 undecies': () => Cgi_242_sexies.Regime.Article217Undecies(UNIT),
  '217 duodecies': () => Cgi_242_sexies.Regime.Article217Duodecies(UNIT),
  '244 quater W': () => Cgi_242_sexies.Regime.Article244QuaterW(UNIT),
  '244 quater X': () => Cgi_242_sexies.Regime.Article244QuaterX(UNIT),
  '244 quater Y': () => Cgi_242_sexies.Regime.Article244QuaterY(UNIT),
  other: () => Cgi_242_sexies.Regime.AutreRegime(UNIT),
}

/** The forms the articles name (CGI art. 223 quinquies B: 2257-SD; art. 242 sexies: 2083-SD). */
const TRANSFER_PRICING_FORM = '2257-SD'
const OVERSEAS_FORM = '2083-SD'

/** Cents, integers within the amounts Kledg stores (client-safe: lib/api/zod-fields pulls the server errors). */
const centsField = (options: { min?: number; negative?: string } = {}) =>
  z
    .number({ error: 'Montant invalide' })
    .int('Montant en centimes entiers')
    .max(MAX_AMOUNT_CENTS, 'Montant trop élevé')
    .min(options.min ?? -MAX_AMOUNT_CENTS, options.min === undefined ? 'Montant trop élevé' : (options.negative ?? 'Le montant ne peut pas être négatif'))
const DAY = /^\d{4}-\d{2}-\d{2}$/
const validDay = (v: string) => DAY.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v
/** A calendar day, or '' and null to clear it. */
const optionalCalendarDay = (message: string) =>
  z
    .string({ error: message })
    .refine((v) => v === '' || validDay(v), message)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()

const percent = (what: string) => z.number({ error: `${what} invalide` }).min(0, `${what} invalide`).max(100, `${what} invalide`)

export const ForeignEntitySchema = z.object({
  name: z.string({ error: 'Nom requis' }).trim().min(1, 'Nom requis').max(200, '200 caractères au maximum'),
  form: z.enum(['branch', 'entity'], { error: 'Forme inconnue\u00a0: branch ou entity' }),
  /** Closing day of the foreign exercice ending in the exercice of the company. */
  closingOn: z.string({ error: 'Date de clôture invalide' }).refine(validDay, 'Date de clôture invalide'),
  holdingPercent: percent('Pourcentage de détention').optional(),
  heldByLinkedFrenchCompanies: z.boolean().optional(),
  notTaxed: z.boolean().optional(),
  localTaxCents: centsField({ min: 0, negative: 'L’impôt local ne peut pas être négatif' }),
  frenchTaxCents: centsField({ min: 0, negative: 'L’impôt français ne peut pas être négatif' }),
  profitCents: centsField(),
  inEu: z.boolean().optional(),
  artificial: z.boolean().optional(),
  mainPurposeProof: z.boolean().optional(),
  effectiveActivity: z.boolean().optional(),
})
export type ForeignEntity = z.infer<typeof ForeignEntitySchema>

export const OverseasInvestmentSchema = z.object({
  label: z.string({ error: 'Libellé requis' }).trim().min(1, 'Libellé requis').max(200, '200 caractères au maximum'),
  scheme: z.enum(OVERSEAS_SCHEMES, { error: 'Dispositif inconnu' }),
  leased: z.boolean().optional(),
  /** Scheme 244 quater W: base of the credit (CGI art. 244 quater W, II), cents; absent: no credit computed. */
  creditBaseCents: centsField({ min: 0, negative: 'La base du crédit ne peut pas être négative' }).optional(),
  /** Scheme 244 quater W: day the investment was put into service (dates the rate); absent: the closing day. */
  inServiceOn: optionalCalendarDay('Date de mise en service invalide'),
  /** Scheme 244 quater W: investment in Guyane or Mayotte (higher rate under the income tax only). */
  inGuyaneOrMayotte: z.boolean().optional(),
})
export type OverseasInvestment = z.infer<typeof OverseasInvestmentSchema>

/** The international facts of an exercice (CorporateTaxReturn.international). Every field is optional: absent, the condition is not met. */
export const InternationalFactsSchema = z.object({
  /** Holds at the closing more than half of an entity of 50 M€ of turnover or gross assets (CGI art. 223 quinquies B, I, b). */
  holdsLargeEntity: z.boolean().optional(),
  /** More than half held at the closing by such an entity (c). */
  heldByLargeEntity: z.boolean().optional(),
  taxGroupMember: z.boolean().optional(),
  groupHasLargeEntity: z.boolean().optional(),
  /** Transactions with linked entities established outside France (LPF art. L13 AA). */
  foreignRelatedTransactions: z.boolean().optional(),
  /** Transactions with linked entities in a non-cooperative State (CGI art. 238-0 A, LPF art. L13 AB). */
  nonCooperativeStateTransactions: z.boolean().optional(),
  /** Amount of the transactions with linked entities, for the ceiling of the fine of CGI art. 1735 ter. */
  relatedTransactionsCents: centsField({ min: 0, negative: 'Le montant ne peut pas être négatif' }).optional(),
  /** Day the formal notice to produce the documentation was received. */
  formalNoticeOn: optionalCalendarDay('Date de mise en demeure invalide'),
  foreignEntities: z.array(ForeignEntitySchema).max(20, 'Au plus 20 entités').optional(),
  overseasInvestments: z.array(OverseasInvestmentSchema).max(20, 'Au plus 20 investissements').optional(),
})
export type InternationalFacts = z.infer<typeof InternationalFactsSchema>

/** The stored facts, or none when the JSON is not valid (an older shape): never a guess. */
export function parseInternationalFacts(value: unknown): InternationalFacts {
  const parsed = InternationalFactsSchema.safeParse(value ?? {})
  return parsed.success ? parsed.data : {}
}

/** The figures of the exercice the checks read. */
export interface InternationalContext {
  /** First and last day of the exercice. */
  startDate: string
  closingDate: string
  turnoverCents: number
  grossAssetsCents: number
}

/** The check ids of this module, in the union of CorporateTaxCheck (checks.ts). */
export type InternationalCheckId = 'transfer-pricing-return' | 'transfer-pricing-documentation' | 'controlled-foreign' | 'overseas-investment'

export interface InternationalCheck {
  id: InternationalCheckId
  severity: 'warning' | 'info'
  title: string
  detail: string
  items?: string[]
}

/** Gross assets from the account totals: debit balances of classes 2 to 5, depreciation and impairment (28, 29, 39, 49, 59) left out. */
export function grossAssetsCents(accounts: readonly { code: string; debitCents: number; creditCents: number }[]): number {
  return accounts
    .filter((a) => /^[2-5]/.test(a.code) && !/^(28|29|39|49|59)/.test(a.code))
    .reduce((sum, a) => sum + Math.max(a.debitCents - a.creditCents, 0), 0)
}

const links = (f: InternationalFacts) => ({
  holdsLargeEntity: f.holdsLargeEntity ?? false,
  heldByLargeEntity: f.heldByLargeEntity ?? false,
  taxGroupMember: f.taxGroupMember ?? false,
  groupHasLargeEntity: f.groupHasLargeEntity ?? false,
})

/** A percentage between 0 and 100 as a Catala fraction. */
const percentShare = (n: number | undefined, name: string) => {
  const v = n ?? 0
  if (!Number.isFinite(v) || v < 0 || v > 100) throw new RangeError(`${name} must be a percentage between 0 and 100, got ${v}`)
  return decimal(Math.round(v * 10_000) / 1_000_000)
}

/** The rule of CGI art. 209 B for a foreign enterprise or entity typed (`Cgi_209_b.beneficesEtrangers`), and the return of CGI ann. II art. 102 Z; null before the text. */
function controlledForeignOf(e: ForeignEntity) {
  if (textInForce(Cgi_209_b, e.closingOn) === null) return null
  const asOf = date(e.closingOn)
  const holding = e.form === 'entity' ? e.holdingPercent : undefined
  const r = Cgi_209_b.beneficesEtrangers({
    dateAppreciationIn: asOf,
    formeIn: e.form === 'branch' ? Cgi_209_b.Forme.EntrepriseExploitee(UNIT) : Cgi_209_b.Forme.EntiteJuridique(UNIT),
    tauxDeDetentionIn: percentShare(holding, 'holdingPercent'),
    detenueParDesEntreprisesFrancaisesLieesIn: e.heldByLinkedFrenchCompanies ?? false,
    proportionDetenueIn: percentShare(holding, 'sharePercent'),
    nonImposableIn: e.notTaxed ?? false,
    impotLocalIn: money(e.localTaxCents, 'localTaxCents'),
    impotEnFranceIn: money(e.frenchTaxCents, 'frenchTaxCents'),
    etablieDansLUnionEuropeenneIn: e.inEu ?? false,
    montageArtificielIn: e.artificial ?? false,
    preuveObjetPrincipalIn: e.mainPurposeProof ?? false,
    activiteIndustrielleOuCommercialeEffectiveIn: e.effectiveActivity ?? false,
    beneficeIn: money(e.profitCents, 'profitCents'),
    impotLocalComparableIn: true,
    retenuesDeSourceTierceIn: money(0),
  })
  const inI = r.controle && r.regimePrivilegie
  const safeHarbour: 'eu' | 'purpose' | null = !inI ? null : r.excluParLeIi ? 'eu' : r.excluParLeIii ? 'purpose' : null
  const s = Cgian2_102_z.declarationSelonArticle209B({ dateAppreciationIn: asOf, beneficesEtrangersIn: r })
  return {
    privilegedRegime: r.regimePrivilegie,
    safeHarbour,
    taxable: r.imposable,
    taxableIncomeCents: cents(r.revenuImposable),
    deemedReceivedOn: isoDate(r.dateAcquisition),
    localTaxCreditCents: cents(r.impotLocalImputable),
    withholdingCreditCents: cents(r.retenuesImputables),
    statement: s.declarationComplete ? ('full' as const) : s.declarationReduite ? ('reduced' as const) : null,
  }
}

type SizeFacts = { turnoverCents: number; grossAssetsCents: number; holdsLargeEntity: boolean; heldByLargeEntity: boolean; taxGroupMember: boolean; groupHasLargeEntity: boolean }

/** The 2257-SD of CGI art. 223 quinquies B for the exercice closed on `closing` (`Cgi_223_quinquies_b.declaration`); null before the text. */
function transferPricingReturnOf(closing: string, size: SizeFacts) {
  if (textInForce(Cgi_223_quinquies_b, closing) === null) return null
  const r = Cgi_223_quinquies_b.declaration({
    dateAppreciationIn: date(closing),
    chiffreAffairesHtIn: money(size.turnoverCents),
    actifBrutIn: money(size.grossAssetsCents),
    detientUneEntiteViseeIn: size.holdsLargeEntity,
    detenueParUneEntiteViseeIn: size.heldByLargeEntity,
    membreDUnGroupeFiscalIn: size.taxGroupMember,
    groupeAvecUneEntiteViseeIn: size.groupHasLargeEntity,
  })
  return { due: r.declarationDue, dueDate: isoDate(r.dateLimite), filedByParent: r.souscriteParLaSocieteMere, transactionThresholdCents: cents(r.seuilDesOperations), form: TRANSFER_PRICING_FORM }
}

/** The 2083-SD of CGI art. 242 sexies for an investment (`Cgi_242_sexies.declaration`); null before the text. */
function overseasDeclarationOf(closing: string, inv: { scheme: OverseasInvestmentScheme; leased?: boolean }) {
  if (textInForce(Cgi_242_sexies, closing) === null) return null
  const r = Cgi_242_sexies.declaration({ dateAppreciationIn: date(closing), regimeIn: SCHEMES[inv.scheme](), donneEnLocationIn: inv.leased ?? false })
  return { due: r.declarationDue, lesseeIdentity: r.identiteDuLocataire, dueDate: isoDate(r.dateLimite), form: OVERSEAS_FORM }
}

/**
 * The share of the profits of each foreign enterprise or entity taxable in
 * France under CGI art. 209 B (`Cgi_209_b.beneficesEtrangers`, revenuImposable),
 * added back to the tax result on the line `liasseAdjustmentLine` gives the
 * profits of art. 209 B: L7 of the 2058-A-SD (« Résultats bénéficiaires visés
 * à l'article 209 B du CGI », part of K7) and, the 2033-B-SD naming none,
 * 330 (reading of @kledg/law). Ids derive from the name and closing day of
 * the entity; they are also those of the manual lines Kledg proposed before
 * it placed the profit itself (the loader drops such a line, so the profit
 * is not counted twice).
 */
export function controlledForeignAdjustments(facts: InternationalFacts, closing: string): Adjustment[] {
  const out: Adjustment[] = []
  for (const e of facts.foreignEntities ?? []) {
    const cfc = controlledForeignOf(e)
    if (!cfc || !cfc.taxable || cfc.taxableIncomeCents <= 0) continue
    const slug = `${e.name}-${e.closingOn}`.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30)
    out.push({
      id: `cfc-${slug}`,
      kind: 'reintegration',
      origin: 'manual',
      label: `Bénéfice imposable de ${e.name} (CGI, art. 209 B)`.slice(0, 200),
      amountCents: cfc.taxableIncomeCents,
      form: liasseLinesOf(closing, 'controlledForeignCompanyProfit').form,
      source: null,
      hint: `Part des bénéfices de l’exercice clos le ${formatLawDay(e.closingOn)}, réputée acquise le ${formatLawDay(cfc.deemedReceivedOn)} (CGI, art. 209 B, I), calculée sur l’entité saisie dans les liens à l’étranger.`,
    })
  }
  return out
}

/** The documentation of LPF art. L13 AA for the exercice opened on `start`, and the file of L13 AB (non-cooperative States); null before the text. */
function transferPricingDocumentationOf(start: string, size: SizeFacts, nonCooperativeStateTransactions: boolean, formalNoticeOn: string | undefined) {
  if (textInForce(Lpf_l13_aa, start) === null) return null
  const asOf = date(start)
  const r = Lpf_l13_aa.documentation({
    dateAppreciationIn: asOf,
    chiffreAffairesHtIn: money(size.turnoverCents),
    actifBrutIn: money(size.grossAssetsCents),
    detientUneEntiteViseeIn: size.holdsLargeEntity,
    detenueParUneEntiteViseeIn: size.heldByLargeEntity,
    membreDUnGroupeFiscalIn: size.taxGroupMember,
    groupeAvecUneEntiteViseeIn: size.groupHasLargeEntity,
    transactionsAvecDesEntreprisesAssocieesIn: true,
    dateMiseEnDemeureIn: date(formalNoticeOn ?? start),
  })
  const c = Lpf_l13_ab.documentationSelonL13AA({ dateAppreciationIn: asOf, documentationIn: r, transactionsAvecUnEtatNonCooperatifIn: nonCooperativeStateTransactions })
  return { due: r.documentationDue, thresholdCents: cents(r.seuil), nonCooperativeStateFileDue: c.documentationComplementaireDue, formalNoticeDeadline: formalNoticeOn === undefined ? null : isoDate(r.dateLimiteMiseEnDemeure) }
}

/** What the international facts call for, for the IS page: nothing when no condition is met. */
export function internationalChecks(facts: InternationalFacts, ctx: InternationalContext): InternationalCheck[] {
  const checks: InternationalCheck[] = []
  const size = { turnoverCents: Math.max(ctx.turnoverCents, 0), grossAssetsCents: Math.max(ctx.grossAssetsCents, 0), ...links(facts) }
  const sizeItems = [`Chiffre d’affaires de l’exercice\u00a0: ${formatEuros(size.turnoverCents)}. Actif brut lu dans les comptes (classes 2 à 5 avant amortissements et dépréciations)\u00a0: ${formatEuros(size.grossAssetsCents)}.`]

  const ret = transferPricingReturnOf(ctx.closingDate, size)
  if (!ret) {
    checks.push({ id: 'transfer-pricing-return', severity: 'warning', title: 'Déclaration de prix de transfert (2257-SD)', detail: `Kledg ne connaît pas la règle de l’article 223 quinquies B du CGI pour un exercice clos le ${formatLawDay(ctx.closingDate)}\u00a0: vérifiez si la déclaration est due.` })
  } else if (ret.due) {
    checks.push({
      id: 'transfer-pricing-return',
      severity: 'warning',
      title: 'Déclaration de prix de transfert (2257-SD)',
      detail: `${ret.filedByParent ? 'La société mère du groupe fiscal dépose la déclaration n° 2257-SD pour la société' : `La déclaration n° ${ret.form} est due au plus tard le ${formatLawDay(ret.dueDate)}`}, six mois après la déclaration de résultat (CGI, art. 223 quinquies B)\u00a0: politique de prix de transfert du groupe et transactions avec les entreprises liées établies hors de France, résumées par nature au-delà de ${formatEuros(ret.transactionThresholdCents)}. Kledg ne la prépare ni ne la dépose.`,
      items: sizeItems,
    })
  }

  if (facts.foreignRelatedTransactions) {
    const doc = transferPricingDocumentationOf(ctx.startDate, size, facts.nonCooperativeStateTransactions ?? false, facts.formalNoticeOn || undefined)
    if (!doc) {
      checks.push({ id: 'transfer-pricing-documentation', severity: 'warning', title: 'Documentation des prix de transfert', detail: `Kledg ne connaît pas la règle de l’article L13 AA du LPF pour un exercice ouvert le ${formatLawDay(ctx.startDate)}\u00a0: vérifiez si la documentation est due.` })
    } else if (doc.due || doc.nonCooperativeStateFileDue) {
      const fine = textInForce(Cgi_1735_ter, ctx.closingDate) === null ? null : Cgi_1735_ter.amende({ dateAppreciationIn: date(ctx.closingDate), transactionsConcerneesIn: money(facts.relatedTransactionsCents ?? 0), rectificationsIn: money(0) })
      const items = [...sizeItems]
      if (doc.due) items.push(`Seuil de chiffre d’affaires ou d’actif brut de la documentation\u00a0: ${formatEuros(doc.thresholdCents)} (LPF, art. L13 AA).`)
      if (doc.nonCooperativeStateFileDue) items.push('Transactions avec une entreprise liée d’un État ou territoire non coopératif\u00a0: une documentation complémentaire est due, avec les états financiers de l’entreprise bénéficiaire (LPF, art. L13 AB).')
      if (doc.formalNoticeDeadline) items.push(`Mise en demeure reçue\u00a0: la documentation est à produire au plus tard le ${formatLawDay(doc.formalNoticeDeadline)} (trente jours).`)
      if (fine) {
        items.push(
          facts.relatedTransactionsCents
            ? `Défaut de production après mise en demeure\u00a0: amende de ${formatEuros(cents(fine.amendeMinimale))} au moins et de ${formatEuros(cents(fine.amendeMaximale))} au plus sur les transactions saisies, ou 5\u00a0% des rehaussements s’ils sont plus élevés, par exercice contrôlé (CGI, art. 1735 ter).`
            : `Défaut de production après mise en demeure\u00a0: amende d’au moins ${formatEuros(cents(fine.amendeMinimale))} par exercice contrôlé (CGI, art. 1735 ter). Saisissez le montant des transactions avec les entreprises liées pour en voir le plafond.`,
        )
      }
      checks.push({
        id: 'transfer-pricing-documentation',
        severity: 'warning',
        title: 'Documentation des prix de transfert',
        detail: `${doc.due ? 'La société tient à disposition de l’administration, dès le début d’un contrôle, un fichier principal sur le groupe et un fichier local sur ses transactions avec les entreprises liées (LPF, art. L13 AA).' : 'La documentation générale de l’article L13 AA du LPF n’est pas due, mais les transactions avec un État ou territoire non coopératif appellent la documentation de l’article L13 AB.'} Kledg ne la prépare pas.`,
        items,
      })
    }
  }

  for (const e of facts.foreignEntities ?? []) {
    const cfc = controlledForeignOf(e)
    if (!cfc) {
      checks.push({ id: 'controlled-foreign', severity: 'warning', title: `Entité à l’étranger\u00a0: ${e.name}`, detail: `Kledg ne connaît pas la règle de l’article 209 B du CGI pour un exercice clos le ${formatLawDay(e.closingOn)}\u00a0: vérifiez si ses bénéfices sont imposables en France.` })
      continue
    }
    if (!cfc.taxable && cfc.statement === null) continue
    const items: string[] = []
    if (cfc.privilegedRegime) items.push('Régime fiscal privilégié\u00a0: l’impôt local est inférieur de 40\u00a0% au moins à l’impôt français (CGI, art. 238 A).')
    if (cfc.safeHarbour === 'eu') items.push('Établie dans l’Union européenne sans montage artificiel\u00a0: les bénéfices ne sont pas imposés en France (CGI, art. 209 B, II).')
    if (cfc.safeHarbour === 'purpose') items.push('Activité industrielle ou commerciale effective ou autre objet principal établi\u00a0: les bénéfices ne sont pas imposés en France (CGI, art. 209 B, III).')
    if (cfc.taxable) {
      items.push(`Bénéfice imposable en France dans la part détenue\u00a0: ${formatEuros(cfc.taxableIncomeCents)}, réputé acquis le ${formatLawDay(cfc.deemedReceivedOn)}. Kledg le réintègre au résultat fiscal, sur la ligne des résultats visés à l’article 209 B.`)
      if (cfc.localTaxCreditCents > 0) items.push(`Impôt local imputable sur l’impôt sur les sociétés\u00a0: ${formatEuros(cfc.localTaxCreditCents)}.`)
      if (cfc.withholdingCreditCents > 0) items.push(`Retenues à la source d’un État tiers imputables\u00a0: ${formatEuros(cfc.withholdingCreditCents)}.`)
    }
    if (cfc.statement) items.push(cfc.statement === 'full' ? 'Joindre à la déclaration de résultat la déclaration complète de l’article 102 Z de l’annexe II au CGI (identité, activité, comptes, impôt payé, part détenue).' : 'Joindre à la déclaration de résultat la déclaration simplifiée de l’article 102 Z, II, de l’annexe II au CGI (identité et part détenue).')
    checks.push({
      id: 'controlled-foreign',
      severity: cfc.taxable ? 'warning' : 'info',
      title: `${e.form === 'branch' ? 'Établissement' : 'Entité'} à l’étranger sous régime privilégié\u00a0: ${e.name}`,
      detail: cfc.taxable
        ? 'Les bénéfices de cette entreprise ou entité, soumise à un régime fiscal privilégié, sont imposables en France dans la part détenue (CGI, art. 209 B, I).'
        : 'Les bénéfices de cette entité ne sont pas imposés en France, mais la société la déclare avec son résultat (CGI, ann. II, art. 102 Z).',
      items,
    })
  }

  for (const inv of facts.overseasInvestments ?? []) {
    if (inv.scheme === '244 quater W' && inv.creditBaseCents && !inServiceIn(inv, ctx.startDate, ctx.closingDate)) {
      checks.push({
        id: 'overseas-investment',
        severity: 'warning',
        title: `Crédit d’impôt outre-mer d’un autre exercice\u00a0: ${inv.label}`,
        detail: `L’investissement est mis en service le ${formatLawDay(inv.inServiceOn ?? ctx.closingDate)}, hors de l’exercice\u00a0: le crédit de l’article 244 quater W du CGI est accordé au titre de l’année de la mise en service et s’impute sur l’impôt sur les sociétés de l’exercice au cours duquel elle intervient (CGI, art. 199 ter U et 220 Z quater). Kledg ne le compte pas sur cet exercice.`,
      })
    }
    const decl = overseasDeclarationOf(ctx.closingDate, inv)
    if (!decl) {
      checks.push({ id: 'overseas-investment', severity: 'warning', title: `Investissement outre-mer\u00a0: ${inv.label}`, detail: `Kledg ne connaît pas la règle de l’article 242 sexies du CGI pour un exercice clos le ${formatLawDay(ctx.closingDate)}\u00a0: vérifiez si la déclaration est due.` })
      continue
    }
    if (!decl.due) continue
    checks.push({
      id: 'overseas-investment',
      severity: 'warning',
      title: `Déclaration d’investissement outre-mer (${decl.form})\u00a0: ${inv.label}`,
      detail: `L’investissement productif outre-mer qui bénéficie du dispositif de l’article ${inv.scheme === 'other' ? '242 sexies' : inv.scheme} du CGI se déclare sur le formulaire n° ${decl.form} au plus tard le ${formatLawDay(decl.dueDate)}, avec la déclaration de résultat (CGI, art. 242 sexies)\u00a0: nature, lieu, financement et conditions d’exploitation${decl.lesseeIdentity ? ', et identité du locataire' : ''}. Un défaut ou un retard est puni de l’amende de l’article 1729 B du CGI. Kledg ne la dépose pas.`,
    })
  }
  return checks
}

/** The credit of an overseas productive investment of CGI art. 244 quater W (`Cgi_244_quater_w.creditImpotOutreMer`), for the IS. */
export interface OverseasCredit {
  label: string
  baseCents: number
  ratePercent: number
  creditCents: number
}

/** Whether an investment of CGI art. 244 quater W is put into service in the exercice [startDate, closingDate] (the closing day when no day is typed). */
const inServiceIn = (inv: OverseasInvestment, startDate: string, closingDate: string): boolean => {
  const day = inv.inServiceOn ?? closingDate
  return day >= startDate && day <= closingDate
}

/**
 * The credits for productive investments overseas of the exercice (CGI art.
 * 244 quater W, `Cgi_244_quater_w.creditImpotOutreMer` at the day each one is put into
 * service, else the closing): the investments typed under that scheme with
 * a base, put into service in the exercice. The credit is granted for the
 * year it is put into service (244 quater W, IV, 1) and set off on the IS of
 * that exercice (art. 199 ter U through art. 220 Z quater): an investment put
 * into service in another exercice is left out here, and a check says so.
 * A refundable credit (2069-RCI-SD line OutreMerSecteurProductif, 2572-SD
 * II-C). Null rate when @kledg/law holds no text for the day: the investment
 * is left out, and the check of its declaration says so.
 */
export function overseasCredits(facts: InternationalFacts, startDate: string, closingDate: string): OverseasCredit[] {
  const out: OverseasCredit[] = []
  for (const inv of facts.overseasInvestments ?? []) {
    if (inv.scheme !== '244 quater W' || !inv.creditBaseCents) continue
    if (!inServiceIn(inv, startDate, closingDate)) continue
    const asOf = inv.inServiceOn ?? closingDate
    if (textInForce(Cgi_244_quater_w, asOf) === null) continue
    if (inv.creditBaseCents < 0) throw new RangeError(`baseCents must not be negative, got ${inv.creditBaseCents}`)
    const rule = Cgi_244_quater_w.creditImpotOutreMer({ dateAppreciationIn: date(asOf), assietteIn: money(inv.creditBaseCents), soumiseALImpotSurLesSocietesIn: true, realiseEnGuyaneOuAMayotteIn: inv.inGuyaneOrMayotte ?? false, excluDeLaMajorationIn: false, navireDePecheATauxReduitIn: false })
    const creditCents = cents(rule.credit)
    if (creditCents <= 0) continue
    out.push({ label: inv.label, baseCents: inv.creditBaseCents, ratePercent: bpRound(rule.taux) / 100, creditCents })
  }
  return out
}

/** The rule ids of the deadline calendar (lib/deadlines/rules.ts) of these obligations. */
export type InternationalRuleId = 'prix-transfert-2257' | 'investissement-outre-mer'

export interface InternationalDeadline {
  key: string
  ruleId: InternationalRuleId
  legalDate: string
  label: string
  form: string
  note: string
}

/** The dated returns of an exercice: the 2257-SD when the company files it, and the 2083-SD of each investment declared. */
export function internationalDeadlines(facts: InternationalFacts, ctx: InternationalContext): InternationalDeadline[] {
  const out: InternationalDeadline[] = []
  const size = { turnoverCents: Math.max(ctx.turnoverCents, 0), grossAssetsCents: Math.max(ctx.grossAssetsCents, 0), ...links(facts) }
  const ret = transferPricingReturnOf(ctx.closingDate, size)
  if (ret && ret.due && !ret.filedByParent) {
    out.push({
      key: ctx.closingDate,
      ruleId: 'prix-transfert-2257',
      legalDate: ret.dueDate,
      label: `Déclaration de prix de transfert ${ret.form} de l’exercice clos le ${formatLawDay(ctx.closingDate)}`,
      form: ret.form,
      note: 'Six mois après la déclaration de résultat (CGI, art. 223 quinquies B). Kledg ne la prépare ni ne la dépose.',
    })
  }
  const investments = (facts.overseasInvestments ?? []).filter((inv) => {
    const d = overseasDeclarationOf(ctx.closingDate, inv)
    return d !== null && d.due
  })
  if (investments.length > 0) {
    const d = overseasDeclarationOf(ctx.closingDate, investments[0])
    if (d) {
      out.push({
        key: ctx.closingDate,
        ruleId: 'investissement-outre-mer',
        legalDate: d.dueDate,
        label: `Déclaration des investissements outre-mer ${d.form} de l’exercice clos le ${formatLawDay(ctx.closingDate)}`,
        form: d.form,
        note: `${investments.map((i) => i.label).join(', ')}. Avec la déclaration de résultat (CGI, art. 242 sexies). Kledg ne la dépose pas.`,
      })
    }
  }
  return out
}
