import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { CheckFlag } from "../domain";
import type { CheckInput } from "./rules";

export const AI_MODEL = process.env.AI_MODEL || "claude-opus-5-5";

export function aiConfigured(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.AI_ENABLED === "true");
}

const FlagsSchema = z.object({
  flags: z.array(
    z.object({
      level: z.enum(["conflict", "warning", "ok"]),
      title: z.string(),
      explanation: z.string(),
      sources: z.array(z.string()),
    }),
  ),
});

const SYSTEM = `You review proposed amendments to bills before the Parliament of Ghana for a legislative drafting office.
Given the full text of a bill, the current and proposed wording of one clause, and a library of reference law, identify:
- contradictions between the proposed clause and other clauses of the same bill;
- inconsistencies with the reference law provided (only cite provisions that appear in the library; never invent law);
- broken or changed cross-references;
- drafting problems a parliamentary drafter would raise (ambiguity, "will" instead of "shall", undefined terms).
Report each issue once. Use level "conflict" for a genuine contradiction or broken reference, "warning" for something a
reviewer should look at, and return a single "ok" flag if there are no issues. Explanations are one or two plain sentences
for a non-lawyer, quoting the provisions involved. List the provisions you rely on in "sources" (e.g. "Section 4(2)",
"Act 989, s.23"). You assist human reviewers; you do not decide.`;

function renderInput(input: CheckInput): string {
  const current = input.clauses.find((c) => c.key === input.clauseKey);
  const bill = input.clauses.map((c) => `Section ${c.num}. ${c.heading}\n${c.key === input.clauseKey ? "[THIS CLAUSE — CURRENT TEXT]\n" : ""}${c.text}`).join("\n\n");
  const refs = input.references.length
    ? input.references.map((r) => `${r.citation} — ${r.title}${r.isSample ? " (sample excerpt; may be incomplete)" : ""}\n${r.text}`).join("\n\n")
    : "(The reference library is empty.)";
  return `<bill title="${input.billTitle}">\n${bill}\n</bill>\n\n<reference_law>\n${refs}\n</reference_law>\n\n<proposed_change section="${current?.num}">\nCurrent: ${current?.text}\nProposed: ${input.newText}\n</proposed_change>`;
}

export class AIRefusalError extends Error {}

/** Claude contradiction check with structured output. Throws on API errors so callers can fall back. */
export async function claudeCheck(input: CheckInput): Promise<CheckFlag[]> {
  const client = new Anthropic({ timeout: 120_000 });
  const msg = await client.beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "high", format: betaZodOutputFormat(FlagsSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: renderInput(input) }],
  });
  if (msg.stop_reason === "refusal") throw new AIRefusalError("The AI declined to review this text.");
  const parsed = msg.parsed_output;
  if (!parsed) throw new Error("AI response could not be parsed");
  return parsed.flags;
}
