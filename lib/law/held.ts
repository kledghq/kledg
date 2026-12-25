/**
 * A scope of a compiled module of @kledg/law run on a day it holds a version
 * for, or LawNotHeldError: the text of the module is not in force that day,
 * or the scope fails as a Catala scope does before its first version.
 */

import { textInForce, type Versioned } from '@kledg/law/valeurs'
import { LawNotHeldError } from '@/lib/corporate-tax/rules'

export function heldScope<T>(module: Versioned<string>, what: string, asOf: string, run: () => T): T {
  if (!textInForce(module, asOf)) throw new LawNotHeldError(what, asOf)
  try {
    return run()
  } catch (error) {
    if (error instanceof Error && error.name.startsWith('Catala')) throw new LawNotHeldError(what, asOf)
    throw error
  }
}
