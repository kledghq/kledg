/**
 * The millésime of a form as a form-level module of @kledg/law takes it
 * (`millesimeIn` of each scope, which runs the module of that millésime),
 * checked first against the millésimes the module holds
 * (`millesimesDisponibles`): a millésime it does not hold gives an error the
 * user can read, not a failed Catala assertion. Pure, usable on both sides.
 */

import { int, integer, type Integer } from '@kledg/law/valeurs'

/** A form-level module: its `millesimesDisponibles` scope. */
export interface MillesimeDispatch {
  millesimesDisponibles: (input: Record<string, never>) => { readonly millesimes: readonly Integer[] }
}

/** The millésimes the module holds. */
export function heldMillesimes(module: MillesimeDispatch): number[] {
  return module.millesimesDisponibles({}).millesimes.map(int)
}

/** Whether the module holds the millésime. */
export function holdsMillesime(module: MillesimeDispatch, millesime: number): boolean {
  return heldMillesimes(module).includes(millesime)
}

/** The millésime as `millesimeIn`; throws when the module does not hold it. */
export function millesimeIn(module: MillesimeDispatch, millesime: number, form: string): Integer {
  if (!holdsMillesime(module, millesime)) throw new Error(`Kledg ne connaît pas les règles du formulaire ${form} (millésime ${millesime}).`)
  return integer(millesime)
}

/** The `formulaire` of the millésime in the `formulaires` of a form-level module (the form, its cerfa, its URL...), null when the module does not hold it. */
export function formulaireOf<F>(formulaires: Readonly<Record<string, F>>, millesime: number): F | null {
  return formulaires[String(millesime)] ?? null
}
