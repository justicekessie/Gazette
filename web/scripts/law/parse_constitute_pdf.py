#!/usr/bin/env python3
"""
Turn a Constitute Project PDF of Ghana's Constitution into Ghazette's law-library JSON.

Usage:  python3 scripts/law/parse_constitute_pdf.py ghana.pdf data/law/constitution-1992.json

Reads word positions (pdftotext -bbox-layout, from poppler-utils) so that:
  - Constitute's topic tags in the left margin, and page headers and footers, are dropped;
  - each line's text column gives its level, and the label gives its kind:
      numbers -> clauses (1), letters -> paragraphs (a), roman numerals -> sub-paragraphs (i).
The text itself is copied as it is, including the source's own typing errors: those are fixed in the
app by a reviewer, against the official print, with each correction recorded.
"""
import hashlib, html, json, re, subprocess, sys, tempfile, os

SRC, OUT = sys.argv[1], sys.argv[2]
BODY_FIRST_PAGE, TOPIC_INDEX_PAGE = 7, 109
MARGIN_X = 150            # left of this: Constitute's topic tags
TOP_Y, BOTTOM_Y = 30, 750  # outside: running header and footer
COLUMNS = [191.2, 219.4, 247.6, 275.8]  # text columns: article text, clause, paragraph, sub-paragraph

ROMAN = {"i","ii","iii","iv","v","vi","vii","viii","ix","x","xi","xii","xiii","xiv","xv","xvi","xvii","xviii","xix","xx"}

def lines_of(pdf):
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, "b.html")
        subprocess.run(["pdftotext", "-enc", "UTF-8", "-bbox-layout", pdf, out], check=True)
        h = open(out, encoding="utf-8").read()
    rows = []
    for pi, (_, pb) in enumerate(re.findall(r"<page (.*?)>(.*?)</page>", h, re.S), 1):
        if pi < BODY_FIRST_PAGE or pi >= TOPIC_INDEX_PAGE:
            continue
        for la, lw in re.findall(r"<line (.*?)>(.*?)</line>", pb, re.S):
            a = dict(re.findall(r'(\w+)="([^"]+)"', la))
            x, y = float(a["xMin"]), float(a["yMin"])
            if x < MARGIN_X or y < TOP_Y or y > BOTTOM_Y:
                continue
            words = [html.unescape(w) for w in re.findall(r">([^<]*)</word>", lw)]
            rows.append({"page": pi, "x": x, "y": y, "t": " ".join(words).strip()})
    return rows

def column(x):
    """The text column a line belongs to. Labels are right-aligned, so a label line starts a little left of its column."""
    if x < 200: return 0
    if x < 225: return 1
    if x < 255: return 2
    return 3

def is_heading_caps(t):
    return bool(re.search(r"[A-Z]", t)) and not re.search(r"[a-z]", t)

def build(rows):
    items, cur, blk = [], None, None
    chapter = part = None
    last_heading = None
    def new_item(kind, **kw):
        nonlocal cur, blk
        cur = {"kind": kind, "blocks": [], **kw}
        items.append(cur)
        blk = None
        return cur
    prev = None
    for r in rows:
        t, x = r["t"], r["x"]
        if not t:
            continue
        col = column(x)
        # Chapter titles are set larger, so their wrapped lines sit about 20 points apart.
        same_flow = prev is not None and prev["page"] == r["page"] and 0 < r["y"] - prev["y"] < 24
        # Headings wrap onto a second line in capitals.
        if last_heading is not None and col == 0 and same_flow and is_heading_caps(t) and not re.match(r"^\d+\.", t):
            last_heading["heading"] += " " + t
            prev = r
            continue
        last_heading = None
        m = re.match(r"^CHAPTER (\d+)\. (.+)$", t)
        if col == 0 and m:
            chapter = m.group(1); part = None
            last_heading = new_item("chapter", num=chapter, heading=m.group(2), eid=f"chp_{chapter}")
            prev = r; continue
        m = re.match(r"^(?:Part|PART) ([IVX]+)\. (.+)$", t)
        if col == 0 and m:
            part = m.group(1)
            pid = f"{chapter.replace('sch', 'sch_')}__part_{part}" if chapter and chapter.startswith("sch") else f"chp_{chapter}__part_{part}"
            last_heading = new_item("part", num=part, heading=m.group(2), eid=pid)
            prev = r; continue
        m = re.match(r"^(FIRST|SECOND|THIRD|FOURTH) SCHEDULE\. (.+)$", t)
        if col == 0 and m:
            n = ["FIRST", "SECOND", "THIRD", "FOURTH"].index(m.group(1)) + 1
            chapter = f"sch{n}"; part = None
            last_heading = new_item("schedule", num=str(n), heading=f"{m.group(1).title()} Schedule. {m.group(2)}", eid=f"sch_{n}")
            prev = r; continue
        if t == "Preamble" and col == 0 and not items:
            new_item("preamble", heading="Preamble", eid="preamble")
            prev = r; continue
        m = re.match(r"^(\d+[A-Z]?)\. (.+)$", t)
        if col == 0 and m and is_heading_caps(m.group(2)):
            n = m.group(1)
            if chapter and chapter.startswith("sch"):
                last_heading = new_item("section", num=n, heading=m.group(2), eid=f"{chapter.replace('sch', 'sch_')}__sec_{n}")
            else:
                last_heading = new_item("article", num=n, heading=m.group(2), eid=f"art_{n}")
            prev = r; continue
        # Body text. A label sits just left of the column its text starts in, so the column gives the nesting;
        # the label is shown as written, in brackets: (1), (a), (i).
        if re.match(r"^([0-9]+|[a-z]{1,2}|[ivx]{1,5})\.$", t):
            # A clause number repeated alone at the top of a page, where a clause runs over: not text.
            prev = r; continue
        lab = re.match(r"^([0-9]+|[a-z]{1,2}|[ivx]{1,5})\. (.*)$", t)
        gap = prev is not None and prev["page"] == r["page"] and r["y"] - prev["y"] > 15
        if lab and col >= 1:
            blk = {"level": col, "label": lab.group(1), "text": lab.group(2)}
            cur["blocks"].append(blk)
        elif blk is not None and col >= blk["level"] and not (col == 0 and gap):
            blk["text"] = join(blk["text"], t)
        else:
            # Text back at a shallower column ends the list above it ("commits the offence of …"),
            # and a gap between lines of plain text starts a new paragraph.
            blk = {"level": col, "label": None, "text": t}
            cur["blocks"].append(blk)
        prev = r
    return items

def same_flow_or_next(prev, r):
    return True

def join(a, b):
    if a.endswith("-") and not a.endswith(" -"):
        return a + b
    return a + " " + b

def nest_info(items):
    out, chapter, part = [], None, None
    for i, it in enumerate(items):
        if it["kind"] in ("chapter", "schedule"): chapter, part = it["eid"], None
        if it["kind"] == "part": part = it["eid"]
        parent = None
        if it["kind"] == "part": parent = chapter
        elif it["kind"] in ("article", "section"): parent = part or chapter
        text = " ".join(b["text"] for b in it["blocks"])
        out.append({"order": i, "eid": it["eid"], "kind": it["kind"], "num": it.get("num"), "heading": it.get("heading"), "parent": parent, "blocks": it["blocks"], "text": text})
    return out

rows = lines_of(SRC)
items = nest_info(build(rows))
raw = open(SRC, "rb").read()
doc = {
    "work": {
        "slug": "constitution", "kind": "constitution",
        "title": "Constitution of the Republic of Ghana, 1992", "shortTitle": "the Constitution",
        "citation": "1992 Constitution", "frbr": "/akn/gh/act/1992/constitution",
    },
    "version": {
        "asAtLabel": "As amended to 1996",
        "sourceName": "Constitute Project (constituteproject.org), “Ghana's Constitution of 1992 with Amendments through 1996”",
        "sourceUrl": "https://www.constituteproject.org/constitution/Ghana_1996.pdf?lang=en",
        "sourceSha256": hashlib.sha256(raw).hexdigest(),
        "sourceNote": "Generated by Constitute from the Comparative Constitutions Project. Unofficial: the authoritative text is the official print.",
    },
    "provisions": items,
}
json.dump(doc, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
kinds = {}
for it in items: kinds[it["kind"]] = kinds.get(it["kind"], 0) + 1
print(json.dumps(kinds), "provisions:", len(items))
