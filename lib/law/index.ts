/**
 * Law as code: rules written in Catala next to the text of the law
 * (codes/, laid out like the codes; one module per article) and compiled
 * to TypeScript (src/generated) by the
 * TypeScript backend of the Catala fork, https://github.com/kledghq/catala
 * (branch typescript-backend). Regenerate with scripts/generate.sh; never
 * edit generated/ or runtime/ by hand (the manifest test fails). The whole
 * workflow: README.md.
 *
 * This file is the typed API Kledg uses: amounts in cents as plain numbers
 * (Kledg's convention), dates as calendar days (yyyy-mm-dd). Every rule is
 * dated: `asOf` picks the version of the law in force, as the Catala rule
 * decides it (its TexteApplicable scope), and the result names that version.
 * Before the first version Kledg holds, the result is `{ applicable: false }`:
 * no guess.
 *
 * - franchiseEligibility: franchise en base de TVA (CGI 293 B from
 *   2025-03-01, CIBS L233-3, L233-9, L233-10 from 2027-01-01);
 * - ca3Periodicity: monthly or quarterly CA3 (CGI 287 in its 2025-2026 and
 *   2027 versions);
 * - corporateTax: IS at the rates of CGI art. 219, I (versions of 2023 and
 *   2026);
 * - maxPaymentDueDate: latest due date of the general rule of Code de
 *   commerce art. L441-10, I (versions of 2019 and 2027).
 */

export { CatalaError } from './runtime'
export * from './api/common'
export * from './api/tva'
export * from './api/impot-societes'
export * from './api/commerce'
