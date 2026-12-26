#!/usr/bin/env python3
"""
Turn the PDF of a Ghanaian Act into Ghazette's law-library JSON.

Usage:  python3 scripts/law/parse_act_pdf.py <pdf> <slug> <out.json>
        (the slug picks the source's settings in scripts/law/acts.json)

Reads the text in reading order (pdftotext, from poppler-utils). Sections are found in number order in the body;
their headings and the Act's group headings come from the Act's own arrangement (contents) list. Two layouts:
  margin-headings   the official print: a section's heading sits on the line above "N. (1) ..."
  inline-headings   Laws.Africa: "N. Heading" on its own line, the text below
Subsection (1), paragraph (a) and sub-paragraph (i) markers become labelled blocks. Markers that are references
("subsection (1)", "paragraphs (a) to (c)", "section 18 (1)") stay in the text. The words are not changed, except
that typographic ligatures (ﬁ, ﬂ) are written as plain letters.
"""
import hashlib, json, re, subprocess, sys, tempfile, os

PDF, SLUG, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
CFG = json.load(open(os.path.join(os.path.dirname(__file__), "acts.json")))[SLUG]

def text_of(pdf):
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, "t.txt")
        subprocess.run(["pdftotext", "-enc", "UTF-8", pdf, out], check=True, stderr=subprocess.DEVNULL)
        t = open(out, encoding="utf-8").read()
    return t.replace("\ufb01", "fi").replace("\ufb02", "fl").replace("\ufb00", "ff").replace("\ufb03", "ffi").replace("\ufb04", "ffl").replace("\x0c", "\n")

norm = lambda s: re.sub(r"\s+", " ", s).strip()
lines = [l.rstrip() for l in text_of(PDF).split("\n")]

# ---- the arrangement: section headings and group headings ----
heads, groups, group_of = {}, [], {}
if CFG["profile"] == "inline-headings":
    arr = [l for l in lines[: next(i for i, l in enumerate(lines) if l.startswith(CFG["bodyStart"]))] if "...." in l]
    cur = None
    for l in arr:
        t = norm(re.sub(r"\s*\.{3,}.*$", "", l))
        m = re.match(r"^(\d+)\.?\s+(.+)$", t)
        if m: heads[int(m.group(1))] = m.group(2); group_of[int(m.group(1))] = cur
        elif t and t not in ("Schedule", "Contents"): groups.append(t); cur = t
else:
    a = next(i for i, l in enumerate(lines) if l.strip() == "ARRANGEMENT OF SECTIONS")
    b = next(i for i, l in enumerate(lines) if i > a and l.strip() == "SCHEDULE")
    cur, last = None, None
    running_head = norm(CFG["work"]["title"].split(" (")[0])
    for l in lines[a + 1 : b]:
        t = norm(l)
        if not t or t == "Section" or t == running_head or re.match(r"^\d{1,3}$", t): continue
        m = re.match(r"^(\d+)\.\s+(.+)$", t)
        if m: last = int(m.group(1)); heads[last] = m.group(2); group_of[last] = cur
        elif t[0].islower() and last: heads[last] += " " + t  # a heading wrapped onto a second line
        else: groups.append(t); cur = t
last_section = max(heads)

# ---- the body, without page furniture ----
start = next(i for i, l in enumerate(lines) if l.startswith(CFG["bodyStart"])) + 1
end = next((i for i, l in enumerate(lines) if CFG["bodyEnd"] and l.startswith(CFG["bodyEnd"])), len(lines))
FURNITURE = [r"^By Laws\.Africa and contributors", r"^Right to Information Act, 2019 \(Act 989 of 2019\)$", r"^Ghana$", r"^\d{1,3}$", r"^[ivx]+$"]
body = [l for l in lines[start:end] if not any(re.match(p, l.strip()) for p in FURNITURE)]

# Long title.
lt_from = next(i for i, l in enumerate(lines) if l.startswith(CFG["longTitle"][0]))
lt_to = next((i for i, l in enumerate(lines) if CFG["longTitle"][1] and l.startswith(CFG["longTitle"][1])), None)
if lt_to is None:  # Laws.Africa: the long title runs to the first blank line
    lt_to = next(i for i in range(lt_from, len(lines)) if not lines[i].strip())
long_title = norm(" ".join(lines[lt_from:lt_to]))
if CFG["profile"] == "inline-headings":
    # The long title sits inside the body window; drop it from the body.
    body = body[next(i for i, l in enumerate(body) if l.startswith(CFG["longTitle"][0])):]
    while body and not body[0].strip() == "": body.pop(0)

from difflib import SequenceMatcher
def take_heading(tail, expected):
    """Remove the heading printed at the end of the previous section's lines; it may differ slightly from the arrangement."""
    while tail and not tail[-1].strip(): tail.pop()
    best, bk = 0.0, 0
    for k in range(1, 4):
        if len(tail) < k: break
        chunk = tail[-k:]
        if any(re.search(r"[.;:]$", c.strip()) for c in chunk): break  # headings carry no sentence punctuation
        r = SequenceMatcher(None, norm(" ".join(chunk)).lower(), norm(expected).lower()).ratio()
        if r > best: best, bk = r, k
    if best >= 0.6:
        got = norm(" ".join(tail[-bk:])); del tail[-bk:]
        while tail and not tail[-1].strip(): tail.pop()
        return got
    return None

# ---- split into sections, in number order ----
sections, groups_seen, schedule_lines = [], [], []
cur, n = None, 1
group_set = {norm(g) for g in groups}
pending_group = None
for raw in body:
    t = raw.strip()
    if CFG["profile"] == "inline-headings" and t == "Schedule" and n > last_section:
        cur = None; schedule_lines = []; sections.append({"schedule": True, "lines": schedule_lines}); continue
    if sections and sections[-1].get("schedule"):
        schedule_lines.append(t); continue
    m = re.match(rf"^{n}\.?\s+(.*)$", t)
    if m:
        rest = m.group(1)
        if CFG["profile"] == "inline-headings":
            heading, first = rest, ""
        else:
            heading, first = heads.get(n, ""), rest
            # The heading (and maybe a group heading) are the last lines gathered for the previous section.
            if cur is not None:
                tail = cur["lines"]
                body_heading = take_heading(tail, heading)
                if body_heading: heading = body_heading  # the heading as printed beside the section
                if group_of.get(n) and group_of.get(n) != group_of.get(n - 1):
                    take_heading(tail, group_of[n])
        # The arrangement says which group each section belongs to; it is the authoritative list.
        g = group_of.get(n)
        cur = {"num": n, "heading": heading, "lines": [first] if first else [], "group": g}
        pending_group = None
        sections.append(cur); n += 1
        continue
    if cur is None:
        if norm(t) in group_set: pending_group = norm(t)
        continue
    if CFG["profile"] == "inline-headings" and norm(t) in group_set:
        continue  # group headings print between sections; the arrangement already says which section starts each
    cur["lines"].append(t)

for s in sections:
    if not s.get("schedule"): s["group_live"] = s["group"]

# ---- markers inside a section's text ----
REF_WORDS = {"subsection", "subsections", "section", "sections", "paragraph", "paragraphs", "subparagraph", "subparagraphs",
             "sub-paragraph", "sub-paragraphs", "article", "articles", "clause", "clauses"}
ROMAN = {"i","ii","iii","iv","v","vi","vii","viii","ix","x","xi","xii","xiii","xiv","xv"}
MARK = re.compile(r"\((\d+[A-Z]?|[a-z]{1,2}|[ivx]{1,5})\)")

def kind_of(label):
    return "num" if label[0].isdigit() else ("roman" if label in ROMAN and label not in ("i", "v", "x") else "letter")

def is_marker(text, m):
    before = text[: m.start()].rstrip()
    after = text[m.end():]
    if after and not after.startswith(" ") and not after.startswith("\n"): return False  # "18(1)(g)"
    if not before: return True
    if re.search(r"\((\d+[A-Z]?|[a-z]{1,2}|[ivx]{1,5})\),?$", before): return False  # "18 (1), (g)": a reference
    words = re.findall(r"[A-Za-z0-9\-]+|[;,:.\u2013\u2014\-]", before[-80:])
    if not words: return True
    w = words[-1].lower()
    if w in REF_WORDS or re.match(r"^\d+[a-z]?$", w): return False
    if w in ("and", "or", "to") and len(words) > 1:
        prev = before[: before.lower().rstrip().rfind(w)].rstrip()
        pm = re.search(r"\((\d+[A-Z]?|[a-z]{1,2}|[ivx]{1,5})\),?$", prev)
        # "(1) and (2)", "(g) and (h)" continue a reference; "subsection (1), and (b) the ..." starts a new item.
        return not (pm and kind_of(pm.group(1)) == kind_of(m.group(1)))
    return True

def pair_columns(lines):
    """Where labels print in a column ((e) (f) (g) on their own lines) and their items follow, put each label back on its item."""
    ls = [l for l in lines if l.strip()]
    out, i = [], 0
    while i < len(ls):
        j = i
        while j < len(ls) and re.fullmatch(r"\((\d+[A-Z]?|[a-z]{1,2}|[ivx]{1,5})\)", ls[j].strip()): j += 1
        k = j - i
        if k >= 2 and j + k <= len(ls) and not any(re.match(r"^\(", ls[j + q].strip()) for q in range(k)):
            out += [f"{ls[i + q].strip()} {ls[j + q].strip()}" for q in range(k)]
            i = j + k
        else:
            out.append(ls[i]); i += 1
    return out

REJOINED = []
def rejoin(text):
    """Words the source split across lines ("con- sent") are rejoined; each one is listed for the reviewer."""
    def fix(m):
        REJOINED.append(f"{m.group(1)}-{m.group(2)} → {m.group(1)}{m.group(2)} (section {CURRENT[0]})")
        return m.group(1) + m.group(2)
    return re.sub(r"\b([a-z]{2,})- ([a-z]{2,})\b", fix, text)

def blocks_of(lines):
    text = rejoin(norm(" ".join(pair_columns(lines))))
    if not text: return []
    cuts = [m for m in MARK.finditer(text) if is_marker(text, m)]
    out, last_letter = [], None
    pos = 0
    def push(label, kind, body):
        body = body.strip()
        if body or label: out.append({"kind": kind, "label": label, "text": body})
    lead = text[: cuts[0].start()] if cuts else text
    if lead.strip(): push(None, "text", lead)
    for i, m in enumerate(cuts):
        label = m.group(1)
        seg = text[m.end(): cuts[i + 1].start() if i + 1 < len(cuts) else len(text)]
        if label[0].isdigit(): kind = "num"
        elif label in ROMAN:
            follows = {"i": "h", "v": "u", "x": "w"}.get(label)
            kind = "letter" if follows and last_letter == follows else "roman"
        else: kind = "letter"
        if kind == "letter": last_letter = label
        if kind == "num": last_letter = None
        push(label, kind, seg)
    for b in [b for b in out if b["label"] and not b["text"]]:
        NOTES.append(f"section {CURRENT[0]}: the source prints the label ({b['label']}) with no text after it")
    out = [b for b in out if not (b["label"] and not b["text"])]
    kinds = [k for k in ("num", "letter", "roman") if any(b["kind"] == k for b in out)]
    level = {k: i + 1 for i, k in enumerate(kinds)}
    return [{"level": level.get(b["kind"], 0) if b["label"] else 0, "label": b["label"], "text": b["text"]} for b in out]

NOTES, CURRENT = [], [None]

# ---- provisions ----
provisions, order = [], 0
def add(**p):
    global order
    p.setdefault("parent", None); p["order"] = order; order += 1
    p["text"] = " ".join(b["text"] for b in p["blocks"])
    provisions.append(p)
add(eid="longtitle", kind="longtitle", num=None, heading="Long title", blocks=[{"level": 0, "label": None, "text": long_title}])
group_eid, gi = None, 0
for s in sections:
    if s.get("schedule"):
        add(eid="sch", kind="schedule", num=None, heading="Schedule", blocks=[])
        parts, curp = [], None
        for l in s["lines"]:
            m = re.match(r"^Part ([A-Z])\s*[–-]\s*(.+)$", l)
            if m: curp = {"num": m.group(1), "heading": m.group(2), "lines": []}; parts.append(curp)
            elif curp is not None and l: curp["lines"].append(l)
            elif curp is not None and not l and curp["lines"] and curp["lines"][-1] != "": curp["lines"].append("")
        for p in parts:
            paras, buf = [], []
            for l in p["lines"] + [""]:
                if l: buf.append(l)
                elif buf: paras.append(norm(" ".join(buf))); buf = []
            add(eid=f"sch__part_{p['num']}", kind="section", num=p["num"], heading=p["heading"], parent="sch", blocks=[{"level": 0, "label": None, "text": x} for x in paras])
        continue
    if s["group_live"] and (not provisions or provisions[-1]["kind"] != "part" or provisions[-1]["heading"] != s["group_live"]):
        if group_eid is None or [p for p in provisions if p["eid"] == group_eid][0]["heading"] != s["group_live"]:
            gi += 1; group_eid = f"part_{gi}"
            add(eid=group_eid, kind="part", num=None, heading=s["group_live"], blocks=[])
    CURRENT[0] = s["num"]
    add(eid=f"sec_{s['num']}", kind="section", num=str(s["num"]), heading=s["heading"], parent=group_eid, blocks=blocks_of(s["lines"]))

raw = open(PDF, "rb").read()
version = {**CFG["version"], "sourceSha256": hashlib.sha256(raw).hexdigest()}
if REJOINED:
    NOTES.append(f"{len(REJOINED)} words split across lines in the source were rejoined: " + ", ".join(REJOINED))
if NOTES:
    version["sourceNote"] = (version.get("sourceNote", "") + " Points the import could not settle, to check against the print: " + "; ".join(NOTES) + ".").strip()
doc = {"work": CFG["work"], "version": version, "provisions": provisions}
json.dump(doc, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
secs = [p for p in provisions if p["kind"] == "section" and p["parent"] != "sch"]
nums = [int(p["num"]) for p in secs]
print(f"{SLUG}: {len(secs)} sections ({nums[0]}–{nums[-1]}), {sum(1 for p in provisions if p['kind']=='part')} group headings, schedule parts {sum(1 for p in provisions if p['parent']=='sch')}")
missing = sorted(set(range(1, last_section + 1)) - set(nums))
print("  notes:", [n[:160] for n in NOTES] or "none")
print("  missing sections:", missing or "none", "| sections with no text:", [p["num"] for p in secs if not p["blocks"]] or "none")
