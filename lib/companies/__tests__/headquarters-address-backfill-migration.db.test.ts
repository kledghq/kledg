/**
 * Migration 20270101090000_headquarters_address_backfill against PostgreSQL:
 * seeds companies with plain SQL, runs the migration, checks the result,
 * then runs it again to check that it is idempotent. Cases:
 * - a company whose main establishment has an address but no headquarters
 *   address (issue #205): linked;
 * - a company that already has a headquarters address: left alone;
 * - a main establishment without an address, an inactive main establishment
 *   and a secondary establishment with an address: nothing to link.
 *
 * Skipped when the test database server is unreachable.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import { Client } from 'pg'

const url = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  return useTestDatabase('headquarters_backfill')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'

const available = await testDatabaseAvailable()

const SQL = readFileSync(
  path.resolve(__dirname, '../../../prisma/migrations/20270101090000_headquarters_address_backfill/migration.sql'),
  'utf8',
)

describe.skipIf(!available)('headquarters address backfill migration', () => {
  let db: Client

  const headquarters = async () =>
    Object.fromEntries(
      (await db.query<{ id: string; headquartersAddressId: string | null }>(`SELECT "id", "headquartersAddressId" FROM "companies"`)).rows.map((row) => [
        row.id,
        row.headquartersAddressId,
      ]),
    )

  beforeAll(async () => {
    await prepareTestDatabase('headquarters_backfill')
    db = new Client({ connectionString: url })
    await db.connect()

    const company = (id: string, siren: string) =>
      db.query(`INSERT INTO "companies" ("id", "name", "slug", "siren", "createdAt", "updatedAt") VALUES ($1, $1, $1, $2, now(), now())`, [id, siren])
    const address = (id: string, companyId: string) =>
      db.query(
        `INSERT INTO "addresses" ("id", "companyId", "street", "postalCode", "city", "country", "createdAt", "updatedAt")
         VALUES ($1, $2, $1, '75001', 'Paris', 'FR', now(), now())`,
        [id, companyId],
      )
    const establishment = (id: string, companyId: string, siret: string, addressId: string | null, isMain: boolean, isActive = true) =>
      db.query(
        `INSERT INTO "establishments" ("id", "companyId", "siret", "addressId", "isMain", "isActive", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, now(), now())`,
        [id, companyId, siret, addressId, isMain, isActive],
      )

    await company('missing', '111111111')
    await address('missing-main', 'missing')
    await address('missing-secondary', 'missing')
    await establishment('missing-e1', 'missing', '11111111100011', 'missing-main', true)
    await establishment('missing-e2', 'missing', '11111111100029', 'missing-secondary', false)

    await company('linked', '222222222')
    await address('linked-headquarters', 'linked')
    await address('linked-main', 'linked')
    await db.query(`UPDATE "companies" SET "headquartersAddressId" = 'linked-headquarters' WHERE "id" = 'linked'`)
    await establishment('linked-e1', 'linked', '22222222200011', 'linked-main', true)

    await company('no-address', '333333333')
    await establishment('no-address-e1', 'no-address', '33333333300011', null, true)

    await company('inactive-main', '444444444')
    await address('inactive-main-address', 'inactive-main')
    await establishment('inactive-main-e1', 'inactive-main', '44444444400011', 'inactive-main-address', true, false)

    await company('secondary-only', '555555555')
    await address('secondary-only-address', 'secondary-only')
    await establishment('secondary-only-e1', 'secondary-only', '55555555500011', 'secondary-only-address', false)

    await db.query(SQL)
  }, 60_000)

  afterAll(async () => {
    await db?.end()
  })

  const expected = {
    missing: 'missing-main',
    linked: 'linked-headquarters',
    'no-address': null,
    'inactive-main': null,
    'secondary-only': null,
  }

  it("links the main establishment's address to the companies that had no headquarters address", async () => {
    expect(await headquarters()).toEqual(expected)
  })

  it('is idempotent', async () => {
    await db.query(SQL)
    expect(await headquarters()).toEqual(expected)
  })
})
