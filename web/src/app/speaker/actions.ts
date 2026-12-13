"use server";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth";
import { DomainError, toResult, type ActionResult } from "@/lib/errors";
import * as gz from "@/lib/services/gazettement";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new DomainError("Please sign in with your Ghana Card first.", "forbidden");
  return u;
}

async function run<T>(fn: (u: Awaited<ReturnType<typeof requireUser>>) => Promise<T>): Promise<ActionResult<T>> {
  const r = await toResult(async () => fn(await requireUser()));
  if (r.ok) { revalidatePath("/speaker"); revalidatePath("/clerk"); revalidatePath("/drafts"); revalidatePath("/"); }
  return r;
}

export async function checkRequestAction(id: string, complete: boolean, note: string) { return run((u) => gz.checkRequest(u, id, complete, note)); }
export async function committeeAdviceAction(id: string, advice: string) { return run((u) => gz.recordCommitteeAdvice(u, id, advice)); }
export async function decideGazettementAction(id: string, input: Parameters<typeof gz.decideGazettement>[2]) { return run((u) => gz.decideGazettement(u, id, input)); }
export async function recordGazettementAction(id: string, input: Parameters<typeof gz.recordGazettement>[2]) { return run((u) => gz.recordGazettement(u, id, input)); }
export async function certifyUrgencyAction(slug: string, urgent: boolean, reason: string) { return run((u) => gz.certifyUrgency(u, slug, urgent, reason)); }
export async function referBillAction(slug: string, committee: string) { return run((u) => gz.referBill(u, slug, committee)); }
