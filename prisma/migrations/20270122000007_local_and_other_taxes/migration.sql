-- Local and other taxes (company vehicles, CFE, CVAE, premises, IFER, TGAP).
--
-- The unreleased migrations of this area, squashed before the release
-- (no database outside development ran them), in their original order. They
-- replace:
--   20270202090000_company_vehicles
--   20270208090000_local_taxes_cvae_boxes_and_cfe_minimum
--   20270209090000_company_vehicles_rls
--   20270228090000_local_taxes_cfe_base
--   20270305090000_vat_instalments_reimbursed_vehicles
--   20270315090000_sasu_tax_states
--   20270317100000_premises_area_by_use
--   20270319090000_premises_real_estate
--   20270322090000_company_other_tax_facts
--   20270331090000_ifer_tgap_facts

-- ===== Company vehicles =====
-- company_vehicles: the passenger vehicles a company uses for its business,
-- the register behind the annual taxes on CO2 and pollutant emissions (CIBS
-- art. L421-94 and following; the etat recapitulatif of art. L421-164) and
-- the cap on the depreciation of passenger cars (CGI art. 39, 4).
--
-- Additive: one new table.

-- CreateTable
CREATE TABLE "company_vehicles" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "registration" TEXT NOT NULL,
    "label" TEXT,
    "firstRegistrationDate" DATE NOT NULL,
    "co2Scale" TEXT NOT NULL,
    "co2GramsPerKm" INTEGER,
    "fiscalHorsepower" INTEGER,
    "e85" BOOLEAN NOT NULL DEFAULT false,
    "pollutantCategory" TEXT NOT NULL,
    "exemption" TEXT,
    "usedFrom" DATE NOT NULL,
    "usedTo" DATE,
    "purchasePrice" DECIMAL(15,2),
    "holding" TEXT NOT NULL,
    "fixedAssetId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "company_vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "company_vehicles_companyId_idx" ON "company_vehicles"("companyId");

-- CreateIndex
CREATE INDEX "company_vehicles_fixedAssetId_idx" ON "company_vehicles"("fixedAssetId");

-- AddForeignKey
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_fixedAssetId_fkey" FOREIGN KEY ("fixedAssetId") REFERENCES "fixed_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_co2_scale_check" CHECK ("co2Scale" IN ('wltp', 'nedc', 'power'));
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_pollutant_category_check" CHECK ("pollutantCategory" IN ('E', '1', 'most-polluting'));
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_holding_check" CHECK ("holding" IN ('owned', 'leased', 'reimbursed'));
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_exemption_check" CHECK (
  "exemption" IS NULL
  OR "exemption" IN ('wheelchair', 'vat-exempt-activity', 'rental', 'short-rental', 'public-transport', 'agricultural', 'driving-school-or-competition')
);
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_scale_value_check" CHECK (
  ("co2Scale" = 'power' AND "fiscalHorsepower" IS NOT NULL AND "fiscalHorsepower" >= 0)
  OR ("co2Scale" <> 'power' AND "co2GramsPerKm" IS NOT NULL AND "co2GramsPerKm" >= 0)
);
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_period_check" CHECK ("usedTo" IS NULL OR "usedTo" >= "usedFrom");
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_purchase_price_check" CHECK ("purchasePrice" IS NULL OR "purchasePrice" >= 0);

-- ===== CVAE boxes and CFE minimum =====
-- Local taxes: what the company ticks or enters on the CVAE forms of a year
-- (1329-AC and 1329-DEF: boxes D0, G, H, M0 / J0), and the cotisation
-- minimum of CFE of its commune, the floor of the plafonnement of the CET
-- (CGI art. 1647 B sexies, IV). Additive.
ALTER TABLE "local_taxes" ADD COLUMN "cfeMinimum" DECIMAL(15,2);
ALTER TABLE "local_taxes" ADD COLUMN "cvaeAdditionalTaxExempt" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "local_taxes" ADD COLUMN "cvaeNoValueAddedCap" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "local_taxes" ADD COLUMN "cvaeExemptions" DECIMAL(15,2);
ALTER TABLE "local_taxes" ADD COLUMN "cvaeReduction" DECIMAL(15,2);
ALTER TABLE "local_taxes" ADD COLUMN "cvaeAcompteExemptions" DECIMAL(15,2);
ALTER TABLE "local_taxes" ADD COLUMN "cvaeAcompteReduction" DECIMAL(15,2);

-- Amounts never negative, whatever the code path.
ALTER TABLE "local_taxes" ADD CONSTRAINT "local_taxes_cvae_boxes_check"
  CHECK (
    ("cfeMinimum" IS NULL OR "cfeMinimum" >= 0)
    AND ("cvaeExemptions" IS NULL OR "cvaeExemptions" >= 0)
    AND ("cvaeReduction" IS NULL OR "cvaeReduction" >= 0)
    AND ("cvaeAcompteExemptions" IS NULL OR "cvaeAcompteExemptions" >= 0)
    AND ("cvaeAcompteReduction" IS NULL OR "cvaeAcompteReduction" >= 0)
  );

-- ===== Row level security of company_vehicles =====
-- Row level security of company_vehicles: a company table, scoped by its
-- companyId like the others (docs/rls.md).

ALTER TABLE "company_vehicles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "company_vehicles" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "company_vehicles" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "company_vehicles" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "company_vehicles" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== CFE base =====
-- CFE of a year: the net base printed on the avis d'imposition (CGI art.
-- 1467, 1647 D), so Kledg can check it against the band of the minimum base.
ALTER TABLE "local_taxes" ADD COLUMN "cfeBase" DECIMAL(15,2);

-- ===== Reimbursed vehicles =====
-- company_vehicles: a car of a director or an employee whose costs the
-- company bears by mileage allowances (holding 'reimbursed', CIBS art.
-- L. 421-95, 2°), with the claimant whose allowances give its kilometres
-- (art. L. 421-110) or the kilometres typed by year.

-- AlterTable
ALTER TABLE "company_vehicles" ADD COLUMN "claimantId" TEXT;
ALTER TABLE "company_vehicles" ADD COLUMN "reimbursedKm" JSONB NOT NULL DEFAULT '{}';

-- CreateIndex
CREATE INDEX "company_vehicles_claimantId_idx" ON "company_vehicles"("claimantId");

-- AddForeignKey
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_claimantId_fkey" FOREIGN KEY ("claimantId") REFERENCES "expense_claimants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Invariants of every code path: a reimbursed car is not owned by the company (no asset), only it has a claimant.
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_reimbursed_check" CHECK (("holding" = 'reimbursed' OR "claimantId" IS NULL) AND ("holding" <> 'reimbursed' OR "fixedAssetId" IS NULL));
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_reimbursed_km_check" CHECK (jsonb_typeof("reimbursedKm") = 'object');

-- ===== Statement of the passenger cars =====
-- Statement of the passenger cars (CGI art. 54 bis): affectation and rents of each vehicle
ALTER TABLE "company_vehicles"
  ADD COLUMN "allocation" TEXT,
  ADD COLUMN "rents" JSONB NOT NULL DEFAULT '{}';

-- ===== Premises: area by use =====
-- 1447-C-SD and 1447-M-SD, cadre C lines 8 to 15: the area of a premises by use, in m²
ALTER TABLE "premises" ADD COLUMN "areaByUse" JSONB;

-- ===== Premises: real-estate taxes =====
-- Real-estate taxes of the premises (lib/premises/schemas.ts
-- RealEstateSchema, lib/premises/rules.ts realEstateYear): for owned
-- premises the right of the company (taxe foncière, CGI art. 1400), the
-- market value on 1 January and the own use (taxe de 3 %, CGI art. 990 D
-- and 990 E), a dwelling and its occupation (CGI art. 1418, 232), a
-- furnished dwelling nobody has as main residence (CGI art. 1407), the
-- surfaces in Île-de-France (CGI art. 231 ter), the avis by roll received
-- (CGI art. 1730) and the works declared (CGI art. 1406). Validated by the
-- application (zod).
--
-- Additive: one nullable column, null for every row (nothing said: Kledg
-- derives the taxe foncière of owned premises from their dates only).

ALTER TABLE "premises" ADD COLUMN "realEstate" JSONB;

-- ===== Other tax facts =====
-- Facts of the other taxes the books do not hold (lib/other-taxes/schemas.ts OtherTaxFactsSchema): the crypto-asset
-- accounts held abroad of each exercice (form 3916-bis, CGI art. 1649 bis C) and, for a supplier established abroad
-- booked on 616, the kind of insurance contract and who pays the insurance premium tax (CGI art. 1000, 1001).
ALTER TABLE "companies" ADD COLUMN "otherTaxFacts" JSONB NOT NULL DEFAULT '{}';

-- ===== IFER and TGAP =====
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
