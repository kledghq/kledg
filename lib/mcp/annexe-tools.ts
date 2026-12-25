/**
 * Read tools of the annexe and of the fixed asset forms
 * (docs/annexe-et-2054.md): get_annexe returns, for a fiscal year, the
 * notes the size category requires with what is still missing, the
 * register of methods and the changes of the year; get_fixed_asset_movements
 * returns forms 2054-SD, 2055-SD and 2033-C-SD with their box codes and the
 * checks against the balance sheet and the register. Same rule as the web
 * UI: the company guard with reports:read, then the services scope
 * everything by company. Amounts in euros. Read only: the methods register
 * and the answers of the annexe are written by draft tools
 * (lib/mcp/drafts/annexe.ts); the documents are generated in the app only.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { forAssistant } from '@/lib/mcp/euros'
import type { CompanyGuard, McpAccess } from '@/lib/mcp/company-access'
import type { GroupAccess } from '@/lib/management-fees/access'
import { json, run } from '@/lib/mcp/tool-result'
import { READ_ONLY, describeTool } from '@/lib/mcp/tool-meta'
import { getAnnexe } from '@/lib/annexe/get-annexe.service'
import { getFixedAssetMovements } from '@/lib/annexe/get-fixed-asset-movements.service'
import { getAccountingRegister } from '@/lib/annexe/methods/manage-accounting-methods.service'
import type { FormRow } from '@/lib/annexe/movements'
import type { Block } from '@/lib/approval/documents/model'
import { fromCents } from '@/lib/utils/money'
import { annexeMicroEntreprise, type Mention } from '@kledg/law/Pcg_811_7'
import { annexeRegimeSimplifie } from '@kledg/law/Pcg_811_8'
import { annexePetiteEntreprise } from '@kledg/law/Pcg_811_9'
import { pcgCitation } from '@/lib/accounting/pcg-labels'

const euros = (cents: number | null) => (cents === null ? null : fromCents(cents))

/** The mentions after the balance sheet of PCG art. 811-7, as the tool description names them. */
const MENTIONS: Record<Mention['tag'], string> = {
  ReferenceAuReglement: 'regulationReference',
  EngagementsFinanciersGarantiesSuretes: 'offBalanceSheetCommitments',
  EngagementsDeRetraite: 'pensionCommitments',
  EngagementsEntitesLiees: 'relatedEntityCommitments',
  AvancesEtCreditsAuxDirigeants: 'directorAdvances',
  ActionsPropres: 'ownShares',
}

/**
 * The annex of a size category: optional for a micro company (Pcg_811_7),
 * else the list of art. 811-8 (régime réel simplifié, Pcg_811_8), of art.
 * 811-9 (small company, Pcg_811_9), or all of chapter III, with the texts
 * cited for it.
 */
function annexOf(category: 'micro' | 'small' | 'medium', simplifiedRegime: boolean, securitiesHolding = false): { optional: boolean; mentions: string[]; sources: { label: string }[] } {
  // LAW-IN-KLEDG: which annex applies, micro exemption first, then the régime simplifié, then the small company, else the full annex; PCG art. 811-6 to 811-9, C. com. L123-16, L123-16-1, L123-25
  const micro = annexeMicroEntreprise({ dispenseeDAnnexeIn: category === 'micro' && !securitiesHolding, sansAnnexeIn: true })
  if (micro.annexeFacultative) return { optional: true, mentions: micro.mentionsALaSuiteDuBilan.map((m) => MENTIONS[m.tag]), sources: [{ label: 'Code de commerce, art. L123-16-1' }, pcgCitation('811-7', 93)] }
  if (annexeRegimeSimplifie({ regimeReelSimplifieIn: simplifiedRegime }).applicable) return { optional: false, mentions: [], sources: [{ label: 'Code de commerce, art. L123-25' }, pcgCitation('811-8', 93)] }
  if (annexePetiteEntreprise({ petiteEntrepriseIn: category === 'micro' || category === 'small' }).applicable) return { optional: false, mentions: [], sources: [{ label: 'Code de commerce, art. L123-16' }, pcgCitation('811-9', 93)] }
  return { optional: false, mentions: [], sources: [pcgCitation('811-6', 92)] }
}

/** The articles of a size category's annex, as cited ("PCG art. 811-8"). */
function annexArticles(category: 'micro' | 'small' | 'medium', simplifiedRegime: boolean): string {
  return annexOf(category, simplifiedRegime)
    .sources.filter((s) => s.label.startsWith('PCG'))
    .map((s) => s.label.replace('PCG, art.', 'PCG art.'))
    .join(', ')
}

/** What the annex of a micro company is (Pcg_811_7.annexeMicroEntreprise of @kledg/law): optional or due (a company managing securities), and what it states after the balance sheet. */
function microAnnex(securitiesHolding: boolean): string {
  const annex = annexOf('micro', false, securitiesHolding)
  const after = annex.mentions.length > 0 ? `, the mentions after the balance sheet: ${annex.mentions.join(', ')}` : ''
  return `${annex.optional ? 'annexe optional' : 'annexe due'}${after} (${annex.sources.map((s) => s.label).join(', ')})`
}

/** get_annexe: which annex each size category carries (PCG art. 811-6 to 811-9). */
function annexeSummary(): string {
  const all = annexOf('medium', false)
  return `Annexe des comptes annuels of a fiscal year (${all.sources.map((s) => s.label).join(', ')}), driven by the size category of the approval (confirmed, else proposed): micro-entreprise (${microAnnex(false)}; managing participations and securities: ${microAnnex(true)}), small company under the régime simplifié (${annexArticles('small', true)}), small company (${annexArticles('small', false)}) or medium and large (${annexArticles('medium', false)}). Returns each note (rules and methods, changes of method or estimate and corrections of errors, fixed assets, depreciation, provisions and impairments, revaluation, subsidiaries and participations, receivables and debts by maturity, equity, own shares, accruals, exceptional result, tax credits, related parties, officers, commitments off the balance sheet, headcount, events after the closing) with its PCG source and its tables, what the user must still answer (missing), warnings, the register of accounting methods and the changes of the year. Figures come from the validated entries.`
}

/** A form row for an assistant: label, box code and amount in whole euros per column, as the form takes it. */
function formRow<C extends string>(row: FormRow<C>) {
  return {
    line: row.label,
    total: row.isTotal,
    boxes: Object.fromEntries(Object.entries(row.boxes).map(([column, box]) => [column, { box: row.codes[column as C] ?? null, amount: box as number | null }])),
    accounts: row.accounts,
  }
}

/** A note block as plain text (tables as rows of cells). */
function blockText(block: Block): unknown {
  switch (block.kind) {
    case 'table':
      return { columns: block.columns, rows: block.rows }
    case 'list':
    case 'checklist':
      return block.items
    case 'signatures':
      return null
    default:
      return block.text
  }
}

export function registerAnnexeReadTools(server: McpServer, access: McpAccess, guard: CompanyGuard) {
  const group: GroupAccess = { userId: access.user.id, require: (id, permission) => guard.require(id, permission) }

  server.registerTool(
    'get_annexe',
    {
      title: 'Annexe des comptes',
      description: describeTool({
        summary: annexeSummary(),
        access: 'read',
        permission: { reports: ['read'] },
        amounts: 'euros',
        units: 'Dates as yyyy-mm-dd; amounts inside the note tables are formatted French text.',
        never: 'invents an answer (missing items are listed, not filled), generates the document or changes anything (read only; update_annexe_notes fills the answers).',
      }),
      inputSchema: z.object({
        companyId: z.string().describe('Company id, from list_companies.'),
        fiscalYearId: z.string().describe('Fiscal year id, from list_fiscal_years.'),
      }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, { reports: ['read'] })
        const [view, register] = await Promise.all([getAnnexe(args.companyId, args.fiscalYearId, group), getAccountingRegister(args.companyId, args.fiscalYearId)])
        const a = view.annexe
        return json({
          fiscalYear: view.fiscalYear,
          sizeCategory: { category: a.category, label: a.categoryLabel, confirmed: a.categoryConfirmed },
          annexe: { list: a.list, label: a.listLabel, source: a.listSource, required: a.required },
          notes: a.notes.map((n) => ({ id: n.id, title: n.title, source: n.source, content: n.blocks.map(blockText).filter((b) => b !== null) })),
          missing: a.missing,
          warnings: a.warnings,
          methods: register.methods,
          changes: register.changes.map((c) => ({
            id: c.id,
            kind: c.kind,
            treatment: c.treatment,
            label: c.label,
            description: c.description,
            method: c.method,
            impactBeforeTax: euros(c.impactCents),
            taxEffect: euros(c.taxEffectCents),
            impactAfterTax: euros(c.netImpactCents),
            account: c.accountCode,
            entryDate: c.entryDate,
            entry: c.entry,
          })),
          answers: view.details,
        })
      }),
  )

  server.registerTool(
    'get_fixed_asset_movements',
    {
      title: 'Immobilisations, amortissements, plus et moins-values (2054, 2055, 2033-C, 2059-A)',
      description: describeTool({
        summary:
          'Movements of fixed assets and depreciation of a fiscal year, line by line of the official forms of the millésime Kledg holds, with the box codes each row returns: 2054-SD (gross value at the start, increases from revaluation, acquisitions and transfers in, transfers out, disposals, gross value at the end), 2055-SD cadre A (depreciation at the start, allowances, decreases, at the end) and 2033-C-SD cadres I and II for the régime simplifié; the disposals of the year recorded on the fixed assets (2033-C-SD cadre III with its box totals, 2059-A-SD: gross value, revalued net value and other depreciation as typed, depreciation to the day of exit, residual value, price, gain or loss, short and long term, with form2059a: its lines as typed and the cadres A, B (by rate) and C, and form2059c: under the impôt sur le revenu the net long-term gain or loss of the year carried to 2059-C-SD cadre I); the original value of revalued items (2054-SD cadre B, column 4, box origin) and the components (components2054) when typed with update_liasse_answers; totals by rubrique; and the checks: gross value at the end against the "Actif immobilisé" of the balance sheet, depreciation plus impairments against its depreciation column, acquisitions, disposals, gross values and allowances of the fixed asset register against the lines. Read from the validated entries of the year (opening entry included, closing entry excluded).',
        access: 'read',
        permission: { reports: ['read'] },
        amounts: 'euros',
        never: 'computes the cadres B and C of the 2055 (on the liasse, get_liasse_fiscale), guesses the original value of revalued items, the revalued net value or the regularisations of capital gains (typed with update_liasse_answers), the gains of securities other than titres de participation (27), or changes anything (read only).',
      }),
      inputSchema: z.object({
        companyId: z.string().describe('Company id, from list_companies.'),
        fiscalYearId: z.string().describe('Fiscal year id, from list_fiscal_years.'),
      }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, { reports: ['read'] })
        const report = await getFixedAssetMovements(args.companyId, args.fiscalYearId)
        return json({
          fiscalYear: report.fiscalYear,
          form2054: report.form2054.map(formRow),
          components2054: report.components2054,
          form2055: report.form2055.map(formRow),
          form2033c: { assets: report.form2033c.assets.map(formRow), depreciation: report.form2033c.depreciation.map(formRow) },
          rubriques: report.rubriques.map((r) => ({ rubrique: r.label, opening: euros(r.openingCents), increase: euros(r.increaseCents), decrease: euros(r.decreaseCents), closing: euros(r.closingCents) })),
          disposals: forAssistant(report.disposals),
          impairments: euros(report.impairmentCents),
          checks: report.checks.map((c) => ({ check: c.label, books: euros(c.booksCents), other: euros(c.otherCents), ok: c.ok, message: c.message })),
          warnings: report.warnings,
        })
      }),
  )
}
