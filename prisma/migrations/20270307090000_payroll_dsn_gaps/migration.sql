-- Versement mobilité, PAS rate identifier and death cover in the DSN (docs/paie.md).
ALTER TABLE "payroll_settings" ADD COLUMN "establishmentInseeCode" TEXT,
ADD COLUMN "deathCoverContractRef" TEXT,
ADD COLUMN "deathCoverInsurerCode" TEXT,
ADD COLUMN "deathCoverDelegateCode" TEXT;

ALTER TABLE "employment_contracts" ADD COLUMN "withholdingRateId" TEXT;
