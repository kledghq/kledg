-- Payroll (docs/paie.md): the compte AT/MP and the work-accident rate it notifies (CSS art. L242-5, D242-6-2), and the
-- benefits in kind valued under the arrêté du 25 février 2025 (meals of the month, housing, vehicle and NTIC of the
-- contract, the yearly revaluation rates of art. 8).

ALTER TABLE "payroll_settings" ADD COLUMN "accidentAccountOpenedOn" DATE,
ADD COLUMN "notifiedAccidentRateBp" INTEGER,
ADD COLUMN "notifiedAccidentRateFrom" DATE,
ADD COLUMN "benefitRevaluationRatesBp" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_notified_accident_rate_check" CHECK ("notifiedAccidentRateBp" IS NULL OR ("notifiedAccidentRateBp" >= 0 AND "notifiedAccidentRateBp" <= 10000));

ALTER TABLE "pay_elements" ADD COLUMN "meals" JSONB;

ALTER TABLE "employment_contracts" ADD COLUMN "benefits" JSONB;
