import { z } from "zod";
import { readFile } from "node:fs/promises";
import { sha256 } from "./crypto";

const text = z.string().trim().min(1);
const source = z.object({ source: z.url({ protocol: /^https$/ }), reviewer: text, date: z.iso.date() });
const bill = source.extend({ slug: text, version: text });
export const recordsSchema = z
  .object({
    translations: z.array(bill.extend({ language: text, key: text, original: text, summary: text })).default([]),
    votes: z
      .array(
        bill.extend({
          division: text,
          member: text,
          constituency: text,
          vote: z.enum(["For", "Against", "Abstained", "Absent"]),
        }),
      )
      .default([]),
    opinions: z
      .array(
        bill.extend({
          key: text,
          constituency: text,
          lat: z.number().min(4).max(12),
          lon: z.number().min(-4).max(2),
          support: z.int().nonnegative(),
          oppose: z.int().nonnegative(),
          unsure: z.int().nonnegative(),
        }),
      )
      .default([]),
    acts: z.array(source.extend({ citation: text, title: text, text })).default([]),
    publications: z.array(bill.extend({ title: text, reference: text })).default([]),
  })
  .strict();

export async function records() {
  if (!process.env.GAZETTE_RECORDS_FILE) return recordsSchema.parse({});
  const raw = await readFile(process.env.GAZETTE_RECORDS_FILE, "utf8");
  if (sha256(raw) !== process.env.GAZETTE_RECORDS_SHA256) throw new Error("Unapproved parliamentary data file");
  return recordsSchema.parse(JSON.parse(raw));
}
export function publishable(row: { support: number; oppose: number; unsure: number }) {
  return (
    row.support + row.oppose + row.unsure >= 10 &&
    [row.support, row.oppose, row.unsure].every((n) => n === 0 || n >= 10)
  );
}
