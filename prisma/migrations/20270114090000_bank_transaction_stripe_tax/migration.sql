-- #190 part 2: the tax Stripe computed on a payment without invoice
-- (Checkout Sessions, Payment Links), read once from Stripe and kept on the
-- bank line: the entry is booked with it, and the OSS return reads the
-- member state and rates of such payments. Nullable, no backfill; the
-- table's row-level security is unchanged.
ALTER TABLE "bank_transactions" ADD COLUMN "stripeTax" JSONB;
