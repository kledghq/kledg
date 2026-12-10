-- Payment terms above the general caps of Code de commerce art. L441-10.
--
-- L441-10, I (60 days from the invoice date, or 45 days end of month) is the
-- general rule, not an absolute limit: the law sets longer terms for some
-- sectors (L441-11 II: 74 days net for jewellery, 95 days for toys, 110 days
-- end of month for agricultural equipment...), 90 days for goods bought free
-- of VAT to be exported (L441-12), and a contract under a foreign law is not
-- bound by it. The checks of 20261018090000 (companies) and 20261019090000
-- (tiers) refused those legal terms. Kledg now records them and warns above
-- the general caps (lib/reports/third-parties/payment-terms.ts); the database
-- keeps whole days from 0 to 365, a bound on typing errors.
--
-- Additive: the checks are replaced by wider ones; every stored value
-- satisfies the new checks.

ALTER TABLE "companies" DROP CONSTRAINT "companies_payment_terms_check";
ALTER TABLE "companies" ADD CONSTRAINT "companies_payment_terms_check" CHECK (
  "paymentTermsDays" >= 0 AND "paymentTermsDays" <= 365
);

ALTER TABLE "tiers" DROP CONSTRAINT "tiers_payment_terms_check";
ALTER TABLE "tiers" ADD CONSTRAINT "tiers_payment_terms_check" CHECK (
  ("paymentTermsDays" IS NULL AND "paymentTermsEndOfMonth" IS NULL)
  OR ("paymentTermsDays" IS NOT NULL AND "paymentTermsEndOfMonth" IS NOT NULL
      AND "paymentTermsDays" >= 0
      AND "paymentTermsDays" <= 365)
);
