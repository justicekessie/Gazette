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
    if pdf.endswith(".txt"):  # text read from page images by OCR beforehand (see ocr_pdf.sh); pages end with a form feed
        from difflib import SequenceMatcher as SM
        pages, kept = open(pdf, encoding="utf-8").read().split("\f"), []
        for i, pg in enumerate(pages):
            flat = re.sub(r"\s+", " ", pg).strip()
            if kept and flat and SM(None, flat, re.sub(r"\s+", " ", kept[-1][1]).strip()).ratio() > 0.95:
                NOTES.append({"section": None, "text": f"The scan repeats a page (image {i + 1} is the same as image {kept[-1][0] + 1}); the repeat was left out."})
                continue
            kept.append((i, pg))
        return "\n<<PAGE>>\n".join(pg for _, pg in kept).replace("\ufb01", "fi").replace("\ufb02", "fl")
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, "t.txt")
        subprocess.run(["pdftotext", "-enc", "UTF-8", pdf, out], check=True, stderr=subprocess.DEVNULL)
        t = open(out, encoding="utf-8").read()
    return t.replace("\ufb01", "fi").replace("\ufb02", "fl").replace("\ufb00", "ff").replace("\ufb03", "ffi").replace("\ufb04", "ffl").replace("\x0c", "\n")

norm = lambda s: re.sub(r"\s+", " ", s).strip()
NOTES, CURRENT = [], [None]
def note(section, text):
    """A point the reviewer should check against the print, tied to a section where there is one."""
    NOTES.append({"section": None if section is None else str(section), "text": text})
lines = [l.rstrip() for l in text_of(PDF).split("\n")]

# ---- the arrangement: section headings and group headings ----
ORDINALS = ["ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN", "ELEVEN", "TWELVE"]
PART_RE = re.compile(r"^(?:\W{0,3}|\w{1,4}\s)PART (" + "|".join(ORDINALS) + r")\W{0,3}\d{0,2}$")
PART_LABEL, ARR_HEADS = {}, {}
heads, groups, group_of = {}, [], {}
if CFG["profile"] == "inline-headings":
    arr = [l for l in lines[: next(i for i, l in enumerate(lines) if l.startswith(CFG["bodyStart"]))] if "...." in l]
    cur = None
    for l in arr:
        t = norm(re.sub(r"\s*\.{3,}.*$", "", l))
        m = re.match(r"^(\d+)\.?\s+(.+)$", t)
        if m: heads[int(m.group(1))] = m.group(2); group_of[int(m.group(1))] = cur
        elif t and t not in ("Schedule", "Contents"): groups.append(t); cur = t
elif CFG["profile"] == "ocr-margin" and CFG.get("partLines"):
    # Every group is introduced by a "PART ONE" line with its title on the next line; that is the list of groups.
    a = next(i for i, l in enumerate(lines) if l.strip() == "ARRANGEMENT OF SECTIONS")
    b = next(i for i, l in enumerate(lines) if i > a and re.match(r"^\W*SCHEDULES?\W*$", l.strip()))
    arr = [norm(l) for l in lines[a + 1 : b] if norm(l) and l.strip() != "<<PAGE>>"]
    for i, t in enumerate(arr):
        m = PART_RE.match(t)
        if m and i + 1 < len(arr):
            title = re.sub(r"^[^A-Za-z]+", "", arr[i + 1])
            if title.isupper(): title = title.capitalize()
            groups.append(title); PART_LABEL[title] = f"Part {m.group(1).capitalize()}"
    for i, t in enumerate(arr):
        hm = re.match(r"^(\d{1,3})([A-Z])?[.,]\s*(.+)$", t)
        if hm:
            ARR_HEADS[hm.group(1) + (hm.group(2) or "")] = hm.group(3)
            if i + 1 < len(arr) and re.match(r"^[a-z]", arr[i + 1]): ARR_HEADS[hm.group(1) + (hm.group(2) or "")] += " " + arr[i + 1]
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
HEADS = CFG.get("runningHeads", [])
from difflib import SequenceMatcher as _SM
def is_head(l):
    """A running head, allowing for OCR slips ("Otfice of the Special ...")."""
    t = l.strip()
    return bool(t) and any(t == h or (len(h) > 12 and abs(len(t) - len(h)) < 6 and _SM(None, t, h).ratio() > 0.85) for h in HEADS)
body = [l for l in lines[start:end] if not any(re.match(p, l.strip()) for p in FURNITURE) and not is_head(l)]

# Long title.
lt_from = next(i for i, l in enumerate(lines) if l.startswith(CFG["longTitle"][0]))
lt_to = next((i for i, l in enumerate(lines) if CFG["longTitle"][1] and l.startswith(CFG["longTitle"][1])), None)
if lt_to is None:  # Laws.Africa: the long title runs to the first blank line
    lt_to = next(i for i in range(lt_from, len(lines)) if not lines[i].strip())
long_title = norm(" ".join(l for l in lines[lt_from:lt_to] if l.strip() != "<<PAGE>>"))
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
    return tok.replace("l", "1").replace("I", "1").replace("|", "1").replace("O", "0").replace("§", "5").replace("S", "5").replace("$", "5")
# Lines that look like the start of a section in OCR text: a number, then a capital or a bracket.
SEC_RE = re.compile(r"^[-–—_'‘’:;,|!\s]{0,3}((?:[\d§$S][\dlI|O]{0,3})|(?:[\dlI|O]{1,4}))([A-Z])?(?:[.,:;]?\s*[-–—]?\s*(?=[({])|[.,:;]\s+)([‘'’]?[A-Z({“\"].*)$")
STARTS = []
for i_, l_ in enumerate(body):
    mm = SEC_RE.match(l_.strip())
    if mm and not mm.group(2): STARTS.append((i_, ocr_number(mm.group(1))))
INSERTED, SKIPPED = {}, []  # section number -> last letter of a section inserted after it (20A, 20B)
def ocr_start(bi, t, n):
    """(label, text after the number) if this line starts section n, or a section inserted after n - 1 (20A);
    allows one misread digit."""
    mm = SEC_RE.match(t)
    if not mm: return None
    num, letter, rest = ocr_number(mm.group(1)), mm.group(2), re.sub(r"^[‘'’]\s*", "", mm.group(3))
    if letter and n > 1:
        base = str(n - 1)
        want = chr(ord(INSERTED.get(n - 1, "@")) + 1)
        # "224A." for "22A.": the inserted letter is often read as an extra digit before it.
        if letter == want and (num == base or (num.startswith(base) and len(num) == len(base) + 1)):
            INSERTED[n - 1] = letter
            if num != base: note(f"{base}{letter}", f"The section number was read as “{mm.group(1)}{letter}.”")
            return f"{base}{letter}", rest
        return None
    if letter: return None
    if num == str(n):
        if mm.group(1) != str(n): note(n, f"The section number was read as “{mm.group(1)}.”")
        return str(n), rest
    if len(num) == len(str(n)) and sum(a != b for a, b in zip(num, str(n))) == 1:
        ahead = [k for (j, k) in STARTS if j > bi and k in (str(n), str(n + 1))]
        if ahead and ahead[0] == str(n + 1):
            note(n, f"The section number was read as “{mm.group(1)}.”")
            return str(n), rest
    if num == str(n + 1) and n > 1 and bi > 0 and str(n) not in [k for (j, k) in STARTS if j > bi]:
        # Section n's number could not be read at all; n + 1 is plainly here, so carry on and say so.
        prev = next((body[j].strip() for j in range(bi - 1, -1, -1) if body[j].strip() and body[j].strip() != "<<PAGE>>"), "")
        if prev and not re.search(r"[.;:,]$", prev):
            note(n, f"Section {n} was not found: OCR could not read its number, so its text is joined to the section before it.")
            SKIPPED.append(n)
            return str(n + 1), rest
    return None

# Amendment footnotes printed at the foot of a page in a consolidated reprint.
FN_RE = re.compile(r"^[^A-Za-z(]{0,5}\s*(This|These|Part|Section|Sections|The Schedules?|Substituted|Added|Inserted|Amended|Repealed|Deleted|substituted|added|inserted|amended|repealed|deleted)\b.{0,80}\b(by|was|were)\b")
def is_footnote(t):
    return CFG.get("footnotes") and (bool(FN_RE.match(t)) or bool(re.search(r"(Amendment\)|Procure).{0,40}(2016|201\d|Act\s*\S?\d{3})", t)))
def clean_footnote(t):
    t = re.sub(r"^[^A-Za-z]+", "", t).replace("$14", "914").replace("$", "9")
    return t[:1].upper() + t[1:]
PAGE_FN, PAGE_SECS, FN_OPEN = [], [], [False]
HISTORY, GROUP_HISTORY = {}, {}
MARKED = set()
def flush_page():
    """Give the page's footnotes to the sections they belong to. A note about a whole section goes to the sections
    whose heading carries a note mark; a note about a Part to its group; others to every section on the page."""
    marked = [x for x in PAGE_SECS if x in MARKED]
    for f in PAGE_FN:
        if re.match(r"^(This Part|Part \w+ (was|were))", f) and GROUPS_ON_PAGE:
            GROUP_HISTORY.setdefault(GROUPS_ON_PAGE[-1], []).append(f); continue
        if re.match(r"^(The Schedules?)", f):
            GROUP_HISTORY.setdefault("__schedule__", []).append(f); continue
        if re.match(r"^This section", f) and marked:
            HISTORY.setdefault(marked.pop(0), []).append({"text": f, "page": False}); continue
        for x in PAGE_SECS: HISTORY.setdefault(x, []).append({"text": f, "page": len(PAGE_SECS) > 1})
    PAGE_FN.clear(); PAGE_SECS[:] = [cur_label[0]] if cur_label[0] else []; GROUPS_ON_PAGE.clear()
cur_label, GROUPS_ON_PAGE = [None], []
SKIP_TITLE = [False]

PRE = []
for bi, raw in enumerate(body):
    t = raw.strip()
    if t == "<<PAGE>>":
        flush_page(); FN_OPEN[0] = False; continue
    if CFG.get("footnotes"):
        if is_footnote(t):
            PAGE_FN.append(clean_footnote(t)); FN_OPEN[0] = not re.search(r"\)\.?$", t); continue
        if FN_OPEN[0] and t and not SEC_RE.match(t):
            PAGE_FN[-1] += " " + t; FN_OPEN[0] = not re.search(r"\)\.?$", t); continue
        FN_OPEN[0] = False
    if CFG.get("partLines") and not (sections and sections[-1].get("schedule")):
        pm = PART_RE.match(t)
        if pm:
            k = ORDINALS.index(pm.group(1))
            pending_group = groups[k] if k < len(groups) else None
            GROUPS_ON_PAGE.append(pending_group); SKIP_TITLE[0] = True; continue
        if SKIP_TITLE[0] and t:
            SKIP_TITLE[0] = False  # the group's title, printed under its PART line
            body_title = re.sub(r"^[^A-Za-z]+", "", t)
            if pending_group and SequenceMatcher(None, body_title.lower(), pending_group.lower()).ratio() < 0.7:
                note(None, f"The arrangement calls this Part “{pending_group}”, but above its first section the print reads “{body_title}”. The arrangement's title is used; check which the print has.")
            continue
    if CFG.get("scheduleStart") and re.match(CFG["scheduleStart"], t) and n > 1 and not (sections and sections[-1].get("schedule")):
        cur = None; schedule_lines = [t]; sections.append({"schedule": True, "lines": schedule_lines}); continue
    if (CFG["profile"] == "inline-headings" and t == "Schedule" and n > last_section) or (CFG["profile"] == "ocr-margin" and t == "SCHEDULE" and n > 1):
        cur = None; schedule_lines = []; sections.append({"schedule": True, "lines": schedule_lines}); continue
    if sections and sections[-1].get("schedule"):
        schedule_lines.append(t); continue
    m = re.match(rf"^{n}\.?\s+(.*)$", t)
    label = str(n)
    if CFG["profile"] == "ocr-margin":
        got_ = ocr_start(bi, t, n)
        m = re.match(r"^(.*)$", got_[1]) if got_ is not None else None
        if got_: label = got_[0]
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
                    # Keep the last line, and the line before it when the last one is the end of a wrapped heading.
                    keep = 2 if CFG.get("partLines") and re.match(r"^[a-z]", got[-1]) else 1
                    tail.extend(got[:-keep]); got = got[-keep:]
                heading = re.sub(r"\s+[;:,.]$", "", norm(" ".join(got))) or heading
                if CFG.get("footnotes"):
                    # A note mark after the heading ("Funds of the Authority”") means a footnote is about this section.
                    hm = re.search(r"[\s”\"'’*°™!¹²³\d]+$", heading)
                    if hm and len(heading) > len(hm.group(0)): MARKED.add(label); heading = heading[: hm.start()]
                    heading = re.sub(r"^[^A-Za-z]+", "", heading)
                    heading = re.sub(r"[\s—–\-_|~=.,]+$", "", heading)
                    ah = ARR_HEADS.get(label)
                    if ah and (not heading or not heading[:1].isupper() or len(heading) < 5):
                        if heading: tail.append(heading)  # not a heading after all: the end of the last section
                        heading = re.sub(r"[\s—–\-_|~=.,]+$", "", ah)
                        note(label, "The heading could not be read beside the section; it is taken from the arrangement of sections.")
            # The heading (and maybe a group heading) are the last lines gathered for the previous section.
            if cur is not None and CFG["profile"] != "ocr-margin":
                tail = cur["lines"]
                body_heading = take_heading(tail, heading)
                if body_heading: heading = body_heading  # the heading as printed beside the section
                if group_of.get(n) and group_of.get(n) != group_of.get(n - 1):
                    take_heading(tail, group_of[n])
        # The arrangement says which group each section belongs to; it is the authoritative list.
        g = group_of.get(n) if CFG["profile"] != "ocr-margin" else pending_group
        cur = {"num": label, "heading": heading, "lines": [first] if first else [], "group": g}
        pending_group = None
        sections.append(cur)
        cur_label[0] = label; PAGE_SECS.append(label)
        if label == str(n): n += 1
        elif label == str(n + 1): n += 2
        continue
    if cur is None:
        if CFG["profile"] == "ocr-margin":
            if not t.startswith("BE IT ENACTED"): PRE.append(t)
            continue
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
            REJOINED.append((CURRENT[0], f"{a}-{b} → {a}{b}")); return a + b
        if f"{a}-{b}".lower() in WHOLE:
            return f"{a}-{b}"
        KEPT.append((CURRENT[0], f"{a}-{b}")); return f"{a}-{b}"
    return re.sub(r"\b([a-z]{2,})- ([a-z]{2,})\b", fix, text)

ROMANS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"]
# How OCR tends to misread a label in this print: candidate label → readings that stand for it.
LOOKALIKE = {"a": {"2", "@", "a2", "e", "o"}, "b": {"6", "5", "h", "©"}, "c": {"©", "¢", "e", "o", "("}, "e": {"c", "—", "-", "€"},
             "f": {"t", "—"}, "g": {"8", "9", "q"}, "h": {"b", "f", "li"}, "i": {"1", "l", "|", "I", "t", "4"},
             "ii": {"1", "11", "il", "li", "u", "n", "Il", "ll"}, "iii": {"111", "ili", "ii", "m"}, "iv": {"1v", "lv", "Iv"},
             "1": {"l", "I", "|"}, "5": {"S", "5S", "s"}, "8": {"B", "3"}, "6": {"b"}}
VALID = re.compile(r"\d{1,2}[A-Z]?|[a-z]{1,2}|[ivx]{1,5}")
def blocks_of_ocr(lines):
    """Scanned text: items are found at line starts. A label OCR read clearly is trusted for its kind (number,
    letter, roman) and the item is numbered in sequence; a garbled label takes its kind from the text after it:
    a subsection starts with a capital, a paragraph with a small letter."""
    items, cur_ = [], None
    for raw in lines:
        l = raw.strip()
        if not l: continue
        l = re.sub(r"^[:;,.'‘’!|_\-]{1,2}\s*(?=\()", "", l)  # ": (i) processed ..." : a speck before the label
        m = re.match(r"^\(([^)\s]{0,3})\)\s*(.+)$", l)
        # "(6), and with any other persons." or "(1) and also under ..." continue a sentence that cites a label.
        if m and re.match(r"^([,;.)]|(and|or)\b)", m.group(2)): m = None
        if m and not re.match(r"^\d{3,}$", m.group(1)) and not re.match(r"^(Act|L|LI|CI|PNDC)", m.group(1)):
            cur_ = {"read": m.group(1), "text": m.group(2)}; items.append(cur_); continue
        m = re.match(r"^\(\s+([a-z].*)$", l)  # "( one representative ..." : the label was lost
        if m:
            cur_ = {"read": "", "text": m.group(1)}; items.append(cur_); continue
        if cur_ is None or re.match(r"^[“\"]\s*[A-Za-z]", l):
            # A definition (“term” means ...) starts a new, unlabelled paragraph.
            cur_ = {"read": None, "text": l}; items.append(cur_)
        else:
            cur_["text"] += " " + l
    out, num, letter, roman, last = [], 0, -1, -1, None
    letters = "abcdefghijklmnopqrstuvwxyz"
    for it in items:
        t, read = rejoin(norm(it["text"])), it["read"]
        if read is None:
            if out: letter, roman = -1, -1  # a definition: its paragraphs start again at (a)
            out.append({"level": 0, "label": None, "text": t}); continue
        lower = not t[:1].isupper() and t[:1] not in "“\""   # "1s of high moral ..." is "is", lower case
        # What may come next: the next subsection, the next paragraph, or the next sub-paragraph.
        cands = []
        if not lower: cands.append(("num", str(num + 1)))
        cands.append(("letter", letters[min(letter + 1, 25)]))
        if letter >= 0: cands.append(("roman", ROMANS[min(roman + 1, len(ROMANS) - 1)]))
        if lower and not cands[0][0] == "num" and read.isdigit() and read == str(num + 1) and False: pass
        pick = next((c for c in cands if c[1] == read), None)                       # read exactly
        if pick and pick[0] == "letter" and len(cands) > 2 and cands[2][1] == read and last == "roman":
            pick = cands[2]                                                         # "(i)" in a roman list
        if not pick:
            pick = next((c for c in cands if read in LOOKALIKE.get(c[1], ())), None)  # a usual misreading
        if not pick:                                                                # garbled: go by the text
            pick = cands[0] if not lower else next((c for c in cands if c[0] == (last if last in ("letter", "roman") else "letter")), cands[-1])
        kind, label = pick
        if kind == "num": num += 1; letter = -1; roman = -1; level = 1
        elif kind == "letter": letter += 1; roman = -1; level = 2
        else: roman += 1; level = 3
        last = kind
        if read != label:
            note(CURRENT[0], f"A label read as “({read})” is ({label}) by its place in the list.")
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
            note(CURRENT[0], f"A label read as “({label})” was taken to be ({guess}).")
            label = guess
        seg = text[m.end(): cuts[i + 1].start() if i + 1 < len(cuts) else len(text)]
        if CFG["profile"] == "ocr-margin" and label.isdigit() and last_letter and label != str(last_num + 1):
            # In OCR text "(b)" is often read as "(6)": a number inside a lettered list that does not continue the numbering.
            guess = letters[letters.index(last_letter) + 1] if last_letter in letters[:-1] else label
            note(CURRENT[0], f"A label read as “({label})” was taken to be ({guess}).")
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
        note(CURRENT[0], f"The source prints the label ({b['label']}) with no text after it; text may be missing or misplaced here.")
    out = [b for b in out if not (b["label"] and not b["text"])]
    kinds = [k for k in ("num", "letter", "roman") if any(b["kind"] == k for b in out)]
    level = {k: i + 1 for i, k in enumerate(kinds)}
    return [{"level": level.get(b["kind"], 0) if b["label"] else 0, "label": b["label"], "text": b["text"]} for b in out]

flush_page()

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
        if CFG.get("scheduleStart"):
            # "FIRST SCHEDULE" ... "SIXTH SCHEDULE", "SCHEDULE 1A": each with its title on the next line.
            SCH = re.compile(r"^\W{0,3}(?:(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH) SCHEDULE|SCHEDULE (\d+[A-Z]?))\W{0,3}$")
            for l in s["lines"]:
                m = SCH.match(l.strip())
                if m:
                    curp = {"num": (m.group(1) or m.group(2)).capitalize().upper() if m.group(2) else m.group(1).capitalize(), "heading": "", "lines": []}; parts.append(curp); continue
                if curp is not None and not curp["heading"] and l.strip():
                    if re.match(r"^\W{0,2}CATEGORY\b", l): curp["heading"] = " "; curp["lines"].append(l.strip()); continue
                    if re.search(r"(?i)sect[il1]ons?\b|^\W*\d+[A-Z]?\W*(and|,)|\)\W*$", l) and not re.search(r"[A-Z]{4,} [A-Z]{3,}", l):
                        continue  # "(sections 20 and 20A)": which sections the Schedule serves
                    h_ = re.sub(r"^[^A-Za-z]+|[^A-Za-z)]+$", "", re.split(r"\s[~|=]\s", l.strip())[0])
                    curp["heading"] = h_.capitalize() if h_.isupper() else h_; continue
                if curp is not None and l.strip() != "<<PAGE>>" and not is_footnote(l.strip()): curp["lines"].append(l.strip())
            for p_ in parts:
                # One paragraph per numbered item or category line, as the lists are printed.
                chunks, buf_ = [], []
                for l in p_["lines"] + [""]:
                    if not l or re.match(r"^\W{0,2}(\d{1,2}[.,]\s|CATEGORY\b)", l):
                        if buf_: chunks.append(" ".join(buf_)); buf_ = []
                    if l: buf_.append(l)
                paras = [rejoin(norm(x)) for x in chunks if norm(x)]
                words = re.findall(r"\S+", " ".join(paras))
                known = sum(1 for w in words if re.fullmatch(r"[A-Za-z][a-z]{2,}[,.;:]?", w) and f" {w.strip(',.;:').lower()} " in WHOLE)
                table = re.search(r"(?i)threshold", p_["heading"]) or len(re.findall(r"GH[¢#€]", " ".join(paras))) >= 3
                if words and (table or known / len(words) < 0.55):
                    # A table OCR could not read: point to the print rather than show the wreckage.
                    paras = ["This Schedule is printed as a table. OCR could not read it reliably, so its text is not shown here: read it in the source file."]
                    name_ = f"The {p_['num']} Schedule" if not p_["num"][0].isdigit() else f"Schedule {p_['num']}"
                    note(None, f"{name_} is a table that OCR could not read; it needs to be typed in from the print.")
                add(eid=f"sch__{p_['num'].lower()}", kind="section", num=p_["num"], heading=p_["heading"].strip(), parent="sch",
                    blocks=[{"level": 0, "label": None, "text": x} for x in paras])
            listed = re.findall(r"^\W{0,3}(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH) SCHEDULE", "\n".join(lines[: start]), re.M)
            got_s = {p_["num"].upper() for p_ in parts}
            for w in listed:
                if w not in got_s: note(None, f"The arrangement lists a {w.capitalize()} Schedule, but it was not found in the text: OCR may not have read its title. Check the print.")
            if GROUP_HISTORY.get("__schedule__"): provisions[[i for i, x in enumerate(provisions) if x["eid"] == "sch"][0]]["history"] = GROUP_HISTORY["__schedule__"]
            continue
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
            if s["group_live"] in PART_LABEL: provisions[-1]["num"] = PART_LABEL[s["group_live"]].split(" ", 1)[1]
            if GROUP_HISTORY.get(s["group_live"]): provisions[-1]["history"] = GROUP_HISTORY[s["group_live"]]
    CURRENT[0] = s["num"]
    add(eid=f"sec_{s['num']}", kind="section", num=str(s["num"]), heading=s["heading"], parent=group_eid, blocks=blocks_of(s["lines"]))
    if HISTORY.get(str(s["num"])):
        seen_ = []
        for h in HISTORY[str(s["num"])]:
            if h["text"] not in [x["text"] for x in seen_]: seen_.append(h)
        provisions[-1]["history"] = seen_

raw = open(SOURCE, "rb").read()
version = {**CFG["version"], "sourceSha256": hashlib.sha256(raw).hexdigest()}
from collections import defaultdict
for items_, say in ((REJOINED, "Words split across lines in the source, rejoined"), (KEPT, "Words split across lines that kept their hyphen (the Act never spells them whole)")):
    by = defaultdict(list)
    for sec, w in items_: by[sec].append(w)
    for sec, ws in by.items(): note(sec, f"{say}: {', '.join(ws)}.")
version = {**CFG["version"], "sourceSha256": hashlib.sha256(raw).hexdigest(), "reviewNotes": NOTES}
doc = {"work": CFG["work"], "version": version, "provisions": provisions}
json.dump(doc, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
secs = [p for p in provisions if p["kind"] == "section" and p["parent"] != "sch"]
nums = [int(re.match(r"\d+", p["num"]).group(0)) for p in secs]
print(f"{SLUG}: {len(secs)} sections ({nums[0]}–{nums[-1]}), {sum(1 for p in provisions if p['kind']=='part')} group headings, schedule parts {sum(1 for p in provisions if p['parent']=='sch')}")
missing = sorted(set(range(1, (last_section if last_section < 10_000 else nums[-1]) + 1)) - set(nums))
print("  points to check:", len(NOTES), "in", len({n["section"] for n in NOTES}), "places")
print("  inserted sections:", [p["num"] for p in secs if not p["num"].isdigit()], "| with amendment notes:", sum(1 for p in provisions if p.get("history")))
print("  missing sections:", missing or "none", "| sections with no text:", [p["num"] for p in secs if not p["blocks"]] or "none")
