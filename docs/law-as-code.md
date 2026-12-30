# Law as code (@kledg/law)

Rules of law are written in [Catala](https://catala-lang.org), next to the
text of the law, in their own repository: **kledghq/law** (checked out as
`../kledg-law`). Its tree is laid out like the codes (`codes/`, one file per article at its place; `COVERAGE.md` shows what is held). Each article Kledg computes is a Catala module in its own file, `article_287.catala_fr` in place of `article_287.md` (`> Module Cgi_287`): its versions, a scope picking the one in force, the code under each version and its tests; articles that refer to others import them (`> Usage de Cgi_1657`). Its README holds the conventions, the workflow for adding a
rule and what to do when the law changes. Kledg gets the compiled TypeScript
from npm:

| Package | What |
|---|---|
| [`@kledg/law`](https://www.npmjs.com/package/@kledg/law) | The typed API and the generated rules, published by the law repository on a tag `vX.Y.Z` |
| [`@kledg/catala-runtime`](https://www.npmjs.com/package/@kledg/catala-runtime) | The runtime the generated code imports (kledghq/catala, a dependency of `@kledg/law`) |

Both versions are pinned exactly in `package.json`. `lib/__tests__/law-package.test.ts`
runs the package in Kledg's build and cross-checks it with Kledg's own code.
The law repository's own CI runs the Catala tests and fails when the
generated code is not up to date.

To take a change of the law repository: release it there (bump the version,
push the tag), then `pnpm add -E @kledg/law@X.Y.Z` here, with what uses it.

## Rules Kledg uses

| Function | Rule | Used by |
|---|---|---|
| `maxPaymentDueDate` | Code de commerce L441-10, I (2019 and 2027 versions) | `lib/invoices/status.ts`: warning on a sale due beyond the general rule |
| `franchiseEligibility` | Franchise en base de TVA (CGI 293 B, then CIBS L233-3/9/10) | not yet |
| `ca3Periodicity` | CA3 periodicity (CGI 287, 2025-2026 and 2027 versions) | `lib/deadlines/engine.ts` (`vatFilingAt`): the 2027 thresholds, monthly or quarterly CA3 and the threshold notes. 2026 periods keep the company's setting (annual VAT under 4 000 €, which Kledg does not compute) |
| `corporateTax` | IS rates (CGI 219, 1657) | not yet; cross-checked with `lib/corporate-tax` |
| Payroll: `socialSecurityCeiling`, `periodCeiling`, `cappedBase`, contributions of `paie-cotisations`, `complementaryPension`, `executiveDeathCover`, `unemploymentInsurance`, `trainingContribution`, `apprenticeshipTax`, the general reduction, `defaultWithholding` | Every line of a payslip ([paie.md](paie.md)) | `lib/payroll/compute-payslip.ts`: the payroll draft holds no rate, ceiling or threshold of its own |

Every function takes `asOf` and returns `{ applicable: true, version, sources,
... }`, or `{ applicable: false, asOf }` before the first version the law
repository holds. Kledg never guesses a rule for a day it holds no text for:
`maxDueDate` returns null then, and `dueDateWarning` gives no warning.

## End to end, on L441-10

1. In kledg-law, with [kledghq/law-tools](https://github.com/kledghq/law-tools) checked out next to it: `scripts/tools.sh law.py implement CCOM L441-10 --from
   2019-04-26` turns `article_l441_10.md` into `article_l441_10.catala_fr`, a module that compiles, with
   both versions, their LEGIARTI ids and dates, at the article's place:
   `codes/code_de_commerce/partie_legislative/livre_4/titre_4/chapitre_1/section_3/sous_section_2/article_l441_10.catala_fr`.
2. Declare the scope, write the code under each version and the `#[test]`
   scopes in the same file; `scripts/run.sh` runs them.
3. `scripts/tools.sh law.py sync`, then `scripts/tools.sh law.py check`: structure, places,
   quotes and dates against LEGI.
4. `scripts/generate.sh`: `src/generated/Ccom_l441_10.ts`.
5. `src/api/commerce.ts`: `maxPaymentDueDate`, with its tests; `pnpm
   typecheck && pnpm test`; commit.
6. Release `@kledg/law`; here, `pnpm add -E @kledg/law@X.Y.Z`, then use it (`lib/invoices/status.ts`), and
   `pnpm typecheck && pnpm lint && pnpm test:run`. Kledg's existing invoice
   tests passed unchanged: the Catala rule gives the dates the hand-written
   code gave.
