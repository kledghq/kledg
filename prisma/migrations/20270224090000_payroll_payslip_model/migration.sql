-- Payslip of the arrêté du 25 février 2016: the payment date of the month,
-- and the death cover of cadres as a choice for a corporate officer.
ALTER TABLE "employment_contracts" ADD COLUMN "officerDeathCover" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "payroll_periods" ADD COLUMN "paymentDate" DATE;
