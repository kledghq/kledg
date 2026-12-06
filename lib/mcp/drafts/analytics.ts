/**
 * Draft-level tools of analytic accounting (#197, docs/analytique.md):
 * create an axis or a tag, and set the tags of the lines of an entry. Thin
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
import { shareToPercent } from '@/lib/analytics/allocations'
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
      reviewUrl: kledgPageUrl(args.companyId, 'analytique?onglet=axes'),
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
      reviewUrl: kledgPageUrl(args.companyId, 'analytique?onglet=axes'),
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

const setEntryAnalyticsTool = draftTool({
  name: 'set_entry_analytics',
  title: 'Répartir une écriture par étiquette',
  summary:
    'Sets the analytic tags of lines of an entry, draft or validated (tags are kept outside the ledger), on class 6 and 7 lines only. For each line and axis given, the shares REPLACE the line’s tags on that axis (an empty list removes them); other lines and axes are kept. On one axis the shares cover the whole line: all in percent adding up to 100, or all in euros adding up to the line’s amount (as positive parts, whatever its side). Refused once the fiscal year is closed. Get the line ids with get_entry_analytics and the tag ids with list_analytic_axes.',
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
                  .max(20),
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
          shares: a.shares.map((s) => ({
            tagId: s.tagId,
            ...(s.percent !== undefined ? { percent: s.percent } : {}),
            ...(s.amount !== undefined ? { amountCents: centsFromEuros(s.amount, 'Part') } : {}),
          })),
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

export function registerAnalyticsDraftTools(register: RegisterDraftTool) {
  register(createAxisTool)
  register(createTagTool)
  register(manageAxesTool)
  register(setEntryAnalyticsTool)
}
