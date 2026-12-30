/**
 * Architecture guards that ESLint cannot express (docs/conventions.md).
 *
 * Client modules ('use client' files and everything they import) end up in
 * the browser bundle: they must never reach the database, the server auth,
 * mail or Node APIs, even through a chain of imports. Type-only imports are
 * erased at build time and are fine.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../..')
const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join('/')

/** Modules that only run on the server, by path (relative to the root) or package name. */
const SERVER_ONLY_FILES = new Set([
  'lib/prisma.ts',
  'lib/auth.ts',
  'lib/auth-prisma.ts',
  'lib/session.ts',
  'lib/email/index.ts',
  'lib/audit/audit.ts',
])
const SERVER_ONLY_PACKAGES = new Set([
  '@prisma/client',
  '@prisma/adapter-pg',
  'pg',
  'resend',
  'next/headers',
  'fs',
  'node:fs',
  'child_process',
  'node:child_process',
])

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__' || name.startsWith('.')) continue
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full))
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(full)
  }
  return out
}

const FILES = ['app', 'components', 'hooks', 'lib'].flatMap((dir) => sourceFiles(path.join(ROOT, dir)))
const sources = new Map(FILES.map((file) => [file, readFileSync(file, 'utf8')]))

function directive(source: string, name: 'use client' | 'use server'): boolean {
  // The directive is the first statement: only comments may precede it.
  const head = source.replace(/^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, '')
  return head.startsWith(`'${name}'`) || head.startsWith(`"${name}"`)
}

/** Specifiers of the runtime (non type-only) static imports and re-exports of a module. */
function runtimeImports(source: string): string[] {
  const specifiers: string[] = []
  const statement = /(^|\n)\s*(import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]|(^|\n)\s*import\s*['"]([^'"]+)['"]/g
  for (const match of source.matchAll(statement)) {
    if (match[7]) {
      specifiers.push(match[7])
      continue
    }
    if (match[3]) continue // import type / export type
    const clause = match[4].trim()
    // `import { type A, type B } from`: erased like `import type`
    const named = /^\{([\s\S]*)\}$/.exec(clause)
    if (named && named[1].split(',').every((part) => !part.trim() || /^type\s/.test(part.trim()))) continue
    specifiers.push(match[5])
  }
  return specifiers
}

function resolve(from: string, specifier: string): string | null {
  let base: string
  if (specifier.startsWith('@/')) base = path.join(ROOT, specifier.slice(2))
  else if (specifier.startsWith('.')) base = path.resolve(path.dirname(from), specifier)
  else return null
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

/** First chain of imports from `start` to a server-only module, or null. */
function serverChain(start: string): string[] | null {
  const seen = new Set<string>()
  const visit = (file: string, chain: string[]): string[] | null => {
    if (seen.has(file)) return null
    seen.add(file)
    const source = sources.get(file) ?? readFileSync(file, 'utf8')
    for (const specifier of runtimeImports(source)) {
      if (SERVER_ONLY_PACKAGES.has(specifier)) return [...chain, specifier]
      const target = resolve(file, specifier)
      if (!target) continue
      if (SERVER_ONLY_FILES.has(rel(target))) return [...chain, rel(target)]
      // Server actions are called over the network from client code.
      if (directive(sources.get(target) ?? readFileSync(target, 'utf8'), 'use server')) continue
      const found = visit(target, [...chain, rel(target)])
      if (found) return found
    }
    return null
  }
  return visit(start, [rel(start)])
}

const clientFiles = FILES.filter((file) => directive(sources.get(file)!, 'use client'))

describe('client and server boundary', () => {
  it('finds the client components', () => {
    expect(clientFiles.length).toBeGreaterThan(50)
  })

  it('never imports a server-only module into client code, even indirectly', () => {
    const offenders = clientFiles
      .map((file) => serverChain(file))
      .filter((chain): chain is string[] => chain !== null)
      .map((chain) => chain.join(' -> '))
    expect(offenders).toEqual([])
  })
})

describe('import scanner', () => {
  it('ignores type-only imports and keeps runtime ones', () => {
    const source = [
      "import type { A } from '@/lib/prisma'",
      "import { type B, type C } from '@/lib/session'",
      "export type { D } from '@/lib/auth'",
      "import { E, type F } from '@/lib/a'",
      "import G from '@/lib/b'",
      "export { H } from '@/lib/c'",
      "import '@/lib/d'",
    ].join('\n')
    expect(runtimeImports(source)).toEqual(['@/lib/a', '@/lib/b', '@/lib/c', '@/lib/d'])
  })
})

describe('legacy secret reader', () => {
  it('is used by the re-encryption pass only (a value in the legacy format is bound to no row)', () => {
    const users = FILES.filter((file) => /\bdecryptForReencryption\b/.test(sources.get(file)!)).map(rel)
    expect(users.sort()).toEqual(['lib/crypto/reencrypt.ts', 'lib/integrations/encryption.ts'])
  })
})

/**
 * Kledg calls the law through the compiled Catala modules of @kledg/law
 * (`@kledg/law/<Module>`, named for the text, and the conversions of
 * `@kledg/law/valeurs`), never through the package root or the old
 * hand-written domain entries (`@kledg/law/tva`, `@kledg/law/paie`...). The
 * labels of the list of accounts, which the compiled PCG modules do not hold,
 * come from the data of `@kledg/law/plan-comptable`. Tests included.
 */
describe('calls to @kledg/law', () => {
  function allFiles(dir: string): string[] {
    if (!existsSync(dir)) return []
    const out: string[] = []
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      const full = path.join(dir, name)
      if (statSync(full).isDirectory()) out.push(...allFiles(full))
      else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(name) && !name.endsWith('.d.ts')) out.push(full)
    }
    return out
  }

  /** Every reference to @kledg/law in a source: static imports and re-exports (with their names), dynamic imports, require and vi.mock. */
  function lawReferences(source: string): { specifier: string; names: string[] | null }[] {
    const out: { specifier: string; names: string[] | null }[] = []
    for (const m of source.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?([^'";]*?)\s*from\s*['"](@kledg\/law(?:\/[^'"]*)?)['"]/g)) {
      const named = /^\{([\s\S]*)\}$/.exec(m[1].trim())
      out.push({ specifier: m[2], names: named ? named[1].split(',').map((n) => n.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]).filter(Boolean) : null })
    }
    for (const m of source.matchAll(/(?:import|require|vi\.mock|vi\.doMock)\s*\(\s*['"](@kledg\/law(?:\/[^'"]*)?)['"]/g)) out.push({ specifier: m[1], names: null })
    for (const m of source.matchAll(/(?:^|\n)\s*import\s*['"](@kledg\/law(?:\/[^'"]*)?)['"]/g)) out.push({ specifier: m[1], names: null })
    return out
  }

  /** Why a reference is not allowed; null when it is. */
  function refused(ref: { specifier: string; names: string[] | null }): string | null {
    const sub = ref.specifier.slice('@kledg/law'.length)
    if (sub === '') return 'the package root'
    if (sub === '/valeurs' || sub === '/plan-comptable' || /^\/[A-Z][A-Za-z0-9_]*$/.test(sub)) return null
    return 'an old domain entry'
  }

  const files = ['app', 'components', 'hooks', 'lib', 'scripts', 'prisma', 'e2e', 'tests'].flatMap((dir) => allFiles(path.join(ROOT, dir)))
    .concat(readdirSync(ROOT).filter((n) => /\.(ts|mts|mjs|js)$/.test(n)).map((n) => path.join(ROOT, n)))
    .filter((file) => file !== __filename) // this file's examples below name the refused entries

  it('imports only the compiled modules, valeurs and plan-comptable', () => {
    const offenders = files.flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      if (!source.includes('@kledg/law')) return []
      return lawReferences(source).flatMap((ref) => {
        const why = refused(ref)
        return why ? [`${rel(file)}: ${ref.specifier}${ref.names ? ` { ${ref.names.join(', ')} }` : ''} (${why})`] : []
      })
    })
    expect(offenders).toEqual([])
  })

  it('refuses the root and the old domain entries', () => {
    const source = [
      "import { corporateTax } from '@kledg/law'",
      "import * as law from '@kledg/law'",
      "import type { LawSource } from '@kledg/law/commun'",
      "import { vatDueRule } from '@kledg/law/tva'",
      "import { pcgAccount, PCG_CLASSES } from '@kledg/law/comptabilite'",
      "const { apprenticeshipTax } = await import('@kledg/law/paie')",
      "vi.mock('@kledg/law')",
      "import { impotSurLesSocietes } from '@kledg/law/Cgi_219'",
      "import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'",
      "import { cents, date } from '@kledg/law/valeurs'",
      "import { PCG_ACCOUNT_LIST, PCG_2019_ACCOUNT_LIST } from '@kledg/law/plan-comptable'",
      "const Cgi269 = await import('@kledg/law/Cgi_269')",
    ]
    expect(source.map((line) => lawReferences(line).map(refused)[0])).toEqual([
      'the package root',
      'the package root',
      'an old domain entry',
      'an old domain entry',
      'an old domain entry',
      'an old domain entry',
      'the package root',
      null,
      null,
      null,
      null,
      null,
    ])
  })
})

/**
 * One way to call and cite the law (lib/law/): each compiled module is
 * imported whole under its own name (`import * as Cgi_219 from
 * '@kledg/law/Cgi_219'`), and a text @kledg/law holds is cited through its
 * module (lib/law/text-source.ts), so its link follows the version in force.
 * The Légifrance links of the texts the package does not hold are written
 * in lib/law/unheld-texts.ts only. The law-missing.ts files, whose rules
 * are moving to @kledg/law, are left as they are until they go.
 */
describe('law usage', () => {
  const lawMissing = (file: string) => /(^|\/)law-missing\.ts$/.test(rel(file))

  it('imports each compiled module whole, under the name of the module', () => {
    const offenders = FILES.filter((file) => !lawMissing(file)).flatMap((file) => {
      const source = sources.get(file)!
      if (!source.includes('@kledg/law/')) return []
      return [...source.matchAll(/(?:^|\n)\s*import\s+(type\s+)?([^'";]*?)\s*from\s*['"]@kledg\/law\/([A-Z][A-Za-z0-9_]*)['"]/g)]
        .filter((m) => m[2].trim() !== `* as ${m[3]}`)
        .map((m) => `${rel(file)}: ${m[0].trim()}`)
    })
    expect(offenders).toEqual([])
  })

  it('writes Légifrance links in lib/law/unheld-texts.ts only', () => {
    const offenders = FILES.filter((file) => !lawMissing(file) && rel(file) !== 'lib/law/unheld-texts.ts' && sources.get(file)!.includes('legifrance.gouv.fr')).map(rel)
    expect(offenders).toEqual([])
  })
})
