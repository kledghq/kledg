-- Delivery date, deposit invoices, self-assessed VAT booked on the day it
-- is due, and write-off of an unpaid sale (GAPS 34, 35, 36, 37).
--
-- invoices.deliveryDate: the day the goods were delivered or the service
--   performed (EN 16931 BT-72), a mention of the invoice when it differs
--   from its date (CGI ann. II art. 242 nonies A, I, 10°). The VAT of an
--   intra-Community acquisition is due on the 15th of the month after it,
--   or on the invoice when earlier (CGI art. 269, 2, d; CIBS art. L214-3
--   from 2027-01-01), the VAT of a service of a supplier not established in
--   France when the service is performed (CGI art. 269, 2, b bis; CIBS art.
--   L214-7).
-- invoices.vatDueEntryId: the entry that books that VAT on the day it was
--   due, when that day is in an earlier month than the invoice.
-- invoices.writeOffEntryId: the entry that writes off what is left unpaid
--   of a sales invoice and takes its VAT back (CGI art. 272, 1; CIBS art.
--   L214-14 from 2027-01-01).
-- invoices_type_code_check: 386, the deposit invoice (facture d'acompte,
--   UNTDID 1001), next to 380 and 381. Its VAT is due when the deposit is
--   received, for goods since 2023-01-01 (CGI art. 269, 2, a).
-- simple_mode_entries.serviceDate and vatDueEntryId: the same for a
--   foreign service confirmed in simple mode.
--
-- Additive: nullable columns, null on every existing row, and a check
-- constraint replaced by a wider one (every existing row still passes).

ALTER TABLE "invoices" ADD COLUMN "deliveryDate" TIMESTAMP(3);
ALTER TABLE "invoices" ADD COLUMN "vatDueEntryId" TEXT;
ALTER TABLE "invoices" ADD COLUMN "writeOffEntryId" TEXT;

CREATE UNIQUE INDEX "invoices_vatDueEntryId_key" ON "invoices"("vatDueEntryId");
CREATE UNIQUE INDEX "invoices_writeOffEntryId_key" ON "invoices"("writeOffEntryId");

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_vatDueEntryId_fkey" FOREIGN KEY ("vatDueEntryId") REFERENCES "accounting_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_writeOffEntryId_fkey" FOREIGN KEY ("writeOffEntryId") REFERENCES "accounting_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "invoices" DROP CONSTRAINT "invoices_type_code_check";
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_type_code_check" CHECK ("typeCode" IN ('380', '381', '386'));

ALTER TABLE "simple_mode_entries" ADD COLUMN "serviceDate" TIMESTAMP(3);
ALTER TABLE "simple_mode_entries" ADD COLUMN "vatDueEntryId" TEXT;

CREATE UNIQUE INDEX "simple_mode_entries_vatDueEntryId_key" ON "simple_mode_entries"("vatDueEntryId");

ALTER TABLE "simple_mode_entries" ADD CONSTRAINT "simple_mode_entries_vatDueEntryId_fkey" FOREIGN KEY ("vatDueEntryId") REFERENCES "accounting_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
