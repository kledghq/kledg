-- Payroll (lib/payroll): how the pay of a month is paid and what the end of a
-- contract needs on its last payslip.
--
-- payroll_periods."paymentMethod": transfer (virement), cheque (chèque barré)
-- or cash (espèces) for the net pay of the month (C. trav. art. L3241-1;
-- cash only up to the monthly amount of D3241-1). Checked on the payroll page
-- (lib/payroll/salary-payment.ts).
--
-- pay_elements."leaveDaysOwed": days of paid leave earned and not taken at
-- the end of the contract, paid as the indemnité compensatrice (C. trav. art.
-- L3141-28, paidLeaveIndemnity of @kledg/law); null: none.
-- pay_elements."seriousMisconduct": a dismissal for faute grave, without the
-- legal dismissal indemnity (L1234-9, dismissalIndemnityEntitlement).
--
-- Additive, with defaults that keep the behaviour of every row (paid by
-- transfer, no leave owed, no faute grave). Both tables already have row
-- level security.

ALTER TABLE "payroll_periods" ADD COLUMN "paymentMethod" TEXT NOT NULL DEFAULT 'transfer';
ALTER TABLE "pay_elements" ADD COLUMN "leaveDaysOwed" DECIMAL(5,2);
ALTER TABLE "pay_elements" ADD COLUMN "seriousMisconduct" BOOLEAN NOT NULL DEFAULT false;
