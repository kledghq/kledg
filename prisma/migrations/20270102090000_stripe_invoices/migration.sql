-- Import of Stripe invoices and customers (#189): invoices of source and
-- origin STRIPE, customers found again by their Stripe id, and the Stripe
-- charges that paid each invoice (matched with the bank lines' reference).

ALTER TYPE "InvoiceSource" ADD VALUE IF NOT EXISTS 'STRIPE';
ALTER TYPE "InvoiceOrigin" ADD VALUE IF NOT EXISTS 'STRIPE';

ALTER TABLE "tiers" ADD COLUMN IF NOT EXISTS "stripeId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "tiers_companyId_kind_stripeId_key" ON "tiers"("companyId", "kind", "stripeId");

ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "externalPaymentRefs" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
