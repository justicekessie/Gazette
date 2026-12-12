/**
 * Automatic pre-screening of public proposals. A flagged proposal is HELD for a human
 * moderator — never removed automatically.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { REPORT_CATEGORIES, type ScreenFlag } from "../domain";
import { AI_MODEL, aiConfigured } from "./claude";

/**
 * Placeholder list. Replace with a vetted, maintained list covering English and Ghanaian
 * languages (Twi, Ga, Ewe, Dagbani, Hausa…) before launch.
 */
const ABUSIVE = ["fuck", "fucking", "shit", "bastard", "idiot", "moron", "imbecile", "kill yourself", "go and die"];

export function ruleScreen(text: string): ScreenFlag[] {
  const flags: ScreenFlag[] = [];
  const t = text.toLowerCase();
  if (/(?:\+?233|\b0)[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/.test(text)) flags.push({ category: "personal_info", reason: "Contains what looks like a phone number." });
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(text)) flags.push({ category: "personal_info", reason: "Contains an email address." });
  if (/\bGHA-?\d{9}-?\d\b/i.test(text)) flags.push({ category: "personal_info", reason: "Contains what looks like a Ghana Card number." });
  if (/https?:\/\/|www\.\w/i.test(text)) flags.push({ category: "spam", reason: "Contains a link." });
  const hit = ABUSIVE.find((w) => new RegExp(`\\b${w.replace(/ /g, "\\s+")}\\b`, "i").test(t));
  if (hit) flags.push({ category: "abuse", reason: "Contains language that may be abusive." });
  const letters = text.replace(/[^A-Za-z]/g, "");
  if (letters.length > 30 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.7) flags.push({ category: "spam", reason: "Written mostly in capital letters." });
  if (/(.)\1{7,}/.test(text) || /\b(\w+)(\s+\1\b){4,}/i.test(text)) flags.push({ category: "spam", reason: "Contains repeated characters or words." });
  return flags;
}

const ScreenSchema = z.object({
  hold: z.boolean(),
  flags: z.array(z.object({ category: z.enum(REPORT_CATEGORIES), reason: z.string() })),
});

const SYSTEM = `You pre-screen public comments on bills before the Parliament of Ghana. Hold a comment for human review only if it
contains: abuse, hate, threats or harassment; personal information about an identifiable private person; spam or
advertising; or content plainly unrelated to the bill. Strong criticism of the bill, of the government, of MPs or of
public institutions is legitimate political speech and must NOT be held. When unsure, do not hold. Comments may mix
English with Ghanaian languages. Give each reason in one short sentence. You never remove anything; a person decides.`;

async function aiScreen(billTitle: string, clauseHeading: string, text: string): Promise<ScreenFlag[]> {
  const client = new Anthropic({ timeout: 30_000, maxRetries: 1 });
  const msg = await client.beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(ScreenSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `<bill>${billTitle}</bill>\n<clause>${clauseHeading}</clause>\n<comment>\n${text}\n</comment>` }],
  });
  if (msg.stop_reason === "refusal" || !msg.parsed_output) return [];
  return msg.parsed_output.hold ? msg.parsed_output.flags : [];
}

/** Rules always; Claude too when configured. If Claude fails, the rule result stands. */
export async function screenProposal(input: { billTitle: string; clauseHeading: string; text: string }, opts: { useAI?: boolean } = {}): Promise<ScreenFlag[]> {
  const flags = ruleScreen(input.text);
  if (opts.useAI ?? aiConfigured()) {
    try {
      flags.push(...(await aiScreen(input.billTitle, input.clauseHeading, input.text)));
    } catch (e) {
      if (!(e instanceof Anthropic.APIError)) console.error("AI screening failed", e);
    }
  }
  const seen = new Set<string>();
  return flags.filter((f) => !seen.has(f.reason) && seen.add(f.reason));
}
