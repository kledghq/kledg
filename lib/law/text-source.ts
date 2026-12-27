/**
 * Citations of the texts Kledg shows next to a rule. A text a compiled module
 * of @kledg/law holds is cited through the module: its link is that of the
 * version in force on the day the rule reads (`versions` through
 * `textInForce`), so the citation follows the law. A text the package does
 * not hold (doctrine, notices, forms, sites) is a `TextSource` written by
 * hand; the Légifrance links among them are in ./unheld-texts.ts. Pure,
 * usable on both sides.
 */

import { textInForce, type Version, type Versioned } from '@kledg/law/valeurs'

export interface TextSource {
  label: string
  url: string
}

/** A text a compiled module holds, with the label Kledg shows for it: its link is read on the day of use. */
export interface LawText {
  label: string
  module: Versioned<string>
}

/** A citation: a text held by @kledg/law, or a source written by hand. */
export type Citation = TextSource | LawText

/** The text of `module` cited as `label`. */
export function lawText(label: string, module: Versioned<string>): LawText {
  return { label, module }
}

/** The text of `module` in force on `day` with `label`, or null before its first version (or without a link). */
export function textSource<Tag extends string>(label: string, module: Versioned<Tag>, day: string): TextSource | null {
  const url = textInForce(module, day)?.text?.url
  return url ? { label, url } : null
}

/** The text of `module` in force on `day` with `label`; throws when @kledg/law holds no version that day (a citation the code relies on). */
export function heldTextSource(label: string, module: Versioned<string>, day: string): TextSource {
  const source = textSource(label, module, day)
  if (!source) throw new Error(`No version of ${label} held by @kledg/law on ${day}`)
  return source
}

/**
 * For a catalog that must always cite the text (the calendar's summaries,
 * rule templates): the version of `module` in force on `day`, else the last
 * one that started before it, else the first one held. Throws only for a
 * module without any version linked to Légifrance.
 */
export function nearestTextSource(label: string, module: Versioned<string>, day: string): TextSource {
  const inForce = textSource(label, module, day)
  if (inForce) return inForce
  const versions = Object.values(module.versions as Readonly<Record<string, Version | undefined>>)
    .filter((v): v is Version & { url: string } => !!v?.url)
    .sort((a, b) => (a.from ?? a.inForceOn ?? '').localeCompare(b.from ?? b.inForceOn ?? ''))
  const nearest = versions.filter((v) => (v.from ?? v.inForceOn ?? '') <= day).pop() ?? versions[0]
  if (!nearest) throw new Error(`No version of ${label} linked to Légifrance in @kledg/law`)
  return { label, url: nearest.url }
}

/** The text of `module` in force today with `label` (else the nearest version), for a catalog with no day of its own. */
export function currentTextSource(label: string, module: Versioned<string>): TextSource {
  return nearestTextSource(label, module, new Date().toISOString().slice(0, 10))
}

/** The text of `module` in force on `day` with `label`, as a list: empty before its first version, to spread into a list of sources. */
export function textSourceIn(label: string, module: Versioned<string>, day: string): TextSource[] {
  const source = textSource(label, module, day)
  return source ? [source] : []
}

/** The texts in force on `day`, those without a version that day left out. */
export function textSources(day: string, texts: readonly (readonly [string, Versioned<string>])[]): TextSource[] {
  return texts.flatMap(([label, module]) => textSource(label, module, day) ?? [])
}

/** A citation on `day`: a held text through the version in force (null before its first one), a hand-written source as it is. */
export function cite(citation: Citation, day: string): TextSource | null {
  return 'module' in citation ? textSource(citation.label, citation.module, day) : citation
}

/** The citations on `day`, the held texts without a version that day left out. */
export function citeAll(day: string, citations: readonly Citation[]): TextSource[] {
  return citations.flatMap((c) => cite(c, day) ?? [])
}

/** The text of the version `tag` a scope answered with (its `texte`), from the `versions` of its module; null for AucunTexte or a version without a link. */
export function versionSource(label: string, versions: Versioned<string>['versions'], tag: string): TextSource | null {
  const url = (versions as Readonly<Record<string, { url?: string | null } | undefined>>)[tag]?.url
  return url ? { label, url } : null
}
