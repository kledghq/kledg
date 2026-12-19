-- Collective agreement of the main activity (C. trav. art. L2261-2,
-- lib/payroll/collective-agreement.ts): its IDCC on the payroll settings, the
-- default of the contracts that name none, and the classification of each
-- contract in the agreement's grid with, for IDCC 1486, the working-time
-- arrangement, so the payslip checks the minimum wages through @kledg/law.
-- Additive: nullable columns and a boolean false by default, on tables that
-- already have row level security.

-- AlterTable
ALTER TABLE "payroll_settings" ADD COLUMN "idcc" TEXT;

-- AlterTable
ALTER TABLE "employment_contracts" ADD COLUMN "agreementCategory" TEXT;
ALTER TABLE "employment_contracts" ADD COLUMN "agreementCoefficient" INTEGER;
ALTER TABLE "employment_contracts" ADD COLUMN "agreementLevel" INTEGER;
ALTER TABLE "employment_contracts" ADD COLUMN "agreementEchelon" INTEGER;
ALTER TABLE "employment_contracts" ADD COLUMN "agreementWelcomePeriod" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "employment_contracts" ADD COLUMN "workingTimeArrangement" TEXT;
