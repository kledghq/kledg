-- Taxe sur les actifs non professionnels des sociétés patrimoniales (CGI art. 235 ter C): what the books cannot tell
-- (market value of the assets, share of a natural person, control in fact, base of the tax), typed on the IS page
ALTER TABLE "corporate_tax_returns" ADD COLUMN "nonProfessionalAssets" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "corporate_tax_returns" ADD CONSTRAINT "corporate_tax_returns_non_professional_assets_check" CHECK (jsonb_typeof("nonProfessionalAssets") = 'object');
