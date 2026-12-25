/**
 * Draft-level tool of the liasse fiscale (docs/liasse-fiscale.md, "Saisies"):
 * update_liasse_answers records the figures neither the books nor the fixed
 * asset register hold (revaluation, derogatory depreciation by line,
 * the split of 4088 on the 2057, the part of 6281 on ES, revalued value of the assets sold, deferred gains, special reserves), by
 * grid, row and column (lib/liasse/answers.ts). A thin wrapper over
 * saveLiasseAnswers, with the right of PUT /api/reports/liasse/answers.
 */

import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { z } from 'zod'
import { parseInput } from '@/lib/api/zod-fields'
import { DEROGATORY_COLUMNS, LIASSE_GRIDS, LIASSE_GRID_IDS, LiasseAnswersSchema, type GridValues, type LiasseAnswers, type LiasseGridId } from '@/lib/liasse/answers'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import { todayParis } from '@/lib/accounting/entry-date'
import { saveLiasseAnswers } from '@/lib/liasse/liasse-answers.service'
import { centsFromEuros, eurosInput, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { fromCents } from '@/lib/utils/money'
import * as F2055_2025 from '@kledg/law/F2050_2025_2055'
import * as F2055_2026 from '@kledg/law/F2050_2026_2055'
import { integer, optional, UNIT } from '@kledg/law/valeurs'
import { Rubrique } from '@kledg/law/Pcg_1212_28'
import { dotation, Element } from '@kledg/law/Pcg_1221_68'
import { draftTool, type RegisterDraftTool } from './define'

const grid = z.record(z.string().min(1).max(64), z.record(z.string().min(1).max(32), z.union([eurosInput, z.string().max(200)])))

/** The grids an assistant sends, euros turned into cents; the rows and columns are checked by LiasseAnswersSchema. */
function toCents(given: Partial<Record<LiasseGridId, Record<string, Record<string, number | string>>>>): LiasseAnswers {
  const answers: LiasseAnswers = {}
  for (const id of LIASSE_GRID_IDS) {
    const rows = given[id]
    if (rows === undefined) continue
    const values: GridValues = {}
    for (const [rowId, cells] of Object.entries(rows)) {
      values[rowId] = Object.fromEntries(Object.entries(cells).map(([columnId, value]) => [columnId, typeof value === 'number' ? centsFromEuros(value, `${LIASSE_GRIDS[id].form}, ${rowId}, ${columnId}`) : value]))
    }
    answers[id] = values
  }
  return answers
}

/** Answers for an assistant: amounts in euros. */
export function answersInEuros(answers: LiasseAnswers): Record<string, Record<string, Record<string, number | string>>> {
  return Object.fromEntries(
    Object.entries(answers).map(([id, rows]) => [
      id,
      Object.fromEntries(Object.entries(rows ?? {}).map(([rowId, cells]) => [rowId, Object.fromEntries(Object.entries(cells).map(([columnId, value]) => [columnId, typeof value === 'number' ? fromCents(value) : value]))])),
    ]),
  )
}

const GRID_HELP = LIASSE_GRID_IDS.map((id) => {
  const def = LIASSE_GRIDS[id]
  const rows = def.rows ? def.rows.map((r) => r.id).join(', ') : 'fixedAssetId of each asset that left in the year (get_fixed_asset_movements, disposals)'
  return `${id} (${def.form}; rows: ${rows}; columns: ${def.columns.map((c) => (c.kind === 'text' ? `${c.id} (text)` : c.kind === 'signed' ? `${c.id} (signed)` : c.id)).join(', ')})`
}).join('; ')

/** Account of the derogatory depreciation (PCG art. 1221-68, 1212-28): 145. */
const DEROGATORY_ACCOUNT = optional(dotation({ elementIn: Element.AmortissementDerogatoire(UNIT), rubriqueIn: Rubrique.Exceptionnelle(UNIT) }).compteCredite)?.toString() ?? ''

// LAW-IN-KLEDG: the millésimes of the 2055-SD held (2025 and 2026), each to its module
const F2055: Record<number, { colonnesDuCadreB: typeof F2055_2026.colonnesDuCadreB }> = { 2025: { colonnesDuCadreB: F2055_2025.colonnesDuCadreB }, 2026: { colonnesDuCadreB: F2055_2026.colonnesDuCadreB } }

/**
 * What the columns of cadre B of the 2055-SD carry (`colonnesDuCadreB` of
 * the 2055 module): a dotation or a reprise for each of columns 1 to 6, and
 * the boxes of the acquisition costs of titres de participations (total
 * III). The millésime is that of the liasse of an exercice closed today, or
 * the nearest one held (lib/forms/millesime.ts). The causes of the columns
 * (différentiel de durée, mode dégressif, amortissement fiscal exceptionnel)
 * are the labels of the form, DEROGATORY_COLUMNS.
 */
function derogatoryColumnSenses(): { dotations: string[]; reprises: string[]; acquisitionCosts: { allowance: string; reversal: string } } {
  const wanted = liasseMillesimeOf(todayParis())
  const held = nearestHeldMillesime(wanted, (m) => m in F2055)
  if (!held) throw new Error(`Kledg holds no 2055-SD near the millésime ${wanted}`)
  const m = F2055[held.millesime]!
  const senses = DEROGATORY_COLUMNS.map((column, i) => ({ id: column.id, movement: m.colonnesDuCadreB({ colonneIn: integer(i + 1) }).mouvement.tag }))
  const first = m.colonnesDuCadreB({ colonneIn: integer(1) })
  return {
    dotations: senses.filter((s) => s.movement === 'Dotation').map((s) => s.id),
    reprises: senses.filter((s) => s.movement !== 'Dotation').map((s) => s.id),
    acquisitionCosts: { allowance: first.caseDeLaDotationDesFrais.tag.slice(4), reversal: first.caseDeLaRepriseDesFrais.tag.slice(4) },
  }
}
const SENSES = derogatoryColumnSenses()
const columnNames = (ids: string[]) => ids.map((id) => `${id} (${DEROGATORY_COLUMNS.find((c) => c.id === id)!.label})`).join(', ')

const updateAnswersTool = draftTool({
  name: 'update_liasse_answers',
  title: 'Saisies de la liasse fiscale',
  summary: `Records, for a fiscal year, the figures of the liasse fiscale that neither the entries nor the fixed asset register hold, as { grid: { row: { column: amount } } }. Each grid given replaces the saved one (an empty object clears it), the others stay; the tables of the liasse round every box to the euro and compute the totals, shown by get_liasse_fiscale (2033-D cadre I B, 2054 bis, 2055 cadre B, 2057 4088, 2058-C ES, 2059-B, 2059-D) and get_fixed_asset_movements (2054 column 4 and components, 2059-A). Grids: ${GRID_HELP}. In derogatory2055 the dotations are ${columnNames(SENSES.dotations)} and the reprises ${columnNames(SENSES.reprises)}; the row acquisitionCosts only takes the first dotation column ${SENSES.dotations[0]} (${SENSES.acquisitionCosts.allowance}) and the first reprise column ${SENSES.reprises[0]} (${SENSES.acquisitionCosts.reversal}); the totals must match the movements of account ${DEROGATORY_ACCOUNT} (a check of the 2055 says so). Saved by the same service as PUT /api/reports/liasse/answers, with its right (closing:execute).`,
  never: 'invents a figure the books hold (they are read, not entered), changes an entry or files the liasse.',
  amounts: 'euros',
  input: {
    fiscalYearId: z.string().min(1, "L'exercice est requis").max(64).describe('Fiscal year of the liasse, from list_fiscal_years.'),
    answers: z.partialRecord(z.enum(LIASSE_GRID_IDS), grid).describe('The grids to replace, amounts in euros.'),
  },
  permission: { closing: ['execute'] },
  destructive: true,
  idempotent: true,
  async execute({ companyId, fiscalYearId, answers }, ctx) {
    const parsed = parseInput(LiasseAnswersSchema, toCents(answers))
    const saved = await saveLiasseAnswers(companyId, fiscalYearId, parsed, ctx.access.user.id)
    return {
      changes: { grids: Object.keys(answers) },
      answers: answersInEuros(saved.answers),
      reviewUrl: kledgPageUrl(companyId, 'reports/liasse'),
      message: 'Saisies enregistrées : vérifiez les tableaux et leurs contrôles dans Kledg (get_liasse_fiscale, get_fixed_asset_movements).',
    }
  },
  audit: (args, result) => ({ fiscalYearId: args.fiscalYearId, grids: result.changes.grids }),
})

export function registerLiasseDraftTools(register: RegisterDraftTool) {
  register(updateAnswersTool)
}
