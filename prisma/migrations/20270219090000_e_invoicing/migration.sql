-- E-invoicing reform (lib/e-invoicing, docs/facturation-electronique.md):
-- the delivery address a sales invoice carries when it differs from the
-- customer's (CGI ann. II art. 242 nonies A, I, 7° bis), the settings of the
-- company for the reform (headcount, category, plateforme agréée), and the
-- life cycle statuses of its e-invoices (242 nonies E, 6°).
--
-- Row level security (docs/rls.md): one company table, the kledg_rls_*
-- policies on "companyId".

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN "deliveryAddress" JSONB;

-- AlterTable
ALTER TABLE "companies" ADD COLUMN "eInvoicingSettings" JSONB;

-- CreateTable
CREATE TABLE "e_invoice_status_events" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "occurredOn" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "reason" TEXT,
    "amount" DECIMAL(15,2),
    "platformRef" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "e_invoice_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "e_invoice_status_events_companyId_platformRef_key" ON "e_invoice_status_events"("companyId", "platformRef");

-- CreateIndex
CREATE INDEX "e_invoice_status_events_invoiceId_companyId_idx" ON "e_invoice_status_events"("invoiceId", "companyId");

-- CreateIndex
CREATE INDEX "e_invoice_status_events_companyId_occurredOn_idx" ON "e_invoice_status_events"("companyId", "occurredOn");

-- AddForeignKey
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_invoiceId_companyId_fkey" FOREIGN KEY ("invoiceId", "companyId") REFERENCES "invoices"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants of every code path.
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_delivery_address_check"
  CHECK ("deliveryAddress" IS NULL OR (jsonb_typeof("deliveryAddress") = 'object' AND "direction" = 'SALE'));
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_status_check"
  CHECK ("status" IN ('deposee', 'emise', 'recue', 'mise_a_disposition', 'prise_en_charge', 'approuvee', 'approuvee_partiellement', 'en_litige', 'suspendue', 'completee', 'refusee', 'paiement_transmis', 'encaissee', 'rejetee'));
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_source_check" CHECK ("source" IN ('platform', 'user', 'kledg'));
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_amount_check" CHECK ("amount" IS NULL OR "amount" > 0);

-- Row level security: company tables
ALTER TABLE "e_invoice_status_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "e_invoice_status_events" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "e_invoice_status_events" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "e_invoice_status_events" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "e_invoice_status_events" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
