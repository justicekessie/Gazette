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
SOURCE = sys.argv[4] if len(sys.argv) > 4 else PDF  # the file the text came from, for its fingerprint
CFG = json.load(open(os.path.join(os.path.dirname(__file__), "acts.json")))[SLUG]

def text_of(pdf):
    if pdf.endswith(".txt"):  # text read from page images by OCR beforehand (see ocr_pdf.sh)
        t = open(pdf, encoding="utf-8").read()
        return t.replace("\ufb01", "fi").replace("\ufb02", "fl").replace("\x0c", "\n")
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, "t.txt")
        subprocess.run(["pdftotext", "-enc", "UTF-8", pdf, out], check=True, stderr=subprocess.DEVNULL)
        t = open(out, encoding="utf-8").read()
    return t.replace("\ufb01", "fi").replace("\ufb02", "fl").replace("\ufb00", "ff").replace("\ufb03", "ffi").replace("\ufb04", "ffl").replace("\x0c", "\n")

norm = lambda s: re.sub(r"\s+", " ", s).strip()
NOTES, CURRENT = [], [None]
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
elif CFG["profile"] == "ocr-margin":
    # OCR loses numbers in the arrangement, so it only supplies the group headings (lines without a number or a stray dot).
    a = next(i for i, l in enumerate(lines) if l.strip() == "ARRANGEMENT OF SECTIONS")
    b = next(i for i, l in enumerate(lines) if i > a and l.strip() == "SCHEDULE")
    heads_of = CFG.get("runningHeads", [])
    for l in lines[a + 1 : b]:
        t = norm(l)
        if not t or t == "Section" or t in heads_of or re.match(r"^[\dlI|.]", t) or re.match(r"^\d{1,3}$", t): continue
        # Group headings capitalise every main word ("Search and Seizure of Tainted Property"); a section heading
        # whose number OCR lost does not ("General immunity").
        main = [w for w in re.findall(r"[A-Za-z]+", t) if len(w) > 3]
        if re.match(r"^[A-Z]", t) and main and all(w[0].isupper() for w in main): groups.append(t)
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
last_section = max(heads) if heads else 10_000

# ---- the body, without page furniture ----
start = next(i for i, l in enumerate(lines) if l.startswith(CFG["bodyStart"])) + 1
end = next((i for i, l in enumerate(lines) if CFG["bodyEnd"] and l.startswith(CFG["bodyEnd"])), len(lines))
FURNITURE = [r"^By Laws\.Africa and contributors", r"^Right to Information Act, 2019 \(Act 989 of 2019\)$", r"^Ghana$", r"^\d{1,3}$", r"^[ivx]+$"]
HEADS = set(CFG.get("runningHeads", []))
body = [l for l in lines[start:end] if not any(re.match(p, l.strip()) for p in FURNITURE) and l.strip() not in HEADS]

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
def ocr_number(tok):
    return tok.replace("l", "1").replace("I", "1").replace("|", "1").replace("O", "0")
# Lines that look like the start of a section in OCR text: a number, then a capital or a bracket.
STARTS = []
for i_, l_ in enumerate(body):
    mm = re.match(r"^([\dlI|O]{1,3})[.,]\s+([‘'’]?[A-Z(“\"].*)$", l_.strip())
    if mm: STARTS.append((i_, ocr_number(mm.group(1))))
def ocr_start(bi, t, n):
    """The text after a section number in OCR text, if this line starts section n; allows one misread digit."""
    mm = re.match(r"^([\dlI|O]{1,3})[.,]\s+(.*)$", t)
    if not mm or not re.match(r"^[‘'’]?[A-Z(“\"]", mm.group(2)): return None
    num = ocr_number(mm.group(1))
    if num == str(n):
        if mm.group(1) != str(n): NOTES.append(f"section {n}: its number was read as “{mm.group(1)}.”")
        return re.sub(r"^[‘'’]\s*", "", mm.group(2))
    if len(num) == len(str(n)) and sum(a != b for a, b in zip(num, str(n))) == 1:
        ahead = [k for (j, k) in STARTS if j > bi and k in (str(n), str(n + 1))]
        if ahead and ahead[0] == str(n + 1):
            NOTES.append(f"section {n}: its number was read as “{mm.group(1)}.”")
            return re.sub(r"^[‘'’]\s*", "", mm.group(2))
    return None

PRE = []
for bi, raw in enumerate(body):
    t = raw.strip()
    if (CFG["profile"] == "inline-headings" and t == "Schedule" and n > last_section) or (CFG["profile"] == "ocr-margin" and t == "SCHEDULE" and n > 1):
        cur = None; schedule_lines = []; sections.append({"schedule": True, "lines": schedule_lines}); continue
    if sections and sections[-1].get("schedule"):
        schedule_lines.append(t); continue
    m = re.match(rf"^{n}\.?\s+(.*)$", t)
    if CFG["profile"] == "ocr-margin":
        rest = ocr_start(bi, t, n)
        m = re.match(r"^(.*)$", rest) if rest is not None else None
    if m:
        rest = m.group(1)
        if CFG["profile"] == "inline-headings":
            heading, first = rest, ""
        else:
            heading, first = heads.get(n, ""), rest
            if CFG["profile"] == "ocr-margin":
                # No arrangement to go by: the heading is the last unpunctuated line(s) before the number,
                # and a group heading above it is recognised from the arrangement's group headings.
                tail = cur["lines"] if cur is not None else PRE
                while tail and not tail[-1].strip(): tail.pop()
                got = []
                while tail and len(got) < 3 and tail[-1].strip() and not re.search(r"[^\s][.;:,)]$", tail[-1].strip()) and not re.match(r"^\(", tail[-1].strip()):
                    got.insert(0, re.sub(r"\s+[.,]$", "", tail.pop().strip()))
                    while tail and not tail[-1].strip(): tail.pop()
                # A group heading may sit anywhere among these lines (an unfinished last line of the previous section
                # can come before it): look at each line, and give back anything above the group heading.
                score = lambda x: max((SequenceMatcher(None, norm(x).lower(), g.lower()).ratio() for g in group_set), default=0)
                gi_ = next((k for k in range(len(got)) if score(got[k]) >= 0.9 or (k + 1 < len(got) and score(got[k] + " " + got[k + 1]) >= 0.9)), None)
                if gi_ is not None:
                    two = gi_ + 1 < len(got) and score(got[gi_] + " " + got[gi_ + 1]) > score(got[gi_])
                    read_ = norm(" ".join(got[gi_: gi_ + (2 if two else 1)]))
                    # Use the arrangement's spelling of the group heading: OCR garbles different words in each place.
                    pending_group = max(group_set, key=lambda g: SequenceMatcher(None, read_.lower(), g.lower()).ratio())
                    tail.extend(got[:gi_])
                    got = got[gi_ + (2 if two else 1):]
                elif len(got) > 1:
                    tail.extend(got[:-1]); got = got[-1:]
                heading = re.sub(r"\s+[;:,.]$", "", norm(" ".join(got))) or heading
            # The heading (and maybe a group heading) are the last lines gathered for the previous section.
            if cur is not None and CFG["profile"] != "ocr-margin":
                tail = cur["lines"]
                body_heading = take_heading(tail, heading)
                if body_heading: heading = body_heading  # the heading as printed beside the section
                if group_of.get(n) and group_of.get(n) != group_of.get(n - 1):
                    take_heading(tail, group_of[n])
        # The arrangement says which group each section belongs to; it is the authoritative list.
        g = group_of.get(n) if CFG["profile"] != "ocr-margin" else pending_group
        cur = {"num": n, "heading": heading, "lines": [first] if first else [], "group": g}
        pending_group = None
        sections.append(cur); n += 1
        continue
    if cur is None:
        if CFG["profile"] == "ocr-margin":
            PRE.append(t); continue
        if norm(t) in group_set: pending_group = norm(t)
        continue
    if CFG["profile"] == "inline-headings" and norm(t) in group_set:
        continue  # group headings print between sections; the arrangement already says which section starts each
    cur["lines"].append(t)

carry = None
for s in sections:
    if s.get("schedule"): continue
    if CFG["profile"] == "ocr-margin":
        carry = s["group"] or carry; s["group_live"] = carry
    else:
        s["group_live"] = s["group"]

# ---- markers inside a section's text ----
REF_WORDS = {"subsection", "subsections", "section", "sections", "paragraph", "paragraphs", "subparagraph", "subparagraphs",
             "sub-paragraph", "sub-paragraphs", "article", "articles", "clause", "clauses"}
ROMAN = {"i","ii","iii","iv","v","vi","vii","viii","ix","x","xi","xii","xiii","xiv","xv"}
MARK = re.compile(r"\((\d+[A-Z]?|[a-z]{1,2}|[ivx]{1,5})\)")
# OCR may misread a label: "(©)", "(a2)", "()". Only used for OCR text; repaired from the sequence.
MARK_OCR = re.compile(r"\((\d+[A-Z]?|[a-z]{1,2}|[ivx]{1,5}|©|[a-z]\d|)\)")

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

REJOINED, KEPT = [], []
WHOLE = " " + norm(" ".join(lines)).lower() + " "
def rejoin(text):
    """A word split across lines ("investi- gation") is rejoined when the Act spells it whole elsewhere; a real
    compound ("corruption- related") keeps its hyphen when the Act writes it hyphenated elsewhere. Each is listed."""
    def fix(m):
        a, b = m.group(1), m.group(2)
        joined, hyph = (a + b).lower(), f"{a}-{b}".lower()
        if hyph in WHOLE.replace("- ", "-@").replace("-@", "- ") and f" {hyph}" in WHOLE and f"{hyph}" not in m.string[m.start():m.end()].lower():
            pass
        if f" {joined}" in WHOLE or f"{joined} " in WHOLE:
            REJOINED.append(f"{a}-{b} → {a}{b} (section {CURRENT[0]})"); return a + b
        if f"{a}-{b}".lower() in WHOLE:
            return f"{a}-{b}"
        KEPT.append(f"{a}-{b} (section {CURRENT[0]})"); return f"{a}-{b}"
    return re.sub(r"\b([a-z]{2,})- ([a-z]{2,})\b", fix, text)

ROMANS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"]
def blocks_of_ocr(lines):
    """Scanned text: OCR misreads labels, so items are found at line starts and labelled in sequence.
    Subsections begin with a capital, paragraphs and sub-paragraphs with a small letter."""
    items, cur_ = [], None
    for raw in lines:
        l = raw.strip()
        if not l: continue
        m = re.match(r"^\(([^)\s]{0,4})\)\s*(.+)$", l) or re.match(r"^\(()\s+(.+)$", l) or re.match(r"^\(([^)\s]{1,3})\s+(.+)$", l)
        if m:
            cur_ = {"read": m.group(1), "text": m.group(2)}; items.append(cur_)
        elif cur_ is None:
            cur_ = {"read": None, "text": l}; items.append(cur_)
        else:
            cur_["text"] = (cur_["text"][:-1] + l) if cur_["text"].endswith("-") and re.match(r"^[a-z]", l) and False else cur_["text"] + " " + l
    out, num, letter, roman = [], 0, -1, -1
    letters = "abcdefghijklmnopqrstuvwxyz"
    for it in items:
        t, read = rejoin(norm(it["text"])), it["read"]
        if read is None:
            out.append({"level": 0, "label": None, "text": t}); continue
        first = t[:1]
        is_roman = read in ROMANS and not (read in ("i", "v", "x") and letter >= 0 and letters[letter] == {"i": "h", "v": "u", "x": "w"}[read])
        if first.isupper() or (read.isdigit() and not first.islower()):
            num += 1; letter = -1; roman = -1; label, level = str(num), 1
        elif is_roman and letter >= 0:
            roman += 1; label, level = ROMANS[roman], 3
        else:
            letter += 1; roman = -1; label, level = letters[letter], 2
        if read != label:
            NOTES.append(f"section {CURRENT[0]}: a label read as “({read})” is ({label}) by its place in the list")
        out.append({"level": level, "label": label, "text": t})
    kinds = sorted({b["level"] for b in out if b["label"]})
    remap = {k: i + 1 for i, k in enumerate(kinds)}
    return [{**b, "level": remap.get(b["level"], 0) if b["label"] else 0} for b in out]

def blocks_of(lines):
    if CFG["profile"] == "ocr-margin": return blocks_of_ocr(lines)
    text = rejoin(norm(" ".join(pair_columns(lines))))
    if not text: return []
    cuts = [m for m in (MARK_OCR if CFG["profile"] == "ocr-margin" else MARK).finditer(text) if is_marker(text, m)]
    out, last_letter = [], None
    pos = 0
    def push(label, kind, body):
        body = body.strip()
        if body or label: out.append({"kind": kind, "label": label, "text": body})
    lead = text[: cuts[0].start()] if cuts else text
    if lead.strip(): push(None, "text", lead)
    letters = "abcdefghijklmnopqrstuvwxyz"
    last_num = 0
    for i, m in enumerate(cuts):
        label = m.group(1)
        if not re.fullmatch(r"\d+[A-Z]?|[a-z]{1,2}|[ivx]{1,5}", label):
            # A misread label: the one after the previous label of the same kind (a number after a number).
            prev = out[-1]["label"] if out and out[-1]["label"] else None
            if prev and prev.isdigit(): guess = str(int(prev) + 1)
            elif last_letter and last_letter in letters[:-1]: guess = letters[letters.index(last_letter) + 1]
            elif not prev: guess = "1"
            else: guess = "a"
            NOTES.append(f"section {CURRENT[0]}: a label read as “({label})” was taken to be ({guess})")
            label = guess
        seg = text[m.end(): cuts[i + 1].start() if i + 1 < len(cuts) else len(text)]
        if CFG["profile"] == "ocr-margin" and label.isdigit() and last_letter and label != str(last_num + 1):
            # In OCR text "(b)" is often read as "(6)": a number inside a lettered list that does not continue the numbering.
            guess = letters[letters.index(last_letter) + 1] if last_letter in letters[:-1] else label
            NOTES.append(f"section {CURRENT[0]}: a label read as “({label})” was taken to be ({guess})")
            label = guess
        if label[0].isdigit(): kind = "num"
        elif label in ROMAN:
            follows = {"i": "h", "v": "u", "x": "w"}.get(label)
            kind = "letter" if follows and last_letter == follows else "roman"
        else: kind = "letter"
        if kind == "letter": last_letter = label
        if kind == "num": last_letter = None; last_num = int(re.match(r"\d+", label).group(0))
        push(label, kind, seg)
    for b in [b for b in out if b["label"] and not b["text"]]:
        NOTES.append(f"section {CURRENT[0]}: the source prints the label ({b['label']}) with no text after it")
    out = [b for b in out if not (b["label"] and not b["text"])]
    kinds = [k for k in ("num", "letter", "roman") if any(b["kind"] == k for b in out)]
    level = {k: i + 1 for i, k in enumerate(kinds)}
    return [{"level": level.get(b["kind"], 0) if b["label"] else 0, "label": b["label"], "text": b["text"]} for b in out]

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
            m = re.match(r"^(?:Part|PART) ([A-Z])\s*(?:[–-]\s*(.+))?$", l)
            if m: curp = {"num": m.group(1), "heading": m.group(2) or "", "lines": []}; parts.append(curp); continue
            if curp is not None and not curp["heading"] and re.match(r"^[A-Z][A-Z ]{4,}$", l.strip()):
                curp["heading"] = l.strip().title().replace("Of The", "of the").replace("Of ", "of "); continue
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

raw = open(SOURCE, "rb").read()
version = {**CFG["version"], "sourceSha256": hashlib.sha256(raw).hexdigest()}
if REJOINED:
    NOTES.append(f"{len(REJOINED)} {'word' if len(REJOINED) == 1 else 'words'} split across lines in the source {'was' if len(REJOINED) == 1 else 'were'} rejoined: " + ", ".join(REJOINED))
if KEPT:
    NOTES.append(f"{len(KEPT)} {'word' if len(KEPT) == 1 else 'words'} split across lines kept {'its' if len(KEPT) == 1 else 'their'} hyphen because the Act does not spell {'it' if len(KEPT) == 1 else 'them'} whole elsewhere: " + ", ".join(KEPT))
if NOTES:
    version["sourceNote"] = (version.get("sourceNote", "") + " Points the import could not settle, to check against the print: " + "; ".join(NOTES) + ".").strip()
doc = {"work": CFG["work"], "version": version, "provisions": provisions}
json.dump(doc, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
secs = [p for p in provisions if p["kind"] == "section" and p["parent"] != "sch"]
nums = [int(p["num"]) for p in secs]
print(f"{SLUG}: {len(secs)} sections ({nums[0]}–{nums[-1]}), {sum(1 for p in provisions if p['kind']=='part')} group headings, schedule parts {sum(1 for p in provisions if p['parent']=='sch')}")
missing = sorted(set(range(1, (last_section if last_section < 10_000 else nums[-1]) + 1)) - set(nums))
print("  notes:", len(NOTES), [n[:110] for n in NOTES][:6] or "none")
print("  missing sections:", missing or "none", "| sections with no text:", [p["num"] for p in secs if not p["blocks"]] or "none")
