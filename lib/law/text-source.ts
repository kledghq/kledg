/**
 * The Légifrance link of the version of a text a compiled module of
 * @kledg/law applies on a day (its `versions`, through `textInForce`), with
 * the label Kledg shows for it. Pure, usable on both sides.
 */

import { textInForce, type Versioned } from '@kledg/law/valeurs'

export interface TextSource {
  label: string
  url: string
}

/** The text of `module` in force on `day` with `label`, or null before its first version (or without a link). */
export function textSource<Tag extends string>(label: string, module: Versioned<Tag>, day: string): TextSource | null {
  const url = textInForce(module, day)?.text?.url
  return url ? { label, url } : null
}

/** The texts in force on `day`, those without a version that day left out. */
export function textSources(day: string, texts: readonly (readonly [string, Versioned<string>])[]): TextSource[] {
  return texts.flatMap(([label, module]) => textSource(label, module, day) ?? [])
}

/** The text of the version `tag` a scope answered with (its `texte`), from the `versions` of its module; null for AucunTexte or a version without a link. */
export function versionSource(label: string, versions: Versioned<string>['versions'], tag: string): TextSource | null {
  const url = (versions as Readonly<Record<string, { url?: string } | undefined>>)[tag]?.url
  return url ? { label, url } : null
}
