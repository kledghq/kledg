-- Refund of a VAT credit requested with the annual return of the régime
-- simplifié (3517-S-SD, cadre VII: line 50, the rest carried on line 51;
-- CGI ann. II art. 242-0 C, I, 2). The refund column was limited to the CA3
-- (line 26, form 3519): it now also holds line 50 of a CA12. Still never
-- negative and only without an amount due.
ALTER TABLE "vat_return_filings" DROP CONSTRAINT "vat_return_filings_refund_check";
ALTER TABLE "vat_return_filings" ADD CONSTRAINT "vat_return_filings_refund_check"
  CHECK ("refundAmount" >= 0 AND ("refundAmount" = 0 OR "amountDue" = 0));
