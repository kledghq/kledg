// lib/law/vendor.json: the law repository commit lib/law was copied from,
// the Catala compiler that generated it, and the SHA-256 of every copied
// file. `write` records it (scripts/law/sync.sh); lib/law/__tests__ checks it,
// so a hand edit of lib/law fails the tests.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const law = join(dirname(fileURLToPath(import.meta.url)), '../../lib/law')

function walk(dir) {
  return readdirSync(join(law, dir))
    .flatMap((f) => {
      const p = dir ? `${dir}/${f}` : f
      if (f === '__tests__' || f === 'vendor.json') return []
      return statSync(join(law, p)).isDirectory() ? walk(p) : [p]
    })
    .sort()
}

export function vendoredFiles() {
  return Object.fromEntries(walk('').map((f) => [f, createHash('sha256').update(readFileSync(join(law, f))).digest('hex')]))
}

if (process.argv[2] === 'write') {
  writeFileSync(join(law, 'vendor.json'), JSON.stringify({ source: process.argv[3], compiler: process.argv[4], files: vendoredFiles() }, null, 2) + '\n')
}
