/**
 * Draft-level tool (kledg:write) of the corrective returns
 * (lib/late-obligations/corrective-returns.service.ts, page Obligations en
 * retard): prepare_corrective_return drafts the correction of a filed
 * return (PUT /api/companies/[id]/corrective-returns), sets a proposal of
 * Kledg aside, or removes the draft (DELETE), with entries:create like the
 * routes. It never files the corrective return.
 */

import { z } from 'zod'
import { assistantShape, forAssistant, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { DECLARATIONS_WRITE } from '@/lib/declarations/permissions'
import { CorrectiveReturnBodySchema, deleteCorrectiveReturn, saveCorrectiveReturn } from '@/lib/late-obligations/corrective-returns.service'
import { draftTool, type RegisterDraftTool } from './define'

const Fields = CorrectiveReturnBodySchema

const correctiveReturnTool = draftTool({
  name: 'prepare_corrective_return',
  title: 'Préparer une déclaration rectificative',
  summary:
    'Drafts the corrective return (déclaration rectificative) of a return already filed and found wrong (deadlineId from list_corrective_returns: tva-ca3, tva-ca12, liasse for the 2065 and 2572, cfe-1447c, cfe-1447m, das2, dividendes-2777): corrected, the duties after the correction in euros (negative for a VAT credit; omit to keep what Kledg computes from the books), for the das2 the sums left out of the return as filed (the fine of CGI 1736, I, 1 is 50 % of them, none for a first breach made good before the end of the year the return was due); conduct, as the user states it (good-faith, deliberate, abuse-of-law, fraud: never guess, ask); firstOffence (droit à l\'erreur); omissions for a 1447; reason; correctionFiledOn, the day the user filed it themselves. status dismissed sets a proposal of Kledg aside; remove true deletes the draft. Returns the assessment: the difference, the late interest with the 50 % reduction of CGI 1727 V and the 30 % of LPF L62 for comparison, the inaccuracy surcharge, the droit à l\'erreur, the reassessment limit and, in the company\'s favour, the claim deadline.',
  never: 'files the corrective return, pays a tax or changes the books.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: {
    ...assistantShape(Fields),
    deadlineId: z.string().min(1).max(100).describe('The filed return, e.g. tva-ca3:2026-09, liasse:2025-12-31, from list_corrective_returns.'),
    status: z.enum(['draft', 'dismissed']).optional().describe('draft (default) or dismissed: set a proposal of Kledg aside.'),
    remove: z.boolean().optional().describe('true: delete the draft of this deadline.'),
  },
  permission: DECLARATIONS_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const { companyId, remove, ...fields } = args
    const reviewUrl = kledgPageUrl(companyId, 'obligations-en-retard')
    if (remove) return { changes: await deleteCorrectiveReturn(companyId, fields.deadlineId), reviewUrl, message: 'Brouillon de rectificative supprimé.' }
    const item = await saveCorrectiveReturn(companyId, routeBody(Fields, fields), { userId: ctx.access.user.id, source: 'mcp' })
    return { changes: forAssistant(item), reviewUrl, message: fields.status === 'dismissed' ? 'Proposition écartée.' : 'Brouillon de déclaration rectificative enregistré : Kledg ne dépose rien.' }
  },
  audit: (args) => ({ deadlineId: args.deadlineId, remove: args.remove ?? false }),
})

export function registerCorrectiveReturnDraftTools(register: RegisterDraftTool) {
  register(correctiveReturnTool)
}
