-- company_vehicles: the passenger vehicles a company uses for its business,
-- the register behind the annual taxes on CO2 and pollutant emissions (CIBS
-- art. L421-94 and following; the etat recapitulatif of art. L421-164) and
-- the cap on the depreciation of passenger cars (CGI art. 39, 4).
--
-- corporate_tax_returns: the average sums left by the partners and the limit
-- rate of the year, from which Kledg computes the interest that is not
-- deductible (CGI art. 39, 1, 3°).
--
-- Additive: one new table, two nullable columns.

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
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_holding_check" CHECK ("holding" IN ('owned', 'leased'));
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

-- AlterTable
ALTER TABLE "corporate_tax_returns" ADD COLUMN "partnerLoansAverage" DECIMAL(15,2);
ALTER TABLE "corporate_tax_returns" ADD COLUMN "partnerRateBp" INTEGER;
ALTER TABLE "corporate_tax_returns" ADD CONSTRAINT "corporate_tax_returns_partner_interest_check" CHECK (
  ("partnerLoansAverage" IS NULL OR "partnerLoansAverage" >= 0)
  AND ("partnerRateBp" IS NULL OR ("partnerRateBp" >= 0 AND "partnerRateBp" <= 10000))
);
