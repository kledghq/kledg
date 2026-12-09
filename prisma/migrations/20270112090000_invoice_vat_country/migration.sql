-- Sales taxed in another EU member state through the one-stop shop (#190,
-- docs/factures-et-tiers.md): the member state of consumption of an invoice
-- whose lines carry that state's VAT (OSS, CGI art. 298 sexdecies G), null
-- for French VAT. Its VAT posts to 44579, outside the CA3, and the OSS
-- summary reads it. Row level security is unchanged: invoices already
-- carries the kledg_rls_* policies.
ALTER TABLE "invoices" ADD COLUMN "vatCountry" VARCHAR(2);
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_vat_country_check" CHECK ("vatCountry" IS NULL OR "vatCountry" ~ '^[A-Z]{2}$');
