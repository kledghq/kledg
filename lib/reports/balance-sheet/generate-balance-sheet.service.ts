/**
 * Generates the balance sheet of a fiscal year from the company's
 * configuration (see lib/reports/statements/balance-sheet.ts for the rules).
 */

import { getBalanceSheetConfig } from './config/get-balance-sheet-config.service'
import { getOrCreateDefaultBalanceSheetConfig } from './config/create-default-pcg-config.service'
import { buildBalanceSheet, resultLineIdOf, type BalanceSheetRule } from '../statements/balance-sheet'
import { draftAccountIdsOf, findUnbalancedEntries, loadFiscalYearOf, loadStatementAccounts } from '../statements/load'
import { markDraftLines, type DraftPreviewOption } from '../draft-preview'
import type { BalanceSheetData } from './types'
import { upgradeLayoutIfUntouched } from '../statements/layout-upgrade'
import { parseStatementRules } from '../config/shared/config-schema'
import { toIsoDateUtc } from '@/lib/utils/date'

/**
 * Generates the balance sheet of a fiscal year.
 *
 * The closing entries of the year (journal CL) are always excluded: the
 * balance sheet of a closed year shows its real result on the "Résultat de
 * l'exercice" line and the balances before the closing entry.
 *
 * @param companyId - Company ID
 * @param fiscalYearId - Fiscal year ID
 * @param reportVariant - 'complete' | 'simplified'
 * @param options - includeDrafts: a provisional balance sheet with the draft
 *   entries, the lines they touch flagged (lib/reports/draft-preview.ts)
 */
export async function generateBalanceSheet(
  companyId: string,
  fiscalYearId: string,
  reportVariant: 'complete' | 'simplified' = 'complete',
  options: DraftPreviewOption = {}
): Promise<BalanceSheetData> {
  const fiscalYear = await loadFiscalYearOf(companyId, fiscalYearId)

  const layoutStatus = await upgradeLayoutIfUntouched(companyId, 'balance-sheet', reportVariant)
  let config = await getBalanceSheetConfig(companyId, reportVariant)
  if (config.lines.length === 0) {
    await getOrCreateDefaultBalanceSheetConfig(companyId, reportVariant)
    config = await getBalanceSheetConfig(companyId, reportVariant)
  }

  const accounts = await loadStatementAccounts(companyId, fiscalYear, options)
  const rules = parseStatementRules<BalanceSheetRule>(config.lines, 'du bilan', { companyId, reportVariant })
  const balanceSheet = buildBalanceSheet({
    companyId,
    fiscalYearId,
    reportVariant,
    rules,
    accounts,
    fiscalYearStart: toIsoDateUtc(fiscalYear.startDate),
  })

  if (balanceSheet.diagnostic && balanceSheet.imbalance !== undefined) {
    balanceSheet.diagnostic.causes.unbalancedEntries = await findUnbalancedEntries(companyId, fiscalYearId, options)
  }
  if (!options.includeDrafts) return { ...balanceSheet, layoutStatus: layoutStatus === 'empty' ? 'default' : layoutStatus }
  const draftAccountIds = draftAccountIdsOf(accounts)
  // Drafts on classes 6 and 7 change the result shown on the balance sheet
  const resultLineId = resultLineIdOf(rules, toIsoDateUtc(fiscalYear.startDate))
  const draftOnResult = accounts.some((a) => a.hasDrafts && (a.code.startsWith('6') || a.code.startsWith('7')))
  const lineIds = new Set(draftOnResult && resultLineId ? [resultLineId] : [])
  markDraftLines(balanceSheet.actif.lines, draftAccountIds, lineIds)
  markDraftLines(balanceSheet.passif.lines, draftAccountIds, lineIds)
  return { ...balanceSheet, layoutStatus: layoutStatus === 'empty' ? 'default' : layoutStatus, provisional: true }
}
