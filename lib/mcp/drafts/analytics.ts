/**
 * Draft-level tools of analytic accounting (#197, docs/analytique.md):
 * create an axis or a tag, manage allocation keys, and set the tags of the
 * lines of an entry (by shares or by a key). Thin
 * wrappers over lib/analytics, with the rights of their API routes. Tags
 * are kept outside the ledger: none of these tools changes an entry, its
 * amounts or the FEC, and each change of tags is logged with the shares
 * before and after.
 */

import { z } from 'zod'
import { parseInput } from '@/lib/api/zod-fields'
import { ValidationError } from '@/lib/accounting/errors'
import {
  CreateAxisBodySchema,
  CreateTagBodySchema,
  UpdateAnalyticBodySchema,
  createAnalyticAxis,
  createAnalyticTag,
  deleteAnalyticAxis,
  deleteAnalyticTag,
  updateAnalyticAxis,
  updateAnalyticTag,
} from '@/lib/analytics/manage-analytics.service'
import { SetEntryAnalyticsBodySchema, setEntryAnalytics } from '@/lib/analytics/set-entry-analytics.service'
import { MAX_LINES_TO_TAG, TagLinesBodySchema, tagLines } from '@/lib/analytics/lines-to-tag.service'
import { ApplyRuleAnalyticsBodySchema, applyRuleAnalyticsToPast } from '@/lib/analytics/rule-analytics-past.service'
import { CreateKeyBodySchema, UpdateKeyBodySchema, createAnalyticKey, deleteAnalyticKey, updateAnalyticKey } from '@/lib/analytics/manage-keys.service'
import { shareToPercent } from '@/lib/analytics/allocations'
import { DocumentAnalyticsBodySchema, getDocumentAnalytics, setDocumentAnalytics } from '@/lib/analytics/document-analytics.service'
import { fromCents } from '@/lib/utils/money'
import { centsFromEuros, eurosInput, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { draftTool, type RegisterDraftTool } from './define'

const NEVER_BOOKS = 'creates or changes an accounting entry, its amounts or its accounts.'

const createAxisTool = draftTool({
  name: 'create_analytic_axis',
  title: 'Créer un axe analytique',
  summary:
    'Creates an analytic axis (a way to split the result: Projet, Activité, Établissement...), with its first tags when given. Names are unique per company, without regard to case. Answers the axis with the ids of its tags.',
  never: NEVER_BOOKS,
  amounts: 'none',
  input: {
    name: z.string().min(1).max(80).describe('Name of the axis, e.g. "Projet".'),
    tags: z.array(z.string().min(1).max(80)).max(50).optional().describe('Names of its first tags, e.g. ["Chantier Lyon", "Chantier Paris"].'),
  },
  permission: { ledger: ['manage'] },
  destructive: false,
  idempotent: false,
  async execute(args) {
    const axis = await createAnalyticAxis(args.companyId, parseInput(CreateAxisBodySchema, { name: args.name, tags: args.tags }))
    return {
      axis: { id: axis.id, name: axis.name, tags: axis.tags.map((t) => ({ id: t.id, name: t.name })) },
      changes: { axisCreated: axis.id, tags: axis.tags.length },
      reviewUrl: kledgPageUrl(args.companyId, 'analytique/axes'),
      message: `Axe « ${axis.name} » créé avec ${axis.tags.length} étiquette${axis.tags.length > 1 ? 's' : ''}.`,
    }
  },
  audit: (_args, result) => ({ axisId: result.axis.id }),
})

const createTagTool = draftTool({
  name: 'create_analytic_tag',
  title: 'Créer une étiquette analytique',
  summary: 'Adds a tag (a project, an activity...) to an analytic axis that is not archived. Answers the tag with its id, for set_entry_analytics.',
  never: NEVER_BOOKS,
  amounts: 'none',
  input: {
    axisId: z.string().min(1).max(64).describe('Axis id, from list_analytic_axes.'),
    name: z.string().min(1).max(80).describe('Name of the tag.'),
  },
  permission: { ledger: ['manage'] },
  destructive: false,
  idempotent: false,
  async execute(args) {
    const tag = await createAnalyticTag(args.companyId, args.axisId, parseInput(CreateTagBodySchema, { name: args.name }))
    return {
      tag: { id: tag.id, axisId: tag.axisId, name: tag.name },
      changes: { tagCreated: tag.id },
      reviewUrl: kledgPageUrl(args.companyId, 'analytique/axes'),
      message: `Étiquette « ${tag.name} » ajoutée.`,
    }
  },
  audit: (_args, result) => ({ tagId: result.tag.id, axisId: result.tag.axisId }),
})

const manageAxesTool = draftTool({
  name: 'manage_analytic_axes',
  title: 'Gérer les axes et étiquettes analytiques',
  summary:
    'Renames, archives, restores or deletes an analytic axis (axisId) or a tag (tagId). An archived axis or tag keeps the lines it splits and still shows in the report, but takes no new line. Only an axis or a tag that splits no line can be deleted: otherwise the call answers 409 and changes nothing (archive it instead).',
  never: NEVER_BOOKS,
  amounts: 'none',
  input: {
    action: z.enum(['rename', 'archive', 'restore', 'delete']).describe('What to do.'),
    axisId: z.string().min(1).max(64).optional().describe('The axis, from list_analytic_axes (or tagId).'),
    tagId: z.string().min(1).max(64).optional().describe('The tag, from list_analytic_axes (or axisId).'),
    name: z.string().min(1).max(80).optional().describe('rename: the new name.'),
  },
  permission: { ledger: ['manage'] },
  destructive: true,
  idempotent: true,
  async execute(args) {
    if (Boolean(args.axisId) === Boolean(args.tagId)) throw new ValidationError('Indiquez un axe (axisId) ou une étiquette (tagId), pas les deux.')
    if (args.action === 'rename' && !args.name) throw new ValidationError('Le nouveau nom (name) est requis pour renommer.')
    const target = args.axisId ? { kind: 'axis' as const, id: args.axisId } : { kind: 'tag' as const, id: args.tagId! }
    const page = kledgPageUrl(args.companyId, 'analytique/axes')
    if (args.action === 'delete') {
      if (target.kind === 'axis') await deleteAnalyticAxis(args.companyId, target.id)
      else await deleteAnalyticTag(args.companyId, target.id)
      return { changes: { deleted: target }, reviewUrl: page, message: target.kind === 'axis' ? 'Axe supprimé.' : 'Étiquette supprimée.' }
    }
    const body = parseInput(UpdateAnalyticBodySchema, args.action === 'rename' ? { name: args.name } : { archived: args.action === 'archive' })
    const updated = target.kind === 'axis' ? await updateAnalyticAxis(args.companyId, target.id, body) : await updateAnalyticTag(args.companyId, target.id, body)
    return {
      changes: { [args.action]: target, name: updated.name, archived: updated.archived },
      reviewUrl: page,
      message: `${target.kind === 'axis' ? 'Axe' : 'Étiquette'} « ${updated.name} » ${args.action === 'rename' ? 'renommé' : args.action === 'archive' ? 'archivé' : 'rétabli'}${target.kind === 'tag' ? 'e' : ''}.`,
    }
  },
  audit: (args) => ({ action: args.action, axisId: args.axisId, tagId: args.tagId }),
})

const keyShares = z
  .array(z.object({ tagId: z.string().min(1).max(64).describe('Tag id of the axis.'), percent: z.number().describe('Its part, in percent.') }))
  .min(1)
  .max(20)

const manageKeysTool = draftTool({
  name: 'manage_analytic_keys',
  title: 'Gérer les clés de répartition',
  summary:
    'Creates, changes, archives, restores or deletes an allocation key: a reusable split of an analytic axis between its tags ("Loyer : 50 % Lyon, 50 % Paris"), in percent adding up to 100. Apply a key to the lines of an entry with set_entry_analytics (keyId), or give it to an assignment rule (update_rule, analytics). Applying a key copies its split onto the line: changing the key later leaves the lines already split as they are. A key a rule uses cannot be deleted (409).',
  never: NEVER_BOOKS,
  amounts: 'none',
  units: 'Percentages with two decimals at most.',
  input: {
    action: z.enum(['create', 'update', 'archive', 'restore', 'delete']).describe('What to do.'),
    axisId: z.string().min(1).max(64).optional().describe('create: the axis of the key, from list_analytic_axes.'),
    keyId: z.string().min(1).max(64).optional().describe('update, archive, restore, delete: the key, from list_analytic_axes.'),
    name: z.string().min(1).max(80).optional().describe('create (required) and update: the name of the key.'),
    shares: keyShares.optional().describe('create (required) and update: the split, which replaces the current one.'),
  },
  permission: { ledger: ['manage'] },
  destructive: true,
  idempotent: false,
  async execute(args) {
    const page = kledgPageUrl(args.companyId, 'analytique/axes')
    if (args.action === 'create') {
      if (!args.axisId) throw new ValidationError("L'axe (axisId) est requis pour créer une clé.")
      const key = await createAnalyticKey(args.companyId, args.axisId, parseInput(CreateKeyBodySchema, { name: args.name, shares: args.shares }))
      return { key, changes: { keyCreated: key.id }, reviewUrl: page, message: `Clé « ${key.name} » créée.` }
    }
    if (!args.keyId) throw new ValidationError('La clé (keyId) est requise.')
    if (args.action === 'delete') {
      await deleteAnalyticKey(args.companyId, args.keyId)
      return { changes: { keyDeleted: args.keyId }, reviewUrl: page, message: 'Clé supprimée.' }
    }
    const body =
      args.action === 'update'
        ? parseInput(UpdateKeyBodySchema, { ...(args.name !== undefined && { name: args.name }), ...(args.shares !== undefined && { shares: args.shares }) })
        : { archived: args.action === 'archive' }
    const key = await updateAnalyticKey(args.companyId, args.keyId, body)
    return {
      key,
      changes: { [args.action]: args.keyId },
      reviewUrl: page,
      message: `Clé « ${key.name} » ${args.action === 'update' ? 'modifiée' : args.action === 'archive' ? 'archivée' : 'rétablie'}.`,
    }
  },
  audit: (args) => ({ action: args.action, axisId: args.axisId, keyId: args.keyId }),
})

const setEntryAnalyticsTool = draftTool({
  name: 'set_entry_analytics',
  title: 'Répartir une écriture par étiquette',
  summary:
    'Sets the analytic tags of lines of an entry, draft or validated (tags are kept outside the ledger), on class 6 and 7 lines only. For each line and axis given, the shares REPLACE the line’s tags on that axis (an empty list removes them); other lines and axes are kept. On one axis the shares cover the whole line: all in percent adding up to 100, or all in euros adding up to the line’s amount (as positive parts, whatever its side); or give keyId instead of shares to split the line by an allocation key of the axis. Refused once the fiscal year is closed. Get the line ids with get_entry_analytics and the tag ids with list_analytic_axes.',
  never: NEVER_BOOKS,
  amounts: 'euros',
  units: 'Percentages with two decimals at most.',
  input: {
    entryId: z.string().min(1).max(64).describe('Entry id.'),
    lines: z
      .array(
        z.object({
          lineId: z.string().min(1).max(64),
          axes: z
            .array(
              z.object({
                axisId: z.string().min(1).max(64),
                shares: z
                  .array(
                    z.object({
                      tagId: z.string().min(1).max(64),
                      percent: z.number().optional().describe('Share in percent of the line.'),
                      amount: eurosInput.optional().describe('Share in euros, a positive part of the line.'),
                    }),
                  )
                  .max(20)
                  .optional()
                  .describe('The shares (or keyId).'),
                keyId: z.string().min(1).max(64).optional().describe('An allocation key of the axis, from list_analytic_axes (or shares).'),
              }),
            )
            .max(20),
        }),
      )
      .min(1)
      .max(500),
  },
  permission: { entries: ['update'] },
  destructive: false,
  idempotent: true,
  async execute(args) {
    const body = parseInput(SetEntryAnalyticsBodySchema, {
      lines: args.lines.map((l) => ({
        lineId: l.lineId,
        axes: l.axes.map((a) => ({
          axisId: a.axisId,
          ...(a.keyId !== undefined && { keyId: a.keyId }),
          ...(a.shares !== undefined && {
            shares: a.shares.map((s) => ({
              tagId: s.tagId,
              ...(s.percent !== undefined ? { percent: s.percent } : {}),
              ...(s.amount !== undefined ? { amountCents: centsFromEuros(s.amount, 'Part') } : {}),
            })),
          }),
        })),
      })),
    })
    const analytics = await setEntryAnalytics(args.companyId, args.entryId, body)
    const given = new Set(args.lines.map((l) => l.lineId))
    return {
      entryId: analytics.entryId,
      lines: analytics.lines
        .filter((l) => given.has(l.id))
        .map((l) => ({
          lineId: l.id,
          account: l.accountCode,
          amount: fromCents(l.amountCents),
          tags: l.allocations.map((a) => ({ axisId: a.axisId, tagId: a.tagId, tag: a.tagName, amount: fromCents(a.amountCents), percent: shareToPercent(a.amountCents, l.amountCents) })),
        })),
      changes: { entryId: analytics.entryId, lines: given.size },
      reviewUrl: kledgPageUrl(args.companyId, `entries/${analytics.entryId}`),
      message: `Étiquettes de l'écriture ${analytics.entryNumber} enregistrées.`,
    }
  },
  audit: (args) => ({ entryId: args.entryId, lines: args.lines.length }),
})

const tagLinesTool = draftTool({
  name: 'tag_lines',
  title: 'Étiqueter des lignes en une fois',
  summary:
    'Gives one tag (100 %) or one allocation key of an axis to many charge and produit lines at once, across entries, draft or validated (tags are kept outside the ledger). Their tags on that axis are REPLACED; other axes are kept. Entry by entry: an entry refused (closed fiscal year, a line that is not of class 6 or 7, an archived tag) is listed with its reason and the others are tagged. Get the line ids with list_lines_to_tag, the tag and key ids with list_analytic_axes.',
  never: NEVER_BOOKS,
  amounts: 'none',
  input: {
    axisId: z.string().min(1).max(64).describe('Axis id, from list_analytic_axes.'),
    lineIds: z.array(z.string().min(1).max(64)).min(1).max(MAX_LINES_TO_TAG).describe('Line ids, from list_lines_to_tag.'),
    tagId: z.string().min(1).max(64).optional().describe('A tag of the axis (or keyId).'),
    keyId: z.string().min(1).max(64).optional().describe('An allocation key of the axis (or tagId).'),
  },
  permission: { entries: ['update'] },
  destructive: false,
  idempotent: true,
  async execute(args) {
    const body = parseInput(TagLinesBodySchema, { axisId: args.axisId, lineIds: args.lineIds, tagId: args.tagId, keyId: args.keyId })
    const result = await tagLines(args.companyId, body)
    return {
      ...result,
      changes: { lines: result.tagged, entries: result.entries },
      reviewUrl: kledgPageUrl(args.companyId, 'analytique/lignes'),
      message:
        result.failed.length > 0
          ? `${result.tagged} ligne(s) étiquetée(s), ${result.failed.length} écriture(s) refusée(s).`
          : `${result.tagged} ligne(s) étiquetée(s) dans ${result.entries} écriture(s).`,
    }
  },
  audit: (args, result) => ({ axisId: args.axisId, lines: args.lineIds.length, tagged: result.tagged, failed: result.failed.length }),
})

const applyRuleAnalyticsTool = draftTool({
  name: 'apply_rule_analytics',
  title: "Appliquer les étiquettes d'une règle aux écritures existantes",
  summary:
    "Gives a transaction rule's analytic tags (its tag or key per axis, from list_rules) to the entries already created from the bank transactions the rule matches, in the open fiscal years: only the class 6 and 7 lines that have no tag yet on an axis of the rule; a line already tagged on that axis is left as it is. Call it with dryRun true first to get the number of entries and lines, then without. At most 500 entries per call: `remaining` says how many are left.",
  never: NEVER_BOOKS,
  amounts: 'none',
  input: {
    ruleId: z.string().min(1).max(64).describe('Rule id, from list_rules.'),
    fiscalYearId: z.string().min(1).max(64).optional().describe('Only this open fiscal year (all the open ones by default).'),
    dryRun: z.boolean().optional().describe('Count only, write nothing.'),
  },
  permission: { entries: ['update'] },
  destructive: false,
  idempotent: true,
  async execute(args) {
    const body = parseInput(ApplyRuleAnalyticsBodySchema, { fiscalYearId: args.fiscalYearId, dryRun: args.dryRun ?? false })
    const result = await applyRuleAnalyticsToPast(args.companyId, args.ruleId, body)
    return {
      ...result,
      changes: { lines: result.dryRun ? 0 : result.lines, entries: result.dryRun ? 0 : result.entries },
      reviewUrl: kledgPageUrl(args.companyId, `rules/${args.ruleId}`),
      message: result.dryRun
        ? `${result.lines} ligne(s) de ${result.entries} écriture(s) recevraient les étiquettes de la règle.`
        : `${result.lines} ligne(s) étiquetée(s) dans ${result.entries} écriture(s)${result.remaining > 0 ? `, ${result.remaining} écriture(s) restante(s)` : ''}.`,
    }
  },
  audit: (args, result) => ({ ruleId: args.ruleId, dryRun: result.dryRun, entries: result.entries, lines: result.lines }),
})

const setDocumentAnalyticsTool = draftTool({
  name: 'set_document_analytics',
  title: 'Étiquettes d’une facture ou d’une note de frais',
  summary:
    'Reads or sets the analytic tags of an invoice or an expense report: per axis, one tag or one allocation key, given to the class 6 and 7 lines of its entry when it is posted (manage_invoice, manage_expense_report). Given analytics REPLACE the document’s tags (an empty list removes them); omitted, the current tags are returned unchanged. Refused once the document is posted (409): change the tags of its entry with set_entry_analytics instead. Get the axis, tag and key ids with list_analytic_axes.',
  never: NEVER_BOOKS,
  amounts: 'none',
  input: {
    kind: z.enum(['invoice', 'expense_report']).describe('The kind of document.'),
    documentId: z.string().min(1).max(64).describe('Invoice id (list_invoices) or expense report id (list_expense_reports).'),
    analytics: z
      .array(
        z.object({
          axisId: z.string().min(1).max(64),
          tagId: z.string().min(1).max(64).optional().describe('A tag of the axis (or keyId).'),
          keyId: z.string().min(1).max(64).optional().describe('An allocation key of the axis (or tagId).'),
        }),
      )
      .max(20)
      .optional()
      .describe('One tag or key per axis; omit to only read the current tags.'),
  },
  permission: { entries: ['update'] },
  destructive: false,
  idempotent: true,
  async execute(args) {
    const page = kledgPageUrl(args.companyId, `${args.kind === 'invoice' ? 'invoices' : 'expense-reports'}/${args.documentId}`)
    if (args.analytics === undefined) {
      const current = await getDocumentAnalytics(args.kind, args.companyId, args.documentId)
      return { ...current, changes: {}, reviewUrl: page, message: 'Étiquettes actuelles du document.' }
    }
    const body = parseInput(DocumentAnalyticsBodySchema, { analytics: args.analytics })
    const saved = await setDocumentAnalytics(args.kind, args.companyId, args.documentId, body.analytics)
    return { ...saved, changes: { documentId: args.documentId, axes: saved.analytics.length }, reviewUrl: page, message: 'Étiquettes du document enregistrées.' }
  },
  audit: (args) => ({ kind: args.kind, documentId: args.documentId, axes: args.analytics?.length ?? null }),
})

export function registerAnalyticsDraftTools(register: RegisterDraftTool) {
  register(createAxisTool)
  register(createTagTool)
  register(manageAxesTool)
  register(manageKeysTool)
  register(setEntryAnalyticsTool)
  register(setDocumentAnalyticsTool)
  register(tagLinesTool)
  register(applyRuleAnalyticsTool)
}
