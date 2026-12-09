-- A credit note (381) names the invoice it corrects (EN 16931 BT-25,
-- preceding invoice reference), in the same company. The Stripe import sets
-- it from the credit note's invoice, so an invoice whose credit note was
-- applied before payment (Stripe pre_payment) is lettered with that credit
-- note and its payments (docs/factures-et-tiers.md). Row level security is
-- unchanged: invoices already carries the kledg_rls_* policies.
ALTER TABLE "invoices" ADD COLUMN "creditedInvoiceId" TEXT;
CREATE INDEX "invoices_creditedInvoiceId_idx" ON "invoices"("creditedInvoiceId");
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_creditedInvoiceId_fkey" FOREIGN KEY ("creditedInvoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
