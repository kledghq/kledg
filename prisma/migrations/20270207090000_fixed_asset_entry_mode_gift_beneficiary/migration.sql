-- Fixed assets: how the asset entered the books (GAPS 96).
--
-- PCG art. 213-1 values an asset at its acquisition cost (acquired for a
-- price), its production cost (produced) or its market value (acquired free
-- of charge, or by exchange: art. 213-3); art. 213-2 gives a contribution in
-- kind the values of the traité d'apport. Kledg checked every asset as a
-- purchase: acquisitionType records the mode, and the PCG checks of
-- lib/pcg/services/fixed-assets.ts read it.
--
-- Expense lines: who received a gift (GAPS 53).
--
-- CGI ann. IV art. 28-00 A: the VAT of a gift stays deductible up to a value
-- "par objet et par an pour un même bénéficiaire". giftBeneficiary names the
-- beneficiary of a GIFTS line, so the gifts of a year to the same beneficiary
-- are summed (lib/expense-reports/gift-ceiling.ts). Null: checked per line.
--
-- Additive: one column with a default, one nullable column.

ALTER TABLE "fixed_assets" ADD COLUMN "acquisitionType" TEXT NOT NULL DEFAULT 'purchase';
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_acquisition_type_check" CHECK (
  "acquisitionType" IN ('purchase', 'production', 'contribution', 'exchange', 'gift')
);

ALTER TABLE "expense_lines" ADD COLUMN "giftBeneficiary" TEXT;
