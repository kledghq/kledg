/**
 * Full control tools on the chart of accounts, journals and fixed assets.
 * Thin wrappers over lib/accounting/create-account.service.ts,
 * lib/accounting/create-journal.service.ts and
 * lib/fixed-assets/create-fixed-asset.service.ts.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { getActiveFiscalYear } from '@/lib/accounting/fiscal-year-utils'
import { createAccount } from '@/lib/accounting/create-account.service'
import { createJournal } from '@/lib/accounting/create-journal.service'
import { createFixedAsset } from '@/lib/fixed-assets/create-fixed-asset.service'
import { ACQUISITION_TYPES } from '@/lib/fixed-assets/inputs'
import { day } from '@/lib/mcp/tool-result'
import { fullControlTool, type RegisterTool } from './define'
import { ACTS_AS_USER } from './descriptions'
import { accountIdsByCode, euros, fiscalYearOfDay, isoDate, ownedFiscalYear } from './resolve'
import { accountCode } from '@/lib/api/zod-fields'
import * as Cgian2_22 from '@kledg/law/Cgian2_22'
import * as Pcg_1212_28 from '@kledg/law/Pcg_1212_28'
import * as Pcg_1221_68 from '@kledg/law/Pcg_1221_68'
import * as Pcg_213_1 from '@kledg/law/Pcg_213_1'
import * as Pcg_213_2 from '@kledg/law/Pcg_213_2'
import * as Pcg_213_3 from '@kledg/law/Pcg_213_3'
import { date, money, optional, UNIT } from '@kledg/law/valeurs'
import { pcgCitation } from '@/lib/accounting/pcg-labels'
import { lawToday } from '@/lib/utils/law-format'

/** Depreciation accounts (PCG art. 1221-68, 1212-28) and the article on used assets (CGI ann. II art. 22), from @kledg/law. */
const DEPRECIATION = Pcg_1221_68.dotation({ elementIn: Pcg_1221_68.Element.Amortissement(UNIT), rubriqueIn: Pcg_1212_28.Rubrique.Exploitation(UNIT) })
const DEPRECIATION_CREDIT = optional(DEPRECIATION.compteCredite)?.toString() ?? ''
const DEPRECIATION_CHARGE = String(optional(DEPRECIATION.subdivisionDebitee) ?? DEPRECIATION.compteDebite)
const USED_ASSET_RULE = (() => {
  if (Cgian2_22.texteApplicable({ dateAppreciationIn: date(lawToday()) }).texte.tag === 'AucunTexte') throw new Error(`CGI ann. II art. 22: aucune règle de @kledg/law au ${lawToday()}`)
  return 'CGI, annexe II, art. 22'
})()

async function targetFiscalYear(companyId: string, fiscalYearId?: string) {
  if (fiscalYearId) return ownedFiscalYear(companyId, fiscalYearId)
  const active = await getActiveFiscalYear(companyId)
  if (!active) throw new ValidationError("Aucun exercice ouvert : créez d'abord l'exercice.")
  return active
}

const createAccountTool = fullControlTool({
  name: 'create_account',
  title: 'Créer un compte',
  description: `Creates an account in the chart of accounts of a fiscal year (plan comptable, accounts are per fiscal year), as a subdivision of an existing account: the code starts with the parent's code (e.g. 401DUPONT is not valid, 4010001 under 401 is). ${ACTS_AS_USER}`,
  input: {
    code: accountCode().describe('Account number: the class digit then 1 to 19 digits or upper case letters, e.g. 6064100.'),
    label: z.string().min(1).max(200),
    parentCode: z
      .string()
      .optional()
      .describe('Existing parent account number. Defaults to the longest existing account whose number starts the new one.'),
    fiscalYearId: z.string().optional().describe('Fiscal year id, from list_fiscal_years. Defaults to the current fiscal year.'),
  },
  permission: { ledger: ['manage'] },
  amounts: 'none',
  never: 'changes a PCG account or an account of a closed fiscal year.',
  confirmation: false,
  async execute({ companyId, code, label, parentCode, fiscalYearId }) {
    const fiscalYear = await targetFiscalYear(companyId, fiscalYearId)
    let parentId: string
    if (parentCode) {
      parentId = (await accountIdsByCode(companyId, fiscalYear.id, [parentCode])).get(parentCode)!
    } else {
      const prefixes = Array.from({ length: code.length - 1 }, (_, i) => code.slice(0, i + 1))
      const candidates = await prisma.account.findMany({
        where: { companyId, fiscalYearId: fiscalYear.id, code: { in: prefixes } },
        select: { id: true, code: true },
      })
      const parent = candidates.sort((a, b) => b.code.length - a.code.length)[0]
      if (!parent) throw new ValidationError(`Aucun compte parent pour ${code} : indiquez parentCode.`)
      parentId = parent.id
    }
    const account = await createAccount(companyId, { code, label, parentId, fiscalYearId: fiscalYear.id })
    return { id: account.id, code: account.code, label: account.label, fiscalYearId: account.fiscalYearId }
  },
  audit: (_args, account) => ({ accountId: account.id, code: account.code, fiscalYearId: account.fiscalYearId }),
})

const createJournalTool = fullControlTool({
  name: 'create_journal',
  title: 'Créer un journal',
  description: `Creates an accounting journal (journal): code of 2 or 3 letters or digits (e.g. BQ2, CA, HA) unique in the company, and its label. ${ACTS_AS_USER}`,
  input: {
    code: z.string().min(2).max(3),
    label: z.string().min(1).max(255),
  },
  permission: { ledger: ['manage'] },
  amounts: 'none',
  never: 'changes or deletes an existing journal.',
  confirmation: false,
  async execute({ companyId, code, label }) {
    const journal = await createJournal(companyId, { code, label })
    return { id: journal.id, code: journal.code, label: journal.label }
  },
  audit: (_args, journal) => ({ journalId: journal.id, code: journal.code }),
})

/**
 * The entry value of each acquisitionType, from @kledg/law (PCG art. 213-1
 * `Pcg_213_1.valeurEntree`, 213-2 `Pcg_213_2.apportEnNature`, 213-3
 * `Pcg_213_3.actifEchange`): its basis and the article.
 */
const ENTRY_BASIS: Record<Pcg_213_1.Base['tag'] | Pcg_213_3.Base['tag'], string> = {
  CoutAcquisition: 'acquisition cost',
  CoutProduction: 'production cost',
  ValeurVenale: 'market value',
  ValeurComptableDeLActifCede: 'carrying amount of the asset given',
}
const ENTRY_MODES = { purchase: 'AcquisTitreOnereux', production: 'ProduitParLEntite', gift: 'AcquisTitreGratuit' } as const satisfies Record<string, Pcg_213_1.ModeEntree['tag']>
const cited = (...articles: [string, number][]) => articles.map(([article, page]) => pcgCitation(article, page).label).join(', ')
// An exchange: the basis with and without commercial substance (the facts only choose the basis here, no amount is read)
const exchangeBasis = (commercialSubstance: boolean) =>
  ENTRY_BASIS[Pcg_213_3.actifEchange({ substanceCommercialeIn: commercialSubstance, valeurVenaleFiableIn: true, valeurVenaleIn: money(0), valeurComptableDeLActifCedeIn: money(0) }).base.tag]
const contributionBasis = () =>
  Pcg_213_2.apportEnNature({ actifsIsolesIn: false }).evaluation.tag === 'ValeursDuTraiteDApport' ? `values of the traité d’apport, ${cited(['213-2', 16])}` : `${exchangeBasis(true)}, ${cited(['213-2', 16], ['213-3', 16])}`
const ACQUISITION_TYPES_TEXT = ACQUISITION_TYPES.map((mode) =>
  mode === 'exchange'
    ? `exchange (${exchangeBasis(true)}, ${cited(['213-1', 16], ['213-3', 16])}; without commercial substance or a reliable market value: ${exchangeBasis(false)}, ${cited(['213-1', 16], ['213-3', 16])})`
    : mode === 'contribution'
      ? `contribution (${contributionBasis()})`
      : `${mode} (${ENTRY_BASIS[Pcg_213_1.valeurEntree({ modeIn: Pcg_213_1.ModeEntree[ENTRY_MODES[mode]](UNIT), constammentRenouveleeIn: false }).base.tag]}, ${cited(['213-1', 16])})`,
).join(', ')

const createFixedAssetTool = fullControlTool({
  name: 'create_fixed_asset',
  title: 'Créer une immobilisation',
  description: `Creates a fixed asset (immobilisation) with its depreciation plan, checked against the PCG rules (the entry value by acquisitionType; art. 214-1 to 214-19). Accounts are given by number (asset 2x, depreciation ${DEPRECIATION_CREDIT}x, expense ${DEPRECIATION_CHARGE}x). Depreciation entries are then booked per fiscal year by generate_depreciation. For an asset acquired before the first fiscal year in Kledg, give the depreciation already booked (openingDepreciation, as of openingDepreciationDate, usually the first day of that fiscal year): the remaining amount is spread over the remaining life. ${ACTS_AS_USER}`,
  input: {
    label: z.string().min(1).max(200),
    comment: z.string().max(1000).optional(),
    acquisitionDate: isoDate,
    acquisitionValue: euros.describe('Acquisition cost excluding VAT (HT), in euros.'),
    amortizableAmount: euros.optional().describe('Depreciable amount when different from the acquisition value.'),
    depreciationMethod: z.enum(['linear', 'declining', 'none']).default('linear').describe('none for non-depreciable assets (land, goodwill).'),
    depreciationDuration: z.number().int().min(1).max(100).optional().describe('Years (or give depreciationRate).'),
    depreciationRate: z.number().min(0).max(100).optional().describe('Annual rate in percent.'),
    decliningCoefficient: z.number().min(0).max(10).optional(),
    depreciationStartDate: isoDate.optional().describe('In-service date (mise en service). Defaults to the acquisition date.'),
    assetAccountCode: z.string().min(1).describe('Asset account, e.g. 2183.'),
    depreciationAccountCode: z.string().optional().describe('Depreciation account, e.g. 28183 (required unless method none).'),
    expenseAccountCode: z.string().optional().describe(`Expense account, e.g. ${DEPRECIATION_CHARGE} (required unless method none).`),
    isFullyPaid: z.boolean().optional(),
    openingDepreciation: euros.optional().describe('Accumulated depreciation booked before openingDepreciationDate, outside Kledg, in euros (both or neither).'),
    openingDepreciationDate: isoDate.optional().describe('Day the opening depreciation is counted at, usually the first day of the first fiscal year in Kledg.'),
    acquisitionType: z.enum(ACQUISITION_TYPES).optional().describe(`How the asset entered the books (purchase by default), and the value it enters at: ${ACQUISITION_TYPES_TEXT}.`),
    isolatedAssets: z.boolean().optional().describe(`contribution only: isolated assets of the contribution treaty, valued as an exchange (${cited(['213-2', 16], ['213-3', 16])}): give the four exchange facts.`),
    exchangeCommercialSubstance: z.boolean().optional().describe('Exchange (or isolated assets contributed): the exchange changes the future cash flows, or its analysis confirms its commercial substance. With the three other exchange facts, Kledg checks acquisitionValue against the entry value they give.'),
    exchangeMarketValueReliable: z.boolean().optional().describe('Exchange: the market value of the asset received or given can be measured reliably.'),
    exchangeMarketValue: euros.optional().describe('Exchange: market value of the asset received, in euros.'),
    exchangeCarryingAmountGiven: euros.optional().describe('Exchange: carrying amount of the asset given, in euros.'),
    acquiredUsed: z.boolean().optional().describe(`The asset had already been used when the company acquired it: the declining method is refused (${USED_ASSET_RULE}).`),
    initialVat: euros.optional().describe('VAT borne on the acquisition, in euros: with it Kledg computes the yearly regularisations of the deducted VAT and the one on exit (CGI ann. II art. 207; CIBS art. L223-25 from 2027).'),
    vatLiabilityPercent: z.number().int().min(0).max(100).optional().describe('Reference coefficient d’assujettissement, whole percent (CGI ann. II art. 206, II); 100 when omitted.'),
    vatTaxationPercent: z.number().int().min(0).max(100).optional().describe('Reference coefficient de taxation, whole percent (art. 206, III): the definitive one of the year of acquisition; 100 when omitted.'),
    vatAdmissionPercent: z.number().int().min(0).max(100).optional().describe('Reference coefficient d’admission, whole percent (art. 206, IV); 100 when omitted.'),
  },
  permission: { ledger: ['manage'] },
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd, durations in years.',
  never: 'books the depreciation entries (generate_depreciation does).',
  confirmation: false,
  async execute({ companyId, assetAccountCode, depreciationAccountCode, expenseAccountCode, ...input }) {
    const fiscalYear = await fiscalYearOfDay(companyId, input.depreciationStartDate ?? input.acquisitionDate).catch(() =>
      targetFiscalYear(companyId),
    )
    const codes = [assetAccountCode, depreciationAccountCode, expenseAccountCode].filter((c): c is string => Boolean(c))
    const byCode = await accountIdsByCode(companyId, fiscalYear.id, codes)
    const { fixedAsset, warnings } = await createFixedAsset(companyId, {
      ...input,
      depreciationStartDate: input.depreciationStartDate ?? input.acquisitionDate,
      assetAccountId: byCode.get(assetAccountCode),
      depreciationAccountId: depreciationAccountCode ? byCode.get(depreciationAccountCode) : null,
      expenseAccountId: expenseAccountCode ? byCode.get(expenseAccountCode) : null,
    })
    return {
      id: fixedAsset.id,
      label: fixedAsset.label,
      acquisitionDate: day(fixedAsset.acquisitionDate),
      acquisitionValue: fixedAsset.acquisitionValue,
      depreciationMethod: fixedAsset.depreciationMethod,
      depreciationDuration: fixedAsset.depreciationDuration,
      depreciationRate: fixedAsset.depreciationRate,
      depreciationStartDate: day(fixedAsset.depreciationStartDate),
      openingDepreciation: fixedAsset.openingDepreciation,
      openingDepreciationDate: fixedAsset.openingDepreciationDate ? day(fixedAsset.openingDepreciationDate) : null,
      acquisitionType: fixedAsset.acquisitionType,
      acquiredUsed: fixedAsset.acquiredUsed,
      initialVat: fixedAsset.initialVat,
      vatLiabilityPercent: fixedAsset.vatLiabilityPercent,
      vatTaxationPercent: fixedAsset.vatTaxationPercent,
      vatAdmissionPercent: fixedAsset.vatAdmissionPercent,
      accounts: {
        asset: fixedAsset.assetAccount.code,
        depreciation: fixedAsset.depreciationAccount.code,
        expense: fixedAsset.expenseAccount.code,
      },
      pcgWarnings: warnings,
    }
  },
  audit: (_args, asset) => ({ fixedAssetId: asset.id }),
})

export function registerLedgerTools(register: RegisterTool) {
  register(createAccountTool)
  register(createJournalTool)
  register(createFixedAssetTool)
}
