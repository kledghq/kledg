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
