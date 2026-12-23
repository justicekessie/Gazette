import "server-only";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";

/**
 * OpenAI is used to structure uploaded bills and for optional reader assistance. The key is read from the
 * server environment (OPENAI_API_KEY, set in Vercel); it is never sent to the browser.
 */
export const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-5.4-mini";

export function openaiConfigured(): boolean {
  return !!process.env.OPENAI_API_KEY;
}

/** Strict structured outputs need every field present, so "unknown" is an empty string. */
export const BillStructureSchema = z.object({
  title: z.string().describe('Full short title as printed, e.g. "Public Data Access Bill, 2026". "" if none.'),
  summary: z.string().describe("One or two plain sentences, for citizens, on what the bill does. Written by you, not copied."),
  sponsor: z.string().describe('Who presents the bill, e.g. "Minister for Communications" or an MP\'s name. "" if not stated.'),
  versionLabel: z.string().describe('Which version this document is, in its own words, e.g. "As gazetted", "As amended by the Committee", "Draft 3", "As passed". "" if not stated.'),
  noticeNumber: z.string().describe('Gazette notice or Gazette number, as printed. "" if none.'),
  documentDate: z.string().describe('Gazette or document date as YYYY-MM-DD. "" if none.'),
  parts: z.array(z.object({
    title: z.string().describe('e.g. "Part I — Licensing". Use "Part I" if the bill has no parts.'),
    clauses: z.array(z.object({
      num: z.number().int(),
      heading: z.string().describe("The marginal note or section heading."),
      text: z.string().describe("The full text of the clause, copied exactly, subsections and paragraphs included."),
    })),
  })),
  warnings: z.array(z.string()).describe("Short notes for the person checking: unreadable passages, gaps in numbering, schedules left out."),
});
export type BillStructure = z.infer<typeof BillStructureSchema>;

const SYSTEM = `You convert the text of a bill before the Parliament of Ghana (or a draft bill) into a structured record for a legislative platform.
Rules:
- Copy the text of every clause EXACTLY as it appears in the document: same words, same numbering of subsections such as (1), (2) and paragraphs such as (a), (b). Do not summarise, correct, modernise or complete anything. Join lines broken by the page layout and drop page numbers, running headers and footers.
- A clause (section) starts with its number, e.g. "1." In printed Ghanaian bills the heading is the marginal note beside it.
- Keep clauses in order and in their Parts. If there are no Parts, put every clause in one part titled "Part I".
- Leave out the cover page, arrangement of sections, memorandum, and schedules from the clauses, but mention in warnings that a memorandum or schedules exist.
- Fill title, sponsor, versionLabel, noticeNumber and documentDate only from what the document says; use "" when it does not say.
- If the document is not a bill at all, return no parts and say so in warnings.`;

export class OpenAIRefusalError extends Error {}

/** Upper bound on text sent to the model (about 150k tokens). Longer files are refused. */
export const OPENAI_MAX_CHARS = 600_000;

export async function structureWithOpenAI(input: { fileName: string; text: string; pdf?: Uint8Array }): Promise<BillStructure> {
  const client = new OpenAI({ timeout: 280_000, maxRetries: 1 });
  const content: OpenAI.Responses.ResponseInputContent[] = input.pdf
    ? [
        { type: "input_text", text: `The bill is attached as a PDF ("${input.fileName}"). Its text layer was empty, so read the pages.` },
        { type: "input_file", filename: input.fileName, file_data: `data:application/pdf;base64,${Buffer.from(input.pdf).toString("base64")}` },
      ]
    : [{ type: "input_text", text: `<document name="${input.fileName.replace(/"/g, "")}">\n${input.text}\n</document>` }];

  const res = await client.responses.parse({
    model: OPENAI_MODEL,
    instructions: SYSTEM,
    input: [{ role: "user", content }],
    reasoning: { effort: "low" },
    max_output_tokens: 100_000,
    text: { format: zodTextFormat(BillStructureSchema, "bill_structure") },
  });
  for (const item of res.output)
    if (item.type === "message") for (const c of item.content) if (c.type === "refusal") throw new OpenAIRefusalError("The AI declined to read this file.");
  if (res.status === "incomplete") throw new Error(`OpenAI response incomplete: ${res.incomplete_details?.reason ?? "unknown"}`);
  if (!res.output_parsed) throw new Error("OpenAI response could not be parsed");
  return res.output_parsed;
}
