-- Withholding at source on payments to a supplier with no establishment in
-- France (CGI art. 182 B and 182 A bis, paid on the 2494-SD, CGI art.
-- 1671 A): two facts Kledg had nowhere to keep.
--
-- tiers."nonCooperativeState": the supplier is in a non-cooperative State
-- or territory (CGI art. 238-0 A): the withholding is at 75 %
-- (nonResidentFeeWithholding, nonResidentArtistWithholding of @kledg/law).
-- Kledg holds no list of these States; the user says so on the record.
--
-- invoices."nonResidentWithholding": what the user says of one purchase:
-- 'withhold' (posting books the withholding on 4425, whatever the
-- supplier's record says) or 'none' (out of scope: a service used outside
-- France, goods; or a treaty sets it aside for this payment). Null: the
-- supplier's record decides, as before.
--
-- Additive: a column false and a nullable column, null for every row
-- (behaviour unchanged). Both tables already have row level security.

ALTER TABLE "tiers" ADD COLUMN "nonCooperativeState" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tiers" ADD CONSTRAINT "tiers_non_cooperative_state_check" CHECK (
  "nonCooperativeState" = false OR "kind" = 'SUPPLIER'
);

ALTER TABLE "invoices" ADD COLUMN "nonResidentWithholding" TEXT;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_non_resident_withholding_check" CHECK (
  "nonResidentWithholding" IS NULL
  OR ("direction" = 'PURCHASE' AND "nonResidentWithholding" IN ('withhold', 'none'))
);
