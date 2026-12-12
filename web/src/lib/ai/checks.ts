import Anthropic from "@anthropic-ai/sdk";
import type { CheckFlag } from "../domain";
import { aiConfigured, AI_MODEL, claudeCheck, AIRefusalError } from "./claude";
import { consistencyHeuristics, okFlag, structuralChecks, type CheckInput } from "./rules";

export interface CheckOutcome { engine: "claude" | "rules"; model: string | null; flags: CheckFlag[] }

function finalise(flags: CheckFlag[], engine: "claude" | "rules"): CheckFlag[] {
  const seen = new Set<string>();
  const unique = flags.filter((f) => {
    const k = `${f.level}|${f.title}|${f.explanation}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const issues = unique.filter((f) => f.level !== "ok");
  const order = { conflict: 0, warning: 1, ok: 2 } as const;
  return issues.length ? issues.sort((a, b) => order[a.level] - order[b.level]) : [unique.find((f) => f.level === "ok") ?? okFlag(engine)];
}

/** Runs structural checks always, then Claude if configured (falling back to heuristics). */
export async function checkProposedText(input: CheckInput, opts: { useAI?: boolean } = {}): Promise<CheckOutcome> {
  const structural = structuralChecks(input);
  if (structural.some((f) => f.title === "Clause text is missing")) return { engine: "rules", model: null, flags: structural };

  if (opts.useAI ?? aiConfigured()) {
    try {
      const ai = await claudeCheck(input);
      return { engine: "claude", model: AI_MODEL, flags: finalise([...structural, ...ai], "claude") };
    } catch (e) {
      const note: CheckFlag = {
        level: "warning",
        title: "AI review unavailable",
        explanation: e instanceof AIRefusalError ? e.message + " Rule-based checks were run instead." : "The AI service could not be reached, so rule-based checks were run instead. Try again later for a full review.",
        sources: [],
      };
      if (!(e instanceof AIRefusalError) && !(e instanceof Anthropic.APIError)) console.error("AI check failed", e);
      return { engine: "rules", model: null, flags: finalise([note, ...structural, ...consistencyHeuristics(input)], "rules") };
    }
  }
  return { engine: "rules", model: null, flags: finalise([...structural, ...consistencyHeuristics(input)], "rules") };
}
