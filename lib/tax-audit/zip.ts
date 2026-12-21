/**
 * A ZIP archive without compression (method 0, "stored"), enough to hand a
 * set of generated files at once: every reader opens it, and the bytes of
 * each file are kept as they are (their SHA-256 in the README stays the
 * one of the file extracted). File names are UTF-8 (flag bit 11). No ZIP64:
 * the archive is refused beyond 4 GiB or 65 535 files, which the pack never
 * reaches (its own caps are far below). Server only (node:zlib).
 */

import { crc32 } from 'node:zlib'

export interface ZipEntry {
  name: string
  data: Uint8Array
  /** Modification time written in the archive (DOS time, local fields read as UTC). */
  date?: Date
}

const MAX = 0xffff_ffff

function dosDateTime(date: Date): { time: number; day: number } {
  const year = Math.max(1980, date.getUTCFullYear())
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2),
    day: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  }
}

export function zipStore(entries: readonly ZipEntry[], now: Date = new Date()): Uint8Array {
  if (entries.length > 0xffff) throw new Error('Too many files for a ZIP archive without ZIP64')
  const encoder = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const name = encoder.encode(entry.name)
    const crc = crc32(entry.data) >>> 0
    const size = entry.data.byteLength
    if (size > MAX || offset > MAX) throw new Error('ZIP archive too large without ZIP64')
    const { time, day } = dosDateTime(entry.date ?? now)

    const local = new Uint8Array(30 + name.byteLength)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true) // version needed
    lv.setUint16(6, 0x0800, true) // UTF-8 names
    lv.setUint16(8, 0, true) // stored
    lv.setUint16(10, time, true)
    lv.setUint16(12, day, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, name.byteLength, true)
    lv.setUint16(28, 0, true)
    local.set(name, 30)

    const central = new Uint8Array(46 + name.byteLength)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true) // made by
    cv.setUint16(6, 20, true) // needed
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, time, true)
    cv.setUint16(14, day, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, name.byteLength, true)
    cv.setUint32(42, offset, true)
    central.set(name, 46)

    locals.push(local, entry.data)
    centrals.push(central)
    offset += local.byteLength + size
  }
  const centralSize = centrals.reduce((n, c) => n + c.byteLength, 0)
  if (offset + centralSize > MAX) throw new Error('ZIP archive too large without ZIP64')
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)

  const out = new Uint8Array(offset + centralSize + end.byteLength)
  let at = 0
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}
