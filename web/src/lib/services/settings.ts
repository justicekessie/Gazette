/** Platform settings kept in the database: maintenance mode, the moderation rulebook, reply templates. */
import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { canModerate, ensure } from "../permissions";
import { audit } from "./audit";

async function read<T>(key: string, fallback: T): Promise<T> {
  const s = await db.setting.findUnique({ where: { key } });
  if (!s) return fallback;
  try { return JSON.parse(s.value) as T; } catch { return fallback; }
}
async function write(u: User, key: string, value: unknown) {
  await db.setting.upsert({ where: { key }, create: { key, value: JSON.stringify(value), updatedById: u.id }, update: { value: JSON.stringify(value), updatedById: u.id } });
}

/* ---------- maintenance mode ---------- */
export type Maintenance = { on: boolean; message: string };
export const maintenance = () => read<Maintenance>("maintenance", { on: false, message: "" });
export async function setMaintenance(admin: User, on: boolean, message: string) {
  ensure(admin.role === "admin", "Only an administrator can do that.");
  const m = { on, message: message.trim().slice(0, 300) || "Ghazette is being updated. You can read everything, but new proposals and votes are paused for a short while." };
  await write(admin, "maintenance", m);
  await audit(admin.id, on ? "maintenance.on" : "maintenance.off", "setting:maintenance", { label: m.message });
}
/** Called before any new proposal, reply, support or vote. */
export async function assertOpen() {
  const m = await maintenance();
  if (m.on) throw new DomainError(m.message || "Ghazette is in maintenance. Please try again shortly.", "conflict");
}

/* ---------- the moderation rulebook ---------- */
export type RuleVersion = { version: number; body: string; note: string; publishedAt: string; by: string };
export const DEFAULT_RULES = `# How Ghazette moderates

## What we remove
- **Abuse:** threats, insults aimed at a person, hate based on who someone is.
- **Personal information:** phone numbers, addresses, ID numbers or health details about anyone.
- **Spam:** advertising, the same text posted again and again, links with nothing to do with the bill.

## What we return for editing
- **Off topic:** a point that is not about the clause it was posted on. We say which clause fits better.

## What we never remove
- Strong disagreement with a bill, a Member, a party or the Government.
- Criticism of moderators or of Ghazette.

## Your rights
- Every removal comes with the rule it broke.
- You can appeal once. A different moderator decides the appeal.`;
export async function rulebook(): Promise<RuleVersion[]> {
  const v = await read<RuleVersion[]>("rulebook", []);
  return v.length ? v : [{ version: 1, body: DEFAULT_RULES, note: "First edition", publishedAt: "", by: "Ghazette" }];
}
export async function publishRules(u: User, body: string, note: string) {
  ensure(u.role === "admin", "Only an administrator publishes a new edition of the rules.");
  const text = body.replace(/\r/g, "").trim().slice(0, 30000);
  if (text.length < 100) throw new DomainError("The rules are too short.");
  const why = note.trim().slice(0, 300);
  if (why.length < 5) throw new DomainError("Say what changed in this edition.");
  const all = await rulebook();
  if (all[0].body === text) throw new DomainError("Nothing has changed.");
  const next = { version: all[0].version + 1, body: text, note: why, publishedAt: new Date().toISOString(), by: u.fullName ?? "Administrator" };
  await write(u, "rulebook", [next, ...all].slice(0, 50));
  await audit(u.id, "rules.publish", "setting:rulebook", { label: `Edition ${next.version}: ${why}` });
  return next;
}

/* ---------- reply templates ---------- */
export type ReplyTemplate = { name: string; body: string };
export const DEFAULT_TEMPLATES: ReplyTemplate[] = [
  { name: "Personal information", body: "We removed this because it includes personal information about someone. Please post your point again without names, numbers or addresses." },
  { name: "Abuse", body: "We removed this because it attacks a person rather than the clause. You are welcome to disagree strongly with the bill." },
  { name: "Off topic: wrong clause", body: "This is a good point, but it is about a different clause. Please post it on clause [number], where the committee will see it with the right text." },
  { name: "Spam", body: "We removed this because it repeats text posted elsewhere or advertises something." },
];
export const replyTemplates = () => read<ReplyTemplate[]>("reply_templates", DEFAULT_TEMPLATES);
export async function saveReplyTemplates(u: User, list: ReplyTemplate[]) {
  ensure(canModerate(u), "Only moderators can change reply templates.");
  const clean = list.map((t) => ({ name: t.name.trim().slice(0, 60), body: t.body.trim().slice(0, 1000) })).filter((t) => t.name && t.body.length >= 10).slice(0, 30);
  await write(u, "reply_templates", clean);
}
