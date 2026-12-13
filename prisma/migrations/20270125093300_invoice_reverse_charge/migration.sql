-- Purchase invoices whose VAT the buyer owes (autoliquidation, GAPS 45).
--
-- A purchase invoice received without VAT because the company itself owes
-- it:
-- - an intra-Community acquisition of goods (CGI art. 283, 2 bis; EN 16931
--   VAT category K);
-- - a service of a supplier not established in France (CGI art. 283, 2;
--   category AE);
-- - a domestic operation the law makes the customer liable for:
--   construction subcontracting, waste, telecoms, gas and electricity,
--   emission allowances (CGI art. 283, 2 quinquies to 2 decies; category
--   AE).
-- Kledg now books that VAT when the invoice is posted (due on 4452, deducted
-- on 44566 or 44562, lib/invoices/posting-plan.ts) instead of leaving it to
-- a hand-written entry. Null: the supplier's VAT is on the invoice, or the
-- operation bears none. reverseChargeRateBp is the rate self-assessed, in
-- basis points.
--
-- Additive: two new nullable columns, null on every existing invoice. Only
-- a purchase carries them, and always both.

CREATE TYPE "InvoiceReverseCharge" AS ENUM ('INTRA_EU_ACQUISITION', 'FOREIGN_SERVICES', 'DOMESTIC');

ALTER TABLE "invoices" ADD COLUMN "reverseCharge" "InvoiceReverseCharge";
ALTER TABLE "invoices" ADD COLUMN "reverseChargeRateBp" INTEGER;

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_reverse_charge_check" CHECK (
  ("reverseCharge" IS NULL AND "reverseChargeRateBp" IS NULL)
  OR ("reverseCharge" IS NOT NULL AND "direction" = 'PURCHASE'
      AND "reverseChargeRateBp" > 0 AND "reverseChargeRateBp" <= 10000)
);
