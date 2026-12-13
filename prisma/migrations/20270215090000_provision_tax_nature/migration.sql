-- What a provision covers for its tax deductibility (CGI art. 39, 1, 5° and
-- 2, `provisionDeductibility` of @kledg/law, lib/provisions/tax.ts). Until
-- now the deductibility was a flag set by account (1514 and 1521 not
-- deductible); the flag stays as "conditions of art. 39, 1, 5° met" and the
-- nature carries the rest. Existing provisions: fines (1514) take the
-- nature of art. 39, 2, the 1521 marked not deductible the nature of
-- retirement allowances; their flag is unchanged, so nothing they gave
-- before changes.

CREATE TYPE "ProvisionTaxNature" AS ENUM (
  'PROBABLE_LOSS_OR_CHARGE',
  'RETIREMENT',
  'LOSS_ON_CONTRACT_IN_PROGRESS',
  'UNSOLD_STOCK_MARKETING',
  'ARTWORK',
  'LENT_PLEDGED_OR_REPO_SECURITIES',
  'REAL_ESTATE_COMPANY_SHARES',
  'ECONOMIC_REDUNDANCY',
  'EXCHANGE_RISK_ON_OPTED_LOANS',
  'INVESTMENT_PROPERTY_IMPAIRMENT',
  'FINES_AND_PENALTIES'
);

ALTER TABLE "provisions" ADD COLUMN "taxNature" "ProvisionTaxNature" NOT NULL DEFAULT 'PROBABLE_LOSS_OR_CHARGE';

UPDATE "provisions" SET "taxNature" = 'FINES_AND_PENALTIES' WHERE "accountCode" LIKE '1514%';
UPDATE "provisions" SET "taxNature" = 'RETIREMENT' WHERE "accountCode" LIKE '1521%' AND "taxDeductible" = false;
