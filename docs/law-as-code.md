# Law as code (lib/law)

Some rules of Kledg are written in [Catala](https://catala-lang.org), next to
the text of the law they implement, and compiled to TypeScript. A rule reads
article by article: the official text, checked in the LEGI database of the
DILA and cited by its LEGIARTI id, then the code that implements it. Any rule
fits, not only tax: payment terms, ceilings, rates, deadlines, thresholds.

| Path | What |
|---|---|
| `lib/law/catala/*.catala_fr` | Rules and the law text, with `#[test]` scopes |
| `lib/law/generated/` | Compiled rules and the French Catala standard library (generated) |
| `lib/law/runtime/` | `@kledg/catala-runtime`: exact integers (bigint), rationals, dates (copied) |
| `lib/law/index.ts` | The API Kledg uses: cents as numbers, days as `yyyy-mm-dd` |
| `lib/law/manifest.json` | Compiler commit and SHA-256 of every source and output |
| `lib/law/__tests__/law.test.ts` | Interpreter results, API tests, manifest check |
| `scripts/law/generate.sh` | Regenerates `generated/`, `runtime/` and the manifest |

## Rules

| Function | Rule | Versions held |
|---|---|---|
| `franchiseEligibility` | Franchise en base de TVA | CGI 293 B from 2025-03-01; CIBS L233-3, L233-9, L233-10 from 2027-01-01 |
| `ca3Periodicity` | Monthly or quarterly CA3 | CGI 287 from 2025-01-01 (4 000 € of VAT); from 2027-01-01 (turnover thresholds) |
| `corporateTax` | IS at 15 % and 25 % | CGI 219 from 2023-01-01 and from 2026-02-21 (same rates) |
| `maxPaymentDueDate` | Latest due date between professionals | Code de commerce L441-10 from 2019-04-26 and from 2027-01-01 |

Every function takes `asOf`, the day the law is read on, and returns either
`{ applicable: true, version, sources, ...result }` or, before the first
version Kledg holds, `{ applicable: false, asOf }`. Kledg never guesses a rule
for a day it holds no text for.

## How a rule handles the history of the law

Each rule has a `TexteApplicable` scope that names the version in force on
the date of appreciation, with one labelled exception per version:

```catala
champ d'application TexteApplicable:
  étiquette avant_kledg
  définition texte égal à AucunTexte

  étiquette ccom_2019
  exception avant_kledg
  définition texte sous condition date_appréciation >= |2019-04-26|
  conséquence égal à Ccom2019

  exception ccom_2019
  définition texte sous condition date_appréciation >= |2027-01-01|
  conséquence égal à Ccom2027
```

Then each version gets its own section, `## Article L441-10, rédaction de 2019
| LEGIARTI000038414392`, quoting its text as `legi.py art CODE NUM --date D`
prints it, followed by the definitions that text makes, as labelled exceptions
under a condition on the version (`sous condition texte sous forme
Ccom2027`). The API asks `TexteApplicable` first and stops with
`{ applicable: false }` on `AucunTexte`; the main scope itself has no
definition then and fails rather than answer.

## End to end: the payment terms of L441-10

This is how `maxPaymentDueDate` was added and plugged into the invoices. Follow
the same steps for any new rule.

### 1. Read the law, every version

```bash
python3 -I ~/legal-data/legi/bin/legi.py art CCOM L441-10 --date 2026-12-11
python3 -I ~/legal-data/legi/bin/legi.py art CCOM L441-10 --date 2027-01-01
```

The first line of each answer gives the status, the dates in force and the
LEGIARTI id: `ABROGE_DIFF 2019-04-26 -> 2027-01-01 LEGIARTI000038414392`, then
`VIGUEUR_DIFF 2027-01-01 -> ... LEGIARTI000054567689`. Before 2019-04-26 Kledg
holds no version: that is the "no rule" boundary.

### 2. Write the rule next to the text

`lib/law/catala/delais_paiement.catala_fr`:

- `> Module Delais_paiement` on the first line (the module name becomes the
  generated file name);
- a `catala-metadata` block: the `Texte` enumeration (one constructor per
  version plus `AucunTexte`), `TexteApplicable`, and the main scope with
  `date_appréciation` as its first input;
- the computation shared by the versions (here 60 days, and both readings of
  "45 jours fin de mois" the DGCCRF admits, with the standard library's
  `Date.dernier_jour_du_mois` and `Date.max`);
- one section per version, quoting its text, with its definitions;
- `#[test]` scopes on both sides of every date where the law changes, before
  the first version, and with large amounts when money is involved.

Run the interpreter while writing:

```bash
docker run --rm -v ~/code/catala:/src -v "$PWD":/kledg kledg-catala-dev sh -c \
  'export PATH=/src/_install/bin:$PATH; cd /kledg/lib/law/catala && clerk run delais_paiement.catala_fr'
```

It prints each test scope and fails on a wrong assertion. Writing this rule,
it caught a wrong expectation: 60 days after 31 December 2026 is 1 March
2027, later than the 14 February of the end-of-month reading.

### 3. Generate

```bash
scripts/law/generate.sh
```

It compiles every `.catala_fr` with `--autotest` (the interpreter's results
of each test scope become assertions in the generated code), compiles the
French standard library, copies the runtime, and writes the manifest with
the commit of the compiler. It needs a checkout of
[kledghq/catala](https://github.com/kledghq/catala) (branch
`typescript-backend`) next to this repository, built in its dev image
(`kledg/README.md` there); set `CATALA_REPO` for another location.

The output is plain typed TypeScript. For this rule,
`generated/Delais_paiement.ts` exports `texteApplicable`,
`delaiMaximalPaiement` and the types of their inputs and results
(`dateAppreciationIn: R.CDate`, `echeanceMaximale: R.CDate`, ...).

### 4. Expose a typed function

In `lib/law/index.ts`, `maxPaymentDueDate({ asOf, periodic })` converts Kledg
values to Catala values (`yyyy-mm-dd` to `R.CDate`, cents to `bigint`),
calls `texteApplicable`, returns `{ applicable: false }` on `AucunTexte`,
else calls the main scope and converts the result back. The sources map is
keyed by the generated `Texte` tags, so TypeScript refuses a version without
its LEGIARTI link.

### 5. Test

In `lib/law/__tests__/law.test.ts`: add the module's `__tests` to the list
(they replay the interpreter's results), then the API cases, again on both
sides of each date and before the first version.

### 6. Use it in Kledg

`lib/invoices/status.ts` computed the latest due date by hand. It now reads:

```ts
export function maxDueDate(issueDay: string): string | null {
  const rule = maxPaymentDueDate({ asOf: issueDay })
  return rule.applicable ? rule.maxDueDate : null
}
```

`dueDateWarning` gives no warning when no version applies. The existing
invoice tests (`lib/invoices/__tests__/status.test.ts`, and the database test
that creates a sale due beyond the rule) pass unchanged: the Catala rule
gives the dates the hand-written code gave.

### 7. Check and commit

```bash
pnpm typecheck && pnpm lint && pnpm test:run
```

Commit the `.catala_fr` source, `generated/`, `runtime/`, `manifest.json`,
the API and the tests together. The manifest test fails in CI when a source
changed without regenerating or a generated file was edited by hand. ESLint
skips `generated/` and `runtime/`; `pnpm typecheck` covers them.

## Limits

- CI does not run the Catala compiler: it checks the generated files match
  the sources they were generated from, by hash. Regenerating needs Docker and
  the fork.
- Positions in errors (`CatalaError`) point into the `.catala_fr` file and its
  article headings.
- A rule covers what its file says it covers: the 2025-2026 CA3 rule covers
  the régime réel normal only.
