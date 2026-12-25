"use server";
/** Server actions for the House desks: sittings, committees, the Speaker, the Business Committee, moderation and administration. */
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth";
import { DomainError, toResult } from "@/lib/errors";
import * as sittings from "@/lib/services/sittings";
import * as committee from "@/lib/services/committee";

async function me() {
  const u = await currentUser();
  if (!u) throw new DomainError("Please sign in first.", "forbidden");
  return u;
}
const refresh = (...paths: string[]) => { for (const p of paths) revalidatePath(p); };

/* ---------- sittings ---------- */
export async function createSittingAction(input: { date: string; meeting?: string; note?: string }) {
  return toResult(async () => { const s = await sittings.createSitting(await me(), input); refresh("/clerk/sittings", "/sittings"); return { id: s.id }; });
}
export async function updateSittingAction(id: string, input: { status?: string; meeting?: string; note?: string; hansardUrl?: string }) {
  return toResult(async () => { await sittings.updateSitting(await me(), id, input); refresh("/clerk/sittings", "/sittings"); });
}
export async function addItemAction(sittingId: string, input: { kind: string; title?: string; detail?: string; billSlug?: string; stage?: string }) {
  return toResult(async () => { await sittings.addItem(await me(), sittingId, input); refresh("/clerk/sittings"); });
}
export async function moveItemAction(itemId: string, dir: -1 | 1) {
  return toResult(async () => { await sittings.moveItem(await me(), itemId, dir); refresh("/clerk/sittings"); });
}
export async function removeItemAction(itemId: string) {
  return toResult(async () => { await sittings.removeItem(await me(), itemId); refresh("/clerk/sittings"); });
}
export async function publishOrderPaperAction(sittingId: string) {
  return toResult(async () => { await sittings.publishOrderPaper(await me(), sittingId); refresh("/clerk/sittings", "/sittings", "/"); });
}
export async function recordOutcomeAction(itemId: string, input: { outcome: string; note?: string }) {
  return toResult(async () => { await sittings.recordOutcome(await me(), itemId, input); refresh("/clerk/sittings", "/clerk", "/", "/sittings"); });
}
export async function publishVotesAction(sittingId: string) {
  return toResult(async () => { await sittings.publishVotes(await me(), sittingId); refresh("/clerk/sittings", "/sittings"); });
}
export async function layPaperAction(input: { sittingId?: string; billSlug?: string; kind: string; title: string; laidBy: string; laidAt: string }) {
  return toResult(async () => { await sittings.layPaper(await me(), input); refresh("/clerk/sittings", "/clerk", "/sittings"); });
}
export async function authenticateBillAction(slug: string) {
  return toResult(async () => { await sittings.authenticateBill(await me(), slug); refresh("/clerk/sittings", `/bills/${slug}`); });
}
export async function recordAssentAction(slug: string, input: { assentedAt: string; actNumber: string }) {
  return toResult(async () => { await sittings.recordAssent(await me(), slug, input); refresh("/clerk/sittings", "/clerk", `/bills/${slug}`, "/"); });
}

/* ---------- committees ---------- */
export async function recordCommitteeSittingAction(input: { committee: string; date: string; agenda?: string; attendance?: string[]; quorum?: boolean; minutes?: string }) {
  return toResult(async () => { await committee.recordCommitteeSitting(await me(), input); refresh("/merge/committee"); });
}
export async function recordHearingAction(input: { billSlug: string; kind: string; fromName: string; summary: string; receivedAt: string }) {
  return toResult(async () => { await committee.recordHearing(await me(), input); refresh("/merge/committee", `/merge/report/${input.billSlug}`, "/insights"); });
}
export async function declareInterestAction(input: { billSlug: string; note: string; name?: string }) {
  return toResult(async () => { await committee.declareInterest(await me(), input); refresh("/merge/committee", `/merge/report/${input.billSlug}`); });
}
export async function saveReportAction(slug: string, body: string) {
  return toResult(async () => { await committee.saveReport(await me(), slug, body); refresh(`/merge/report/${slug}`, "/merge/committee"); });
}
export async function markReportReadyAction(slug: string) {
  return toResult(async () => { await committee.markReportReady(await me(), slug); refresh(`/merge/report/${slug}`, "/merge/committee", "/clerk/sittings"); });
}
