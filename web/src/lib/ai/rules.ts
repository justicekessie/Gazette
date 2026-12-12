/**
 * Rule-based checks. The structural ones (cross-references, drafting style) always run;
 * the consistency heuristics stand in for Claude when no API credentials are configured.
 */
import type { CheckFlag } from "../domain";
import { similarity } from "../text";

export interface ClauseLite { key: string; num: number; heading: string; text: string }
export interface ReferenceLite { citation: string; title: string; text: string; isSample: boolean }
export interface CheckInput { billTitle: string; clauses: ClauseLite[]; clauseKey: string; newText: string; references: ReferenceLite[] }

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  "twenty-one": 21, "twenty-eight": 28, thirty: 30, forty: 40, "forty-five": 45, sixty: 60, ninety: 90,
};

/** Periods like "fourteen days" or "30 days". */
export function dayPeriods(text: string): number[] {
  const out: number[] = [];
  for (const m of text.toLowerCase().matchAll(/\b([a-z-]+|\d+)\s+(?:working\s+)?days?\b/g)) {
    const v = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1]];
    if (v) out.push(v);
  }
  return out;
}

export function structuralChecks(input: CheckInput): CheckFlag[] {
  const flags: CheckFlag[] = [];
  const text = input.newText.trim();
  if (text.length < 15) {
    flags.push({ level: "conflict", title: "Clause text is missing", explanation: "The proposed clause is empty or too short to have legal effect. To remove a clause, say so in the rationale.", sources: [] });
    return flags;
  }
  const nums = new Set(input.clauses.map((c) => c.num));
  for (const m of text.matchAll(/\bsections?\s+(\d+)/gi)) {
    const n = Number(m[1]);
    if (!nums.has(n)) flags.push({ level: "conflict", title: "Broken cross-reference", explanation: `The text refers to section ${n}, which does not exist in this Bill.`, sources: [`Section ${n}`] });
  }
  if (/\bwill\b/i.test(text)) flags.push({ level: "warning", title: "Drafting style", explanation: "Use “shall” to impose an obligation and “may” to confer a power, rather than “will”.", sources: [] });
  if (/\band\/or\b/i.test(text)) flags.push({ level: "warning", title: "Drafting style", explanation: "“and/or” is ambiguous in legislation. Say “or” (which includes both) or spell out the cases.", sources: [] });
  return flags;
}

const CHARGING = /\b(may charge|charge a (?:reasonable )?fee|fees? for access|payment of a fee)\b/i;
const FREE_ACCESS = /\b(open,? machine-readable|open format|free of charge|without charge|shall not charge)\b/i;

export function consistencyHeuristics(input: CheckInput): CheckFlag[] {
  const flags: CheckFlag[] = [];
  const text = input.newText;
  const others = input.clauses.filter((c) => c.key !== input.clauseKey);

  // Charging for access vs a duty of open / free access elsewhere in the Bill.
  const prohibitsCharging = /\b(shall not charge|free of charge|without charge|no fee)\b/i.test(text);
  const permitsCharging = CHARGING.test(text) && !prohibitsCharging;
  for (const c of others) {
    if ((permitsCharging && FREE_ACCESS.test(c.text)) || (prohibitsCharging && /\bmay charge\b/i.test(c.text))) {
      flags.push({
        level: "conflict",
        title: `Possible contradiction with section ${c.num}`,
        explanation: `This clause and section ${c.num} (“${c.heading}”) appear to pull in opposite directions on charging for access. Check that both can apply at once.`,
        sources: [`Section ${c.num}`],
      });
    }
  }

  // Time limits that differ from related reference law.
  const mine = dayPeriods(text);
  if (mine.length) {
    for (const ref of input.references) {
      if (similarity(text, ref.text) < 0.08) continue;
      const theirs = dayPeriods(ref.text);
      const differing = theirs.filter((d) => !mine.includes(d));
      if (theirs.length && differing.length === theirs.length) {
        flags.push({
          level: "warning",
          title: `Different time limit from ${ref.citation}`,
          explanation: `This clause sets ${mine.join(" / ")} days; ${ref.title} uses ${theirs.join(" / ")} days for a similar step. Two different deadlines may confuse institutions and the public.${ref.isSample ? " (Reference entry is sample data: verify against the official text.)" : ""}`,
          sources: [ref.citation],
        });
      }
    }
  }

  // Large jumps in penalties.
  if (/\b(one|two|five|ten) thousand penalty units\b/i.test(text))
    flags.push({ level: "warning", title: "Check proportionality", explanation: "The penalty is high compared with typical administrative offences. The Committee may wish to compare similar Acts.", sources: [] });

  return flags;
}

export function okFlag(engine: "claude" | "rules"): CheckFlag {
  return {
    level: "ok",
    title: "No contradictions found",
    explanation: engine === "claude"
      ? "Checked against the rest of this Bill and the reference law library."
      : "Rule-based checks found no broken references, style problems or conflicts. AI checks are not configured.",
    sources: [],
  };
}
