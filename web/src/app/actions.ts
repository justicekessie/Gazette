"use server";
import { authenticate, register } from "@/lib/services/passwords";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { currentSession, currentUser, setSessionCookie, clearSessionCookie, demoMode, SESSION_COOKIE } from "@/lib/auth";
import { db } from "@/lib/db";
import { hmac } from "@/lib/crypto";
import { DomainError, toResult, type ActionResult } from "@/lib/errors";
import type { CheckFlag } from "@/lib/domain";
import { DEMO_ACCOUNTS } from "@/lib/demo";
import { completeAccountVerification, sessionState, createSession, endSession, setDisplayMode, startAccountVerification } from "@/lib/services/identity";
import { createProposal, createReply, toggleSupport, type NewProposal } from "@/lib/services/proposals";
import { castClauseVote, clauseVoteReasons, clearClauseVote, setClauseVoteReview } from "@/lib/services/clause-votes";
import { openChangeRequest, runChecks, type NewChangeRequest } from "@/lib/services/drafting";
import { decideChangeRequest, type DecisionInput } from "@/lib/services/merge";
import { appointDrafter, revokeAppointment } from "@/lib/services/appointments";
import { dispatchSms } from "@/lib/services/phone";
import { latestNotifications, markAllRead, markRead, toggleFollow } from "@/lib/services/notifications";
import { appealRemoval, bulkModerate, claimProposal, decideAppeal, escalateProposal, moderateProposal, releaseClaim, reportProposal, resubmitProposal, type ModerationAction } from "@/lib/services/moderation";
import { intakeGazettedBill, recordStage, revokeAffiliation, setInputWindow, verifyAffiliation, type AffiliationInput, type IntakeInput, type StageInput } from "@/lib/services/clerk";
import { importBillVersion, importDraftBill, type DraftImportInput, type VersionImportInput } from "@/lib/services/imports";
import { searchPeople } from "@/lib/queries";
import { beginTwoFactorSetup, confirmTwoFactorSetup, disableTwoFactor, regenerateRecoveryCodes, resetTwoFactor, verifySecondFactor } from "@/lib/services/two-factor";
import { deleteAccount, recordConsent, setProfileVisibility, setRegion } from "@/lib/services/account";
import { canVerifyAffiliations } from "@/lib/permissions";
import { confirmEmail, removeEmailAddress, resendVerification, setEmailAddress, unsubscribeByToken, updateEmailPreferences } from "@/lib/services/email";
import { approveSummary, draftSummariesWithAI, saveSummary, unpublishSummary, type DraftScope, type SummaryTarget } from "@/lib/services/summaries";
import { editTheme, groupThemes, publishClauseThemes, setThemeStatus, type GroupScope, type ThemeStatus } from "@/lib/services/themes";

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new DomainError("Please sign in first.", "forbidden");
  return u;
}

/* ---------- identity ---------- */
export async function passwordAccess(form: FormData) {
  return toResult(async () => {
    const input = Object.fromEntries(form);
    const id = input.method === "signup" ? await register(input) : await authenticate(input, input.newPassword);
    if (id === null) return { next: "replace" as const };
    const token = await createSession(id);
    const state = await sessionState(token);
    if (!state) throw new DomainError("Your session expired. Sign in again.");
    await setSessionCookie(token);
    return { next: state.needs };
  });
}

export async function startIdentityCheck(card: string, phone: string): Promise<ActionResult<{ challengeId: string; devCode?: string }>> {
  return toResult(async () => startAccountVerification((await requireUser()).id, String(card), String(phone)));
}

export async function confirmIdentityCheck(challengeId: string, code: string): Promise<ActionResult> {
  const r = await toResult(async () => { await completeAccountVerification((await requireUser()).id, String(challengeId), String(code)); return undefined; });
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

/* ---------- two-factor sign-in ---------- */
/** The session for two-factor steps: signed in, or waiting at the given step. */
async function sessionFor(allowed: ("verify" | "setup" | null)[]) {
  const st = await currentSession();
  if (!st) throw new DomainError("Your sign-in has expired. Start again.", "forbidden");
  if (!allowed.includes(st.needs)) throw new DomainError(st.needs === "verify" ? "Enter your two-factor code first." : "Set up two-factor sign-in first.", "forbidden");
  return st;
}

/** `proof` (a current app code or a recovery code) is needed only when moving an existing setup to a new phone. */
export async function startTwoFactorSetup(proof?: string): Promise<ActionResult<{ key: string; uri: string; qr: string }>> {
  const r = await toResult(async () => {
    const st = await sessionFor(["setup", null]);
    return beginTwoFactorSetup(st.user.id, { sessionId: st.sessionId, proof: proof === undefined ? undefined : String(proof) });
  });
  if (!r.ok && /Sign in again/.test(r.error)) await clearSessionCookie();
  return r;
}

export async function finishTwoFactorSetup(code: string): Promise<ActionResult<{ recoveryCodes: string[] }>> {
  const r = await toResult(async () => {
    const st = await sessionFor(["setup", null]);
    return confirmTwoFactorSetup(st.user.id, String(code), st.sessionId);
  });
  if (r.ok) revalidatePath("/account");
  return r;
}

export async function submitSecondFactor(code: string): Promise<ActionResult<{ recoveryCodesLeft: number | null }>> {
  const r = await toResult(async () => {
    const st = await sessionFor(["verify"]);
    const v = await verifySecondFactor(st.sessionId, String(code));
    return { recoveryCodesLeft: v.recoveryCodesLeft };
  });
  if (!r.ok && /Sign in again|expired/.test(r.error)) await clearSessionCookie();
  return r;
}

export async function newRecoveryCodes(code: string): Promise<ActionResult<{ recoveryCodes: string[] }>> {
  const r = await toResult(async () => {
    const st = await sessionFor([null]);
    return regenerateRecoveryCodes(st.user.id, st.sessionId, String(code));
  });
  if (r.ok) revalidatePath("/account");
  else if (/Sign in again/.test(r.error)) await clearSessionCookie();
  return r;
}

export async function turnOffTwoFactor(code: string): Promise<ActionResult> {
  const r = await toResult(async () => {
    const st = await sessionFor([null]);
    await disableTwoFactor(st.user.id, st.sessionId, String(code));
    return undefined;
  });
  if (r.ok) revalidatePath("/account");
  else if (/Sign in again/.test(r.error)) await clearSessionCookie();
  return r;
}

export async function resetTwoFactorAction(userId: string, reason: string): Promise<ActionResult> {
  return toResult(async () => { await resetTwoFactor(await requireUser(), String(userId), String(reason)); return undefined; });
}

export async function chooseDisplay(mode: string): Promise<ActionResult> {
  return toResult(async () => { await setDisplayMode((await requireUser()).id, mode); return undefined; });
}

/* ---------- data protection (Act 843) ---------- */
export async function setProfilePublic(visible: boolean): Promise<ActionResult> {
  const r = await toResult(async () => { await setProfileVisibility((await requireUser()).id, visible === true); return undefined; });
  if (r.ok) revalidatePath("/account");
  return r;
}

export async function changeRegion(region: string): Promise<ActionResult> {
  const r = await toResult(async () => { await setRegion((await requireUser()).id, String(region)); return undefined; });
  if (r.ok) revalidatePath("/account");
  return r;
}

export async function acceptPrivacyNotice(): Promise<ActionResult> {
  const r = await toResult(async () => { await recordConsent((await requireUser()).id); return undefined; });
  if (r.ok) revalidatePath("/account");
  return r;
}

/* ---------- email notifications ---------- */
export async function setEmailAction(address: string, consent: boolean): Promise<ActionResult> {
  const r = await toResult(async () => { await setEmailAddress(await requireUser(), String(address), consent === true); return undefined; });
  if (r.ok) revalidatePath("/account");
  return r;
}

export async function resendEmailConfirmation(): Promise<ActionResult> {
  return toResult(async () => { await resendVerification((await requireUser()).id); return undefined; });
}

export async function saveEmailPreferences(frequency: string, categories: string[]): Promise<ActionResult> {
  const r = await toResult(async () => {
    await updateEmailPreferences((await requireUser()).id, { frequency: String(frequency), categories: Array.isArray(categories) ? categories.map(String) : [] });
    return undefined;
  });
  if (r.ok) revalidatePath("/account");
  return r;
}

export async function removeEmailAction(): Promise<ActionResult> {
  const r = await toResult(async () => { await removeEmailAddress((await requireUser()).id); return undefined; });
  if (r.ok) revalidatePath("/account");
  return r;
}

/** From the link in the confirmation email (no sign-in needed: the token is the proof). */
export async function confirmEmailAction(token: string): Promise<"done" | "invalid" | "expired"> {
  const r = await confirmEmail(String(token));
  return r.ok ? "done" : r.reason;
}

/** From the unsubscribe link in an email (no sign-in needed: the signed link is the proof). */
export async function unsubscribeEmailAction(u: string, t: string): Promise<boolean> {
  return unsubscribeByToken(String(u), String(t));
}

export async function deleteMyAccount(confirmation: string): Promise<ActionResult> {
  const r = await toResult(async () => { await deleteAccount(await requireUser(), String(confirmation)); return undefined; });
  if (r.ok) await clearSessionCookie();
  return r;
}

export async function signOut() {
  return endAndRedirect("/");
}

export async function switchAdminAccount() {
  return endAndRedirect("/admin");
}

async function endAndRedirect(destination: "/" | "/admin") {
  const jar = await cookies();
  await endSession(jar.get(SESSION_COOKIE)?.value);
  await clearSessionCookie();
  redirect(destination);
}

/** Demo mode only: sign in as a seeded account without NIA verification. */
export async function demoSignIn(formData: FormData) {
  if (!demoMode()) throw new Error("Demo sign-in is disabled");
  const card = String(formData.get("card"));
  if (!DEMO_ACCOUNTS.some((a) => a.card === card)) throw new Error("Unknown demo account");
  const next = String(formData.get("next") || "");
  // Show setup problems on the demo page instead of a generic server error.
  let hash: string;
  try {
    hash = hmac(card);
  } catch {
    redirect(`/demo?error=secret`);
  }
  const user = await db.user.findUnique({ where: { ghanaCardHash: hash } });
  if (!user) redirect(`/demo?error=missing${next ? `&next=${encodeURIComponent(next)}` : ""}`);
  // Demo accounts skip two-factor sign-in so anyone can try the official roles (demo mode only).
  await setSessionCookie(await createSession(user.id, { mfaMethod: "demo" }));
  const home: Record<string, string> = { clerk: "/clerk", speaker: "/dashboard", leader: "/dashboard", moderator: "/moderation" };
  redirect(next.startsWith("/") ? next : home[user.role] ?? "/");
}

/* ---------- public input ---------- */
export async function submitProposal(input: NewProposal): Promise<ActionResult<{ id: string; held: boolean }>> {
  const r = await toResult(async () => {
    const p = await createProposal(await requireUser(), input);
    return { id: p.id, held: p.moderation === "held" };
  });
  if (r.ok) revalidatePath(`/bills/${input.billSlug}`);
  return r;
}

export async function supportProposal(proposalId: string, billSlug: string): Promise<ActionResult<{ supported: boolean; count: number }>> {
  const r = await toResult(async () => toggleSupport(await requireUser(), proposalId));
  if (r.ok) revalidatePath(`/bills/${billSlug}`);
  return r;
}

export async function replyAction(proposalId: string, text: string, billSlug: string): Promise<ActionResult<{ id: string; held: boolean }>> {
  const r = await toResult(async () => {
    const p = await createReply(await requireUser(), { proposalId, text });
    return { id: p.id, held: p.moderation === "held" };
  });
  if (r.ok) revalidatePath(`/bills/${billSlug}`);
  return r;
}

/* ---------- clause voting ---------- */
export async function voteOnClause(billSlug: string, clauseKey: string, stance: string, reason?: string): Promise<ActionResult<{ stance: string; changed: boolean }>> {
  const r = await toResult(async () => castClauseVote(await requireUser(), { billSlug, clauseKey, stance, reason, channel: "web" }));
  if (r.ok) revalidatePath(`/bills/${billSlug}`);
  return r;
}

export async function withdrawClauseVote(billSlug: string, clauseKey: string): Promise<ActionResult<{ removed: boolean }>> {
  const r = await toResult(async () => clearClauseVote(await requireUser(), { billSlug, clauseKey }));
  if (r.ok) revalidatePath(`/bills/${billSlug}`);
  return r;
}

export async function loadVoteReasons(billSlug: string, clauseKey: string): Promise<ActionResult<Awaited<ReturnType<typeof clauseVoteReasons>>>> {
  return toResult(async () => clauseVoteReasons(await requireUser(), billSlug, clauseKey));
}

export async function voteReviewAction(billSlug: string, clauseKey: string, flag: boolean, note: string): Promise<ActionResult> {
  const r = await toResult(async () => { await setClauseVoteReview(await requireUser(), { billSlug, clauseKey, flag, note }); return undefined; });
  if (r.ok) { revalidatePath("/moderation"); revalidatePath(`/bills/${billSlug}`); }
  return r;
}

/* ---------- drafting ---------- */
export async function runDraftChecks(billSlug: string, clauseKey: string, text: string): Promise<ActionResult<{ checkRunId: string; engine: string; model: string | null; flags: CheckFlag[] }>> {
  return toResult(async () => runChecks(await requireUser(), billSlug, clauseKey, text));
}

export async function submitChangeRequest(input: NewChangeRequest): Promise<ActionResult<{ code: string }>> {
  const r = await toResult(async () => ({ code: (await openChangeRequest(await requireUser(), input)).code }));
  if (r.ok) { revalidatePath(`/drafting/${input.billSlug}`); revalidatePath("/merge"); revalidatePath(`/bills/${input.billSlug}`); }
  return r;
}

/* ---------- merge panel ---------- */
export async function decide(input: DecisionInput & { billSlug: string }): Promise<ActionResult<{ version: string; supporters: number }>> {
  const r = await toResult(async () => {
    const res = await decideChangeRequest(await requireUser(), input);
    return { version: res.version, supporters: res.supporters };
  });
  if (r.ok) { revalidatePath("/merge"); revalidatePath(`/bills/${input.billSlug}`); revalidatePath("/dashboard"); }
  return r;
}

/* ---------- leadership ---------- */
export async function appoint(userId: string, billSlug: string, days: number): Promise<ActionResult> {
  const r = await toResult(async () => { await appointDrafter(await requireUser(), { userId, billSlug, days }); return undefined; });
  if (r.ok) revalidatePath("/dashboard");
  return r;
}

export async function revoke(appointmentId: string): Promise<ActionResult> {
  const r = await toResult(async () => { await revokeAppointment(await requireUser(), appointmentId); return undefined; });
  if (r.ok) revalidatePath("/dashboard");
  return r;
}

/* ---------- notifications ---------- */
export async function loadNotifications(): Promise<ActionResult<{ unread: number; items: { id: string; title: string; body: string; link: string; read: boolean; createdAt: string }[] }>> {
  return toResult(async () => {
    const r = await latestNotifications((await requireUser()).id);
    return { unread: r.unread, items: r.items.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: !!n.readAt, createdAt: n.createdAt.toISOString() })) };
  });
}

export async function readAllNotifications(): Promise<ActionResult> {
  const r = await toResult(async () => { await markAllRead((await requireUser()).id); return undefined; });
  if (r.ok) revalidatePath("/notifications");
  return r;
}

export async function readNotification(id: string): Promise<ActionResult> {
  return toResult(async () => { await markRead((await requireUser()).id, id); return undefined; });
}

export async function followBillAction(billSlug: string): Promise<ActionResult<{ following: boolean }>> {
  const r = await toResult(async () => toggleFollow(await requireUser(), billSlug));
  if (r.ok) revalidatePath(`/bills/${billSlug}`);
  return r;
}

/* ---------- moderation ---------- */
export async function reportAction(proposalId: string, category: string, note: string, billSlug: string): Promise<ActionResult> {
  const r = await toResult(async () => { await reportProposal(await requireUser(), proposalId, category, note); return undefined; });
  if (r.ok) { revalidatePath(`/bills/${billSlug}`); revalidatePath("/moderation"); }
  return r;
}

export async function moderateAction(proposalId: string, action: ModerationAction, category: string, reason: string, billSlug: string): Promise<ActionResult> {
  const r = await toResult(async () => { await moderateProposal(await requireUser(), proposalId, action, category, reason); return undefined; });
  if (r.ok) { revalidatePath("/moderation"); revalidatePath(`/bills/${billSlug}`); }
  return r;
}

export async function bulkModerateAction(ids: string[], action: ModerationAction, category: string, reason: string): Promise<ActionResult<{ done: number; failed: { id: string; error: string }[] }>> {
  const r = await toResult(async () => { const out = await bulkModerate(await requireUser(), ids, action, category, reason); return { done: out.done.length, failed: out.failed }; });
  revalidatePath("/moderation");
  return r;
}

export async function claimAction(proposalId: string, release = false): Promise<ActionResult> {
  const r = await toResult(async () => { const u = await requireUser(); if (release) await releaseClaim(u, proposalId); else await claimProposal(u, proposalId); return undefined; });
  if (r.ok) revalidatePath("/moderation");
  return r;
}

export async function escalateAction(proposalId: string, note: string): Promise<ActionResult> {
  const r = await toResult(async () => { await escalateProposal(await requireUser(), proposalId, note); return undefined; });
  if (r.ok) revalidatePath("/moderation");
  return r;
}

export async function resubmitAction(proposalId: string, text: string, reason: string, billSlug: string): Promise<ActionResult> {
  const r = await toResult(async () => { await resubmitProposal(await requireUser(), proposalId, { text, reason }); return undefined; });
  if (r.ok) { revalidatePath(`/bills/${billSlug}`); revalidatePath("/moderation"); }
  return r;
}

export async function appealAction(proposalId: string, text: string, billSlug: string): Promise<ActionResult> {
  const r = await toResult(async () => { await appealRemoval(await requireUser(), proposalId, text); return undefined; });
  if (r.ok) { revalidatePath(`/bills/${billSlug}`); revalidatePath("/moderation"); }
  return r;
}

export async function decideAppealAction(appealId: string, outcome: "upheld" | "overturned", reason: string): Promise<ActionResult> {
  const r = await toResult(async () => { await decideAppeal(await requireUser(), appealId, outcome, reason); return undefined; });
  if (r.ok) revalidatePath("/moderation");
  return r;
}

/* ---------- Clerk's Office ---------- */
export async function intakeBillAction(input: IntakeInput): Promise<ActionResult<{ slug: string }>> {
  const r = await toResult(async () => ({ slug: (await intakeGazettedBill(await requireUser(), input)).slug }));
  if (r.ok) { revalidatePath("/clerk"); revalidatePath("/"); revalidatePath("/dashboard"); }
  return r;
}

export async function recordStageAction(input: StageInput): Promise<ActionResult<{ stage: string }>> {
  const r = await toResult(async () => recordStage(await requireUser(), input));
  if (r.ok) {
    revalidatePath("/clerk"); revalidatePath(`/bills/${input.billSlug}`); revalidatePath("/"); revalidatePath("/dashboard");
    // SMS alerts queued with the step go out once the response is sent.
    after(() => dispatchSms().then(() => undefined, (e) => console.error("SMS dispatch failed", e)));
  }
  return r;
}

export async function setInputWindowAction(billSlug: string, opensAt: string, closesAt: string): Promise<ActionResult> {
  const r = await toResult(async () => { await setInputWindow(await requireUser(), billSlug, opensAt, closesAt); return undefined; });
  if (r.ok) { revalidatePath("/clerk"); revalidatePath(`/bills/${billSlug}`); }
  return r;
}

export async function searchPeopleAction(q: string): Promise<ActionResult<Awaited<ReturnType<typeof searchPeople>>>> {
  return toResult(async () => {
    const u = await requireUser();
    if (!canVerifyAffiliations(u)) throw new DomainError("Only the Clerk can search accounts.", "forbidden");
    return searchPeople(q);
  });
}

export async function verifyAffiliationAction(input: AffiliationInput): Promise<ActionResult> {
  const r = await toResult(async () => { await verifyAffiliation(await requireUser(), input); return undefined; });
  if (r.ok) revalidatePath("/clerk");
  return r;
}

export async function revokeAffiliationAction(id: string, reason: string): Promise<ActionResult> {
  const r = await toResult(async () => { await revokeAffiliation(await requireUser(), id, reason); return undefined; });
  if (r.ok) revalidatePath("/clerk");
  return r;
}

/* ---------- Import from a file ---------- */
export async function importDraftAction(input: DraftImportInput): Promise<ActionResult<{ slug: string }>> {
  const r = await toResult(async () => ({ slug: (await importDraftBill(await requireUser(), input)).slug }));
  if (r.ok) revalidatePath("/");
  return r;
}

export async function importVersionAction(input: VersionImportInput): Promise<ActionResult<{ slug: string; version: string; summary: string }>> {
  const r = await toResult(async () => importBillVersion(await requireUser(), input));
  if (r.ok) { revalidatePath(`/bills/${input.billSlug}`); revalidatePath("/clerk"); revalidatePath("/"); }
  return r;
}

/* ---------- plain-language summaries ---------- */
function revalidateSummaries(billSlug: string) {
  revalidatePath(`/bills/${billSlug}`);
  revalidatePath(`/bills/${billSlug}/summaries`);
}

export async function draftSummariesAction(billSlug: string, scope: DraftScope): Promise<ActionResult<{ clauses: number; bill: boolean }>> {
  const r = await toResult(async () => draftSummariesWithAI(await requireUser(), billSlug, scope));
  if (r.ok) revalidateSummaries(billSlug);
  return r;
}

export async function saveSummaryAction(billSlug: string, target: SummaryTarget, text: string, approve: boolean): Promise<ActionResult> {
  const r = await toResult(async () => { await saveSummary(await requireUser(), billSlug, target, String(text), approve === true); return undefined; });
  if (r.ok) revalidateSummaries(billSlug);
  return r;
}

export async function approveSummaryAction(billSlug: string, target: SummaryTarget): Promise<ActionResult> {
  const r = await toResult(async () => { await approveSummary(await requireUser(), billSlug, target); return undefined; });
  if (r.ok) revalidateSummaries(billSlug);
  return r;
}

export async function unpublishSummaryAction(billSlug: string, target: SummaryTarget): Promise<ActionResult> {
  const r = await toResult(async () => { await unpublishSummary(await requireUser(), billSlug, target); return undefined; });
  if (r.ok) revalidateSummaries(billSlug);
  return r;
}

/* ---------- themes in public input ---------- */
function revalidateThemes(billSlug: string) {
  revalidatePath(`/bills/${billSlug}`);
  revalidatePath(`/bills/${billSlug}/themes`);
  revalidatePath("/dashboard");
}

export async function groupThemesAction(billSlug: string, scope: GroupScope): Promise<ActionResult<{ clauses: number; themes: number; skipped: number; engine: string }>> {
  const clean: GroupScope = scope === "stale" ? "stale" : { clause: String(scope?.clause ?? "") };
  const r = await toResult(async () => groupThemes(await requireUser(), billSlug, clean));
  if (r.ok) revalidateThemes(billSlug);
  return r;
}

export async function editThemeAction(billSlug: string, themeId: string, label: string, summary: string, publish: boolean): Promise<ActionResult> {
  const r = await toResult(async () => { await editTheme(await requireUser(), billSlug, String(themeId), { label: String(label), summary: String(summary) }, publish === true); return undefined; });
  if (r.ok) revalidateThemes(billSlug);
  return r;
}

export async function setThemeStatusAction(billSlug: string, themeId: string, status: ThemeStatus): Promise<ActionResult> {
  const r = await toResult(async () => { await setThemeStatus(await requireUser(), billSlug, String(themeId), String(status) as ThemeStatus); return undefined; });
  if (r.ok) revalidateThemes(billSlug);
  return r;
}

export async function publishClauseThemesAction(billSlug: string, clauseKey: string): Promise<ActionResult<number>> {
  const r = await toResult(async () => publishClauseThemes(await requireUser(), billSlug, String(clauseKey)));
  if (r.ok) revalidateThemes(billSlug);
  return r;
}
