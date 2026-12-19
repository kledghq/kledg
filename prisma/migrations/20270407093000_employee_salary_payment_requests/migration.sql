-- Payment of the salary (lib/payroll/salary-payment.ts): whether the
-- employee asked to be paid in cash (C. trav. art. L3241-1, alinéa 3;
-- décret n° 85-1073, art. 2) and for the advance of the fortnight (L3242-1,
-- alinéa 3), so the payment checks pass them to @kledg/law. Additive: two
-- booleans, false meaning no request.

-- AlterTable
ALTER TABLE "employees" ADD COLUMN "cashPaymentRequested" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "employees" ADD COLUMN "fortnightAdvanceRequested" BOOLEAN NOT NULL DEFAULT false;
