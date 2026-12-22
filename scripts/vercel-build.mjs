#!/usr/bin/env node
/**
 * Vercel build (package.json "vercel-build"): build Next.js, then apply the
 * migrations.
 *
 * The build comes first so that a version that does not build leaves the
 * database alone: v0.13.0 applied its migrations, failed to bundle, and the
 * previous version then ran on the new schema until the fix. Vercel only puts
 * the deployment online once the whole script succeeded, so the new code still
 * never serves requests before its migrations; a failed migration fails the
 * deployment as before. `next build` reads no database.
 *
 * The Neon integration gives its connection variables to the production
 * environment. A preview deployment (the pull request of an update, for
 * instance) usually has none: `prisma migrate deploy` then stops on "Connection
 * url is empty" and the update looks broken before it is even merged. Without
 * any database URL, a preview skips the migrations and still builds, so it
 * checks that the update compiles; production keeps failing loudly, since it
 * cannot run without its database. A preview that has its own database (a
 * Neon branch per preview) is migrated as before.
 */

import { spawnSync } from 'node:child_process'

/** Same variables, in the same order, as prisma.config.ts. */
const DATABASE_VARIABLES = [
  'DATABASE_MIGRATION_URL',
  'DATABASE_URL_UNPOOLED',
  'POSTGRES_URL_NON_POOLING',
  'DATABASE_URL',
  'POSTGRES_URL',
  'POSTGRESQL_ADDON_URI',
]

/** @param {Record<string, string | undefined>} env */
export function shouldMigrate(env = process.env) {
  const hasDatabase = DATABASE_VARIABLES.some((name) => env[name]?.trim())
  return hasDatabase || env.VERCEL_ENV === 'production'
}

/**
 * Commands of the build, in order.
 * @param {Record<string, string | undefined>} env
 * @returns {Array<[string, string[]]>}
 */
export function buildSteps(env = process.env) {
  const steps = /** @type {Array<[string, string[]]>} */ ([['next', ['build']]])
  if (shouldMigrate(env)) steps.push(['prisma', ['migrate', 'deploy']])
  return steps
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.error) console.error(`${command}: ${result.error.message} (run through \`pnpm run vercel-build\`)`)
  if (result.status !== 0) process.exit(result.status ?? 1)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!shouldMigrate()) {
    console.log(
      `No database URL for this ${process.env.VERCEL_ENV ?? 'unknown'} deployment: migrations skipped, building only. ` +
        'The pages that read the database need the production deployment.',
    )
  }
  for (const [command, args] of buildSteps()) run(command, args)
}
