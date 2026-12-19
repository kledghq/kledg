-- How the activity of the company ended on vatActivityEndedOn, for the deadlines of CGI art. 201, 1 (return of the profit
-- within sixty days): sale of the fonds de commerce (from its publication), other sale (from the taking over) or closure
ALTER TABLE "companies" ADD COLUMN "cessationKind" TEXT;
ALTER TABLE "companies" ADD COLUMN "cessationPublishedOn" DATE;
ALTER TABLE "companies" ADD CONSTRAINT "companies_cessation_kind_check" CHECK ("cessationKind" IS NULL OR "cessationKind" IN ('business-sale', 'other-sale', 'closure'));
