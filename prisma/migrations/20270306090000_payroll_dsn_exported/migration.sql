-- When the DSN of a payroll month was last exported (not a test file); a month closes only once it is set.
ALTER TABLE "payroll_periods" ADD COLUMN "dsnExportedAt" TIMESTAMP(3);
