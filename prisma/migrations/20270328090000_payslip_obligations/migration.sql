-- Obligations that act on the payslip or the employment contract (docs/paie.md): the waiver of the collective health
-- cover on the employee, the health cover of the company, the transport passes, the end-of-contract indemnity, the
-- intéressement and participation, the daily allowances of a work stoppage, the certificate of a work stoppage, and
-- the facts of the employer contribution on stock options and free shares, and the sums a payslip pays outside the gross.

ALTER TABLE "employees" ADD COLUMN "healthCoverWaiver" TEXT;
ALTER TABLE "employees" ADD COLUMN "healthCoverWaiverProof" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "employees" ADD COLUMN "healthCoverWaiverInAct" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "employees" ADD COLUMN "healthCoverWaiverUntil" DATE;

ALTER TABLE "pay_elements" ADD COLUMN "transportPassCost" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "terminationIndemnity" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "terminationNonTaxable" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "terminationKind" TEXT;
ALTER TABLE "pay_elements" ADD COLUMN "incentiveBonus" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "profitSharing" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "sickAllowances" DECIMAL(15,2) NOT NULL DEFAULT 0;

ALTER TABLE "payroll_settings" ADD COLUMN "healthCoverMonthly" DECIMAL(15,2);
ALTER TABLE "payroll_settings" ADD COLUMN "healthCoverEmployer" DECIMAL(15,2);
ALTER TABLE "payroll_settings" ADD COLUMN "healthCoverAct" TEXT;

ALTER TABLE "work_stoppages" ADD COLUMN "certifiedWithin48Hours" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "equity_gains" ADD COLUMN "optionsBase" TEXT;
ALTER TABLE "equity_gains" ADD COLUMN "contributionValue" DECIMAL(15,2);
ALTER TABLE "equity_gains" ADD COLUMN "noDividendSinceCreation" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "equity_gains" ADD COLUMN "companySize" TEXT;
ALTER TABLE "equity_gains" ADD COLUMN "deMinimisRespected" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "equity_gains" ADD COLUMN "gainTaxedAsSalary" BOOLEAN NOT NULL DEFAULT false;

-- The sums a payslip pays outside the gross: in its net pay and its employer cost.
ALTER TABLE "payslips" ADD COLUMN "exempt" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "payslips" DROP CONSTRAINT "payslips_amounts_check";
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_amounts_check"
  CHECK (
    "gross" >= 0 AND "withholding" >= 0 AND "benefitsInKind" >= 0 AND "advance" >= 0 AND "exempt" >= 0
    AND "employerCost" = "gross" + "employerContributions" + "exempt"
    AND "netPay" = "gross" - "employeeContributions" - "withholding" - "benefitsInKind" - "advance" + "exempt"
  );

ALTER TABLE "pay_elements" ADD CONSTRAINT "pay_elements_obligations_check"
  CHECK (
    "transportPassCost" >= 0 AND "terminationIndemnity" >= 0 AND "incentiveBonus" >= 0 AND "profitSharing" >= 0 AND "sickAllowances" >= 0
    AND "terminationNonTaxable" BETWEEN 0 AND "terminationIndemnity"
    AND ("terminationKind" IS NULL OR "terminationKind" IN ('agreed_termination', 'forced_retirement', 'dismissal'))
  );
