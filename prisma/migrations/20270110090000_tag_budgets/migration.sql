-- Budgets of analytic tags (#197 phase 4, docs/budget.md, docs/analytique.md):
-- a budget is the company's (axisId and tagId null) or a tag's, compared with
-- the share of the books the tag received. One budget per fiscal year for the
-- company and one per tag: the unique index is NULLS NOT DISTINCT (PostgreSQL
-- 15+), so two company budgets of one year are refused as before.
--
-- The tag is tied to its axis and the budget's company by the composite
-- foreign key; a tag with a budget is not deleted (NO ACTION, 409 in
-- lib/analytics/manage-analytics.service.ts). Row level security is
-- unchanged: budgets already carries the kledg_rls_* policies.

-- DropIndex
DROP INDEX "budgets_fiscalYearId_companyId_key";

-- AlterTable
ALTER TABLE "budgets" ADD COLUMN     "axisId" TEXT,
ADD COLUMN     "tagId" TEXT;

-- The axis and the tag are set together
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_axis_with_tag" CHECK (("axisId" IS NULL) = ("tagId" IS NULL));

-- CreateIndex
CREATE INDEX "budgets_tagId_axisId_companyId_idx" ON "budgets"("tagId", "axisId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "budgets_fiscalYearId_companyId_tagId_key" ON "budgets"("fiscalYearId", "companyId", "tagId") NULLS NOT DISTINCT;

-- AddForeignKey
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_tagId_axisId_companyId_fkey" FOREIGN KEY ("tagId", "axisId", "companyId") REFERENCES "analytic_tags"("id", "axisId", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;
