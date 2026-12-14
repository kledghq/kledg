-- Legal duties of a simple SASU left partial (docs/conformite.md):
-- the liquidation state printed on the company's papers (C. com. R123-237, 4°),
-- the purchase-order number, delivery-note reference and billing address of an
-- invoice (C. com. L441-9, I; CGI 289, VII, 1°), its integrity seal (LPF L102 B bis),
-- and how a return was filed and a tax paid (CGI 1649 quater B quater, 1681 septies, 1738).
ALTER TABLE "companies" ADD COLUMN "liquidationStartedOn" TIMESTAMP(3);

ALTER TABLE "invoices"
  ADD COLUMN "purchaseOrderReference" TEXT,
  ADD COLUMN "deliveryNoteReference" TEXT,
  ADD COLUMN "billingAddress" JSONB,
  ADD COLUMN "contentSha256" TEXT,
  ADD COLUMN "sealedAt" TIMESTAMP(3);

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_content_sha256_hex" CHECK ("contentSha256" IS NULL OR "contentSha256" ~ '^[0-9a-f]{64}$');

ALTER TABLE "declaration_statuses"
  ADD COLUMN "filingMethod" TEXT,
  ADD COLUMN "paymentMethod" TEXT;

ALTER TABLE "declaration_statuses"
  ADD CONSTRAINT "declaration_statuses_filing_method" CHECK ("filingMethod" IS NULL OR "filingMethod" IN ('online', 'edi', 'other')),
  ADD CONSTRAINT "declaration_statuses_payment_method" CHECK ("paymentMethod" IS NULL OR "paymentMethod" IN ('online', 'debit', 'other'));

-- A row that only says how a return was filed or a tax paid says something too.
ALTER TABLE "declaration_statuses" DROP CONSTRAINT "declaration_statuses_content_check";
ALTER TABLE "declaration_statuses" ADD CONSTRAINT "declaration_statuses_content_check"
  CHECK ("filedOn" IS NOT NULL OR "paidOn" IS NOT NULL OR "notDue" OR "note" IS NOT NULL OR "attachmentId" IS NOT NULL OR "attachmentReference" IS NOT NULL OR "filingMethod" IS NOT NULL OR "paymentMethod" IS NOT NULL);
