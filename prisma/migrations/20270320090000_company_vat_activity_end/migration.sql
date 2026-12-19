-- Day the taxable operations of the company ceased (CGI art. 287, 4: last VAT return)
ALTER TABLE "companies" ADD COLUMN "vatActivityEndedOn" DATE;
