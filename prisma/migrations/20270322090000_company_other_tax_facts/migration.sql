-- Facts of the other taxes the books do not hold (lib/other-taxes/schemas.ts OtherTaxFactsSchema): the crypto-asset
-- accounts held abroad of each exercice (form 3916-bis, CGI art. 1649 bis C) and, for a supplier established abroad
-- booked on 616, the kind of insurance contract and who pays the insurance premium tax (CGI art. 1000, 1001).
ALTER TABLE "companies" ADD COLUMN "otherTaxFacts" JSONB NOT NULL DEFAULT '{}';
