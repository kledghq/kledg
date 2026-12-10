# Tax rules in Catala (lib/tax-rules)

Some tax rules are written in [Catala](https://catala-lang.org), next to the
text of the law they implement, and compiled to TypeScript. A rule reads
article by article: the official text (checked in the LEGI database of the
DILA, with its LEGIARTI id), then the code that implements it.

| Path | What |
|---|---|
| `lib/tax-rules/catala/*.catala_fr` | Rules and the law text, with `#[test]` scopes |
| `lib/tax-rules/generated/` | Compiled rules and the French Catala standard library (generated) |
| `lib/tax-rules/runtime/` | `@kledg/catala-runtime`: exact integers (bigint), rationals, dates (copied) |
| `lib/tax-rules/index.ts` | The API Kledg uses: amounts in cents as numbers |
| `lib/tax-rules/manifest.json` | Compiler commit and SHA-256 of every source and output |

Rules (values in force from 2027-01-01):

- `franchiseEligibility`: franchise en base de TVA, CIBS art. L233-3, L233-9, L233-10;
- `ca3Periodicity`: monthly or quarterly CA3, CGI art. 287, 3 and 3 bis;
- `corporateTax`: IS at 15 % and 25 %, CGI art. 219, I, and art. 1657 (rounding).

## Changing a rule

1. Edit the `.catala_fr` file (law text first, then the code; add a `#[test]` scope).
2. Run `scripts/tax-rules/generate.sh`. It needs a checkout of
   [kledghq/catala](https://github.com/kledghq/catala) (branch
   `typescript-backend`) next to this repository, built in its dev image
   (`kledg/README.md` there). Set `CATALA_REPO` for another location.
3. Commit the sources, `generated/`, `runtime/` and `manifest.json` together.

The generator compiles with `--autotest`: the Catala interpreter runs each
test scope and its results become assertions in the generated code, which
`lib/tax-rules/__tests__/tax-rules.test.ts` executes. The same test checks the
manifest, so CI fails when a source changed without regenerating or when a
generated file was edited by hand. ESLint skips `generated/` and `runtime/`;
`pnpm typecheck` covers them.
