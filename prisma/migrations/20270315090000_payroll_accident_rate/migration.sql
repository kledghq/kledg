-- Payroll (docs/paie.md): the compte AT/MP and the work-accident rate it notifies (CSS art. L242-5, D242-6-2).

ALTER TABLE "payroll_settings" ADD COLUMN "accidentAccountOpenedOn" DATE,
ADD COLUMN "notifiedAccidentRateBp" INTEGER,
ADD COLUMN "notifiedAccidentRateFrom" DATE;

ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_notified_accident_rate_check" CHECK ("notifiedAccidentRateBp" IS NULL OR ("notifiedAccidentRateBp" >= 0 AND "notifiedAccidentRateBp" <= 10000));
