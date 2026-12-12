/**
 * Splits the text of a bill, as copied from a Gazette PDF or a Word file, into parts and clauses
 * for the Clerk to check. It is a first pass: the Clerk reviews and corrects every clause before
 * the bill is saved.
 *
 * Recognises:
 *   - part headings: "PART I — Licensing", "PART ONE - LICENSING", "Part 2: Offences"
 *   - clauses as "1. Heading" followed by body lines, or "1. (1) Body..." with the heading on the
 *     line before (a marginal note, as in Ghana's printed bills), or "1. Heading. Body..." on one line
 */
export interface ParsedClause { num: number; part: string; heading: string; text: string }

const PART = /^part\s+([ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b[\s.:—–-]*(.*)$/i;
const CLAUSE = /^(\d{1,3})\.\s*(.*)$/;
const STARTS_BODY = /^(\(\d+\)|\([a-z]\)|[A-Z][a-z]+\s+(?:person|public|the|a|an|this|where|subject|for|in|on|if|any|every|no)\b|The\s|A\s|An\s|This\s|Where\s|Subject\s|In\s|Any\s|Every\s|No\s)/;

function tidy(s: string) {
  return s.replace(/\s+/g, " ").trim();
}

export function parseBillText(raw: string): ParsedClause[] {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim());
  const out: ParsedClause[] = [];
  let part = "Part I";
  let pending: string | null = null; // a short line that may be the next clause's marginal heading
  let cur: ParsedClause | null = null;

  const push = () => {
    if (cur) { cur.text = tidy(cur.text); cur.heading = tidy(cur.heading); if (cur.text || cur.heading) out.push(cur); }
    cur = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    const pm = line.match(PART);
    if (pm && line.length < 120) {
      push();
      const title = tidy(pm[2] ?? "");
      // "PART I" alone, with its title on the next line
      const next = !title && lines[i + 1] && !CLAUSE.test(lines[i + 1]) ? lines[++i] : "";
      part = tidy(`Part ${pm[1].toUpperCase()}${title || next ? ` — ${title || next}` : ""}`);
      pending = null;
      continue;
    }

    const cm = line.match(CLAUSE);
    const expected = (out.length + (cur ? 1 : 0)) + 1;
    if (cm && Number(cm[1]) === expected) {
      push();
      const rest = cm[2];
      if (!rest || STARTS_BODY.test(rest)) {
        // "1. (1) A person ..." — heading is the marginal note before it, if any.
        cur = { num: Number(cm[1]), part, heading: pending ?? "", text: rest };
      } else {
        const dot = rest.search(/\.\s+(?=\(|[A-Z])/);
        if (dot > 0 && dot < 80) cur = { num: Number(cm[1]), part, heading: rest.slice(0, dot), text: rest.slice(dot + 1) };
        else cur = { num: Number(cm[1]), part, heading: rest.replace(/\.$/, ""), text: "" };
      }
      pending = null;
      continue;
    }

    // A short line without a full stop may be the marginal heading of the next clause.
    const nextIsClause = lines.slice(i + 1).find((l) => l)?.match(CLAUSE);
    if (line.length <= 70 && !/[.;:,]$/.test(line) && nextIsClause && Number(nextIsClause[1]) === expected && (!nextIsClause[2] || STARTS_BODY.test(nextIsClause[2]))) {
      pending = line;
      continue;
    }

    if (cur) cur.text += ` ${line}`;
  }
  push();
  return out;
}
