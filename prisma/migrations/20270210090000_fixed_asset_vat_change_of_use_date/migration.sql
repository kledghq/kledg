-- Day of the last change of use of a fixed asset regularised from 2027
-- (CIBS art. L223-32 to L223-34): its next calendar year is the year of
-- taking into account of the yearly regularisations (art. L223-31 and
-- L223-34, lib/vat-deduction/fixed-asset-regularisation.ts).

ALTER TABLE "fixed_assets" ADD COLUMN "vatChangeOfUseDate" TIMESTAMP(3);
