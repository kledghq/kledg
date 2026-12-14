import { defineConfig } from 'vitest/config'
import os from 'os'
import path from 'path'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
    },
  },
  test: {
    globals: true,
    // Database tests create and migrate their own database in beforeAll; with
    // the whole suite in parallel, 5 s is not always enough.
    testTimeout: 20_000,
    hookTimeout: 60_000,
    // Payroll is off by default on an instance (lib/payroll/feature.ts); the tests run with it on, and
    // lib/payroll/__tests__/feature.test.ts checks what is hidden when it is off.
    env: { KLEDG_PAYROLL: 'beta' },
    // At most 12 test files at once: each database test file holds a Prisma
    // pool of up to 10 connections (the race tests need them), and one
    // worker per core on a large machine (24 cores: 23 workers) goes past
    // PostgreSQL's 100 connections, failing files with TooManyConnections.
    // 12 workers stay near 60 connections and are not slower (the database
    // is the bottleneck). Smaller machines, CI included, keep vitest's
    // default (cores - 1).
    maxWorkers: Math.min(12, Math.max(1, os.availableParallelism() - 1)),
    exclude: ['**/node_modules/**', '.next', 'dist', '.claude/**'],
    // `pnpm test:coverage`: source files of the app only (tests, generated
    // Prisma client and type declarations excluded). Run it with the database
    // tests enabled (KLEDG_REQUIRE_TEST_DB=1), or the services they cover read
    // as untested.
    coverage: {
      provider: 'v8',
      include: ['app/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'hooks/**/*.{ts,tsx}'],
      exclude: ['**/__tests__/**', '**/*.test.{ts,tsx}', '**/*.d.ts', 'lib/generated/**'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['**/*.test.ts'],
          exclude: [
            '**/node_modules/**',
            '.claude/**',
            '.next',
            'dist',
            'components/**',
            'hooks/**',
            'app/**/*.test.tsx',
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['**/*.test.tsx', 'components/**/*.test.ts', 'hooks/**/*.test.ts'],
          exclude: ['**/node_modules/**', '.next', 'dist', '.claude/**'],
          setupFiles: ['./vitest.setup.ts'],
        },
      },
    ],
  },
})
