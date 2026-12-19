-- IFER and TGAP: two facts the books do not hold.
--
-- local_taxes."iferInstallations": the installations subject to the
-- imposition forfaitaire sur les entreprises de réseaux the company held on
-- 1 January of the year (CGI art. 1519 D to 1519 H: kind, power,
-- commissioning day), computed with `ifer` of @kledg/law.
--
-- companies."tgapFacts": by calendar year, the components of the TGAP the
-- company carries on and the quantities by operation (C. douanes art. 266
-- sexies, CGI art. 299), the operations of the taxes on waste (CIBS art.
-- L433-45, L433-74) and the indexed rates the user read, computed with
-- tgapLiability, tgap, wasteTax and tgapCalendar of @kledg/law.
--
-- Additive: two JSON columns with an empty default (behaviour unchanged).
-- Both tables already have row level security.

ALTER TABLE "local_taxes" ADD COLUMN "iferInstallations" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "companies" ADD COLUMN "tgapFacts" JSONB NOT NULL DEFAULT '{}';
