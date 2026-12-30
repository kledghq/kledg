/**
 * How Kledg runs a rule of @kledg/law on a day: the rule's module holds a
 * version in force that day, or the call fails with LawNotHeldError (a scope
 * that fails as a Catala scope does before its first version counts as
 * none). The one place a Catala error is caught.
 */

import { textInForce, type Versioned } from '@kledg/law/valeurs'

export class LawNotHeldError extends Error {
  constructor(what: string, asOf: string) {
    super(`Kledg ne connaît pas ${what} en vigueur le ${asOf} : @kledg/law n’en tient pas de version à cette date.`)
    this.name = 'LawNotHeldError'
  }
}

/** An input outside what the text covers, said before the rule asserts it (French message). The server turns it into a ValidationError. */
export class LawInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LawInputError'
  }
}

/** Whether `error` is the failure of a Catala scope (CatalaError and the errors the compiled modules raise). */
function isCatalaError(error: unknown): boolean {
  return error instanceof Error && error.name.startsWith('Catala')
}

/**
 * The text of `module` in force on `asOf`, or LawNotHeldError when it holds
 * none for the day. With `run`, runs it after the check, a scope that fails
 * counting as none, and returns its answer.
 */
export function heldScope(module: Versioned<string>, what: string, asOf: string): void
export function heldScope<T>(module: Versioned<string>, what: string, asOf: string, run: () => T): T
export function heldScope<T>(module: Versioned<string>, what: string, asOf: string, run?: () => T): T | void {
  if (!textInForce(module, asOf)) throw new LawNotHeldError(what, asOf)
  if (!run) return
  try {
    return run()
  } catch (error) {
    if (isCatalaError(error)) throw new LawNotHeldError(what, asOf)
    throw error
  }
}

/** The answer of a rule of @kledg/law, or LawNotHeldError when it holds none for the day (a rule that fails before its first version counts as none). */
export function held<T extends { applicable: boolean }>(rule: T | (() => T), what: string, asOf: string): Extract<T, { applicable: true }> {
  let answer: T
  try {
    answer = typeof rule === 'function' ? (rule as () => T)() : rule
  } catch (error) {
    if (isCatalaError(error)) throw new LawNotHeldError(what, asOf)
    throw error
  }
  if (!answer.applicable) throw new LawNotHeldError(what, asOf)
  return answer as Extract<T, { applicable: true }>
}

/** The first day `module` holds a version for: the earliest `from` of its `versions`; null when none has one. */
export function firstVersionDay(module: Versioned<string>): string | null {
  const days = Object.values(module.versions)
    .map((v) => v?.from)
    .filter((d): d is string => d !== undefined)
    .sort()
  return days[0] ?? null
}
