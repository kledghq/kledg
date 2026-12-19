-- Registration duties (lib/registration-duties, @kledg/law enregistrement):
-- the facts the books and the registers do not hold.
--
-- share_movements."registrationFacts": for a transfer of shares, the case of
-- CGI art. 726, II the transfer falls in (repo, buyback for a savings plan or
-- an increase, safeguard or receivership, same group, financial transactions
-- tax) and whether the company is a real-estate company of art. 726, I, 2°
-- (5 %). Read by shareTransferDuty.
--
-- fixed_assets."registrationFacts": for a fonds commercial or a droit au bail
-- bought (206, 207), whether the business is in a commune of more than 5 000
-- inhabitants (CGI art. 1584, else 1595 bis), the zone of art. 722 bis, the
-- buyer's five-year undertaking and the de minimis ceiling respected. Read by
-- businessPurchaseDuty.
--
-- Additive: nullable JSON objects, null for every row (behaviour unchanged:
-- a taxable transfer, a commune of more than 5 000 inhabitants, no zone).
-- Both tables already have row level security.

ALTER TABLE "share_movements" ADD COLUMN "registrationFacts" JSONB;
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_registration_facts_check" CHECK ("registrationFacts" IS NULL OR jsonb_typeof("registrationFacts") = 'object');

ALTER TABLE "fixed_assets" ADD COLUMN "registrationFacts" JSONB;
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_registration_facts_check" CHECK ("registrationFacts" IS NULL OR jsonb_typeof("registrationFacts") = 'object');
