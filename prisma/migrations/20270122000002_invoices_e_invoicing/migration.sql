-- Invoices, e-invoicing and legal mentions.
--
-- The unreleased migrations of this area, squashed before the release
-- (no database outside development ran them), in their original order. They
-- replace:
--   20270125093300_invoice_reverse_charge
--   20270204090000_payment_sector
--   20270206090000_invoice_delivery_deposit_write_off
--   20270219090000_e_invoicing
--   20270222090000_company_rcs_city
--   20270302090000_statutes_late_penalties
--   20270309120000_legal_duties_partials
--   20270318090000_tiers_non_resident_withholding
--   20270322090000_reverse_charge_non_established
--   20270327090000_non_resident_withholding_facts

-- ===== Purchase invoices under reverse charge =====
-- Purchase invoices whose VAT the buyer owes (autoliquidation, GAPS 45).
--
-- A purchase invoice received without VAT because the company itself owes
-- it:
-- - an intra-Community acquisition of goods (CGI art. 283, 2 bis; EN 16931
--   VAT category K);
-- - a service of a supplier not established in France (CGI art. 283, 2;
--   category AE);
-- - a domestic operation the law makes the customer liable for:
--   construction subcontracting, waste, telecoms, gas and electricity,
--   emission allowances (CGI art. 283, 2 quinquies to 2 decies; category
--   AE).
-- Kledg now books that VAT when the invoice is posted (due on 4452, deducted
-- on 44566 or 44562, lib/invoices/posting-plan.ts) instead of leaving it to
-- a hand-written entry. Null: the supplier's VAT is on the invoice, or the
-- operation bears none. reverseChargeRateBp is the rate self-assessed, in
-- basis points.
--
-- Additive: two new nullable columns, null on every existing invoice. Only
-- a purchase carries them, and always both.

-- NON_ESTABLISHED_SUPPLIER: a purchase of goods located in France (or a service of CGI art. 259 A) from a taxable
-- person not established in France, whose VAT the buyer identified in France owes (CGI art. 283, 1, second
-- paragraph; CIBS art. L215-5 from 2027): booked on 44576 and read on CA3 line B4 (lib/invoices/reverse-charge.ts)
CREATE TYPE "InvoiceReverseCharge" AS ENUM ('INTRA_EU_ACQUISITION', 'FOREIGN_SERVICES', 'DOMESTIC', 'NON_ESTABLISHED_SUPPLIER');

ALTER TABLE "invoices" ADD COLUMN "reverseCharge" "InvoiceReverseCharge";
ALTER TABLE "invoices" ADD COLUMN "reverseChargeRateBp" INTEGER;

ALTER TABLE "invoices" ADD CONSTRAINT "invoices_reverse_charge_check" CHECK (
  ("reverseCharge" IS NULL AND "reverseChargeRateBp" IS NULL)
  OR ("reverseCharge" IS NOT NULL AND "direction" = 'PURCHASE'
      AND "reverseChargeRateBp" > 0 AND "reverseChargeRateBp" <= 10000)
);

-- ===== Payment sector =====
-- Sector whose shorter payment term applies (Code de commerce art. L441-11, II).
--
-- L441-11, II caps the payment term below the general rule of L441-10 for
-- some purchases: 30 days after the delivery for perishable food (1°), 20
-- days after the delivery for livestock and fresh meat (2°), 30 days after
-- the end of the month of delivery for spirits (3°), 60 days after the
-- invoice date for non-perishable farm and food products (4°), 30 days after
-- the invoice date for road haulage, vehicle hire and freight intermediaries
-- (5°). Kledg checked the general rule only. The sector is now recorded on
-- the company (it sells those goods or services: its sales invoices and the
-- terms of its customers) and on a supplier (the purchases from it), and the
-- due dates and the terms typed are checked against its cap
-- (lib/reports/third-parties/payment-terms.ts).
--
-- Additive: two nullable columns, null for every row (no sector: the general
-- rule, as before).

ALTER TABLE "companies" ADD COLUMN "paymentSector" TEXT;
ALTER TABLE "companies" ADD CONSTRAINT "companies_payment_sector_check" CHECK (
  "paymentSector" IS NULL
  OR "paymentSector" IN ('perishableFood', 'livestockAndFreshMeat', 'spirits', 'nonPerishableFarmProducts', 'transport')
);

ALTER TABLE "tiers" ADD COLUMN "paymentSector" TEXT;
ALTER TABLE "tiers" ADD CONSTRAINT "tiers_payment_sector_check" CHECK (
  "paymentSector" IS NULL
  OR ("kind" = 'SUPPLIER'
      AND "paymentSector" IN ('perishableFood', 'livestockAndFreshMeat', 'spirits', 'nonPerishableFarmProducts', 'transport'))
);

-- ===== Delivery date, deposit invoices, write-off =====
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

-- ===== E-invoicing =====
-- E-invoicing reform (lib/e-invoicing, docs/facturation-electronique.md):
-- the delivery address a sales invoice carries when it differs from the
-- customer's (CGI ann. II art. 242 nonies A, I, 7° bis), the settings of the
-- company for the reform (headcount, category, plateforme agréée), and the
-- life cycle statuses of its e-invoices (242 nonies E, 6°).
--
-- Row level security (docs/rls.md): one company table, the kledg_rls_*
-- policies on "companyId".

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN "deliveryAddress" JSONB;

-- AlterTable
ALTER TABLE "companies" ADD COLUMN "eInvoicingSettings" JSONB;

-- CreateTable
CREATE TABLE "e_invoice_status_events" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "occurredOn" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "reason" TEXT,
    "amount" DECIMAL(15,2),
    "platformRef" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "e_invoice_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "e_invoice_status_events_companyId_platformRef_key" ON "e_invoice_status_events"("companyId", "platformRef");

-- CreateIndex
CREATE INDEX "e_invoice_status_events_invoiceId_companyId_idx" ON "e_invoice_status_events"("invoiceId", "companyId");

-- CreateIndex
CREATE INDEX "e_invoice_status_events_companyId_occurredOn_idx" ON "e_invoice_status_events"("companyId", "occurredOn");

-- AddForeignKey
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_invoiceId_companyId_fkey" FOREIGN KEY ("invoiceId", "companyId") REFERENCES "invoices"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants of every code path.
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_delivery_address_check"
  CHECK ("deliveryAddress" IS NULL OR (jsonb_typeof("deliveryAddress") = 'object' AND "direction" = 'SALE'));
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_status_check"
  CHECK ("status" IN ('deposee', 'emise', 'recue', 'mise_a_disposition', 'prise_en_charge', 'approuvee', 'approuvee_partiellement', 'en_litige', 'suspendue', 'completee', 'refusee', 'paiement_transmis', 'encaissee', 'rejetee'));
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_source_check" CHECK ("source" IN ('platform', 'user', 'kledg'));
ALTER TABLE "e_invoice_status_events" ADD CONSTRAINT "e_invoice_status_events_amount_check" CHECK ("amount" IS NULL OR "amount" > 0);

-- Row level security: company tables
ALTER TABLE "e_invoice_status_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "e_invoice_status_events" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "e_invoice_status_events" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "e_invoice_status_events" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "e_invoice_status_events" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== RCS city =====
-- City of the greffe of the company's RCS registration (C. com. art. R123-237, 2°), for the mandatory mentions of
-- its invoices, letters and website (lib/legal-mentions). Additive, nullable: existing companies have none yet.
ALTER TABLE "companies" ADD COLUMN "rcsCity" TEXT;

-- ===== Late payment penalty rate =====
-- companies.latePenaltyRateBp: the late payment penalty rate of the
-- company's conditions of sale (C. com. L441-10, II); null: the legal rate.

-- AlterTable
ALTER TABLE "companies" ADD COLUMN "latePenaltyRateBp" INTEGER;
ALTER TABLE "companies" ADD CONSTRAINT "companies_late_penalty_rate_check" CHECK ("latePenaltyRateBp" IS NULL OR ("latePenaltyRateBp" >= 0 AND "latePenaltyRateBp" <= 10000));

-- ===== Liquidation state and invoice mentions =====
-- Legal duties of a simple SASU left partial (docs/conformite.md):
-- the liquidation state printed on the company's papers (C. com. R123-237, 4°),
-- the purchase-order number, delivery-note reference and billing address of an
-- invoice (C. com. L441-9, I; CGI 289, VII, 1°), its integrity seal (LPF L102 B bis).
ALTER TABLE "companies" ADD COLUMN "liquidationStartedOn" TIMESTAMP(3);

ALTER TABLE "invoices"
  ADD COLUMN "purchaseOrderReference" TEXT,
  ADD COLUMN "deliveryNoteReference" TEXT,
  ADD COLUMN "billingAddress" JSONB,
  ADD COLUMN "contentSha256" TEXT,
  ADD COLUMN "sealedAt" TIMESTAMP(3);

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_content_sha256_hex" CHECK ("contentSha256" IS NULL OR "contentSha256" ~ '^[0-9a-f]{64}$');

-- ===== Non-resident withholding of a supplier =====
-- Withholding at source on payments to a supplier with no establishment in
-- France (CGI art. 182 B and 182 A bis, paid on the 2494-SD, CGI art. 1671 A).
--
-- Kledg now warns on a purchase from a supplier established abroad that a
-- withholding may be due (lib/invoices/non-resident-withholding.ts). A tax
-- treaty often sets it aside, and @kledg/law leaves the treaty to the
-- caller: the supplier's record says what applies. 'withhold' (182 B, kind
-- read on each line), 'artist' (182 A bis) and 'sports' (182 B, d) make
-- the posting of its invoices book the withholding on 4425; 'treaty' says a
-- treaty sets it aside (no warning).
--
-- Additive: one nullable column, null for every row (nothing said: Kledg
-- warns and books nothing, as before).

ALTER TABLE "tiers" ADD COLUMN "nonResidentWithholding" TEXT;
ALTER TABLE "tiers" ADD CONSTRAINT "tiers_non_resident_withholding_check" CHECK (
  "nonResidentWithholding" IS NULL
  OR ("kind" = 'SUPPLIER'
      AND "nonResidentWithholding" IN ('withhold', 'artist', 'sports', 'treaty'))
);

-- ===== Non-resident withholding facts =====
-- Withholding at source on payments to a supplier with no establishment in
-- France (CGI art. 182 B and 182 A bis, paid on the 2494-SD, CGI art.
-- 1671 A): two facts Kledg had nowhere to keep.
--
-- tiers."nonCooperativeState": the supplier is in a non-cooperative State
-- or territory (CGI art. 238-0 A): the withholding is at 75 %
-- (nonResidentFeeWithholding, nonResidentArtistWithholding of @kledg/law).
-- Kledg holds no list of these States; the user says so on the record.
--
-- invoices."nonResidentWithholding": what the user says of one purchase:
-- 'withhold' (posting books the withholding on 4425, whatever the
-- supplier's record says) or 'none' (out of scope: a service used outside
-- France, goods; or a treaty sets it aside for this payment). Null: the
-- supplier's record decides, as before.
--
-- Additive: a column false and a nullable column, null for every row
-- (behaviour unchanged). Both tables already have row level security.

ALTER TABLE "tiers" ADD COLUMN "nonCooperativeState" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tiers" ADD CONSTRAINT "tiers_non_cooperative_state_check" CHECK (
  "nonCooperativeState" = false OR "kind" = 'SUPPLIER'
);

ALTER TABLE "invoices" ADD COLUMN "nonResidentWithholding" TEXT;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_non_resident_withholding_check" CHECK (
  "nonResidentWithholding" IS NULL
  OR ("direction" = 'PURCHASE' AND "nonResidentWithholding" IN ('withhold', 'none'))
);
