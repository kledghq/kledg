/**
 * The DSN file format (norme NEODeS, cahier technique of net-entreprises):
 * one rubric per line, `S21.G00.30.001,'1850575123456'`, the identifier of
 * the rubric (structure, group, block, rubric), a comma and the value
 * between single quotes. A block is the run of rubrics with the same
 * `Sxx.Gxx.xx` prefix that starts with its lowest rubric; blocks follow the
 * order of the norm. Dates are JJMMAAAA, amounts have a dot and two
 * decimals.
 *
 * Pure: no database, no clock.
 */

import { ValidationError } from '@/lib/accounting/errors'

export interface DsnRubric {
  /** S21.G00.30.001 */
  id: string
  value: string
}

export interface DsnBlock {
  /** S21.G00.30 */
  id: string
  /** Rubric number (001) to value. A rubric repeated in one block keeps its last value. */
  values: Record<string, string>
}

const LINE = /^(S\d{2}\.G\d{2}\.\d{2})\.(\d{3}),'(.*)'$/

/** The rubrics of a DSN file, in order; a line that is not a rubric is a French 400 naming it. */
export function parseDsnRubrics(text: string): DsnRubric[] {
  const rubrics: DsnRubric[] = []
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim()
    if (line === '') continue
    const match = LINE.exec(line)
    if (!match) throw new ValidationError(`Ligne ${index + 1} du fichier DSN illisible : chaque ligne est une rubrique, S21.G00.30.001,'valeur' par exemple.`)
    rubrics.push({ id: `${match[1]}.${match[2]}`, value: match[3].replace(/''/g, "'") })
  }
  if (!rubrics.length) throw new ValidationError('Le fichier DSN est vide.')
  return rubrics
}

/** Rubrics grouped in blocks: a new block starts when the block id changes or a rubric number does not increase. */
export function dsnBlocks(rubrics: DsnRubric[]): DsnBlock[] {
  const blocks: DsnBlock[] = []
  let current: DsnBlock | null = null
  let lastNumber = ''
  for (const r of rubrics) {
    const blockId = r.id.slice(0, 10)
    const number = r.id.slice(11)
    if (!current || current.id !== blockId || number <= lastNumber) {
      current = { id: blockId, values: {} }
      blocks.push(current)
    }
    current.values[number] = r.value
    lastNumber = number
  }
  return blocks
}

/** Serialises rubrics, CRLF line ends; values are cleaned of quotes and line breaks the format does not allow. */
export function serializeDsn(rubrics: DsnRubric[]): string {
  return rubrics.map((r) => `${r.id},'${r.value.replace(/[\r\n]+/g, ' ').replace(/'/g, ' ')}'`).join('\r\n') + '\r\n'
}

/** yyyy-mm-dd to JJMMAAAA. */
export const dsnDate = (iso: string) => `${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(0, 4)}`

/** JJMMAAAA to yyyy-mm-dd, null when it is not a date. */
export function isoFromDsnDate(value: string | undefined): string | null {
  if (!value || !/^\d{8}$/.test(value)) return null
  const iso = `${value.slice(4, 8)}-${value.slice(2, 4)}-${value.slice(0, 2)}`
  const d = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso
}

/** Cents to the DSN amount, 1234.56 (negative with a leading minus). */
export const dsnAmount = (cents: number) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`

/** A DSN amount to cents, null when it is not one. */
export function centsFromDsnAmount(value: string | undefined): number | null {
  if (value === undefined) return null
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!m) return null
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '0').padEnd(2, '0'))
  return m[1] ? -cents : cents
}

/** A rate in basis points to the DSN rate: percent, two decimals, three for a rate finer than a basis point (CT, S21.G00.81.007). */
export const dsnRate = (bp: number) => (bp / 100).toFixed(Number.isInteger(bp) ? 2 : 3)
