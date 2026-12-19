-- A purchase of goods located in France (or a service of CGI art. 259 A) from a taxable person not established in France,
-- whose VAT the buyer identified in France owes (CGI art. 283, 1, second paragraph; CIBS art. L215-5 from 2027): booked
-- on 44576 and read on CA3 line B4 (lib/invoices/reverse-charge.ts)
ALTER TYPE "InvoiceReverseCharge" ADD VALUE 'NON_ESTABLISHED_SUPPLIER';
