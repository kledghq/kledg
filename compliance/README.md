# Compliance

What Kledg covers of French law, measured against
[@kledg/law](https://github.com/kledghq/law): which rules Kledg applies,
whether it calls the law package for them, and which obligations of each
company profile it supports. The law itself (the texts and the rules in
Catala) lives in kledghq/law; this folder only measures Kledg against it.

Four files are edited by hand, the others are written by the scripts and must
not be edited.

| File | Kind | Written by |
|---|---|---|
| [SUPPORT.md](SUPPORT.md), `support.json` | support by company profile and domain | `python3 -I compliance/support.py build`, from `inventory.json` and `support/` |
| `support/` | company profiles, dimensions, obligations and draft issues | by hand |
| [INVENTORY.md](INVENTORY.md) | every rule Kledg applies, and whether it calls `@kledg/law` | `python3 -I compliance/matrix.py inventory`, from `inventory.json` |
| `inventory.json` | the inventory itself | by hand |
| [COVERAGE.md](COVERAGE.md) | every rule module of `lib/` and its status | `python3 -I compliance/matrix.py rules`, with `kledg-rules.json` |
| `kledg-rules.json` | statuses set by hand (not suited, no rule) | by hand |
| [MATRIX.md](MATRIX.md) | every article Kledg's code cites | `python3 -I compliance/matrix.py matrix`, with `kledg-matrix.json` |
| `kledg-matrix.json` | status of each article | by hand |
| [GAPS.md](GAPS.md) | differences found between Kledg's code and the texts | by hand |

The checks: `matrix.py check`, `matrix.py rules-check`,
`matrix.py inventory-check` and `support.py check`.
`inventory-check` reads the functions the installed `@kledg/law` exports
(`node_modules/@kledg/law/dist`, so `pnpm install` first). `matrix` and
`check` also read the tree of articles from a checkout of kledghq/law
(`LAW_REPO`, default `../kledg-law` next to this repository) and the LEGI
database (`LEGI_DB`, default `~/legal-data/legi/legi.sqlite`).
The scripts use only the Python standard library.
