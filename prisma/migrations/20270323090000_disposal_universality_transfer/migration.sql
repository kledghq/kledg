-- The transfer of a universality of goods recorded with the sale of a fixed asset (CGI art. 257 bis; CIBS art. L211-107 and L211-108 from 2027),
-- and whether the buyer is liable to VAT, read by vatBusinessTransfer for the VAT cessation deadline.
ALTER TABLE "fixed_assets" ADD COLUMN "disposalUniversalityTransfer" BOOLEAN;
ALTER TABLE "fixed_assets" ADD COLUMN "disposalBuyerLiableToVat" BOOLEAN;
