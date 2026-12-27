/**
 * Format of a template of the rules library (bibliothèque de règles,
 * docs/bibliotheque-de-regles.md): a ready-made assignment rule that a
 * company adds to its rules, its accounts mapped to its own chart
 * (account-mapping.ts).
 *
 * A template is data, versioned in lib/rules-library/catalog: anyone can
 * contribute one by pull request. The schema below is checked for every
 * template by lib/rules-library/__tests__/catalog.test.ts, with the rules
 * a schema cannot express (PCG accounts that exist, VAT fields coherent with
 * the declared treatment, sources for any special VAT treatment, sample
 * labels that match and labels that do not).
 *
 * Entry lines have the shape of the lines of a saved rule
 * (RuleEntryLineSchema of lib/transactions/manage-rules.service.ts), with
 * standard PCG codes: a template never books the bank line, the engine
 * balances the entry on the bank account of the transaction.
 */

import * as Cibs_l211_31 from '@kledg/law/Cibs_l211_31'
import * as Cibs_l215_5 from '@kledg/law/Cibs_l215_5'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import { date, UNIT, type Decimal, optional } from '@kledg/law/valeurs'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { accountNumberIn, listLabel } from '@/lib/accounting/pcg-labels'
import { z } from 'zod'
import { accountCode } from '@/lib/api/zod-fields'
import { SELF_ASSESSED_DUE_ACCOUNTS } from '@/lib/invoices/self-assessed-accounts'

/** A Catala rate in basis points (0.2 is 2000). */
const bp = (r: Decimal): number => Number((r.num * BigInt(10000)) / r.den)

/**
 * The mainland normal and intermediate VAT rates of `day` in percent, with
 * the article of the normal rate, or null on a day no rule is held for.
 */
function mainlandRates(asOf: string): { normal: number; intermediate: number; normalArticle: string } | null {
  const r = Ordonnance_2025_1247_49.niveauxDeTaux({ dateAppreciationIn: date(asOf), territoireIn: Ordonnance_2025_1247_49.TerritoireDesTaux.Metropole(UNIT) })
  const intermediate = optional(r.intermediaire)
  if (r.code.tag === 'AucunCode' || intermediate === null) return null
  return { normal: bp(r.normal) / 100, intermediate: bp(intermediate) / 100, normalArticle: r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? 'CIBS, art. L213-151' : 'CGI, art. 278' }
}

/**
 * The mainland VAT rates of today in percent (CGI art. 278 and 279; CIBS
 * art. L213-151 from 2027), from @kledg/law: the fallback rates of the
 * templates, read when the catalogue loads.
 */
export function templateVatRates(asOf: string = new Date().toISOString().slice(0, 10)): { normal: number; intermediate: number } {
  const law = mainlandRates(asOf)
  if (!law) throw new Error(`Kledg ne connaît pas les taux de TVA en vigueur le ${asOf}.`)
  return { normal: law.normal, intermediate: law.intermediate }
}

/** The article that sets the normal rate today (CGI art. 278; CIBS art. L213-151 from 2027). */
export function normalRateArticle(asOf: string = new Date().toISOString().slice(0, 10)): string {
  const law = mainlandRates(asOf)
  if (!law) throw new Error(`Kledg ne connaît pas les taux de TVA en vigueur le ${asOf}.`)
  return law.normalArticle
}

/**
 * The articles that make the taxable customer liable for a service of art.
 * 259, 1° bought from a supplier established outside France on `asOf`, or
 * null when no rule makes the customer liable that day.
 */
function serviceReverseChargeArticles(asOf: string): string[] | null {
  const r = Ordonnance_2025_1247_49.redevableFournisseurNonEtabli({ dateAppreciationIn: date(asOf), operationIn: Ordonnance_2025_1247_49.OperationFournieDeLEtranger.PrestationDeServices(UNIT), destinataireIn: Cibs_l215_5.Destinataire.Assujetti(UNIT), destinataireIdentifieEnFranceIn: true })
  if (r.code.tag === 'AucunCode' || !r.destinataireRedevable) return null
  return r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? ['CIBS, art. L215-5', 'CIBS, art. L215-4'] : ['CGI, art. 283, 2']
}

/** A service supplied to a taxable customer whose seat is in France is located in France on `asOf` (CGI art. 259, 1°; CIBS art. L211-92 from 2027); null on a day no rule is held for. */
function b2bServiceInFrance(asOf: string): boolean | null {
  const I = Cibs_l211_31.Implantation
  const r = Ordonnance_2025_1247_49.lieuPrestationAUnAssujetti({ dateAppreciationIn: date(asOf), siegeIn: I.SurLeTerritoireDeTaxation(UNIT), etablissementStableIn: I.Aucune(UNIT), residenceSurLeTerritoireIn: false })
  return r.code.tag === 'AucunCode' ? null : r.situeEnFrance
}

/** The articles that make the taxable customer liable for a service bought outside France today (CGI art. 283, 2; CIBS art. L215-5 from 2027). */
export function reverseChargeArticles(asOf: string = new Date().toISOString().slice(0, 10)): string {
  const articles = serviceReverseChargeArticles(asOf)
  if (!articles) throw new Error(`Kledg ne connaît pas le redevable de la TVA d’un service acheté hors de France le ${asOf}.`)
  return articles.join(' ; ')
}

/** A rate in percent the French way, for the copy of the templates: 20, 5,5, 2,1, 1,05. */
export function frenchPercent(rate: number): string {
  return rate.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
}

/** The subdivision of the list for a VAT movement (Pcg_1214_44.compteDeTaxe of @kledg/law, PCG art. 1214-44 and 1121-1). */
function vatSubdivision(kind: 'DeductibleSurAutresBiensEtServices' | 'Collectee'): string {
  const subdivision = optional(Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe[kind](UNIT) }).subdivision)
  if (subdivision === null) throw new Error(`PCG art. 1214-44 names no subdivision for ${kind}`)
  return String(subdivision)
}

/**
 * VAT accounts of the template lines, from @kledg/law (PCG art. 1214-44):
 * 44566 deductible VAT on other goods and services, 44571 collected VAT,
 * 4452 VAT due on an intra-Community operation, and for a service of a
 * supplier established outside the Union the sub-account of 4457 the article
 * asks for (44572, lib/invoices/self-assessed-accounts.ts; GAPS 164).
 */
export const TEMPLATE_VAT_ACCOUNTS = {
  deductible: vatSubdivision('DeductibleSurAutresBiensEtServices'),
  collected: vatSubdivision('Collectee'),
  intraCommunityDue: String(Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe.DueIntracommunautaire(UNIT) }).compte),
  foreignServicesDue: SELF_ASSESSED_DUE_ACCOUNTS.foreignServices.code,
} as const

/** First day of the list of accounts of PCG art. 1121-1 that @kledg/law holds (ANC 2022-06). */
const PCG_LIST_DAY = '2025-01-01'

/** An account of the list of PCG art. 1121-1 and its label there (Pcg_1121_1.compteDuPlan of @kledg/law); throws when it is not in the list. */
export function pcgListAccount(code: string): { code: string; label: string } {
  const account = Pcg_1121_1.compteDuPlan({ dateAppreciationIn: date(PCG_LIST_DAY), numeroIn: accountNumberIn(code) })
  const label = listLabel(code)
  if (!account.applicable || !account.dansLaListe || label === null) throw new Error(`${code} is not in the list of PCG art. 1121-1`)
  return { code, label }
}

export const RULE_TEMPLATE_CATEGORIES = [
  { id: 'frais-bancaires', label: 'Frais bancaires' },
  { id: 'logiciels', label: 'Logiciels et SaaS' },
  { id: 'telecom', label: 'Télécom et internet' },
  { id: 'energie', label: 'Énergie' },
  { id: 'assurance', label: 'Assurances' },
  { id: 'social', label: 'Cotisations sociales' },
  { id: 'impots', label: 'Impôts et taxes' },
  { id: 'encaissements', label: 'Encaissements' },
  { id: 'transport', label: 'Transport' },
  { id: 'repas', label: "Repas d'affaires" },
  { id: 'carburant', label: 'Carburant' },
  { id: 'vehicules', label: 'Véhicules de tourisme' },
  { id: 'loyers', label: 'Loyers' },
  { id: 'honoraires', label: 'Honoraires' },
  { id: 'publicite', label: 'Publicité' },
  { id: 'fournitures', label: 'Fournitures' },
  { id: 'poste', label: 'Poste' },
  { id: 'presse', label: 'Presse' },
  { id: 'stripe', label: 'Stripe (compte connecté)' },
] as const

export type RuleTemplateCategory = (typeof RULE_TEMPLATE_CATEGORIES)[number]['id']

const CATEGORY_IDS = RULE_TEMPLATE_CATEGORIES.map((c) => c.id) as [RuleTemplateCategory, ...RuleTemplateCategory[]]

/**
 * VAT treatment of a template, what its lines must say (checked by the
 * catalog test):
 * - `standard`: VAT deductible at 20 %, detected by the bank (Qonto) with
 *   20 % as the fallback rate, on 44566;
 * - `reduced`: deductible at a reduced rate (10, 5,5 or 2,1 %), fixed or
 *   detected with that fallback; needs a source;
 * - `detected`: the rate depends on the invoice (exempt unless the supplier
 *   opted, mixed sellers): VAT detected by the bank only, no fallback rate;
 *   needs a source;
 * - `self-assessed`: a supplier established outside France, VAT
 *   autoliquidée at 20 % on 44566 and 4452 (44572 outside the Union) (CGI art. 283, 2 until
 *   2026-12-31, CIBS art. L215-5 from 2027-01-01); needs a source;
 * - `partial`: VAT deductible on a share of the amount only (fuel of
 *   passenger cars): a percentage line with VAT, the rest without; needs a
 *   source;
 * - `not-deductible`: VAT that cannot be deducted stays in the cost, no
 *   VAT line; needs a source;
 * - `none`: no VAT (exempt or outside its scope: insurance, taxes, social
 *   contributions, transfers); needs a source;
 * - `collected`: a sale at 20 %, VAT collected on 44571 (CGI art. 278),
 *   taken from the amount received; needs a source.
 */
export const VAT_TREATMENTS = ['standard', 'reduced', 'detected', 'self-assessed', 'partial', 'not-deductible', 'none', 'collected'] as const
export type VatTreatment = (typeof VAT_TREATMENTS)[number]

/** Treatments that are not the plain 20 % deduction: the template cites its legal source. */
export const SPECIAL_VAT_TREATMENTS: readonly VatTreatment[] = ['reduced', 'detected', 'self-assessed', 'partial', 'not-deductible', 'none', 'collected']

const pcgCode = accountCode('Code de compte PCG attendu')

const TemplateConditionSchema = z.object({
  conditionType: z.enum(['label', 'counterparty', 'reference', 'side', 'operationType', 'amount']),
  operator: z.enum(['equals', 'contains', 'startsWith', 'regex', 'gt', 'gte', 'lt', 'lte', 'between']),
  value: z.string().min(1).max(300),
  value2: z.string().max(300).optional(),
  /** The condition as a sentence for the card, required for a pattern ("Libellé contenant OVH ou OVHCLOUD"). */
  display: z.string().min(5).max(200).optional(),
})

const TemplateLineSchema = z.object({
  accountCode: pcgCode,
  lineType: z.enum(['debit', 'credit']),
  amountType: z.enum(['full', 'percentage', 'remaining']),
  amountValue: z.number().positive().max(100).optional(),
  description: z.string().max(200).optional(),
  vatType: z.enum(['none', 'deductible', 'intracom', 'import', 'collectible']).optional(),
  vatRateSource: z.enum(['fixed', 'transaction']).optional(),
  vatRate: z.number().min(0).max(100).optional(),
  /**
   * The rate in Guadeloupe, Martinique and La Réunion when the law sets
   * another one there for the operation (press: 1,05 %): taken instead of
   * `vatRate` for a company seated there (vatRateOfLine).
   */
  overseasVatRate: z.number().min(0).max(100).optional(),
  vatAccountCode: pcgCode.optional(),
  vatAccount2Code: pcgCode.optional(),
  /** Collected VAT on the debit side: a refund, which reverses the VAT of the sale (entry-line-calculator.ts). */
  vatOnDebit: z.boolean().optional(),
})

const TemplateSourceSchema = z.object({
  label: z.string().min(3).max(200),
  url: z.string().url().startsWith('https://'),
})

export const RuleTemplateSchema = z.object({
  /** Stable id (kebab-case): links and installed rules refer to it, never rename it. */
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60),
  name: z.string().min(3).max(80),
  category: z.enum(CATEGORY_IDS),
  description: z.string().min(10).max(300),
  conditions: z.array(TemplateConditionSchema).min(1).max(5),
  lines: z.array(TemplateLineSchema).min(1).max(5),
  vat: z.object({
    treatment: z.enum(VAT_TREATMENTS),
    /** One line: why this VAT treatment, shown on the card. */
    why: z.string().min(10).max(400),
  }),
  /** Official sources (BOFiP, Légifrance, impots.gouv) of the VAT or deductibility rule. */
  sources: z.array(TemplateSourceSchema).max(4),
  /** Bank labels the conditions must recognise (2 or 3), and close ones they must not. */
  samples: z.object({
    match: z.array(z.string().min(2)).min(2).max(4),
    noMatch: z.array(z.string().min(2)).max(4).optional(),
    /** Operation type of the sample lines, for a template that matches on it (the Stripe lines, stripe.fee...). */
    operationType: z.string().min(3).max(60).optional(),
  }),
})

export type RuleTemplate = z.infer<typeof RuleTemplateSchema>
export type RuleTemplateLine = z.infer<typeof TemplateLineSchema>
export type RuleTemplateCondition = z.infer<typeof TemplateConditionSchema>

/** Side condition of an expense (a debit of the bank account). */
export const DEBIT = { conditionType: 'side', operator: 'equals', value: 'debit' } as const
/** Side condition of a receipt (a credit of the bank account). */
export const CREDIT = { conditionType: 'side', operator: 'equals', value: 'credit' } as const

/**
 * Label condition: a case-insensitive pattern run by the linear-time
 * matcher (lib/transactions/rule-regex.ts), and the bank labels it stands
 * for, in words ("OVH, OVHCLOUD").
 */
export function labelMatches(pattern: string, words: string): RuleTemplateCondition {
  return { conditionType: 'label', operator: 'regex', value: pattern, display: `Libellé contenant ${words}` }
}

/** Expense line with VAT deductible at the normal rate (20 %), detected by the bank, the normal rate when it detects nothing. */
export function standardVatLine(accountCode: string): RuleTemplateLine {
  return { accountCode, lineType: 'debit', amountType: 'full', vatType: 'deductible', vatRateSource: 'transaction', vatRate: templateVatRates().normal, vatAccountCode: TEMPLATE_VAT_ACCOUNTS.deductible }
}

/** Expense line whose VAT is the one detected by the bank, none when it detects nothing. */
export function detectedVatLine(accountCode: string): RuleTemplateLine {
  return { accountCode, lineType: 'debit', amountType: 'full', vatType: 'deductible', vatRateSource: 'transaction', vatAccountCode: TEMPLATE_VAT_ACCOUNTS.deductible }
}

/**
 * Fallback rate of a template line for a company: `overseasVatRate` when
 * the line has one and the company's seat is in Guadeloupe, Martinique or
 * La Réunion (lib/invoices/vat-rates.ts vatTerritoryOf), else `vatRate`.
 */
export function vatRateOfLine(line: Pick<RuleTemplateLine, 'vatRate' | 'overseasVatRate'>, territory: 'mainland' | 'corsica' | 'overseas' | null): number | undefined {
  return territory === 'overseas' && line.overseasVatRate !== undefined ? line.overseasVatRate : line.vatRate
}

/** Expense line with VAT deductible at a reduced rate, detected by the bank, `rate` when it detects nothing. */
export function reducedVatLine(accountCode: string, rate: number): RuleTemplateLine {
  return { accountCode, lineType: 'debit', amountType: 'full', vatType: 'deductible', vatRateSource: 'transaction', vatRate: rate, vatAccountCode: TEMPLATE_VAT_ACCOUNTS.deductible }
}

/**
 * Service bought from a supplier established outside France: the amount
 * paid is the price without VAT, the company self-assesses the normal rate
 * (deductible on 44566, due on 4452 for a supplier in another member state,
 * on 44572 outside the Union: PCG art. 1214-44), CGI art. 283, 2 until 2026-12-31,
 * CIBS art. L215-5 from 2027-01-01: the service is located in France
 * (CGI art. 259, 1°; CIBS art. L211-92) and the customer is liable (a
 * service of art. 259, 1° to a taxable person), read
 * today. `intracom` for a supplier in the European Union,
 * `import` outside it.
 */
export function selfAssessedLine(accountCode: string, vatType: 'intracom' | 'import', asOf: string = new Date().toISOString().slice(0, 10)): RuleTemplateLine {
  // Located in France, at the taxable customer's, and due by the customer
  if (!b2bServiceInFrance(asOf) || !serviceReverseChargeArticles(asOf)) throw new Error(`Kledg ne connaît pas le redevable de la TVA d’un service acheté hors de France le ${asOf}.`)
  return {
    accountCode,
    lineType: 'debit',
    amountType: 'full',
    vatType,
    vatRateSource: 'fixed',
    vatRate: templateVatRates(asOf).normal,
    vatAccountCode: TEMPLATE_VAT_ACCOUNTS.deductible,
    vatAccount2Code: vatType === 'intracom' ? TEMPLATE_VAT_ACCOUNTS.intraCommunityDue : TEMPLATE_VAT_ACCOUNTS.foreignServicesDue,
  }
}

/** An exempt operation of the templates, with the facts its exemption turns on. */
export type VatExemptOperation =
  | { kind: 'credit' }
  | { kind: 'money_transfer'; debtCollection?: boolean }
  | { kind: 'insurance' }
  | { kind: 'universal_postal_service'; byUniversalProvider: boolean }
  | { kind: 'stamps'; atOfficialValue?: boolean }
  | { kind: 'bare_rental' }

interface Exemption {
  exempt: boolean
  provision: string
  optionPossible: boolean
  optionProvision: string | null
}

/** The provision of each exemption and of its option to tax, until 2026 (CGI) and from 2027 (CIBS): the wording Kledg cites. */
const EXEMPTION_PROVISIONS: Record<VatExemptOperation['kind'], { cgi: string; cibs: string; optionCgi: string | null; optionCibs: string | null }> = {
  credit: { cgi: 'article 261 C, 1°, a du CGI', cibs: 'article L. 213-137, 1° du CIBS', optionCgi: 'article 260 B du CGI', optionCibs: 'article L. 213-134 du CIBS' },
  money_transfer: { cgi: 'article 261 C, 1°, c du CGI', cibs: 'article L. 213-140 du CIBS', optionCgi: 'article 260 B du CGI', optionCibs: 'article L. 213-134 du CIBS' },
  insurance: { cgi: 'article 261 C, 2° du CGI', cibs: 'article L. 213-129, 1° du CIBS', optionCgi: null, optionCibs: null },
  stamps: { cgi: 'article 261 C, 3° du CGI', cibs: 'article L. 213-123 du CIBS', optionCgi: null, optionCibs: null },
  universal_postal_service: { cgi: 'article 261, 4, 11° du CGI', cibs: 'article L. 213-121 du CIBS', optionCgi: null, optionCibs: null },
  bare_rental: { cgi: 'article 261 D, 2° du CGI', cibs: 'article L. 231-28 du CIBS', optionCgi: 'article 260, 2° du CGI', optionCibs: 'article L. 231-27 du CIBS' },
}

/** The operation of Ordonnance_2025_1247_49.exoneration for an exempt operation of the templates. */
function exemptOperation(operation: VatExemptOperation): Ordonnance_2025_1247_49.OperationExoneree {
  const O = Ordonnance_2025_1247_49.OperationExoneree
  switch (operation.kind) {
    case 'credit':
      return O.Credit(UNIT)
    case 'money_transfer':
      return O.TransfertDArgent(operation.debtCollection ?? false)
    case 'insurance':
      return O.Assurance(UNIT)
    case 'stamps':
      return O.Timbres(operation.atOfficialValue ?? true)
    case 'universal_postal_service':
      return O.ServiceUniverselPostal(operation.byUniversalProvider)
    case 'bare_rental':
      return O.LocationNue(UNIT)
  }
}

/** Whether an operation is exempt on `asOf` and under which provision (Ordonnance_2025_1247_49.exoneration); null on a day no wording is held. */
function exemptionOn(operation: VatExemptOperation, asOf: string): Exemption | null {
  const r = Ordonnance_2025_1247_49.exoneration({ dateAppreciationIn: date(asOf), operationIn: exemptOperation(operation) })
  if (r.code.tag === 'AucunCode') return null
  const cibs = r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices'
  const p = EXEMPTION_PROVISIONS[operation.kind]
  return { exempt: r.exoneree, provision: cibs ? p.cibs : p.cgi, optionPossible: r.optionPossible, optionProvision: r.optionPossible ? (cibs ? p.optionCibs : p.optionCgi) : null }
}

/**
 * The exemption of an operation today (CGI art. 260 to 261 D until
 * 2026-12-31, CIBS from 2027-01-01), read when the catalogue loads: its
 * provision cited in the copy. Throws when the law holds no wording or the
 * operation is no longer exempt: a template booked without VAT would then
 * be wrong.
 */
export function exemptionToday(operation: VatExemptOperation, asOf: string = new Date().toISOString().slice(0, 10)): { provision: string; optionPossible: boolean; optionProvision: string | null } {
  const law = exemptionOn(operation, asOf)
  if (!law || !law.exempt) throw new Error(`Kledg ne connaît pas d’exonération de TVA pour ${operation.kind} le ${asOf}.`)
  return { provision: law.provision, optionPossible: law.optionPossible, optionProvision: law.optionProvision }
}

/** Line without VAT (exempt, outside the scope of VAT, or VAT that is not deductible and stays in the cost). */
export function noVatLine(accountCode: string, lineType: 'debit' | 'credit' = 'debit'): RuleTemplateLine {
  return { accountCode, lineType, amountType: 'full' }
}

/**
 * Sale line with VAT collected at 20 % (CGI art. 278) on 44571: the amount
 * received is TTC. `debit` for a refund, which reverses the sale.
 */
export function collectedVatLine(accountCode: string, lineType: 'debit' | 'credit' = 'credit'): RuleTemplateLine {
  return {
    accountCode,
    lineType,
    amountType: 'full',
    vatType: 'collectible',
    vatRateSource: 'fixed',
    vatRate: templateVatRates().normal,
    vatAccountCode: TEMPLATE_VAT_ACCOUNTS.collected,
    ...(lineType === 'debit' ? { vatOnDebit: true } : {}),
  }
}

/** Operation type condition (the Stripe lines: stripe.fee, stripe.payout...), described in words for the card. */
export function operationTypeMatches(pattern: string, words: string): RuleTemplateCondition {
  return { conditionType: 'operationType', operator: 'regex', value: pattern, display: words }
}
