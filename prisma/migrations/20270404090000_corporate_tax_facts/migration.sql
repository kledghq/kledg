-- Impôt sur les sociétés: what the user says of the exercice that the books cannot tell (lib/corporate-tax/facts.ts):
-- the EU size for the innovation credit, an activity added or given up, expenses paid abroad under CGI art. 238 A,
-- the estimate of the contribution exceptionnelle
ALTER TABLE "corporate_tax_returns" ADD COLUMN "facts" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "corporate_tax_returns" ADD CONSTRAINT "corporate_tax_returns_facts_check" CHECK (jsonb_typeof("facts") = 'object');
