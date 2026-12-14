-- City of the greffe of the company's RCS registration (C. com. art. R123-237, 2°), for the mandatory mentions of
-- its invoices, letters and website (lib/legal-mentions). Additive, nullable: existing companies have none yet.
ALTER TABLE "companies" ADD COLUMN "rcsCity" TEXT;
