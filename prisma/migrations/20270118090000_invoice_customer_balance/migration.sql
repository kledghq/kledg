-- The Stripe customer balance an imported document moved, in cents: on an
-- invoice, the customer credit it used (starting_balance -> ending_balance);
-- on a credit note, what it credited to that balance. The Stripe import sets
-- it so an invoice paid from the balance is lettered with the credit notes
-- that funded it (docs/factures-et-tiers.md). Row level security is
-- unchanged: invoices already carries the kledg_rls_* policies.
ALTER TABLE "invoices" ADD COLUMN "customerBalanceCents" INTEGER NOT NULL DEFAULT 0;
