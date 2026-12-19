-- Payroll: the facts of an indemnity of rupture @kledg/law needs for its part not taxable (CGI art. 80 duodecies)
-- and its CSG base (CSS art. L136-1-1, III, 5°): the conventional indemnity when above the legal one, and on a
-- rupture conventionnelle whether the employee may claim a pension. "terminationNonTaxable" stays (no longer read).
ALTER TABLE "pay_elements" ADD COLUMN "terminationConventional" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "terminationPensionEntitled" BOOLEAN NOT NULL DEFAULT false;
