-- Sector whose shorter payment term applies (Code de commerce art. L441-11, II).
--
-- L441-11, II caps the payment term below the general rule of L441-10 for
-- some purchases: 30 days after the delivery for perishable food (1°), 20
-- days after the delivery for livestock and fresh meat (2°), 30 days after
-- the end of the month of delivery for spirits (3°), 60 days after the
-- invoice date for non-perishable farm and food products (4°), 30 days after
-- the invoice date for road haulage, vehicle hire and freight intermediaries
-- (5°). Kledg checked the general rule only. The sector is now recorded on
-- the company (it sells those goods or services: its sales invoices and the
-- terms of its customers) and on a supplier (the purchases from it), and the
-- due dates and the terms typed are checked against its cap
-- (lib/reports/third-parties/payment-terms.ts).
--
-- Additive: two nullable columns, null for every row (no sector: the general
-- rule, as before).

ALTER TABLE "companies" ADD COLUMN "paymentSector" TEXT;
ALTER TABLE "companies" ADD CONSTRAINT "companies_payment_sector_check" CHECK (
  "paymentSector" IS NULL
  OR "paymentSector" IN ('perishableFood', 'livestockAndFreshMeat', 'spirits', 'nonPerishableFarmProducts', 'transport')
);

ALTER TABLE "tiers" ADD COLUMN "paymentSector" TEXT;
ALTER TABLE "tiers" ADD CONSTRAINT "tiers_payment_sector_check" CHECK (
  "paymentSector" IS NULL
  OR ("kind" = 'SUPPLIER'
      AND "paymentSector" IN ('perishableFood', 'livestockAndFreshMeat', 'spirits', 'nonPerishableFarmProducts', 'transport'))
);
