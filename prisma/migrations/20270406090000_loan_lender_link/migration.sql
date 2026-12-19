-- Interest on sums lent by a related or associée enterprise (CGI art. 212,
-- I; lib/corporate-tax/partner-interest.ts): who the lender of a loan of
-- the register is to the company, and the market rate the company
-- justifies, so the worksheet passes those loans to interestDeductionLimits
-- of @kledg/law. Additive: two nullable columns, null meaning not answered.

-- AlterTable
ALTER TABLE "loans" ADD COLUMN "lenderLink" TEXT;
ALTER TABLE "loans" ADD COLUMN "marketRateBp" INTEGER;

ALTER TABLE "loans" ADD CONSTRAINT "loans_lender_link_check" CHECK ("lenderLink" IS NULL OR "lenderLink" IN ('related', 'associate', 'other'));
ALTER TABLE "loans" ADD CONSTRAINT "loans_market_rate_check" CHECK ("marketRateBp" IS NULL OR ("marketRateBp" >= 0 AND "marketRateBp" <= 10000));
