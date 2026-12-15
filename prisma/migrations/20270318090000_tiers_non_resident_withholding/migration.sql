-- Withholding at source on payments to a supplier with no establishment in
-- France (CGI art. 182 B and 182 A bis, paid on the 2494-SD, CGI art. 1671 A).
--
-- Kledg now warns on a purchase from a supplier established abroad that a
-- withholding may be due (lib/invoices/non-resident-withholding.ts). A tax
-- treaty often sets it aside, and @kledg/law leaves the treaty to the
-- caller: the supplier's record says what applies. 'withhold' (182 B, kind
-- read on each line), 'artist' (182 A bis) and 'sports' (182 B, d) make
-- the posting of its invoices book the withholding on 4425; 'treaty' says a
-- treaty sets it aside (no warning).
--
-- Additive: one nullable column, null for every row (nothing said: Kledg
-- warns and books nothing, as before).

ALTER TABLE "tiers" ADD COLUMN "nonResidentWithholding" TEXT;
ALTER TABLE "tiers" ADD CONSTRAINT "tiers_non_resident_withholding_check" CHECK (
  "nonResidentWithholding" IS NULL
  OR ("kind" = 'SUPPLIER'
      AND "nonResidentWithholding" IN ('withhold', 'artist', 'sports', 'treaty'))
);
