/**
 * The deadline to declare a work accident to the CPAM: 48 hours, Sundays
 * and public holidays excluded, from when the employer learned of it (CSS
 * art. L441-2, R441-3), from @kledg/law.
 */

export interface AccidentDeadlineInput {
  knownOn: string
  knownTime: string | null
  commute: boolean
}

// PENDING: replaced by the @kledg/law function before the commit.
export function accidentDeclarationDeadline(_input: AccidentDeadlineInput): { deadline: string; sources: string[] } | null {
  return null
}
