"use server";
/** Server actions for the House desks: sittings, committees, the Speaker, the Business Committee, moderation and administration. */
import { revalidatePath } from "next/cache";
import { currentSession, currentUser } from "@/lib/auth";
import { DomainError, toResult } from "@/lib/errors";
import * as sittings from "@/lib/services/sittings";
import * as committee from "@/lib/services/committee";
import * as speaker from "@/lib/services/speaker";
import * as business from "@/lib/services/business-committee";
import * as gov from "@/lib/services/governance";
import * as settings from "@/lib/services/settings";
import { adminOverview } from "@/lib/services/admin";

async function me() {
  const u = await currentUser();
  if (!u) throw new DomainError("Please sign in first.", "forbidden");
  return u;
}
/** An administrator in a session that passed two-factor authentication, as the admin page requires. */
async function adminMe() {
  const s = await currentSession();
  if (!s || s.needs) throw new DomainError("Please sign in first.", "forbidden");
  await adminOverview(s.user.id, s.sessionId);
  return s.user;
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

/* ---------- the Speaker ---------- */
export async function recordRulingAction(input: { date: string; title: string; body: string; billSlug?: string; tags?: string }) {
  return toResult(async () => { await speaker.recordRuling(await me(), input); refresh("/speaker/rulings", "/rulings", "/speaker"); });
}
export async function setReportDeadlineAction(slug: string, date: string) {
  return toResult(async () => { await speaker.setReportDeadline(await me(), slug, date); refresh("/speaker", "/merge/committee"); });
}
export async function requestExtensionAction(slug: string, input: { newDueAt: string; reason: string }) {
  return toResult(async () => { await speaker.requestExtension(await me(), slug, input); refresh("/merge/committee", "/speaker"); });
}
export async function decideExtensionAction(id: string, grant: boolean, note?: string) {
  return toResult(async () => { await speaker.decideExtension(await me(), id, grant, note); refresh("/speaker", "/merge/committee"); });
}
export async function giveNoticeAction(input: { kind: string; title: string; text: string; billSlug?: string }) {
  return toResult(async () => { await speaker.giveNotice(await me(), input); refresh("/drafts", "/speaker"); });
}
export async function decideNoticeAction(id: string, admit: boolean, reason?: string) {
  return toResult(async () => { await speaker.decideNotice(await me(), id, admit, reason); refresh("/speaker", "/drafts", "/clerk/sittings", "/business"); });
}

/* ---------- the Business Committee ---------- */
export async function saveStatementAction(weekOf: string, body: string) {
  return toResult(async () => { await business.saveStatement(await me(), weekOf, body); refresh("/business"); });
}
export async function agreeStatementAction(weekOf: string) {
  return toResult(async () => { const r = await business.agreeStatement(await me(), weekOf); refresh("/business"); return r; });
}
export async function publishStatementAction(weekOf: string) {
  return toResult(async () => { await business.publishStatement(await me(), weekOf); refresh("/business", "/sittings", "/clerk/sittings"); });
}
export async function issueWhipAction(input: { weekOf: string; text: string }) {
  return toResult(async () => { await business.issueWhip(await me(), input); refresh("/business", "/drafts"); });
}

/* ---------- moderation ---------- */
export async function reviewDecisionAction(proposalId: string, agree: boolean, note?: string) {
  return toResult(async () => { await gov.reviewDecision(await me(), proposalId, agree, note); refresh("/moderation/quality"); });
}
export async function setLanguagesAction(langs: string[]) {
  return toResult(async () => { await gov.setLanguages(await me(), langs); refresh("/moderation"); });
}
export async function setSensitiveModeAction(slug: string, on: boolean, reason: string) {
  return toResult(async () => { await gov.setSensitiveMode(await me(), slug, on, reason); refresh("/moderation", `/bills/${slug}`); });
}
export async function saveReplyTemplatesAction(list: settings.ReplyTemplate[]) {
  return toResult(async () => { await settings.saveReplyTemplates(await me(), list); refresh("/moderation"); });
}
export async function recordTakedownAction(input: { authority: string; reference: string; target: string; receivedAt: string }) {
  return toResult(async () => { await gov.recordTakedown(await me(), input); refresh("/moderation/quality", "/admin"); });
}
export async function submitDataRequestAction(input: { kind: string; detail: string; contact?: string }) {
  return toResult(async () => { await gov.submitDataRequest(await currentUser(), input); refresh("/admin"); });
}

/* ---------- administration (two-factor session required) ---------- */
export async function decideTakedownAction(id: string, status: "complied" | "partly" | "refused", reason: string) {
  return toResult(async () => { await gov.decideTakedown(await adminMe(), id, status, reason); refresh("/admin", "/transparency"); });
}
export async function findAccountsAction(name: string) {
  return toResult(async () => gov.findAccounts(await adminMe(), name));
}
export async function requestRoleChangeAction(input: { userId: string; role: string; reason: string }) {
  return toResult(async () => { await gov.requestRoleChange(await adminMe(), input); refresh("/admin"); });
}
export async function decideRoleChangeAction(id: string, approve: boolean) {
  return toResult(async () => { await gov.decideRoleChange(await adminMe(), id, approve); refresh("/admin"); });
}
export async function closeDataRequestAction(id: string, status: "done" | "refused", response: string) {
  return toResult(async () => { await gov.closeDataRequest(await adminMe(), id, status, response); refresh("/admin"); });
}
export async function recordOpsAction(input: { kind: string; title: string; body: string; at: string }) {
  return toResult(async () => { await gov.recordOps(await adminMe(), input); refresh("/admin"); });
}
export async function setMaintenanceAction(on: boolean, message: string) {
  return toResult(async () => { await settings.setMaintenance(await adminMe(), on, message); refresh("/", "/admin"); });
}
export async function publishRulesAction(body: string, note: string) {
  return toResult(async () => { await settings.publishRules(await adminMe(), body, note); refresh("/rules", "/admin"); });
}
