-- The headquarters address of a company is the address of its main
-- establishment (lib/companies/manage-establishments.service.ts). A company
-- created with its head office SIRET and address got the establishment and
-- its address, but not the link from the company (issue #205): the liasse,
-- the approval documents and the PDF statements then showed no address.
--
-- Data only, idempotent: companies that already have a headquarters address
-- are left alone.
UPDATE "companies" AS c
SET "headquartersAddressId" = (
  SELECT e."addressId"
  FROM "establishments" AS e
  WHERE e."companyId" = c."id"
    AND e."isMain"
    AND e."isActive"
    AND e."addressId" IS NOT NULL
  ORDER BY e."createdAt", e."id"
  LIMIT 1
)
WHERE c."headquartersAddressId" IS NULL
  AND EXISTS (
    SELECT 1
    FROM "establishments" AS e
    WHERE e."companyId" = c."id"
      AND e."isMain"
      AND e."isActive"
      AND e."addressId" IS NOT NULL
  );
