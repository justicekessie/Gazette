/** Reads the moderation rulebook's light markdown into sections, for the public rules page. */
export type RuleItem = { term: string | null; text: string };
export type RuleSection = { heading: string; tone: "remove" | "return" | "keep" | "rights" | "plain"; intro: string[]; items: RuleItem[] };

const toneOf = (h: string): RuleSection["tone"] => {
  const s = h.toLowerCase();
  if (/never/.test(s)) return "keep";
  if (/remove|take down/.test(s)) return "remove";
  if (/return|edit/.test(s)) return "return";
  if (/right|appeal/.test(s)) return "rights";
  return "plain";
};

export function shapeRules(body: string): { title: string | null; lead: string[]; sections: RuleSection[] } {
  let title: string | null = null;
  const lead: string[] = [];
  const sections: RuleSection[] = [];
  for (const raw of body.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const h1 = line.match(/^#\s+(.*)$/), h2 = line.match(/^#{2,3}\s+(.*)$/), li = line.match(/^[-•]\s+(.*)$/) ?? line.match(/^\d+\.\s+(.*)$/);
    if (h1) { title = h1[1]; continue; }
    if (h2) { sections.push({ heading: h2[1], tone: toneOf(h2[1]), intro: [], items: [] }); continue; }
    const cur = sections[sections.length - 1];
    if (li) {
      const m = li[1].match(/^\*\*(.+?):?\*\*:?\s*(.*)$/);
      const item = m ? { term: m[1].replace(/:$/, ""), text: m[2] } : { term: null, text: li[1] };
      if (cur) cur.items.push(item); else lead.push(li[1]);
      continue;
    }
    if (cur) cur.intro.push(line); else lead.push(line);
  }
  return { title, lead, sections };
}

/** Lines added and removed between two editions, ignoring blank lines. */
export function editionChanges(prev: string, next: string) {
  const a = prev.split("\n").map((l) => l.trim()).filter(Boolean), b = next.split("\n").map((l) => l.trim()).filter(Boolean);
  const A = new Set(a), B = new Set(b);
  const clean = (l: string) => l.replace(/^#+\s*|^[-•]\s+|\*\*/g, "");
  return { added: b.filter((l) => !A.has(l)).map(clean), removed: a.filter((l) => !B.has(l)).map(clean) };
}

/** Which moderation category a rule's term names, so the page can show how often it was used. */
export function categoryOf(term: string): string | null {
  const t = term.toLowerCase();
  if (/abuse|hate|threat/.test(t)) return "abuse";
  if (/personal/.test(t)) return "personal_info";
  if (/spam|advert/.test(t)) return "spam";
  if (/off.?topic|wrong clause/.test(t)) return "off_topic";
  return null;
}
