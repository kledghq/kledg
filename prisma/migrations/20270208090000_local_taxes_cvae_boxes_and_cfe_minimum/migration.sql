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
