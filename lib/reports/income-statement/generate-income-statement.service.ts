/**
 * Generates the income statement of a fiscal year from the company's
 * configuration (see lib/reports/statements/income-statement.ts for the rules).
 */

import { getIncomeStatementConfig } from './config/get-income-statement-config.service'
import { buildIncomeStatement, type IncomeStatementRule } from '../statements/income-statement'
import { draftAccountIdsOf, loadFiscalYearOf, loadStatementAccounts } from '../statements/load'
import { markDraftLines, type DraftPreviewOption } from '../draft-preview'
import type { IncomeStatementData } from './types'
import { upgradeLayoutIfUntouched } from '../statements/layout-upgrade'
import { parseStatementRules } from '../config/shared/config-schema'
import { toIsoDateUtc } from '@/lib/utils/date'

/**
 * Generates the income statement of a fiscal year.
 *
 * The closing entries of the year (journal CL) are always excluded: the
 * income statement of a closed year shows its real result.
 *
 * With includeDrafts: a provisional income statement with the draft entries,
 * the lines they touch flagged (lib/reports/draft-preview.ts).
 */
export async function generateIncomeStatement(
  companyId: string,
  fiscalYearId: string,
  reportVariant: 'complete' | 'simplified' = 'complete',
  options: DraftPreviewOption = {}
): Promise<IncomeStatementData> {
  const fiscalYear = await loadFiscalYearOf(companyId, fiscalYearId)
  const layoutStatus = await upgradeLayoutIfUntouched(companyId, 'income-statement', reportVariant)
  const config = await getIncomeStatementConfig(companyId, reportVariant)
  const accounts = await loadStatementAccounts(companyId, fiscalYear, options)
  const statement = buildIncomeStatement({
    companyId,
    fiscalYearId,
    reportVariant,
    rules: parseStatementRules<IncomeStatementRule>(config.lines, 'du compte de résultat', { companyId, reportVariant }),
    accounts,
    closingDate: toIsoDateUtc(fiscalYear.endDate),
  })
  if (!options.includeDrafts) return { ...statement, layoutStatus: layoutStatus === 'empty' ? 'default' : layoutStatus }
  const draftAccountIds = draftAccountIdsOf(accounts)
  markDraftLines(statement.produits.lines, draftAccountIds)
  markDraftLines(statement.charges.lines, draftAccountIds)
  return { ...statement, layoutStatus: layoutStatus === 'empty' ? 'default' : layoutStatus, provisional: true }
}
