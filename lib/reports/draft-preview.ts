/**
 * Preview of the reports with the draft entries (#269): the general ledger,
 * the trial balance, the balance sheet and the income statement can be
 * recomputed with the drafts of the fiscal year on top of the validated
 * entries, so a user checks balances and the result before validating.
 *
 * The preview is read-only: it never changes, numbers or validates an entry,
 * and the FEC (lib/fec) and the validation keep reading validated entries
 * only. A report computed with drafts says so (`provisional: true`, shown
 * as « État provisoire » on screen and in the exports) and flags what the
 * drafts touch (`draft` on a ledger line, `hasDrafts` on an account or a
 * statement line). Without the flag, the reports are unchanged.
 *
 * Pure (labels and helpers shared with the pages); the SQL condition is
 * entryStatusSql in lib/reports/ledger/aggregate.ts.
 */

/** The banner of a report computed with drafts, on screen and in the exports. */
export const PROVISIONAL_LABEL = 'État provisoire'

/** The longer notice next to the banner. */
export const PROVISIONAL_NOTICE = 'Inclut les écritures en brouillon, non validées.'

/** The mark of a line the drafts touch, in the exports, with its legend. */
export const DRAFT_MARK = '*'
export const DRAFT_MARK_LEGEND = `${DRAFT_MARK} : ligne concernée par des écritures en brouillon`

/** Option of the report services: false (validated entries only) by default. */
export interface DraftPreviewOption {
  includeDrafts?: boolean
}

/** The query string value of the flag: `1` or `true` turn the preview on, anything else (or nothing) leaves it off. */
export function parseIncludeDrafts(value: string | null | undefined): boolean {
  return value === '1' || value === 'true'
}

/** The first row of each sheet of a provisional workbook, and the line under the title of a provisional PDF. */
export const PROVISIONAL_BANNER = `${PROVISIONAL_LABEL}. ${PROVISIONAL_NOTICE} ${DRAFT_MARK_LEGEND}.`

/** A statement label with the draft mark when the drafts touch the line. */
export function withDraftMark(label: string, line: { hasDrafts?: true }): string {
  return line.hasDrafts ? `${label} ${DRAFT_MARK}` : label
}

interface MarkableLine {
  accounts: Array<{ accountId: string; hasDrafts?: true }>
  children?: MarkableLine[]
  hasDrafts?: true
}

/**
 * Flags the statement lines (and their accounts) that carry an account the
 * drafts touch, and the lines given by id (the balance sheet's result line,
 * fed by the classes 6 and 7 rather than by its own accounts); a parent is
 * flagged when one of its children is. Mutates and returns whether any line
 * of the list was flagged.
 */
export function markDraftLines(
  lines: Array<MarkableLine & { id?: string }>,
  draftAccountIds: ReadonlySet<string>,
  lineIds: ReadonlySet<string> = new Set(),
): boolean {
  let any = false
  for (const line of lines) {
    let touched = line.id !== undefined && lineIds.has(line.id)
    for (const account of line.accounts) {
      if (draftAccountIds.has(account.accountId)) {
        account.hasDrafts = true
        touched = true
      }
    }
    if (line.children && markDraftLines(line.children, draftAccountIds, lineIds)) touched = true
    if (touched) {
      line.hasDrafts = true
      any = true
    }
  }
  return any
}
