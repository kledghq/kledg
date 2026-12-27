/**
 * Draft-level tools of the year-end work (docs/provisions-et-subventions.md):
 * record a provision or an impairment and the balance it requires at a
 * closing, record an investment grant, record the closing rate of a
 * foreign currency, and prepare the year-end entries
 * (dotations, reprises, grant transfers) as DRAFTS. Thin wrappers over
 * lib/provisions/manage-provisions.service.ts,
 * lib/investment-grants/manage-investment-grants.service.ts and
 * lib/year-end/prepare-year-end-entries.service.ts, with the rights of
 * their API routes (entries:create). Validating the drafts and closing
 * the year stay with a person in Kledg (or full control).
 */

import { z } from 'zod'
import { parseInput } from '@/lib/api/zod-fields'
import { AssessmentBodySchema, ProvisionBodySchema, createProvision, saveAssessment } from '@/lib/provisions/manage-provisions.service'
import { allowanceAccountsOf, PROVISION_CATEGORIES, PROVISION_NATURES } from '@/lib/provisions/rules'
import { PROVISION_TAX_NATURES } from '@/lib/provisions/tax'
import { GrantBodySchema, createInvestmentGrant } from '@/lib/investment-grants/manage-investment-grants.service'
import { GRANT_ACCOUNT_CODES, GRANT_SPREADINGS } from '@/lib/investment-grants/schedule'
import { prepareYearEndEntries } from '@/lib/year-end/prepare-year-end-entries.service'
import { setClosingRate } from '@/lib/year-end/set-closing-rate.service'
import { CONVERSION_ACCOUNTS } from '@/lib/year-end/foreign-currency'
import { currentChartDay, pcgCitation, roleAccount } from '@/lib/accounting/pcg-labels'
import { fromCents, parseCents } from '@/lib/utils/money'
import { centsFromEuros, eurosInput, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { draftTool, type RegisterDraftTool } from './define'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import * as Pcg_1212_28 from '@kledg/law/Pcg_1212_28'
import * as Pcg_1221_68 from '@kledg/law/Pcg_1221_68'
import * as Pcg_1222_78 from '@kledg/law/Pcg_1222_78'
import * as Pcg_420_8 from '@kledg/law/Pcg_420_8'
import { date, optional, UNIT } from '@kledg/law/valeurs'

/** Accounts and articles the descriptions name, from the PCG in @kledg/law. */
const LEVELS: Pcg_1212_28.Rubrique['tag'][] = ['Exploitation', 'Financiere', 'Exceptionnelle']
const PROVISION_CHARGES = LEVELS.map((level) => String(Pcg_1221_68.dotation({ elementIn: Pcg_1221_68.Element.Provision(UNIT), rubriqueIn: Pcg_1212_28.Rubrique[level](UNIT) }).compteDebite)).join('/')
const PROVISION_REVERSALS = LEVELS.map((level) => String(Pcg_1222_78.reprise({ elementIn: Pcg_1221_68.Element.Provision(UNIT), rubriqueIn: Pcg_1212_28.Rubrique[level](UNIT) }).compteCredite)).join('/')
const conversionAccount = (increase: boolean) => optional(Pcg_420_8.ecartDeConversion({ elementIn: Pcg_420_8.ElementEnDevises.Creance(UNIT), augmentationIn: increase }).compte)?.toString() ?? ''
const CONVERSION_ASSET = conversionAccount(false)
const CONVERSION_LIABILITY = conversionAccount(true)
const goodwillImpairmentRule = (() => {
  const asOf = date(currentChartDay())
  return roleAccount(Pcg_1121_1.compteDuRole({ dateAppreciationIn: asOf, roleIn: Pcg_1121_1.Role.DepreciationDuFondsCommercial(UNIT) }), () => Pcg2019_932_1.compteDuRole({ dateAppreciationIn: asOf, roleIn: Pcg2019_932_1.Role.DepreciationDuFondsCommercial(UNIT) }))
})()
/** The account of the impairments of goodwill in the list of the PCG of today (2907, PCG art. 214-19 and 1121-1). */
const GOODWILL_IMPAIRMENT = goodwillImpairmentRule?.number ?? 'unknown to @kledg/law today'
const { provision: EXCHANGE_PROVISION, exchangeLoss: EXCHANGE_LOSS, exchangeGain: EXCHANGE_GAIN } = CONVERSION_ACCOUNTS
// The articles of Pcg_214_19 (impairment of goodwill, never reversed), Pcg_214_17 (impairment of an asset) and Pcg_312_1 (transfer of a grant)
const GOODWILL_NEVER_REVERSED = pcgCitation('214-19', 26).label
const ASSET_IMPAIRMENT = pcgCitation('214-17', 25).label
const GRANT_TRANSFER = pcgCitation('312-1', 32).label

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ')
const fiscalYearId = z.string().min(1, "L'exercice est requis").max(64).describe('Fiscal year id, from list_fiscal_years.')

const NEVER_VALIDATES = 'validates or posts an entry, never closes a fiscal year and never changes a closed fiscal year (409).'
const NEVER_BOOKS = 'books an entry by itself (prepare_year_end_entries prepares them as drafts), validates or posts an entry, or closes a fiscal year.'

const createProvisionTool = draftTool({
  name: 'create_provision',
  title: 'Enregistrer une provision ou une dépréciation',
  summary:
    `Records a provision for risks and charges (category RISK_CHARGE, accounts ${allowanceAccountsOf('RISK_CHARGE').join(', ')}) or an impairment (FIXED_ASSET ${allowanceAccountsOf('FIXED_ASSET')}, INVENTORY ${allowanceAccountsOf('INVENTORY')}, RECEIVABLE ${allowanceAccountsOf('RECEIVABLE')}, SECURITY ${allowanceAccountsOf('SECURITY')}) with its justification (object and how the amount is estimated, PCG art. 322-1), its origin date and, for a fixed asset followed in Kledg, the asset. Kledg checks the account against the category and the nature of its movements; an impairment of goodwill (${GOODWILL_IMPAIRMENT}) is never reversed (${GOODWILL_NEVER_REVERSED}). Then record the balance required at the closing with record_provision_assessment.`,
  never: NEVER_BOOKS,
  amounts: 'euros',
  input: {
    category: z.enum(PROVISION_CATEGORIES),
    label: z.string().min(1).max(200),
    justification: z.string().min(1).max(4000).describe('Object of the provision and how its amount is estimated.'),
    accountCode: z
      .string()
      .regex(/^\d{3,10}$/, 'Numéro de compte invalide')
      .describe(`Allowance account, a subdivision of: ${PROVISION_CATEGORIES.map((c) => allowanceAccountsOf(c).join(' or ')).join(', ')} (PCG art. 1221-68).`),
    nature: z.enum(PROVISION_NATURES).optional().describe('OPERATING, FINANCIAL or EXCEPTIONAL; defaults to the usual nature of the account.'),
    taxDeductible: z.boolean().optional().describe('The conditions of CGI art. 39, 1, 5° are met (loss or charge precise and probable); defaults to true.'),
    // LAW-MISSING: usual tax nature of a provision by account (1514 fines, 1521 retirement, 1516 losses on contracts), a Kledg mapping onto CGI art. 39, 1, 5° and 2 (provisionDeductibility takes the nature, not the account)
    taxNature: z.enum(PROVISION_TAX_NATURES).optional().describe('What the provision covers for its deductibility (CGI art. 39, 1, 5° and 2); defaults to the usual nature of the account (1514 fines, 1521 retirement, 1516 losses on contracts in progress).'),
    fixedAssetId: z.string().max(64).optional().describe('Fixed asset impaired (FIXED_ASSET only).'),
    customer: z.string().max(40).optional().describe('Customer auxiliary account (RECEIVABLE only), from list_doubtful_receivables.'),
    openedOn: day.describe('Origin of the risk or of the loss of value.'),
    closedOn: day.optional().describe('End of the risk, to reverse the whole balance.'),
    alreadyBooked: eurosInput.min(0).optional().describe('Balance already booked before Kledg followed it, in euros.'),
  },
  permission: { entries: ['create'] },
  destructive: false,
  idempotent: false,
  async execute(args) {
    const body = parseInput(ProvisionBodySchema, {
      category: args.category,
      label: args.label,
      justification: args.justification,
      accountCode: args.accountCode,
      nature: args.nature,
      taxDeductible: args.taxDeductible,
      taxNature: args.taxNature,
      fixedAssetId: args.fixedAssetId ?? null,
      tiersCode: args.customer,
      openedOn: args.openedOn,
      closedOn: args.closedOn,
      carriedCents: args.alreadyBooked === undefined ? undefined : centsFromEuros(args.alreadyBooked, 'Montant déjà comptabilisé'),
    })
    const provision = await createProvision(args.companyId, body)
    return {
      provisionId: provision.id,
      changes: { provisionCreated: provision.id, category: provision.category, account: provision.accountCode, nature: provision.nature, taxDeductible: provision.taxDeductible, taxNature: provision.taxNature, reversible: provision.reversible },
      reviewUrl: kledgPageUrl(args.companyId, 'provisions'),
      message: `« ${provision.label} » enregistrée : indiquez le montant requis à la clôture, puis préparez les écritures.`,
    }
  },
  audit: (_args, result) => ({ provisionId: result.provisionId }),
})

const recordAssessmentTool = draftTool({
  name: 'record_provision_assessment',
  title: 'Évaluer une provision à la clôture',
  summary:
    `Records the balance a provision or an impairment requires at the closing of a fiscal year (best estimate reviewed at each closing, PCG art. 323-2), or, for the impairment of a fixed asset followed in Kledg, its current value: the impairment is then the excess of the net book value over it (${ASSET_IMPAIRMENT}). Give exactly one of requiredBalance and currentValue. It replaces the assessment of that year; a draft entry linked to it is deleted, to be prepared again with prepare_year_end_entries; once its entry is validated, the change is refused (409) until the entry is reversed.`,
  never: NEVER_VALIDATES,
  amounts: 'euros',
  input: {
    provisionId: z.string().min(1).max(64).describe('Provision id, from get_year_end_inventory.'),
    fiscalYearId,
    requiredBalance: eurosInput.min(0).optional().describe('Balance required at the closing, in euros.'),
    currentValue: eurosInput.min(0).optional().describe('Current value of the fixed asset at the closing, in euros.'),
    basis: z.string().max(2000).optional().describe('How the amount was estimated (kept with the assessment).'),
  },
  permission: { entries: ['create'] },
  destructive: true,
  idempotent: true,
  async execute(args) {
    const body = parseInput(AssessmentBodySchema, {
      fiscalYearId: args.fiscalYearId,
      amountCents: args.requiredBalance === undefined ? undefined : centsFromEuros(args.requiredBalance, 'Montant requis'),
      currentValueCents: args.currentValue === undefined ? undefined : centsFromEuros(args.currentValue, 'Valeur actuelle'),
      basis: args.basis,
    })
    const saved = await saveAssessment(args.companyId, args.provisionId, body)
    return {
      changes: { provisionId: saved.provisionId, fiscalYearId: saved.fiscalYearId, requiredBalance: fromCents(saved.amountCents), currentValue: saved.currentValueCents === null ? null : fromCents(saved.currentValueCents) },
      reviewUrl: kledgPageUrl(args.companyId, 'year-end'),
      message: 'Évaluation enregistrée : préparez les écritures de clôture (brouillons) puis faites-les valider dans Kledg.',
    }
  },
  audit: (_args, result) => ({ provisionId: result.changes.provisionId, fiscalYearId: result.changes.fiscalYearId }),
})

const createGrantTool = draftTool({
  name: 'create_investment_grant',
  title: 'Enregistrer une subvention d’investissement',
  summary:
    `Records an investment grant (account ${GRANT_ACCOUNT_CODES.grant} by default, 138 possible; transfers to ${GRANT_ACCOUNT_CODES.transfer} and income to ${GRANT_ACCOUNT_CODES.income} by default, PCG art. 1211-13) with its amount, grant date and spreading: ASSET follows the depreciation of the financed fixed asset (${GRANT_TRANSFER}), LINEAR over a duration in years, INALIENABILITY over the inalienability period for a non-depreciable asset, TENTHS by tenths without such clause. The share of each fiscal year is booked by prepare_year_end_entries, as a draft.`,
  never: NEVER_BOOKS,
  amounts: 'euros',
  input: {
    label: z.string().min(1).max(200),
    grantor: z.string().max(200).optional(),
    amount: eurosInput.positive().describe('Grant amount, in euros.'),
    grantedOn: day,
    spreading: z.enum(GRANT_SPREADINGS),
    fixedAssetId: z.string().max(64).optional().describe('Financed fixed asset (required for ASSET).'),
    durationYears: z.number().int().min(1).max(100).optional().describe('Years, for LINEAR and INALIENABILITY.'),
    accountCode: z.string().max(10).optional(),
    transferAccountCode: z.string().max(10).optional(),
    incomeAccountCode: z.string().max(10).optional(),
    alreadyTransferred: eurosInput.min(0).optional().describe('Share already transferred to the result before Kledg followed it, in euros.'),
    notes: z.string().max(2000).optional(),
  },
  permission: { entries: ['create'] },
  destructive: false,
  idempotent: false,
  async execute(args) {
    const body = parseInput(GrantBodySchema, {
      label: args.label,
      grantor: args.grantor,
      amountCents: centsFromEuros(args.amount, 'Montant de la subvention'),
      grantedOn: args.grantedOn,
      spreading: args.spreading,
      fixedAssetId: args.fixedAssetId ?? null,
      durationYears: args.durationYears ?? null,
      accountCode: args.accountCode,
      transferAccountCode: args.transferAccountCode,
      incomeAccountCode: args.incomeAccountCode,
      carriedCents: args.alreadyTransferred === undefined ? undefined : centsFromEuros(args.alreadyTransferred, 'Montant déjà repris'),
      notes: args.notes,
    })
    const grant = await createInvestmentGrant(args.companyId, body)
    return {
      grantId: grant.id,
      changes: { grantCreated: grant.id, amount: fromCents(parseCents(grant.amount.toString()) ?? 0), spreading: grant.spreading, accounts: { grant: grant.accountCode, transfer: grant.transferAccountCode, income: grant.incomeAccountCode } },
      reviewUrl: kledgPageUrl(args.companyId, 'investment-grants'),
      message: `Subvention « ${grant.label} » enregistrée : sa quote-part sera préparée avec les écritures de clôture.`,
    }
  },
  audit: (_args, result) => ({ grantId: result.grantId }),
})

const recordClosingRateTool = draftTool({
  name: 'record_closing_rate',
  title: 'Enregistrer un cours de clôture',
  summary:
    'Records the closing rate of a foreign currency for a fiscal year: euros for ONE unit of the currency on the last day of the year (PCG art. 420-5, 420-7), read by get_year_end_inventory and by prepare_year_end_entries. globalPosition (PCG art. 420-6, 3°) limits the provision for exchange losses to the excess of the unrealised losses over the unrealised gains of that currency; set it only when the user states that the receivables and debts have close terms, fall due within the same fiscal year and are neither hedges nor hedged. rate null removes the rate. Books nothing: drafts already prepared then read to correct until prepared again.',
  never: NEVER_BOOKS,
  amounts: 'euros',
  input: {
    fiscalYearId,
    currency: z.string().regex(/^[A-Za-z]{3}$/, 'Code de devise invalide (trois lettres, par exemple USD)').describe('ISO 4217 code of the foreign currency, e.g. USD.'),
    rate: z
      .string()
      .trim()
      .regex(/^\d{1,9}(?:[.,]\d{1,10})?$/, "Cours de clôture invalide : indiquez le nombre d'euros pour une unité de la devise, par exemple 0,925")
      .nullable()
      .describe('Euros for one unit, as a decimal text ("0.925"); null removes the rate recorded.'),
    globalPosition: z.boolean().optional().describe('Overall exchange position of the currency (PCG art. 420-6, 3°); left as recorded when omitted.'),
  },
  permission: { entries: ['create'] },
  destructive: true,
  idempotent: true,
  async execute(args) {
    const saved = await setClosingRate(args.companyId, args.fiscalYearId, { currency: args.currency, rate: args.rate, globalPosition: args.globalPosition })
    return {
      changes: { fiscalYearId: args.fiscalYearId, currency: saved.currency, rate: saved.rate, globalPosition: saved.globalPosition },
      reviewUrl: kledgPageUrl(args.companyId, 'year-end'),
      message:
        saved.rate === null
          ? `Cours de clôture ${saved.currency} retiré.`
          : `Cours de clôture ${saved.currency} enregistré : préparez les écritures de clôture (brouillons) puis faites-les valider dans Kledg.`,
    }
  },
  audit: (_args, result) => ({ fiscalYearId: result.changes.fiscalYearId, currency: result.changes.currency }),
})

const prepareYearEndTool = draftTool({
  name: 'prepare_year_end_entries',
  title: 'Préparer les écritures de clôture',
  summary:
    `Prepares the year-end entries of a fiscal year as DRAFTS in the OD journal on its last day: dotations and reprises of the provisions and impairments assessed (${PROVISION_CHARGES}, ${PROVISION_REVERSALS}) and the shares of investment grants transferred to the result (${GRANT_ACCOUNT_CODES.transfer} to ${GRANT_ACCOUNT_CODES.income}, PCG art. 1211-13), and the conversion of the receivables, debts and cash in a foreign currency at the closing rate recorded or given in closingRates (${CONVERSION_ASSET}/${CONVERSION_LIABILITY}, provision ${EXCHANGE_PROVISION.code}, ${EXCHANGE_LOSS.code}/${EXCHANGE_GAIN.code}), and the charges à payer and produits à recevoir of the invoices issued after the closing for deliveries or services on or before it (one entry per side, references FNP-year to 4081 and FAE-year to 4181, C. com. L123-20 al. 3 and L123-21). Idempotent: a second call creates nothing more; a linked draft that no longer matches is replaced; a validated entry that no longer matches is reported, never changed. Answers the drafts created and the items skipped with the reason. A person then checks and validates the drafts in Kledg; the closing refuses a year that still holds drafts.`,
  never: NEVER_VALIDATES,
  amounts: 'euros',
  input: {
    fiscalYearId,
    closingRates: z
      .record(
        z.string().regex(/^[A-Za-z]{3}$/, 'Code de devise invalide (trois lettres, par exemple USD)'),
        z.string().trim().regex(/^\d{1,9}(?:[.,]\d{1,10})?$/, "Cours de clôture invalide\u00a0: indiquez le nombre d'euros pour une unité de la devise, par exemple 0,925"),
      )
      .optional()
      .describe(
        'Closing rate per foreign currency (ISO 4217 code), as a decimal text: euros for ONE unit of the currency on the last day of the fiscal year, e.g. {"USD": "0.925"}. Recorded for the fiscal year (the page Travaux de clôture shows and changes it), then used to convert the receivables, debts and cash in that currency (PCG art. 420-5, 420-7). Omit to use the rates already recorded.',
      ),
  },
  permission: { entries: ['create'] },
  destructive: true,
  idempotent: true,
  async execute(args) {
    const result = await prepareYearEndEntries(args.companyId, args.fiscalYearId, args.closingRates ? { closingRates: args.closingRates } : {})
    return {
      changes: {
        draftsCreated: result.created.map((c) => ({ kind: c.kind, itemId: c.itemId, label: c.label, entryId: c.entryId, amount: fromCents(c.cents), movement: c.kind === 'grant' ? 'transfer' : c.kind === 'accrual' ? 'accrual' : c.cents > 0 ? 'dotation' : 'reprise' })),
        skipped: result.skipped,
      },
      reviewUrl: kledgPageUrl(args.companyId, 'year-end'),
      message:
        result.created.length > 0
          ? `${result.created.length} écriture(s) préparée(s) en brouillon : elles doivent être vérifiées et validées dans Kledg.`
          : 'Aucune écriture à préparer : tout est à jour, ou des évaluations manquent encore.',
    }
  },
  audit: (args, result) => ({ fiscalYearId: args.fiscalYearId, entryIds: result.changes.draftsCreated.map((d) => d.entryId) }),
})

export function registerYearEndDraftTools(register: RegisterDraftTool) {
  register(createProvisionTool)
  register(recordAssessmentTool)
  register(createGrantTool)
  register(recordClosingRateTool)
  register(prepareYearEndTool)
}
