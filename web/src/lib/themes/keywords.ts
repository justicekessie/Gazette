/**
 * Theme grouping without AI: a plain keyword method used when no OpenAI key is set (and in tests).
 * It finds words many comments share and groups comments by the most common one they use. It is
 * cruder than the AI and labels themes by keyword, so reviewers should rename them before publishing.
 * Pure functions, no I/O: shared by the service and its tests.
 */

export interface ThemeInput {
  /** Short id the grouping refers to, e.g. "p:clx..." or "v:clx...". */
  id: string;
  text: string;
  /** Endorsements, used to prefer well-supported comments as quotes. */
  weight: number;
  /** Whether this item may be quoted in public (published proposals and replies; never vote reasons). */
  quotable: boolean;
}

export interface GroupedTheme {
  label: string;
  summary: string;
  itemIds: string[];
  quoteIds: string[];
}

export const MAX_THEMES = 8;
export const QUOTES_PER_THEME = 3;
export const OTHER_LABEL = "Other comments";

const STOP = new Set(`a about above after again against all also am an and any are as at be because been before being below between both but by can
could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just
me more most my no nor not now of off on once only or other our ours out over own same she should so some such than that the their them then there
these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours
shall must may might section clause bill subsection act law people person persons think believe agree disagree support oppose
please would like want need make made also still even well much many really very thing things should shall cannot dont doesnt wont isnt
because therefore however whereas within without upon onto via per etc eg ie one two three
vote votes voted voting unsure amend amended delete deleted keep provision add new`.split(/\s+/));

/** Light stemming so "fees"/"fee" and "charging"/"charge" meet. Deliberately conservative. */
export function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3).replace(/(.)\1$/, "$1");
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith("es") && /(ss|sh|ch|x)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/** Keyword stems of a text. Pass forms to also count the words as written, for readable labels. */
export function keywords(text: string, forms?: Map<string, Map<string, number>>): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").match(/[a-z][a-z'-]{2,}/g) ?? []) {
    const w = raw.replace(/'s$|'/g, "");
    if (w.length < 4 || STOP.has(w)) continue;
    const s = stem(w);
    if (s.length >= 3 && !STOP.has(s)) {
      out.add(s);
      if (forms) { const f = forms.get(s) ?? new Map<string, number>(); f.set(w, (f.get(w) ?? 0) + 1); forms.set(s, f); }
    }
  }
  return out;
}

/**
 * Pick up to n example items, best supported first, preferring readable lengths. Quotable items come
 * first; private ones (vote reasons) fill in only for reviewers, since public views drop them.
 */
export function pickQuotes(items: ThemeInput[], n = QUOTES_PER_THEME): string[] {
  const score = (i: ThemeInput) => (i.quotable ? 1000 : 0) + i.weight * 10 - Math.abs(Math.min(i.text.length, 600) - 160) / 40;
  return items.filter((i) => i.text.trim().length >= 15).sort((a, b) => score(b) - score(a)).slice(0, n).map((i) => i.id);
}

/**
 * Greedy keyword grouping. Repeatedly takes the keyword used by the most ungrouped comments (at least
 * two), and groups those comments under it. What is left goes to "Other comments".
 */
export function groupByKeywords(items: ThemeInput[], maxThemes = MAX_THEMES): GroupedTheme[] {
  const forms = new Map<string, Map<string, number>>();
  const kw = new Map(items.map((i) => [i.id, keywords(i.text, forms)]));
  // The word as people most often wrote it ("enforced", not the stem "enforc").
  const word = (st: string) => [...(forms.get(st) ?? new Map([[st, 1]]))].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
  const left = new Set(items.map((i) => i.id));
  const byId = new Map(items.map((i) => [i.id, i]));
  const themes: GroupedTheme[] = [];
  // A word used by nearly everyone (often the clause's own subject) says nothing about the split.
  const tooCommon = Math.max(3, Math.ceil(items.length * 0.85));
  const df = new Map<string, number>();
  for (const ws of kw.values()) for (const w of ws) df.set(w, (df.get(w) ?? 0) + 1);

  while (themes.length < maxThemes - 1 && left.size >= 2) {
    const counts = new Map<string, number>();
    for (const id of left) for (const w of kw.get(id)!) if ((df.get(w) ?? 0) < tooCommon || items.length < 4) counts.set(w, (counts.get(w) ?? 0) + 1);
    let best: [string, number] | null = null;
    for (const [w, c] of counts) if (c >= 2 && (!best || c > best[1] || (c === best[1] && w < best[0]))) best = [w, c];
    if (!best) break;
    const ids = [...left].filter((id) => kw.get(id)!.has(best![0]));
    ids.forEach((id) => left.delete(id));
    const members = ids.map((id) => byId.get(id)!);
    // Name the group by up to three words most of its comments share, the chosen one first.
    const shared = new Map<string, number>();
    for (const id of ids) for (const w of kw.get(id)!) if (w !== best[0]) shared.set(w, (shared.get(w) ?? 0) + 1);
    const words = [best[0], ...[...shared].filter(([, c]) => c * 2 > ids.length).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 2).map(([w]) => w)];
    const named = words.map((w) => `“${word(w)}”`).join(", ");
    themes.push({
      label: `Comments about ${named}`,
      // Neutral, because it may be published as is. The review page tells reviewers to rename keyword themes.
      summary: `Comments that use the words ${named}.`,
      itemIds: ids, quoteIds: pickQuotes(members),
    });
  }
  if (left.size) {
    const members = [...left].map((id) => byId.get(id)!);
    themes.push({ label: OTHER_LABEL, summary: "Comments that share no common keyword with the others.", itemIds: [...left], quoteIds: pickQuotes(members) });
  }
  return themes;
}
