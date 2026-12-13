-- Typed inputs of the liasse fiscale of a fiscal year (forms 2054, 2054 bis, 2055 cadre B, 2059-A, 2059-B, 2059-D),
-- stored next to the answers of the annexe (GAPS 104, 105).
ALTER TABLE "annexe_notes" ADD COLUMN "liasseAnswers" JSONB;

-- Main activity and turnover by category behind the choice of a profit tax regime (CGI art. 50-0, 302 septies A bis; GAPS 80).
ALTER TABLE "tax_regime_history" ADD COLUMN "mainActivity" TEXT;
ALTER TABLE "tax_regime_history" ADD COLUMN "microTurnover" JSONB;
