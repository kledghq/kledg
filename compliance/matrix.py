"""The articles Kledg applies, read from its source, against the law (kledghq/law).

    matrix.py matrix   write MATRIX.md: every article Kledg's code cites, where,
                      and whether it is in Catala here, a candidate, or not
                      suited; and the coverage of each text (codes and ANC
                      regulations): articles, cited by Kledg, in Catala
    matrix.py check    fail when MATRIX.md differs from what matrix writes
    matrix.py rules    write COVERAGE.md: every rule module of Kledg's lib/
                      (a file holding legal rates, thresholds, ceilings,
                      day counts or PCG account lists, or computing a tax,
                      a deadline or a form box from a cited text) and
                      whether it calls @kledg/law, is checked against it by
                      a parity test, or is still local
    matrix.py rules-check  fail when COVERAGE.md is not up to date
    matrix.py inventory    write INVENTORY.md from inventory.json: every rule
                      Kledg applies from a text, cited or not, and whether
                      it calls @kledg/law for it
    matrix.py inventory-promote  move api-unused and missing rows
                      whose file now imports every function they name to
                      calls (some of them: partial)
    matrix.py inventory-check  fail when INVENTORY.md is not up to date, when
                      a row names a function @kledg/law does not export,
                      or when the file of a `calls` row no longer imports
                      each named function from @kledg/law (by name, not
                      line); warn when the file of an `api-unused` or
                      `missing` row now imports the function named

The status of a rule module can be set by hand in kledg-rules.json:
{"lib/x/y.ts": {"status": "not-suited" | "no-rule", "note": "why"}}:
"not-suited", a rule no text here can hold (a product choice, a value set
outside the texts); "no-rule", a file the scan picks that holds no rule.
A constant the scan picks in a module can be classified there too, with or
without a status for the module: {"lib/x/y.ts": {"constants": {"NAME":
{"status": "product" | "technical" | "labels" | "no-text", "note": "why"}}}}:
"product", a choice of Kledg (a sample day, a probe, a tolerance); "technical",
a format, a search bound or a citation; "labels", wording or account labels;
"no-text", a value no text Kledg follows sets. Only the constants left
unclassified count; rules-check fails on a classified constant the scan no
longer finds.

Kledg is this repository: the .ts and .tsx files under lib/, app/ and
components/, tests left out. The law is read from a checkout of kledghq/law
(LAW_REPO, default ../kledg-law next to this repository). A citation is a reference to an article in a comment or a
string: "CGI art. 293 B", "CGI ann. II art. 206", "C. com. art. L. 441-10",
"PCG art. 214-13", "LPF L102 B", a LEGIARTI id. It resolves to the file of
the article in the law (codes/, normes/), else it is listed as not found.

The status of an article is in kledg-matrix.json, written by hand:
{"<text>|<article>": {"status": "candidate" | "not-suited" | ...,
"kledg": "the Kledg function", "note": "..."}}. An article with a module in
Catala here is "in Catala" whatever that file says.
"""

import json
import os
import re
import sqlite3
import sys
from collections import defaultdict

REPORTS = os.path.dirname(os.path.abspath(__file__))
KLEDG = os.path.dirname(REPORTS)
# The law: a checkout of kledghq/law (LAW_REPO, default ../kledg-law next to
# this repository), for its tree of articles; links point to GitHub.
LAW = os.environ.get("LAW_REPO", os.path.join(os.path.dirname(KLEDG), "kledg-law"))
LAW_URL = "https://github.com/kledghq/law/blob/main"
STATUS_FILE = os.path.join(REPORTS, "kledg-matrix.json")
OUT = os.path.join(REPORTS, "MATRIX.md")
LEGI = os.environ.get("LEGI_DB", os.path.expanduser("~/legal-data/legi/legi.sqlite"))
SOURCE_DIRS = ("lib", "app", "components")
STATUSES = {
    "catala": "In Catala",
    "candidate": "Candidate",
    "partial": "Partly computable",
    "not-suited": "Not suited",
    "review": "To review",
}

# Short names Kledg uses, to the text names of the article headings.
CGI = "Code général des impôts"
ANNEXES = {"I": "Code général des impôts, annexe I", "II": "Code général des impôts, annexe II", "III": "Code général des impôts, annexe III", "IV": "Code général des impôts, annexe IV"}
PCG = "PCG (règlement ANC n° 2014-03)"
TEXTS = [
    (r"CIBS|[Cc]ode des impositions sur les biens et services", "Code des impositions sur les biens et services"),
    (r"C\.\s?com\.|[Cc]ode de commerce", "Code de commerce"),
    (r"LPF|[Ll]ivre des procédures fiscales", "Livre des procédures fiscales"),
    (r"CSS|[Cc]ode de la sécurité sociale", "Code de la sécurité sociale"),
    (r"C\.\s?trav\.|[Cc]ode du travail", "Code du travail"),
    (r"C\.\s?civ\.|[Cc]ode civil", "Code civil"),
    (r"CMF|[Cc]ode monétaire et financier", "Code monétaire et financier"),
    (r"CGCT", "Code général des collectivités territoriales"),
]
LATIN = r"(?:bis|ter|quater|quinquies|sexies|septies|octies|nonies|decies|undecies|duodecies|terdecies)"
# Article numbers: "293 B", "235 ter C", "1679 quinquies", "L. 441-10", "L102 B", "A47 A-1", "214-13".
NUM = rf"(?:[LRDA]\.?\s?)?\d+(?:-\d+)*(?:\s{LATIN})?(?:\s[A-Z]{{1,2}}(?:\s{LATIN})?)?(?:-\d+)?"
ART = r"(?:,?\s(?:art\.|article)\s?|\s)"


def norm(num):
    """'L. 441-10' -> 'L441-10', '293  B' -> '293 B'."""
    num = re.sub(r"^([LRDA])\.?\s?(?=\d)", r"\1", num.strip())
    return re.sub(r"\s+", " ", num)


def index():
    """{(text, article): path} and {LEGIARTI id: (text, article)} of every article file here."""
    by_num, by_id = {}, {}
    FILES.clear()
    for top in ("codes", "normes"):
        for d, _, fs in os.walk(os.path.join(LAW, top)):
            for f in fs:
                if not f.endswith(".md") or f == "README.md":
                    continue
                p = os.path.join(d, f)
                with open(p, encoding="utf-8") as h:
                    head = h.read(4000)
                m = re.match(r"## (.+), article ([^:\n]+?)(?:\s:\s.*)?\n", head)
                if not m:
                    continue
                key = (m.group(1), norm(m.group(2)))
                FILES[text_of(os.path.relpath(p, LAW))] += 1
                catala = p[:-3] + ".catala_fr"
                by_num[key] = os.path.relpath(catala if os.path.exists(catala) else p, LAW)
                for i in re.findall(r"LEGIARTI\d{12}", head):
                    by_id.setdefault(i, key)
    # Articles already in Catala (the .md is replaced by the .catala_fr), codes and ANC regulations.
    for d, _, fs in (w for top in ("codes", "normes") for w in os.walk(os.path.join(LAW, top))):
        for f in fs:
            if f.endswith(".catala_fr"):
                p = os.path.join(d, f)
                with open(p, encoding="utf-8") as h:
                    head = h.read(4000)
                m = re.search(r"## (.+), article ([^:\n]+?)(?:\s:\s.*)?\n", head)
                if m:
                    FILES[text_of(os.path.relpath(p, LAW))] += 1
                    by_num[(m.group(1), norm(m.group(2)))] = os.path.relpath(p, LAW)
                for i in re.findall(r"LEGIARTI\d{12}", head):
                    if m:
                        by_id.setdefault(i, (m.group(1), norm(m.group(2))))
    return by_num, by_id


FILES = defaultdict(int)


def resolve(text, num, by_num):
    """The key of the article cited, trying shorter numbers ('219 I' is article 219, paragraph I)."""
    num = norm(num)
    # "283-1 du CGI" is article 283, 1 (CGI numbers have no hyphen, coded articles do: L441-10).
    tries = [num] + ([num.split("-")[0]] if re.match(r"^\d+-\d+$", num) and text != PCG and not text.startswith("Règlement") else [])
    for t in tries:
        parts = t.split(" ")
        while parts:
            key = (text, " ".join(parts))
            if key in by_num:
                return key
            parts.pop()
    return None


def citations(src, by_num, by_id):
    """[(key or None, raw)] of one source file."""
    out = []
    for m in re.finditer(rf"CGI,?\s(?:ann\.|annexe)\s(I{{1,3}}|IV),?\s(?:art\.|article)\s?({NUM})", src):
        out.append((resolve(ANNEXES[m.group(1)], m.group(2), by_num), m.group(0)))
    for m in re.finditer(rf"CGI(?!,?\s(?:ann\.|annexe)){ART}({NUM})", src):
        out.append((resolve(CGI, m.group(1), by_num), m.group(0)))
    for m in re.finditer(rf"(?:article|art\.)\s({NUM})\sdu\s(?:CGI|code général des impôts)", src):
        out.append((resolve(CGI, m.group(1), by_num), m.group(0)))
    for pattern, text in TEXTS:
        for m in re.finditer(rf"(?:{pattern}){ART}({NUM})", src):
            out.append((resolve(text, m.group(1), by_num), m.group(0)))
    for m in re.finditer(r"PCG,?\s(?:art\.|article)?\s?(\d{3}-\d+(?:-\d+)?)", src):
        out.append((resolve(PCG, m.group(1), by_num), m.group(0)))
    for m in re.finditer(r"LEGIARTI\d{12}", src):
        i = m.group(0)
        key = by_id.get(i)
        if key is None and i in LEGI_IDS:
            title, num, _ = LEGI_IDS[i]
            key = resolve(title, num, by_num)
        out.append((key, i))
    return out


LEGI_IDS = {}


def load_legi(ids):
    """{LEGIARTI id: (code title, article, state)} from the LEGI database, for the ids Kledg links to."""
    if not os.path.exists(LEGI) or not ids:
        return
    db = sqlite3.connect(LEGI)
    q = "SELECT a.id, c.title, a.num, a.etat FROM art a JOIN code c ON c.alias = a.code WHERE a.id IN (%s)" % ",".join("?" * len(ids))
    for i, title, num, etat in db.execute(q, sorted(ids)):
        LEGI_IDS[i] = (title, num, etat)


def kledg_files():
    for top in SOURCE_DIRS:
        for d, dirs, fs in os.walk(os.path.join(KLEDG, top)):
            dirs[:] = [x for x in dirs if x not in ("__tests__", "node_modules")]
            for f in fs:
                if f.endswith((".ts", ".tsx")) and not re.search(r"\.(test|spec)\.tsx?$", f):
                    yield os.path.join(d, f)


def scan():
    by_num, by_id = index()
    cited, unresolved = defaultdict(set), defaultdict(set)
    sources = {}
    for p in kledg_files():
        with open(p, encoding="utf-8") as h:
            sources[os.path.relpath(p, KLEDG)] = h.read()
    load_legi({i for src in sources.values() for i in re.findall(r"LEGIARTI\d{12}", src)})
    for rel, src in sorted(sources.items()):
        for key, raw in citations(src, by_num, by_id):
            (cited[key] if key else unresolved[re.sub(r"\s+", " ", raw)]).add(rel)
            if raw in LEGI_IDS and LEGI_IDS[raw][2] in ("MODIFIE", "ABROGE"):
                PAST_VERSIONS[raw].add(rel)
    return by_num, cited, unresolved


PAST_VERSIONS = defaultdict(set)


def text_of(path):
    """The text an article file belongs to: the code, or the ANC regulation."""
    parts = path.split("/")
    return "/".join(parts[:3]) if parts[0] == "normes" else "/".join(parts[:2])


def readme_title(folder):
    path = os.path.join(LAW, folder, "README.md")
    if not os.path.exists(path):  # textes non codifiés: no README of its own
        return os.path.basename(folder).replace("_", " ").capitalize()
    with open(path, encoding="utf-8") as h:
        return h.readline().lstrip("# ").strip()


def matrix():
    by_num, cited, unresolved = scan()
    try:
        with open(STATUS_FILE, encoding="utf-8") as h:
            status = json.load(h)
    except FileNotFoundError:
        status = {}

    def state(key):
        if by_num[key].endswith(".catala_fr"):
            return "catala"
        return status.get(f"{key[0]}|{key[1]}", {}).get("status", "review")

    lines = [
        "# Kledg and this repository",
        "",
        "The articles Kledg's code cites, and where each stands here. Written by",
        "`python3 -I compliance/matrix.py matrix` from a Kledg checkout and",
        "`kledg-matrix.json`: do not edit.",
        "",
        "- **In Catala**: written here, Kledg can take it from `@kledg/law`.",
        "- **Candidate**: a rule that computes (a threshold, a rate, a date, an amount, a yes or no from facts): it can be written in Catala.",
        "- **Partly computable**: some of it computes, the rest asks for a judgment or a document.",
        "- **Not suited**: a definition, a procedure or a form, nothing to compute.",
        "- **To review**: not classified yet.",
        "",
        "## Coverage by text",
        "",
        "Articles: files of the text held here. The other columns count the articles Kledg cites.",
        "",
        "| Text | Articles | Cited by Kledg | In Catala | Candidates | Partly computable |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    totals = defaultdict(lambda: [0, 0, 0, 0, 0])
    for folder, n in FILES.items():
        totals[folder][0] = n
    for key, path in by_num.items():
        t = totals[text_of(path)]
        s = state(key)
        if s == "catala":
            t[2] += 1
        if key in cited:
            t[1] += 1
            t[3] += s == "candidate"
            t[4] += s == "partial"
    for folder in sorted(totals, key=lambda f: (-totals[f][1], f)):
        n, c, d, k, q = totals[folder]
        if c or d or folder.startswith("normes/"):
            lines.append(f"| [{readme_title(folder)}]({LAW_URL}/{folder}{'/README.md' if os.path.exists(os.path.join(LAW, folder, 'README.md')) else ''}) | {n} | {c} | {d} | {k} | {q} |")
    rest = sum(1 for f in totals if not totals[f][1] and not totals[f][2] and not f.startswith("normes/"))
    lines += ["", f"Every ANC regulation held here is listed; {rest} other codes hold articles Kledg", "does not cite.", ""]

    counts = defaultdict(int)
    for key in cited:
        counts[state(key)] += 1
    lines += ["## By status", "", "| Status | Articles |", "|---|---:|"]
    lines += [f"| {STATUSES[s]} | {counts[s]} |" for s in STATUSES if counts[s]]
    lines += [""]

    lines += ["## Articles", "", "| Text | Article | Status | Kledg function | Cited in | Note |", "|---|---|---|---|---|---|"]
    for key in sorted(cited, key=lambda k: (text_of(by_num[k]), natural(k[1]))):
        s = state(key)
        info = status.get(f"{key[0]}|{key[1]}", {})
        files = sorted(cited[key])
        where = ", ".join(f"`{f}`" for f in files[:3]) + (f" and {len(files) - 3} more" if len(files) > 3 else "")
        lines.append(f"| {short(key[0])} | [{key[1]}]({LAW_URL}/{by_num[key]}) | {STATUSES[s]} | {info.get('kledg', '')} | {where} | {info.get('note', '')} |")
    def where(files):
        return ", ".join(f"`{f}`" for f in sorted(files)[:3]) + (f" and {len(files) - 3} more" if len(files) > 3 else "")

    old_pcg = {r: f for r, f in unresolved.items() if re.match(r"PCG,? art\. 9\d\d-", r)}
    if old_pcg:
        lines += ["", "## PCG articles cited with their number before 2025", "",
                  "In the PCG in force (ANC consolidation of 1 January 2026), the articles on the",
                  "chart of accounts and the functioning of the accounts are numbered 1011-1 and",
                  "after (book IV, titles X to XII): 931-1 to 947-xx no longer exist. Kledg cites",
                  "the former numbers here.", ""]
        lines += [f"- `{r}`: {where(f)}" for r, f in sorted(old_pcg.items())]
    if PAST_VERSIONS:
        lines += ["", "## Links to a version no longer in force", "",
                  "LEGIARTI ids Kledg links to that LEGI gives as modified or repealed (versions",
                  "in force later, or until a later date, are not listed): unless the rule is",
                  "about that past period, the link should go to the version in force.", ""]
        for i in sorted(PAST_VERSIONS):
            title, num, etat = LEGI_IDS[i]
            lines.append(f"- `{i}` ({short(title)} art. {num}, {etat.lower()}): {where(PAST_VERSIONS[i])}")
    rest = {r: f for r, f in unresolved.items() if r not in old_pcg}
    if rest:
        lines += ["", "## Citations not found here", "", "Citations Kledg makes that match no article file: an article cited without its", "full number, a repealed article, or a text not held here.", ""]
        for raw in sorted(rest):
            note = f" (LEGI: {short(LEGI_IDS[raw][0])} art. {LEGI_IDS[raw][1]})" if raw in LEGI_IDS else ""
            lines.append(f"- `{raw}`{note}: {where(rest[raw])}")
    return "\n".join(lines) + "\n"


RULES_FILE = os.path.join(REPORTS, "kledg-rules.json")
COVERAGE = os.path.join(REPORTS, "COVERAGE.md")
# Names of constants that hold a legal value: a rate, a threshold, a ceiling, a day count, a scale.
RULE_NAME = re.compile(r"(RATE|_BP\b|BP_|THRESHOLD|CEILING|CAP\b|_CAP_|MINIMUM|MAXIMUM|PERCENT|_DAYS?\b|DAYS_|MONTHS?\b|PLAFOND|SEUIL|SMIC|PASS\b|PASS_|LIMIT|ABATEMENT|ALLOWANCE|SCALE|BRACKET|TARIFF|DEADLINE|COEFFICIENT|_CENTS\b|FRANCHISE|DECOTE|QUOTA|SHARE)")
# Names that hold a legal value whatever the file: a weaker name (a day count, a limit) counts only in a file that cites a text.
LEGAL_NAME = re.compile(r"(RATE|_BP\b|BP_|THRESHOLD|CEILING|PLAFOND|SEUIL|SMIC|PASS\b|PASS_|ABATEMENT|ALLOWANCE|SCALE|BRACKET|TARIFF|COEFFICIENT|FRANCHISE|DECOTE|QUOTE_PART|MINIMUM_BASE)")
CONST = re.compile(r"^(?:export\s+)?const\s+([A-Z][A-Z0-9_]{2,})\b[^=\n]*=\s*(.*)$", re.M)
# Arithmetic on amounts or dates in a file that cites a text: a computed rule.
COMPUTES = re.compile(r"(Cents\s*[*/]|[*/]\s*\w*(?:Bp|Rate|Percent)\b|Math\.(?:round|floor|ceil)\(|addDays|addMonths|addYears|roundEuros|roundToEuro|prorat)")
NUMERIC = re.compile(r"(?<![\w.])\d[\d_]*(?:\.\d+)?(?![\w])")
RULE_STATUSES = {
    "law": "Calls @kledg/law",
    "parity": "Parity-tested (reaches the browser)",
    "not-suited": "Not suited",
    "no-rule": "No rule",
    "parity-server": "Local, parity-tested (should call @kledg/law)",
    "local": "Local",
}
NOT_COVERED = ("local", "parity-server")
CONSTANT_STATUSES = ("product", "technical", "labels", "no-text")


def test_imports():
    """Test files of Kledg that import @kledg/law, and the Kledg modules they import."""
    checked = set()
    for top in SOURCE_DIRS:
        for d, _, fs in os.walk(os.path.join(KLEDG, top)):
            if "node_modules" in d:
                continue
            for f in fs:
                if not re.search(r"\.(test|spec)\.tsx?$", f):
                    continue
                with open(os.path.join(d, f), encoding="utf-8") as h:
                    src = h.read()
                if "@kledg/law" not in src:
                    continue
                for m in re.finditer(r"from\s+'([^']+)'", src):
                    target = m.group(1)
                    if target.startswith("@/"):
                        base = target[2:]
                    elif target.startswith("."):
                        base = os.path.relpath(os.path.normpath(os.path.join(d, target)), KLEDG)
                    else:
                        continue
                    checked.add(re.sub(r"\.(tsx?|js)$", "", base))
    return checked


def resolve_import(target, here):
    """The Kledg file an import points to, without extension, or None for a package."""
    if target.startswith("@/"):
        base = target[2:]
    elif target.startswith("."):
        base = os.path.relpath(os.path.normpath(os.path.join(os.path.dirname(here), target)), KLEDG)
    else:
        return None
    for ext in (".ts", ".tsx", "/index.ts", "/index.tsx"):
        if os.path.exists(os.path.join(KLEDG, base + ext)):
            return base + ext
    return None


def client_modules():
    """Kledg files that end up in the browser: "use client" files and everything they import, transitively."""
    imports, roots = {}, []
    for p in kledg_files():
        rel = os.path.relpath(p, KLEDG)
        with open(p, encoding="utf-8") as h:
            src = h.read()
        imports[rel] = [r for t in re.findall(r"(?:from|import)\s+'([^']+)'", src) if not re.search(r"^import\s+type\b", t) for r in [resolve_import(t, p)] if r]
        if re.match(r"\s*['\"]use client['\"]", src):
            roots.append(rel)
    # Type-only imports do not reach the bundle.
    for p in kledg_files():
        rel = os.path.relpath(p, KLEDG)
        with open(p, encoding="utf-8") as h:
            src = h.read()
        typed = {resolve_import(t, p) for t in re.findall(r"import\s+type\s+[^;]*?from\s+'([^']+)'", src)}
        imports[rel] = [r for r in imports[rel] if r not in typed]
    seen, todo = set(), list(roots)
    while todo:
        f = todo.pop()
        if f in seen:
            continue
        seen.add(f)
        todo.extend(imports.get(f, []))
    return seen


def rule_modules():
    by_num, by_id = index()
    checked = test_imports()
    client = client_modules()
    with open(RULES_FILE, encoding="utf-8") as h:
        manual = json.load(h)
    rows = []
    for p in kledg_files():
        rel = os.path.relpath(p, KLEDG)
        if not rel.startswith("lib/"):
            continue
        with open(p, encoding="utf-8") as h:
            src = h.read()
        cites = any(True for _ in citations(src, by_num, by_id))
        consts = [n for n, v in CONST.findall(src) if NUMERIC.search(v) and (LEGAL_NAME.search(n) or (cites and RULE_NAME.search(n)))]
        computes = bool(cites and COMPUTES.search(src))
        if not consts and not computes:
            continue
        calls = re.search(r"from\s+'@kledg/law(?:/[^']*)?'", src) is not None
        if "status" in manual.get(rel, {}):
            status = manual[rel]["status"]
        elif calls:
            status = "law"
        elif re.sub(r"\.tsx?$", "", rel) in checked:
            # A parity test checks a local copy; it does not replace the call (client code imports named rules too).
            status = "parity-server"
        else:
            status = "local"
        rows.append((rel, status, consts, manual.get(rel, {}).get("note", "")))
    return sorted(rows, key=lambda r: natural(r[0]))


def classified_constants():
    """The constants classified by hand in kledg-rules.json: {file: {name: {status, note}}}."""
    with open(RULES_FILE, encoding="utf-8") as h:
        manual = json.load(h)
    out = {}
    for rel, entry in manual.items():
        for name, c in entry.get("constants", {}).items():
            if c.get("status") not in CONSTANT_STATUSES:
                sys.exit(f"kledg-rules.json: {rel} {name}: status must be one of {', '.join(CONSTANT_STATUSES)}")
            out.setdefault(rel, {})[name] = c
    return out


def stale_constants(rows):
    """Classified constants the scan no longer finds in their file."""
    found = {rel: set(consts) for rel, _, consts, _ in rows}
    return [f"{rel} {name}" for rel, names in classified_constants().items() for name in names if name not in found.get(rel, set())]


def coverage():
    rows = rule_modules()
    counts = defaultdict(int)
    for _, status, _, _ in rows:
        counts[status] += 1
    total = len(rows)
    done = total - sum(counts[k] for k in NOT_COVERED)
    classified = classified_constants()
    leftover = sum(1 for rel, st, c, _ in rows if st == "law" for n in c if n not in classified.get(rel, {}))
    kept = sum(1 for rel, st, c, _ in rows if st == "law" for n in c if n in classified.get(rel, {}))
    out = ["# Coverage of Kledg's rules by @kledg/law", ""]
    out += [
        "Written by `python3 -I compliance/matrix.py rules` from Kledg's `lib/` (tests left",
        "out). A rule module is a file that holds a constant named like a legal value",
        "(rate, threshold, ceiling, day count, scale) with a number in it, or that cites",
        "a text and computes on amounts or dates. Its status: it imports `@kledg/law`;",
        "a test compares it with `@kledg/law` (allowed for modules a client component",
        "imports); it is set by hand in `kledg-rules.json` (not suited, no rule); or it",
        "is local. A parity test checks a local copy and does not count: client code",
        "calls `@kledg/law` too, with named imports (one rule adds about 15 KB gzipped).",
        "The goal is no local module. A module that imports `@kledg/law` may still hold local",
        "constants: they are listed under it, and counted below unless `kledg-rules.json`",
        "classifies them (product, technical, labels, no-text: their status follows them).",
        "",
        f"**{done} of {total} rule modules covered ({(100 * done // total) if total else 100} %).** "
        f"{leftover} constants named like legal values remain in modules that call `@kledg/law`"
        f" ({kept} more classified as kept).",
        "",
        "| Status | Modules |",
        "|---|---|",
    ]
    out += [f"| {RULE_STATUSES[k]} | {counts[k]} |" for k in RULE_STATUSES if counts[k]]
    for key in ("local", "parity-server", "law", "parity", "not-suited", "no-rule"):
        part = [r for r in rows if r[1] == key]
        if not part:
            continue
        out += ["", f"## {RULE_STATUSES[key]}", ""]
        for rel, _, consts, note in part:
            line = f"- `{rel}`"
            if consts:
                kinds = classified.get(rel, {})
                named = [f"`{c}` ({kinds[c]['status']}: {kinds[c]['note']})" if c in kinds else f"`{c}`" for c in consts]
                line += ": " + ", ".join(named[:12]) + (f" and {len(named) - 12} more" if len(named) > 12 else "")
            if note:
                line += f" ({note})"
            out.append(line)
    return "\n".join(out) + "\n"


INVENTORY_JSON = os.path.join(REPORTS, "inventory.json")
INVENTORY_MD = os.path.join(REPORTS, "INVENTORY.md")
INV_DOMAINS = [
    ("accounting", "Accounting (PCG)"),
    ("fec", "Bookkeeping and FEC"),
    ("vat", "VAT"),
    ("corporate-tax", "Corporate tax"),
    ("local-taxes", "Local taxes"),
    ("forms", "Forms"),
    ("company-law", "Company law"),
    ("payroll", "Remuneration and payroll"),
    ("other", "Other"),
]
INV_STATUSES = [
    ("calls", "Calls @kledg/law"),
    ("partial", "Partly calls"),
    ("api-unused", "@kledg/law has it, unused"),
    ("missing", "Missing in @kledg/law"),
    ("not-suited", "Not suited"),
    ("no-rule", "No rule"),
]


def law_exports():
    """Names the installed @kledg/law exports (what Kledg can import): the
    declarations of its dist/*.d.ts, so the version Kledg pins; and each rule
    of a compiled Catala module, qualified by its module (Cgi_219.impotSurLesSocietes),
    from the re-exports of dist/modules/<Module>.d.ts."""
    names = set()
    dist = os.path.join(KLEDG, "node_modules", "@kledg", "law", "dist")
    if not os.path.isdir(dist):
        sys.exit(f"{dist} not found: pnpm install first")
    for d, _, fs in os.walk(dist):
        for f in fs:
            if f.endswith(".d.ts"):
                with open(os.path.join(d, f), encoding="utf-8") as h:
                    names.update(re.findall(r"^export\s+declare\s+(?:async\s+)?(?:function|const|class)\s+(\w+)", h.read(), re.M))
    modules = os.path.join(dist, "modules")
    if os.path.isdir(modules):
        for f in os.listdir(modules):
            if not f.endswith(".d.ts"):
                continue
            m = f[: -len(".d.ts")]
            with open(os.path.join(modules, f), encoding="utf-8") as h:
                src = h.read()
            for block in re.findall(r"^export\s+\{([^}]*)\}\s+from", src, re.M):
                names.update(f"{m}.{n.strip()}" for n in block.split(",") if n.strip())
            names.update(f"{m}.{n}" for n in re.findall(r"^export\s+declare\s+const\s+(\w+)", src, re.M))
    return names


# A compiled Catala module is a subpath named as its module, capitalised
# (@kledg/law/Cgi_219); the domains of the older API and valeurs are not.
LAW_MODULE = r"[A-Z][A-Za-z0-9_]*"


def law_imports(src):
    """Names a Kledg source imports (as values) from @kledg/law. A rule of a
    compiled Catala module is named with its module, Cgi_219.impotSurLesSocietes,
    whether the file imports it by name from the module's subpath
    (import { impotSurLesSocietes } from '@kledg/law/Cgi_219'), or uses it from
    the module imported as a namespace (import * as Is from '@kledg/law/Cgi_219',
    then Is.impotSurLesSocietes; or import { Cgi_219 } from '@kledg/law')."""
    names = set()
    for m in re.finditer(r"import\s+(type\s+)?\{([^}]*)\}\s*from\s*['\"]@kledg/law(?:/([^'\"]*))?['\"]", src):
        if m.group(1):
            continue
        sub = m.group(3)
        module = sub if sub and re.fullmatch(LAW_MODULE, sub) else None
        for n in m.group(2).split(","):
            n = n.strip()
            if n and not n.startswith("type "):
                parts = re.split(r"\s+as\s+", n)
                name, local = parts[0].strip(), parts[-1].strip()
                if module:
                    names.add(f"{module}.{name}")
                    continue
                names.add(name)
                # A module imported by name from the root: its rules as used.
                if not sub and re.fullmatch(LAW_MODULE, name) and "_" in name:
                    names.update(f"{name}.{u}" for u in re.findall(rf"\b{re.escape(local)}\.(\w+)", src))
    for m in re.finditer(rf"import\s+\*\s+as\s+(\w+)\s+from\s*['\"]@kledg/law/({LAW_MODULE})['\"]", src):
        local, module = m.group(1), m.group(2)
        names.update(f"{module}.{u}" for u in re.findall(rf"\b{re.escape(local)}\.(\w+)", src))
    return names


def cell(s):
    return str(s).replace("|", "\\|").replace("\n", " ")


def inventory():
    with open(INVENTORY_JSON, encoding="utf-8") as h:
        doc = json.load(h)
    rows = doc["rows"]
    k, l = doc["kledg"], doc["law"]
    out = [
        "# Inventory of the rules Kledg applies",
        "",
        "Every rule Kledg applies from a law text, an ANC/PCG norm or a DGFiP form,",
        "cited or not (thresholds, rates, account numbers, dates, deadlines, box",
        "mappings, rounding, form layouts, values in copy), and whether Kledg calls",
        "`@kledg/law` for it. COVERAGE.md counts modules by citations and named",
        "constants; this list also holds the rules Kledg applies without citing them.",
        "",
        f"Kledg `{k['branch']}` at `{k['commit']}` (pins @kledg/law {k['law_pinned']}), against",
        f"@kledg/law {l['version']} (`{l['commit']}`). Written by `python3 -I compliance/matrix.py",
        "inventory` from `inventory.json`, the file to edit; `matrix.py inventory-check`",
        "fails when a `calls` row's file no longer imports the function named.",
        "",
        "- **calls**: the file imports and calls the named function of `@kledg/law`.",
        "- **partial**: part from `@kledg/law`, the rest decided locally (the note says which).",
        "- **api-unused**: `@kledg/law` has the function; Kledg decides it locally here.",
        "- **missing**: no Catala yet; the note says what to write.",
        "- **not-suited**: doctrine that cannot be quoted, or a judgment call.",
        "- **no-rule**: a product choice or a UI limit that looks like a legal value.",
        "",
        f"**{len(rows)} rules: {sum(r['status'] == 'calls' for r in rows)} call `@kledg/law`.**",
        "",
        "| Domain | " + " | ".join(s for _, s in INV_STATUSES) + " | Total |",
        "|---|" + "---:|" * (len(INV_STATUSES) + 1),
    ]
    for d, title in INV_DOMAINS:
        part = [r for r in rows if r["domain"] == d]
        if part:
            out.append(f"| [{title}](#{re.sub(r'[^a-z0-9 -]', '', title.lower()).replace(' ', '-')}) | " + " | ".join(str(sum(r["status"] == s for r in part)) for s, _ in INV_STATUSES) + f" | {len(part)} |")
    out.append("| **Total** | " + " | ".join(f"**{sum(r['status'] == s for r in rows)}**" for s, _ in INV_STATUSES) + f" | **{len(rows)}** |")
    bugs = [r for r in rows if r.get("bug")]
    if bugs:
        out += ["", "## Differences from the text", "", "Where Kledg's value or logic differs from the text in force (\"suspect\": not settled).", ""]
        out += [f"- {r['id']} `{r['file']}:{r['line']}`: {r['bug']}" for r in bugs]
    for d, title in INV_DOMAINS:
        part = [r for r in rows if r["domain"] == d]
        if not part:
            continue
        out += ["", f"## {title}", "", "| Id | Kledg | Rule | Source | Status | @kledg/law | Note |", "|---|---|---|---|---|---|---|"]
        for r in part:
            where = f"`{r['file']}:{r['line']}`" + (f" `{r['symbol']}`" if r.get("symbol") else "")
            source = cell(r["source"]) + ("" if r.get("cited") else " (not cited)")
            law = ", ".join(f"`{n}`" for n in r.get("law", []))
            note = cell(r.get("note", "")) + (" **Differs: see above.**" if r.get("bug") else "")
            out.append(f"| {r['id']} | {where} | {cell(r['rule'])} | {source} | {r['status']} | {law} | {note} |")
    return "\n".join(out) + "\n"


def inventory_check():
    with open(INVENTORY_JSON, encoding="utf-8") as h:
        rows = json.load(h)["rows"]
    errors, warnings = [], []
    exported = law_exports()
    statuses, domains = {s for s, _ in INV_STATUSES}, {d for d, _ in INV_DOMAINS}
    ids = set()
    for r in rows:
        tag = f"{r['id']} {r['file']}"
        if r["id"] in ids:
            errors.append(f"{tag}: id used twice")
        ids.add(r["id"])
        if r["status"] not in statuses or r["domain"] not in domains:
            errors.append(f"{tag}: status {r['status']!r} or domain {r['domain']!r} unknown")
        for n in r.get("law", []):
            if n not in exported:
                errors.append(f"{tag}: @kledg/law exports no {n}")
        path = os.path.join(KLEDG, r["file"])
        # A rule Kledg no longer applies keeps its row, with the commit that removed it.
        if not os.path.exists(path):
            if not (r["status"] == "no-rule" and r.get("removed_in")):
                errors.append(f"{tag}: no such file in Kledg")
            continue
        with open(path, encoding="utf-8") as h:
            imported = law_imports(h.read())
        if r["status"] == "calls":
            if not r.get("law"):
                errors.append(f"{tag}: a calls row names no function")
            for n in r.get("law", []):
                if n not in imported:
                    errors.append(f"{tag}: calls {n}, which the file no longer imports from @kledg/law")
        elif r["status"] in ("api-unused", "missing"):
            now = [n for n in r.get("law", []) if n in imported]
            if now:
                warnings.append(f"{tag}: {r['status']} but the file now imports {', '.join(now)} (calls or partial?)")
    with open(INVENTORY_MD, encoding="utf-8") as h:
        if h.read() != inventory():
            errors.append("INVENTORY.md is not up to date: python3 -I compliance/matrix.py inventory")
    for w in warnings:
        print(f"warning: {w}")
    if errors:
        sys.exit("\n".join(errors))
    print(f"inventory.json: {len(rows)} rows, {sum(r['status'] == 'calls' for r in rows)} calls rows import their functions")


def inventory_promote():
    """Move api-unused and missing rows whose file now imports every function the row
    names to calls, and those importing some of them to partial. A row that names no
    function, and a partial row, are left alone: a person must read the code."""
    with open(INVENTORY_JSON, encoding="utf-8") as h:
        data = json.load(h)
    moved = {"calls": 0, "partial": 0}
    for r in data["rows"]:
        names = r.get("law", [])
        # A partial row already imports its functions: what keeps it partial is a
        # local copy of the rule, which only a reading of the code can clear.
        if r["status"] not in ("api-unused", "missing") or not names:
            continue
        path = os.path.join(KLEDG, r["file"])
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as h:
            imported = law_imports(h.read())
        have = [n for n in names if n in imported]
        status = "calls" if len(have) == len(names) else "partial" if have else r["status"]
        if status != r["status"] and not (status == "partial" and r["status"] == "partial"):
            r["status"] = status
            moved[status] += 1
    head = [f' "{k}": {json.dumps(v, ensure_ascii=False)},' for k, v in data.items() if k != "rows"]
    body = ",\n".join("  " + json.dumps(r, ensure_ascii=False) for r in data["rows"])
    with open(INVENTORY_JSON, "w", encoding="utf-8") as h:
        h.write("{\n" + "\n".join(head) + '\n "rows": [\n' + body + "\n ]\n}\n")
    print(f"inventory.json: {moved['calls']} rows moved to calls, {moved['partial']} to partial")


def short(text):
    return {CGI: "CGI", PCG: "PCG", "Livre des procédures fiscales": "LPF", "Code des impositions sur les biens et services": "CIBS"}.get(text, text.replace("Code général des impôts, annexe", "CGI ann."))


def natural(s):
    return [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", s)]


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd in ("matrix", "check") and not os.path.isdir(os.path.join(LAW, "codes")):
        sys.exit(f"{LAW} is not a checkout of kledghq/law (LAW_REPO)")
    if cmd == "matrix":
        with open(OUT, "w", encoding="utf-8") as h:
            h.write(matrix())
        print(f"MATRIX.md written from {KLEDG}")
    elif cmd == "check":
        with open(OUT, encoding="utf-8") as h:
            if h.read() != matrix():
                sys.exit("MATRIX.md is not up to date: python3 -I compliance/matrix.py matrix")
        print("MATRIX.md up to date")
    elif cmd == "rules":
        with open(COVERAGE, "w", encoding="utf-8") as h:
            h.write(coverage())
        print(f"COVERAGE.md written from {KLEDG}")
    elif cmd == "rules-check":
        stale = stale_constants(rule_modules())
        if stale:
            sys.exit("kledg-rules.json classifies constants the scan no longer finds: " + ", ".join(stale))
        with open(COVERAGE, encoding="utf-8") as h:
            if h.read() != coverage():
                sys.exit("COVERAGE.md is not up to date: python3 -I compliance/matrix.py rules")
        print("COVERAGE.md up to date")
    elif cmd == "inventory":
        with open(INVENTORY_MD, "w", encoding="utf-8") as h:
            h.write(inventory())
        print("INVENTORY.md written from inventory.json")
    elif cmd == "inventory-check":
        inventory_check()
    elif cmd == "inventory-promote":
        inventory_promote()
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
