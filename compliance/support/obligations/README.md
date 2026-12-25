# Legal obligations by company profile

Each JSON file of this folder lists obligations the law puts on a company:
a return, a filing, a payment, a register, a formality. `compliance/support.py`
reads every file and reports, for each profile of `support/profiles.json`,
which obligations concern it and whether Kledg handles them.

```json
{
  "obligations": [
    {
      "id": "IS-2065",
      "domain": "corporate-tax",
      "label": "Corporate tax return 2065-SD and its liasse",
      "source": ["CGI art. 223, 1", "CGI ann. III art. 38 et 46 A"],
      "applies": {"profitTax": ["IS"]},
      "when": null,
      "frequency": "each exercice, by the second working day after 1 May or 3 months after the closing",
      "kledg": {"status": "supported", "where": ["lib/liasse/form-2065.ts"], "note": ""},
      "law": ["form2065ExceptionalContribution", "corporateTaxReturnDue"]
    }
  ]
}
```

- `applies`: as on the rows of `inventory.json` (dimensions and groups of
  `support/dimensions.json`); absent: every profile.
- `when`: a condition that is not a dimension of the profile, in words
  (« if it has employees », « if it pays dividends », « if its turnover
  exceeds 152 500 € »); null when the obligation always applies.
- `cases`: required on every obligation that applies to SASU at IS: the
  situations it needs beyond the simple SASU base, from the vocabulary
  `cases` of `support/dimensions.json` (`[]`: every such company). In
  `kledg.note`, a sentence « Simple case: … » says which part the simple
  SASU needs when it differs from the whole.
- `issue`: for an obligation left out of the simple case and not supported,
  the slug of its draft in `support/issues/` (later the GitHub issue number).
- `penalty`: optional, the sanction for failing it and its article, in
  words; not shown in SUPPORT.md.
- `kledg.status`: `supported` (Kledg produces it or tracks it end to end),
  `partial` (Kledg computes part of it or only reminds the deadline: say
  what is missing in `note`), `missing` (nothing in Kledg), `out-of-scope`
  (a product decision not to cover it: say why in `note`).
- `kledg.where`: the Kledg files that handle it (empty when missing).
- `law`: the `@kledg/law` functions Kledg calls for it, or that exist for
  it; empty when the law package holds nothing.
