-- Statement of the passenger cars (CGI art. 54 bis): affectation and rents of each vehicle
ALTER TABLE "company_vehicles"
  ADD COLUMN "allocation" TEXT,
  ADD COLUMN "rents" JSONB NOT NULL DEFAULT '{}';

-- Déclaration d'existence (CGI art. 286, I, 1°): day of the first taxable operation
ALTER TABLE "companies" ADD COLUMN "vatActivityStartedOn" DATE;

-- Requests to name the beneficiaries of an excess of distribution (CGI art. 117)
CREATE TABLE "distribution_inquiries" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "receivedOn" DATE NOT NULL,
  "reference" TEXT,
  "period" TEXT,
  "amount" DECIMAL(15,2),
  "answeredOn" DATE,
  "note" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "distribution_inquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "distribution_inquiries_amount_check" CHECK ("amount" IS NULL OR "amount" >= 0),
  CONSTRAINT "distribution_inquiries_answer_check" CHECK ("answeredOn" IS NULL OR "answeredOn" >= "receivedOn")
);
CREATE INDEX "distribution_inquiries_companyId_idx" ON "distribution_inquiries"("companyId");
ALTER TABLE "distribution_inquiries" ADD CONSTRAINT "distribution_inquiries_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (docs/rls.md): distribution_inquiries is a company table.
ALTER TABLE "distribution_inquiries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "distribution_inquiries" FOR SELECT USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "distribution_inquiries" FOR INSERT WITH CHECK ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "distribution_inquiries" FOR UPDATE USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "distribution_inquiries" FOR DELETE USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
