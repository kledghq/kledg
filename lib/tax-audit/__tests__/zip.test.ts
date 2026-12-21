/**
 * The ZIP writer of the audit pack: stored entries whose bytes, CRC-32 and
 * UTF-8 names any reader finds through the central directory.
 */

import { crc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { zipStore } from '../zip'

describe('zipStore', () => {
  it('writes local headers, the central directory and its end, with the bytes unchanged', () => {
    const files = [
      { name: 'LISEZMOI.txt', data: new TextEncoder().encode('Bonjour') },
      { name: 'factures-reçues/a.pdf', data: new Uint8Array([0x25, 0x50, 0x44, 0x46]) },
    ]
    const zip = zipStore(files, new Date('2026-12-14T09:30:00Z'))
    const view = new DataView(zip.buffer)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    expect(view.getUint16(6, true)).toBe(0x0800) // UTF-8 names
    expect(view.getUint16(8, true)).toBe(0) // stored
    const end = zip.byteLength - 22
    expect(view.getUint32(end, true)).toBe(0x06054b50)
    expect(view.getUint16(end + 10, true)).toBe(2)
    let at = view.getUint32(end + 16, true)
    for (const file of files) {
      expect(view.getUint32(at, true)).toBe(0x02014b50)
      expect(view.getUint32(at + 16, true)).toBe(crc32(file.data) >>> 0)
      expect(view.getUint32(at + 20, true)).toBe(file.data.byteLength)
      const nameLength = view.getUint16(at + 28, true)
      expect(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength))).toBe(file.name)
      const offset = view.getUint32(at + 42, true)
      const local = view.getUint16(offset + 26, true)
      expect([...zip.subarray(offset + 30 + local, offset + 30 + local + file.data.byteLength)]).toEqual([...file.data])
      at += 46 + nameLength
    }
    // DOS date of 2026-12-14
    expect(view.getUint16(12, true)).toBe(((2026 - 1980) << 9) | (12 << 5) | 14)
  })

  it('writes an empty archive', () => {
    expect(zipStore([])).toHaveLength(22)
  })
})
