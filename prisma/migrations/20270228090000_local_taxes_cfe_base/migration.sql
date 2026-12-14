-- CFE of a year: the net base printed on the avis d'imposition (CGI art.
-- 1467, 1647 D), so Kledg can check it against the band of the minimum base.
ALTER TABLE "local_taxes" ADD COLUMN "cfeBase" DECIMAL(15,2);
