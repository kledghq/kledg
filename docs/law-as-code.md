# Law as code (lib/law)

Rules of law are written in [Catala](https://catala-lang.org), next to the
text of the law, in their own repository: **kledghq/law** (checked out as
`../kledg-law`). Its tree is laid out like the codes (`codes/`, one file per article at its place; `COVERAGE.md` shows what is held). Each article Kledg computes is a Catala module in its own file, `article_287.catala_fr` in place of `article_287.md` (`> Module Cgi_287`): its versions, a scope picking the one in force, the code under each version and its tests; articles that refer to others import them (`> Usage de Cgi_1657`). Its README holds the conventions, the workflow for adding a
rule and what to do when the law changes. Kledg gets the compiled TypeScript:

| Path | What |
|---|---|
| `lib/law/` | Copy of the law repository's `src/`: API, generated rules, runtime |
| `lib/law/vendor.json` | The law repository commit, the Catala compiler, the hash of every copied file |
| `lib/law/__tests__/law.test.ts` | The rules in Kledg's build, cross-checks with Kledg's own code, the copy unedited |
| `scripts/law/sync.sh` | Copies the law repository into `lib/law` and writes `vendor.json` |

Never edit `lib/law` by hand: change the law repository, commit there, then
run `scripts/law/sync.sh` here and commit `lib/law` with what uses it.

## Rules Kledg uses

| Function | Rule | Used by |
|---|---|---|
| `maxPaymentDueDate` | Code de commerce L441-10, I (2019 and 2027 versions) | `lib/invoices/status.ts`: warning on a sale due beyond the general rule |
| `franchiseEligibility` | Franchise en base de TVA (CGI 293 B, then CIBS L233-3/9/10) | not yet |
| `ca3Periodicity` | CA3 periodicity (CGI 287, 2025-2026 and 2027 versions) | not yet |
| `corporateTax` | IS rates (CGI 219, 1657) | not yet; cross-checked with `lib/corporate-tax` |

Every function takes `asOf` and returns `{ applicable: true, version, sources,
... }`, or `{ applicable: false, asOf }` before the first version the law
repository holds. Kledg never guesses a rule for a day it holds no text for:
`maxDueDate` returns null then, and `dueDateWarning` gives no warning.

## End to end, on L441-10

1. In kledg-law: `python3 -I scripts/law.py implement CCOM L441-10 --from
   2019-04-26` turns `article_l441_10.md` into `article_l441_10.catala_fr`, a module that compiles, with
   both versions, their LEGIARTI ids and dates, at the article's place:
   `codes/code_de_commerce/partie_legislative/livre_4/titre_4/chapitre_1/section_3/sous_section_2/article_l441_10.catala_fr`.
2. Declare the scope, write the code under each version and the `#[test]`
   scopes in the same file; `scripts/run.sh` runs them.
3. `python3 -I scripts/law.py sync`, then `law.py check`: structure, places,
   quotes and dates against LEGI.
4. `scripts/generate.sh`: `src/generated/Ccom_l441_10.ts`.
5. `src/api/commerce.ts`: `maxPaymentDueDate`, with its tests; `pnpm
   typecheck && pnpm test`; commit.
6. Here: `scripts/law/sync.sh`, then use it (`lib/invoices/status.ts`), and
   `pnpm typecheck && pnpm lint && pnpm test:run`. Kledg's existing invoice
   tests passed unchanged: the Catala rule gives the dates the hand-written
   code gave.
