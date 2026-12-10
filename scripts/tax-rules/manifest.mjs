// Manifest of lib/tax-rules: SHA-256 of every Catala source and of every
// generated or copied file, plus the compiler commit. `write` records it
// (scripts/tax-rules/generate.sh); lib/tax-rules/__tests__ checks it, so a
// source edited without regenerating, or a generated file edited by hand,
// fails the test suite.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const rules = join(dirname(fileURLToPath(import.meta.url)), '../../lib/tax-rules')
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const list = (dir, ext) =>
  readdirSync(join(rules, dir))
    .filter((f) => f.endsWith(ext))
    .sort()
    .map((f) => `${dir}/${f}`)

export function computeManifest() {
  const files = {}
  for (const f of [...list('catala', '.catala_fr'), ...list('generated', '.ts'), ...list('runtime', '.ts')]) files[f] = sha(join(rules, f))
  return files
}

if (process.argv[2] === 'write') {
  const manifest = { compiler: `kledghq/catala@${process.argv[3]}`, files: computeManifest() }
  writeFileSync(join(rules, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
}
