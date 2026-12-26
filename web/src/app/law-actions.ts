"use server";
/** Server actions for the law library. */
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth";
import { DomainError, toResult } from "@/lib/errors";
import * as law from "@/lib/services/law";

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
