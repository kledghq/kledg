-- Closing rate of a foreign currency per fiscal year (PCG art. 420-5 and
-- 420-7, docs/provisions-et-subventions.md): the rate the receivables,
-- debts and cash in that currency are converted at, kept so the year-end
-- work reads it again instead of receiving it with each preparation.
-- globalPosition: the user states that the unrealised losses and gains of
-- the currency form an overall exchange position, which limits the
-- provision to the excess of the losses over the gains (PCG art. 420-6, 3°).

-- CreateTable
CREATE TABLE "closing_exchange_rates" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "rate" DECIMAL(19,10) NOT NULL,
    "globalPosition" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "closing_exchange_rates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "closing_exchange_rates_companyId_idx" ON "closing_exchange_rates"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "closing_exchange_rates_fiscalYearId_currency_key" ON "closing_exchange_rates"("fiscalYearId", "currency");

-- AddForeignKey
ALTER TABLE "closing_exchange_rates" ADD CONSTRAINT "closing_exchange_rates_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "closing_exchange_rates" ADD CONSTRAINT "closing_exchange_rates_fiscalYearId_companyId_fkey" FOREIGN KEY ("fiscalYearId", "companyId") REFERENCES "fiscal_years"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- A rate is a positive number of euros for one unit of a foreign currency (ISO 4217, never the euro)
ALTER TABLE "closing_exchange_rates" ADD CONSTRAINT "closing_exchange_rates_values_check"
  CHECK ("rate" > 0 AND "currency" ~ '^[A-Z]{3}$' AND "currency" <> 'EUR');

-- The rates of a closed fiscal year are as closed: no insert, update or delete
CREATE TRIGGER "closing_exchange_rates_closed_year_lock"
BEFORE INSERT OR UPDATE OR DELETE ON "closing_exchange_rates"
FOR EACH ROW EXECUTE FUNCTION kledg_lock_closed_year_adjustments();

-- Row level security: company table
ALTER TABLE "closing_exchange_rates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "closing_exchange_rates" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "closing_exchange_rates" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "closing_exchange_rates" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "closing_exchange_rates" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
