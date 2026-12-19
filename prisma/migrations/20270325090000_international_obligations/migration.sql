-- The tax domicile of an employee outside France: the withholding of CGI art. 182 A instead of the prélèvement à la source
ALTER TABLE "employees" ADD COLUMN "taxCountry" TEXT;
ALTER TABLE "employees" ADD CONSTRAINT "employees_tax_country_check" CHECK ("taxCountry" IS NULL OR "taxCountry" ~ '^[A-Z]{2}$');

-- Links abroad and overseas investments of an exercice (CGI art. 223 quinquies B, 209 B, 242 sexies; LPF L13 AA)
ALTER TABLE "corporate_tax_returns" ADD COLUMN "international" JSONB NOT NULL DEFAULT '{}';

-- Exercises of stock options and BSPCE, final acquisitions of free shares (CGI art. 182 A ter; ann. III art. 38 septdecies, 41 V bis)
CREATE TABLE "equity_gains" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT,
    "beneficiaryName" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "grantedOn" DATE,
    "acquiredOn" DATE NOT NULL,
    "soldOn" DATE,
    "gain" DECIMAL(15,2),
    "nonResident" BOOLEAN NOT NULL DEFAULT false,
    "threeYearsInCompany" BOOLEAN NOT NULL DEFAULT true,
    "inDsn" BOOLEAN NOT NULL DEFAULT true,
    "accountKeptElsewhere" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equity_gains_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "equity_gains_plan_check" CHECK ("plan" IN ('stock_options', 'free_shares', 'bspce')),
    CONSTRAINT "equity_gains_gain_check" CHECK ("gain" IS NULL OR "gain" >= 0),
    CONSTRAINT "equity_gains_sale_check" CHECK ("soldOn" IS NULL OR "soldOn" >= "acquiredOn")
);

CREATE INDEX "equity_gains_companyId_idx" ON "equity_gains"("companyId");
CREATE INDEX "equity_gains_employeeId_idx" ON "equity_gains"("employeeId");

ALTER TABLE "equity_gains" ADD CONSTRAINT "equity_gains_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "equity_gains" ADD CONSTRAINT "equity_gains_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
