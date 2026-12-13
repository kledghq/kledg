-- Fixed assets: what the declining method and the VAT regularisations need.
--
-- acquiredUsed: an asset already used when the company acquired it is excluded
-- from declining depreciation (CGI ann. II art. 22, last paragraph).
-- initialVat and the three reference coefficients: the "taxe initiale" and the
-- coefficients of the initial deduction (CGI ann. II art. 207, V), from which
-- Kledg computes the yearly regularisations by fifths and twentieths (art.
-- 207, II), the global regularisation on a disposal (art. 207, III) and, from
-- 2027-01-01, the yearly deduction of an investment good (CIBS art. L223-24
-- to L223-26 and L231-31). A null coefficient reads as 100.
--
-- Additive: new columns only, nullable or with a default.

ALTER TABLE "fixed_assets" ADD COLUMN "acquiredUsed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "fixed_assets" ADD COLUMN "initialVat" DECIMAL(15,2);
ALTER TABLE "fixed_assets" ADD COLUMN "vatLiabilityPercent" INTEGER;
ALTER TABLE "fixed_assets" ADD COLUMN "vatTaxationPercent" INTEGER;
ALTER TABLE "fixed_assets" ADD COLUMN "vatAdmissionPercent" INTEGER;

ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_initial_vat_check" CHECK ("initialVat" IS NULL OR "initialVat" >= 0);
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_vat_percents_check" CHECK (
  ("vatLiabilityPercent" IS NULL OR ("vatLiabilityPercent" >= 0 AND "vatLiabilityPercent" <= 100))
  AND ("vatTaxationPercent" IS NULL OR ("vatTaxationPercent" >= 0 AND "vatTaxationPercent" <= 100))
  AND ("vatAdmissionPercent" IS NULL OR ("vatAdmissionPercent" >= 0 AND "vatAdmissionPercent" <= 100))
);
