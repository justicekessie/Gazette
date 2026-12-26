"use server";
/** Server actions for the law library. */
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth";
import { DomainError, toResult } from "@/lib/errors";
import * as law from "@/lib/services/law";
import * as drafts from "@/lib/services/drafts";
import { fileIdea } from "@/lib/services/house";

async function me() {
  const u = await currentUser();
  if (!u) throw new DomainError("Please sign in first.", "forbidden");
  return u;
}
export async function publishLawAction(slug: string, versionId: string, note: string) {
  return toResult(async () => { await law.publishLawVersion(await me(), versionId, note); revalidatePath("/law"); revalidatePath(`/law/${slug}`); });
}
export async function correctLawAction(slug: string, input: { versionId: string; eid: string; blockIndex: number; text: string; note: string }) {
  return toResult(async () => { await law.correctLawText(await me(), input); revalidatePath(`/law/${slug}`); });
}
/** The Constitution's articles, for the editors' citation menu. */
export async function constitutionArticlesAction() {
  return toResult(async () => law.constitutionArticles());
}

/* ---------- amending the law ---------- */
/** Put a drafted amendment at the end of one of the sponsor's draft bills. */
export async function amendmentToDraftAction(draftSlug: string, clause: { heading: string; text: string }) {
  return toResult(async () => { await drafts.appendDraftClause(await me(), draftSlug, clause); revalidatePath(`/drafts/${draftSlug}`); return { slug: draftSlug }; });
}
/** Start a new amending bill with the drafted amendment as its first operative clause. */
export async function amendingBillAction(input: { title: string; summary: string; heading: string; text: string }) {
  return toResult(async () => {
    const u = await me();
    const bill = await drafts.startDraft(u, { title: input.title, summary: input.summary });
    await drafts.appendDraftClause(u, bill.slug, { heading: input.heading, text: input.text });
    revalidatePath("/drafts");
    return { slug: bill.slug };
  });
}
/** A citizen suggests the amendment as a bill idea for MPs to take up. */
export async function amendmentIdeaAction(input: { title: string; problem: string; proposal: string; tags?: string }) {
  return toResult(async () => { const i = await fileIdea(await me(), input); revalidatePath("/ideas"); return { id: i.id }; });
}
