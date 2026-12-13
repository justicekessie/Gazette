"use server";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth";
import { DomainError, toResult, type ActionResult } from "@/lib/errors";
import * as house from "@/lib/services/house";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new DomainError("Please sign in with your Ghana Card first.", "forbidden");
  return u;
}

export async function fileIdeaAction(input: { title: string; problem: string; proposal: string; tags?: string }): Promise<ActionResult> {
  const r = await toResult(async () => { await house.fileIdea(await requireUser(), input); return undefined; });
  if (r.ok) revalidatePath("/ideas");
  return r;
}
export async function closeIdeaAction(id: string, reason?: string): Promise<ActionResult> {
  const r = await toResult(async () => { await house.closeIdea(await requireUser(), id, reason); return undefined; });
  if (r.ok) revalidatePath("/ideas");
  return r;
}
export async function adoptIdeaAction(id: string, title?: string): Promise<ActionResult<{ slug: string }>> {
  const r = await toResult(async () => ({ slug: (await house.adoptIdea(await requireUser(), id, { title })).slug }));
  if (r.ok) { revalidatePath("/ideas"); revalidatePath("/drafts"); }
  return r;
}
export async function fileMinorityAction(slug: string, body: string, joinedBy: string): Promise<ActionResult> {
  const r = await toResult(async () => { await house.fileMinorityStatement(await requireUser(), slug, { body, joinedBy }); return undefined; });
  if (r.ok) revalidatePath(`/bills/${slug}`);
  return r;
}
export async function withdrawMinorityAction(slug: string, id: string): Promise<ActionResult> {
  const r = await toResult(async () => { await house.withdrawMinorityStatement(await requireUser(), id); return undefined; });
  if (r.ok) revalidatePath(`/bills/${slug}`);
  return r;
}
