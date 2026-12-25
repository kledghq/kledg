"""Support matrix: which company profiles Kledg's rules cover.

    python3 -I compliance/support.py build   # writes SUPPORT.md and support.json
    python3 -I compliance/support.py check   # tags valid, SUPPORT.md and support.json up to date

A profile (compliance/support/profiles.json) gives a value for some dimensions of
support/dimensions.json (legal form, tax on the profit...). A rule of
inventory.json applies to it unless its `applies` names, for one of those
dimensions, values that leave the profile out. For each profile and domain
the rules that apply are counted by status: a cell is `supported` when every
one calls @kledg/law or is settled (not-suited, no-rule), `gaps` when some are
missing from the law, `partial` otherwise. support.json is the same matrix for
Kledg to read (the onboarding can say which profiles it supports).

Obligations (support/obligations/) apply to a profile in the same way. An
obligation that applies to SASU at IS also names in `cases` the situations it
needs beyond the base (employees, real-estate-owned, eu-trade..., from the
vocabulary `cases` of support/dimensions.json; empty when every such company
has it). A profile that lists `cases` (the simple SASU) gets only the
obligations whose cases are all among its own. `issue` names the draft of
support/issues/ (or the GitHub issue number) that covers an obligation left
out of the simple case. A rule of inventory.json may name `cases` the same
way: a profile with `cases` counts only the rules whose cases are all among
its own.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DIMENSIONS = os.path.join(HERE, "support", "dimensions.json")
PROFILES = os.path.join(HERE, "support", "profiles.json")
INVENTORY = os.path.join(HERE, "inventory.json")
SUPPORT_MD = os.path.join(HERE, "SUPPORT.md")
SUPPORT_JSON = os.path.join(HERE, "support.json")
OBLIGATIONS = os.path.join(HERE, "support", "obligations")
ISSUES = os.path.join(HERE, "support", "issues")
SASU_IS = {"form": "SASU", "profitTax": "IS"}
KLEDG_STATES = ("supported", "partial", "missing", "out-of-scope")

SETTLED = {"calls", "not-suited", "no-rule"}
OPEN = ("partial", "api-unused", "missing")


def load(path):
    with open(path, encoding="utf-8") as h:
        return json.load(h)


def expand(dimension, values, dims):
    groups = dims[dimension].get("groups", {})
    out = []
    for v in values:
        out += groups[v[1:]]["values"] if v.startswith("@") else [v]
    return set(out)


def validate(rows, dims, profiles, vocabulary):
    errors = []
    for r in rows:
        for dim, values in r.get("applies", {}).items():
            if dim not in dims:
                errors.append(f"{r['id']}: unknown dimension {dim!r}")
                continue
            groups = dims[dim].get("groups", {})
            for v in values:
                ok = v[1:] in groups if v.startswith("@") else v in dims[dim]["values"]
                if not ok:
                    errors.append(f"{r['id']}: {dim} has no value or group {v!r}")
        for c in r.get("cases", []):
            if c not in vocabulary:
                errors.append(f"{r['id']}: case {c!r} unknown")
    ids = set()
    for p in profiles["profiles"]:
        if p["id"] in ids:
            errors.append(f"profile {p['id']} twice")
        ids.add(p["id"])
        for dim, v in p["facts"].items():
            if dim not in dims or v not in dims[dim]["values"]:
                errors.append(f"profile {p['id']}: {dim}={v!r} unknown")
        for c in p.get("cases", []):
            if c not in vocabulary:
                errors.append(f"profile {p['id']}: case {c!r} unknown")
    return errors


def validate_cases(obls, dims, vocabulary):
    errors = []
    for o in obls:
        if "cases" not in o:
            if applies(o, SASU_IS, dims):
                errors.append(f"obligation {o['id']}: applies to SASU at IS, so it needs `cases` (possibly empty)")
            continue
        for c in o["cases"]:
            if c not in vocabulary:
                errors.append(f"obligation {o['id']}: case {c!r} unknown")
        issue = o.get("issue")
        if issue is not None and not isinstance(issue, int) and not os.path.isfile(os.path.join(ISSUES, f"{issue}.md")):
            errors.append(f"obligation {o['id']}: no support/issues/{issue}.md")
    return errors


def applies(row, facts, dims, cases=None):
    for dim, values in row.get("applies", {}).items():
        if dim in facts and facts[dim] not in expand(dim, values, dims):
            return False
    return cases is None or set(row.get("cases", [])) <= set(cases)


def obligations():
    out = []
    if os.path.isdir(OBLIGATIONS):
        for name in sorted(os.listdir(OBLIGATIONS)):
            if name.endswith(".json"):
                out += load(os.path.join(OBLIGATIONS, name))["obligations"]
    return out


def matrix():
    dimfile = load(DIMENSIONS)
    dims = dimfile["dimensions"]
    vocabulary = dimfile["cases"]["values"]
    prof = load(PROFILES)
    rows = load(INVENTORY)["rows"]
    obls = obligations()
    errors = validate(rows + obls, dims, prof, vocabulary) + validate_cases(obls, dims, vocabulary)
    seen = set()
    for o in obls:
        if o["id"] in seen:
            errors.append(f"obligation {o['id']} twice")
        seen.add(o["id"])
        if o.get("kledg", {}).get("status") not in KLEDG_STATES:
            errors.append(f"obligation {o['id']}: kledg.status must be one of {', '.join(KLEDG_STATES)}")
    if errors:
        sys.exit("\n".join(errors))
    domains = sorted({r["domain"] for r in rows})
    tagged = set(prof["taggedDomains"]["domains"])
    out = []
    for p in prof["profiles"]:
        cells = {}
        for d in domains:
            mine = [r for r in rows if r["domain"] == d and applies(r, p["facts"], dims, p.get("cases"))]
            counts = {s: sum(r["status"] == s for r in mine) for s in ("calls", *OPEN, "not-suited", "no-rule")}
            open_ids = {s: [r["id"] for r in mine if r["status"] == s] for s in OPEN}
            state = "supported" if all(r["status"] in SETTLED for r in mine) else "gaps" if counts["missing"] else "partial"
            cells[d] = {"state": state, "tagged": d in tagged, "rules": len(mine), "counts": counts, "open": open_ids}
        mine = [o for o in obls if applies(o, p["facts"], dims, p.get("cases"))]
        obl = {st: [o["id"] for o in mine if o["kledg"]["status"] == st] for st in KLEDG_STATES}
        entry = {"id": p["id"], "label": p["label"], "status": p["status"], "facts": p["facts"]}
        if "cases" in p:
            entry["cases"] = p["cases"]
        out.append({**entry, "domains": cells, "obligations": obl})
    return domains, tagged, out, {o["id"]: o for o in obls}, vocabulary


def render(domains, tagged, out, obls, vocabulary):
    mark = {"supported": "✅", "partial": "🟡", "gaps": "🔴"}
    lines = [
        "# Support by company profile",
        "",
        "Generated by `python3 -I compliance/support.py build` from `inventory.json`,",
        "`support/dimensions.json` and `support/profiles.json`: do not edit by hand.",
        "",
        "Each cell counts the rules of the domain that apply to the profile and how",
        "many of them call `@kledg/law` or are settled (not suited, no legal rule).",
        "✅ all settled; 🟡 some partial or not called yet; 🔴 some missing from the law.",
        "",
        f"Domains whose rules are tagged by profile: {', '.join(sorted(tagged)) or 'none'}. "
        "In the others (marked *) every rule is counted for every profile, so the cell",
        "overstates what the profile needs.",
        "",
        "| Profile | Status | " + " | ".join(d + ("" if d in tagged else "*") for d in domains) + " |",
        "|---|---|" + "---|" * len(domains),
    ]
    for p in out:
        cells = []
        for d in domains:
            c = p["domains"][d]
            settled = c["rules"] - sum(c["counts"][s] for s in OPEN)
            cells.append(f"{mark[c['state']]} {settled}/{c['rules']}")
        lines.append(f"| {p['label']} | {p['status']} | " + " | ".join(cells) + " |")
    if obls:
        lines += ["", "## Obligations by profile", "",
                  "What the law requires of each profile (support/obligations/) and whether Kledg handles it.",
                  "Counts: supported / partial / missing / out of scope.", "",
                  "A profile with cases gets only the obligations whose `cases` are all among its own;",
                  "the obligations of SASU at IS left out of it name the situation they need and their",
                  "draft issue (support/issues/).", "",
                  "| Profile | Status | Supported | Partial | Missing | Out of scope |", "|---|---|---|---|---|---|"]
        for p in out:
            o = p["obligations"]
            lines.append(f"| {p['label']} | {p['status']} | {len(o['supported'])} | {len(o['partial'])} | {len(o['missing'])} | {len(o['out-of-scope'])} |")
        lines += ["", "### Cases", ""]
        for c, label in vocabulary.items():
            users = [p["label"] for p in out if c in p.get("cases", [])]
            lines.append(f"- `{c}`: {label}" + (f" (in: {', '.join(users)})" if users else ""))
        for p in out:
            lines += ["", f"### {p['label']}: obligations", ""]
            if p.get("cases"):
                lines += [f"Cases: {', '.join(p['cases'])}.", ""]
            for st in ("missing", "partial", "supported", "out-of-scope"):
                for i in p["obligations"][st]:
                    ob = obls[i]
                    when = f" ({ob['when']})" if ob.get("when") else ""
                    note = f": {ob['kledg']['note']}" if ob["kledg"].get("note") else ""
                    tags = []
                    if ob.get("cases"):
                        tags.append("cases: " + ", ".join(ob["cases"]))
                    if ob.get("issue") is not None:
                        issue = ob["issue"]
                        tags.append(f"issue #{issue}" if isinstance(issue, int) else f"issue: {issue}")
                    tag = f" {{{'; '.join(tags)}}}" if tags else ""
                    lines.append(f"- {st}: {ob['label']}{when} [{', '.join(ob['source'])}]{tag}{note}")
    lines += ["", "## Open rules by profile", ""]
    for p in out:
        lines.append(f"### {p['label']}")
        lines.append("")
        any_open = False
        for d in domains:
            c = p["domains"][d]
            parts = [f"{s}: {', '.join(c['open'][s])}" for s in OPEN if c["open"][s]]
            if parts:
                any_open = True
                lines.append(f"- {d}{'' if c['tagged'] else '*'}: " + "; ".join(parts))
        if not any_open:
            lines.append("- none")
        lines.append("")
    return "\n".join(lines)


def build():
    domains, tagged, out, obls, vocabulary = matrix()
    with open(SUPPORT_MD, "w", encoding="utf-8") as h:
        h.write(render(domains, tagged, out, obls, vocabulary))
    with open(SUPPORT_JSON, "w", encoding="utf-8") as h:
        json.dump({"taggedDomains": sorted(tagged), "profiles": out}, h, ensure_ascii=False, indent=1)
        h.write("\n")
    print(f"SUPPORT.md: {len(out)} profiles, {len(domains)} domains")


def check():
    domains, tagged, out, obls, vocabulary = matrix()
    errors = []
    with open(SUPPORT_MD, encoding="utf-8") as h:
        if h.read() != render(domains, tagged, out, obls, vocabulary):
            errors.append("SUPPORT.md is not up to date: python3 -I compliance/support.py build")
    with open(SUPPORT_JSON, encoding="utf-8") as h:
        if json.load(h) != json.loads(json.dumps({"taggedDomains": sorted(tagged), "profiles": out}, ensure_ascii=False)):
            errors.append("support.json is not up to date: python3 -I compliance/support.py build")
    if errors:
        sys.exit("\n".join(errors))
    print("support: ok")


if __name__ == "__main__":
    {"build": build, "check": check}[sys.argv[1] if len(sys.argv) > 1 else "check"]()
