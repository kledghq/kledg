-- 3514-SD, line 04 (notice, point D): the VAT the company estimates for the year, to suspend its instalments
ALTER TABLE "vat_instalment_bases" ADD COLUMN "estimatedYearVat" DECIMAL(15,2);
